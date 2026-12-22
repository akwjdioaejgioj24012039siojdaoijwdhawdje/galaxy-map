// Vite plugin. The host only serves known web file types, so each data/**/X.bin is offered to the page as
// X.bin.json: one JSON string holding the bytes in base64. The dev server converts on request; a build converts
// the copies in dist/. src/data/binary.ts reads them.
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const encode = (path) => JSON.stringify(readFileSync(path).toString('base64'));

export function binJson() {
  let config;
  return {
    name: 'bin-json',
    configResolved(c) {
      config = c;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = /^\/(data\/[\w/]+\.bin)\.json(?:\?|$)/.exec(req.url ?? '');
        const file = m && join(config.publicDir, m[1]);
        if (!file || !existsSync(file)) return next();
        res.setHeader('Content-Type', 'application/json');
        res.end(encode(file));
      });
    },
    closeBundle() {
      const data = join(config.root, config.build.outDir, 'data');
      if (config.command !== 'build' || !existsSync(data)) return;
      for (const name of readdirSync(data, { recursive: true })) {
        if (!name.endsWith('.bin')) continue;
        const file = join(data, name);
        writeFileSync(`${file}.json`, encode(file));
        rmSync(file);
      }
    },
  };
}
