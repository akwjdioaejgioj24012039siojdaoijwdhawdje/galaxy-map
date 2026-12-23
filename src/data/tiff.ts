/** Pictures with 16 bits per colour, for editing. */

const text = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
const be32 = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const fixed = (x: number): number[] => be32(Math.round(x * 65536));
const pad = (a: number[]): number[] => [...a, ...Array<number>((4 - (a.length % 4)) % 4).fill(0)];

/** A colour profile that says: the colours of a normal screen. */
export function screenProfile(): Uint8Array {
  const xyz = (...v: number[]): number[] => [...text('XYZ '), 0, 0, 0, 0, ...v.flatMap(fixed)];
  const name = 'sRGB colours';
  const steps = 1024;
  const curve = Array.from({ length: steps }, (_, i) => Math.round(toLight(i / (steps - 1)) * 65535));
  const line = [...text('curv'), 0, 0, 0, 0, ...be32(steps), ...curve.flatMap((v) => [v >> 8, v & 255])];
  const tags: [string, number[]][] = [
    ['desc', pad([...text('desc'), 0, 0, 0, 0, ...be32(name.length + 1), ...text(name), 0, ...Array<number>(78).fill(0)])],
    ['cprt', pad([...text('text'), 0, 0, 0, 0, ...text('No copyright'), 0])],
    ['wtpt', xyz(0.9642, 1, 0.8249)],
    ['rXYZ', xyz(0.43607, 0.22249, 0.01392)],
    ['gXYZ', xyz(0.38515, 0.71687, 0.09708)],
    ['bXYZ', xyz(0.14307, 0.06061, 0.7141)],
    ['rTRC', line], ['gTRC', line], ['bTRC', line],
  ];
  let at = 128 + 4 + tags.length * 12;
  const table: number[] = [];
  const body: number[] = [];
  for (const [key, data] of tags) {
    table.push(...text(key), ...be32(at), ...be32(data.length));
    body.push(...data);
    at += data.length;
  }
  const head = [
    ...be32(at), 0, 0, 0, 0, ...be32(0x02100000), ...text('mntrRGB XYZ '), 0x07, 0xea, 0, 12, 0, 23, 0, 0, 0, 0, 0, 0, ...text('acsp'),
    ...Array<number>(28).fill(0), ...fixed(0.9642), ...fixed(1), ...fixed(0.8249),
  ];
  return Uint8Array.from([...head, ...Array<number>(128 - head.length).fill(0), ...be32(tags.length), ...table, ...body]);
}

const ROWS = 64;

/** `rgb`: 16 bits for each of red, green and blue, from the top left. */
export async function encodeTiff(rgb: Uint16Array, width: number, height: number): Promise<Blob> {
  const small = typeof CompressionStream !== 'undefined';
  const packing: (Blob | Promise<Blob>)[] = []; // all at once: each waits for the page's own drawing now and then
  for (let y = 0; y < height; y += ROWS) {
    const rows = Math.min(ROWS, height - y);
    const part = rgb.slice(y * width * 3, (y + rows) * width * 3);
    if (!small) {
      packing.push(new Blob([part]));
      continue;
    }
    // differences from the pixel before pack better
    for (let r = 0; r < rows; r++) for (let i = (r + 1) * width * 3 - 1; i >= r * width * 3 + 3; i--) part[i] -= part[i - 3];
    packing.push(new Response(new Blob([part]).stream().pipeThrough(new CompressionStream('deflate'))).blob());
  }
  const strips = await Promise.all(packing);
  const icc = screenProfile();
  const n = strips.length;
  // after the header: the lists that don't fit in the directory, the directory, then the picture
  const lists = 8;
  const bits = lists;
  const dpi = bits + 6 + 2;
  const offsets = dpi + 8;
  const sizes = offsets + 4 * n;
  const profile = sizes + 4 * n;
  const dir = profile + icc.length + (icc.length & 1);
  const SHORT = 3;
  const LONG = 4;
  const entries: [number, number, number, number][] = [
    [256, LONG, 1, width], [257, LONG, 1, height], [258, SHORT, 3, bits], [259, SHORT, 1, small ? 8 : 1], [262, SHORT, 1, 2],
    [273, LONG, n, offsets], [274, SHORT, 1, 1], [277, SHORT, 1, 3], [278, LONG, 1, ROWS], [279, LONG, n, sizes],
    [282, 5, 1, dpi], [283, 5, 1, dpi], [284, SHORT, 1, 1], [296, SHORT, 1, 2], [317, SHORT, 1, small ? 2 : 1], [34675, 7, icc.length, profile],
  ];
  const start = dir + 2 + entries.length * 12 + 4;
  const head = new Uint8Array(start);
  const v = new DataView(head.buffer);
  v.setUint16(0, 0x4949, true); // little-endian, as every array here
  v.setUint16(2, 42, true);
  v.setUint32(4, dir, true);
  for (let i = 0; i < 3; i++) v.setUint16(bits + i * 2, 16, true);
  v.setUint32(dpi, 300, true);
  v.setUint32(dpi + 4, 1, true);
  let at = start;
  strips.forEach((s, i) => {
    // a list of one sits in the directory itself
    if (n > 1) {
      v.setUint32(offsets + i * 4, at, true);
      v.setUint32(sizes + i * 4, s.size, true);
    } else {
      entries[5][3] = at;
      entries[9][3] = s.size;
    }
    at += s.size;
  });
  head.set(icc, profile);
  v.setUint16(dir, entries.length, true);
  entries.forEach(([tag, type, count, value], i) => {
    const p = dir + 2 + i * 12;
    v.setUint16(p, tag, true);
    v.setUint16(p + 2, type, true);
    v.setUint32(p + 4, count, true);
    if (type === SHORT && count === 1) v.setUint16(p + 8, value, true);
    else v.setUint32(p + 8, value, true);
  });
  return new Blob([head, ...strips], { type: 'image/tiff' });
}

/** From the numbers a screen takes to light itself. Goes on above 1. */
export const toLight = (v: number): number => (v <= 0.04045 ? Math.max(0, v) / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

/** The other way round. */
export const fromLight = (v: number): number => (v <= 0.0031308 ? Math.max(0, v) * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
