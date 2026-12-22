#!/usr/bin/env node
// Usage: node scripts/size_check.mjs [dir]   (default: dist/)
// Prints the file count and total size of the build; exits 1 if any file is over 30 MB or the total is
// over 70 MB (hosting limits), and notes how many publish calls of <= 256 files it needs.
import { readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const MB = 1024 * 1024;
const MAX_FILE = 30 * MB;
const MAX_TOTAL = 70 * MB;
const FILES_PER_CALL = 256;

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = resolve(process.argv[2] ?? join(root, 'dist'));

function* walk(d) {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) yield* walk(p);
    else if (e.isFile()) yield p;
  }
}

let files;
try {
  files = [...walk(dir)].map((p) => ({ path: relative(dir, p), size: statSync(p).size }));
} catch (err) {
  console.error(`cannot read ${dir}: ${err.message} (run \`npm run build\` first)`);
  process.exit(2);
}
const total = files.reduce((t, f) => t + f.size, 0);
const big = files.filter((f) => f.size > MAX_FILE);
const largest = [...files].sort((a, b) => b.size - a.size).slice(0, 5);
const mb = (n) => `${(n / MB).toFixed(2)} MB`;

console.log(`${dir}: ${files.length} files, ${total.toLocaleString('en-US')} bytes (${mb(total)})`);
console.log(`largest: ${largest.map((f) => `${f.path} ${mb(f.size)}`).join(', ')}`);
console.log(`publish calls needed at ${FILES_PER_CALL} files each: ${Math.ceil(files.length / FILES_PER_CALL)}`);
for (const f of ['index.html']) if (!files.some((x) => x.path === f)) console.error(`missing ${f}`);
let ok = files.some((x) => x.path === 'index.html');
for (const f of big) {
  console.error(`FAIL: ${f.path} is ${mb(f.size)} (> 30 MB)`);
  ok = false;
}
if (total > MAX_TOTAL) {
  console.error(`FAIL: total ${mb(total)} > 70 MB`);
  ok = false;
}
console.log(ok ? 'size check OK' : 'size check FAILED');
process.exit(ok ? 0 : 1);
