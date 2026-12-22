#!/usr/bin/env node
// Usage: node scripts/screenshot.mjs [--url URL] [--hash name] [--wait ms] [--eval "js"] [--size WxH] out.png
// Without --url, builds nothing: serves the existing dist/ via `vite preview` (run `npm run build` first).
// Relative out names are written to /tmp/shots/. Prints browser console errors; exits 1 if any occurred.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const opt = { hash: '', wait: 4000, eval: '', url: '', size: '1280x720', out: '' };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a.startsWith('--')) opt[a.slice(2)] = args[++i];
  else opt.out = a;
}
if (!opt.out) {
  console.error('usage: node scripts/screenshot.mjs [--url URL] [--hash name] [--wait ms] [--eval "js"] [--size WxH] out.png');
  process.exit(2);
}
const out = isAbsolute(opt.out) ? opt.out : join('/tmp/shots', opt.out);
mkdirSync(dirname(out), { recursive: true });
const [w, h] = opt.size.split('x').map(Number);

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
let server = null;
let url = opt.url;
if (!url) {
  const port = 4173 + Math.floor(Math.random() * 1000);
  const vite = join(root, 'node_modules/vite/bin/vite.js');
  server = spawn(process.execPath, [vite, 'preview', '--port', String(port), '--strictPort'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((ok, fail) => {
    const t = setTimeout(() => fail(new Error('vite preview did not start')), 20000);
    server.stdout.on('data', (d) => d.toString().includes(String(port)) && (clearTimeout(t), ok()));
    server.on('exit', (c) => fail(new Error(`vite preview exited ${c}`)));
  });
  url = `http://localhost:${port}/`;
}
if (opt.hash) url += `#${opt.hash}`;

const errors = [];
let browser = null;
try {
  browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('response', (r) => r.status() >= 400 && errors.push(`HTTP ${r.status()} ${r.url()}`));
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(Number(opt.wait));
  if (opt.eval) {
    const r = await page.evaluate(opt.eval);
    if (r !== undefined) console.log('eval:', typeof r === 'string' ? r : JSON.stringify(r));
    await page.waitForTimeout(1000);
  }
  await page.screenshot({ path: out });
  console.log(`saved ${out}`);
} finally {
  // the preview server is killed even if the browser failed to launch
  await browser?.close();
  server?.kill();
}
for (const e of errors) console.error('console error:', e);
process.exit(errors.length ? 1 : 0);
