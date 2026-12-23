/** Pictures of real galaxies, turned to be seen from straight above (pipeline/shapes.py). */
export interface Shape {
  file: string;
  /** as in galaxies.json, a name or another name */
  name: string;
  /** how much wider the picture is than the catalogue's galaxy */
  wide: number;
  /** where the picture's right and up point in the scene */
  right: [number, number, number];
  up: [number, number, number];
}

/** From the middle of a picture to its side, in radii of the galaxy. */
export const REACH = 1.2;

type Row = [string, string, number, number, number, number, number, number, number];

export const decodeShapes = (rows: Row[]): Shape[] =>
  rows.map((r) => ({ file: r[0], name: r[1], wide: r[2], right: [r[3], r[4], r[5]], up: [r[6], r[7], r[8]] }));

export async function loadPicture(file: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = `data/shapes/${file}.jpg`;
  await img.decode();
  return img;
}

export async function loadSheet(): Promise<{ shapes: Shape[]; sheet: HTMLImageElement }> {
  const [rows, sheet] = await Promise.all([
    fetch('data/shapes/shapes.json').then((r) => {
      if (!r.ok) throw new Error(`shapes.json: HTTP ${r.status}`);
      return r.json() as Promise<Row[]>;
    }),
    loadPicture('all'),
  ]);
  return { shapes: decodeShapes(rows), sheet };
}

/** Places for stars, most where the picture is bright: x and y in radii of the galaxy, and how blue it is there, 0 to 1.
 *  `rgba`: a square picture from the top left. */
export function scatterStars(rgba: Uint8ClampedArray, size: number, out: Float32Array, rand: () => number = Math.random): void {
  const sum = new Float64Array(size * size);
  let total = 0;
  for (let i = 0; i < sum.length; i++) {
    const l = Math.max(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]) / 255;
    sum[i] = total += l < 0.03 ? 0 : l * (0.25 + l);
  }
  for (let k = 0; k < out.length; k += 3) {
    const want = rand() * total;
    let [lo, hi] = [0, sum.length - 1];
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (sum[m] > want) hi = m;
      else lo = m + 1;
    }
    out[k] = (((lo % size) + rand()) / size * 2 - 1) * REACH;
    out[k + 1] = (1 - ((Math.floor(lo / size) + rand()) / size) * 2) * REACH;
    const [r, , b] = [rgba[lo * 4], rgba[lo * 4 + 1], rgba[lo * 4 + 2]];
    out[k + 2] = Math.min(1, Math.max(0, 0.5 + (1.3 * (b - r)) / Math.max(24, b, r)));
  }
}

export function placesIn(img: HTMLImageElement, out: Float32Array): void {
  const size = 384;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0, size, size);
  scatterStars(g.getImageData(0, 0, size, size).data, size, out);
}
