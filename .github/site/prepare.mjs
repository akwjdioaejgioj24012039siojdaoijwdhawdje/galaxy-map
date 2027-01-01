// node prepare.mjs <dist> <address>: adds the picture and text that chat apps show when someone shares the website.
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
].map(([kind, name, content]) => `    <meta ${kind}="${name}" content="${content}" />\n`);
writeFileSync(page, html.replace('</head>', () => `${tags.join('')}  </head>`));
copyFileSync(new URL('preview.jpg', import.meta.url), join(dist, 'preview.jpg'));
