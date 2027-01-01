// node prepare.mjs <dist> <address>: adds the picture and text that chat apps show when someone shares the website,
// and what a phone needs to keep it on its home screen. There is no stored copy: each start loads the newest version.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [dist, address] = process.argv.slice(2);
const page = join(dist, 'index.html');
const html = readFileSync(page, 'utf8');
if (!html.includes('</head>')) throw new Error(`${page} has no </head>`);
const about = 'Fly through a 3D map of the Milky Way made from real stars, and land on the planets.';
const tags = [
  ['property', 'og:type', 'website'],
  ['property', 'og:title', 'Galaxy Map'],
  ['property', 'og:description', about],
  ['property', 'og:url', address],
  ['property', 'og:image', new URL('preview.jpg', address).href],
  ['property', 'og:image:width', '1200'],
  ['property', 'og:image:height', '630'],
  ['name', 'twitter:card', 'summary_large_image'],
  ['name', 'theme-color', '#000000'],
  ['name', 'mobile-web-app-capable', 'yes'],
  ['name', 'apple-mobile-web-app-status-bar-style', 'black-translucent'],
].map(([kind, name, content]) => `    <meta ${kind}="${name}" content="${content}" />\n`);
tags.push('    <link rel="manifest" href="app.webmanifest" />\n', '    <link rel="apple-touch-icon" href="icon-192.png" />\n');
writeFileSync(page, html.replace('<link rel="icon" href="data:," />', '<link rel="icon" href="icon-192.png" />').replace('</head>', () => `${tags.join('')}  </head>`));
for (const f of ['preview.jpg', 'app.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-full.png']) copyFileSync(new URL(f, import.meta.url), join(dist, f));
