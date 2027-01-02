// Vite plugin. The host only serves known web file types, so each data/**/X.bin is offered to the page as
// X.bin.json: one JSON string holding the bytes in base64. The dev server converts on request; a build converts
// the copies in dist/. The big tables (PACKED) are zipped first and become X.gz.json. src/data/binary.ts reads them.
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const PACKED = ['hyg_meta', 'satellites', 'systems', 'galaxies', 'planes'];
const encode = (path) => JSON.stringify(readFileSync(path).toString('base64'));
const pack = (path) => JSON.stringify(gzipSync(readFileSync(path), { level: 9 }).toString('base64'));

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
        const table = /^\/data\/(\w+)\.gz\.json(?:\?|$)/.exec(req.url ?? '')?.[1];
        if (PACKED.includes(table)) {
          res.setHeader('Content-Type', 'application/json');
          return res.end(pack(join(config.publicDir, 'data', `${table}.json`)));
        }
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
      for (const name of PACKED) {
        const file = join(data, `${name}.json`);
        writeFileSync(join(data, `${name}.gz.json`), pack(file));
        rmSync(file);
      }
    },
  };
}
