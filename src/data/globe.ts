import { GLOBES, type GlobeName } from '../live/globes';
import { fetchBinary } from './binary';

/** The heights of the whole Moon or Mars, a point every quarter of a degree: part of the page, so the large shapes are right even without a connection. From pipeline/globes.py. */
const W = 1440;
const H = 720;
const STEP = 10; // m

export class GlobeMap {
  readonly radius: number;
  constructor(readonly name: GlobeName, private readonly v: Int16Array) {
    this.radius = GLOBES[name].radius;
  }

  /** Metres, without corners between the points. `u`: 0..1 round the world from 180° west, `v`: 0..1 from the north. */
  height(u: number, v: number): number {
    const [a, b] = [u * W - 0.5, v * H - 0.5];
    const [i, j] = [Math.round(a), Math.round(b)];
    const [s, t] = [a - i, b - j];
    const [wx0, wx1, wx2] = [0.5 * (0.5 - s) ** 2, 0.75 - s * s, 0.5 * (0.5 + s) ** 2];
    const [x0, x1, x2] = [(i - 1 + W) % W, (i + W) % W, (i + 1) % W];
    const row = (y: number): number => {
      const k = Math.min(H - 1, Math.max(0, y)) * W;
      return this.v[k + x0] * wx0 + this.v[k + x1] * wx1 + this.v[k + x2] * wx2;
    };
    return STEP * (row(j - 1) * 0.5 * (0.5 - t) ** 2 + row(j) * (0.75 - t * t) + row(j + 1) * 0.5 * (0.5 + t) ** 2);
  }
}

/** Undo the packing: low bytes, then high bytes, of the steps from point to point along each row. */
export function unpackHeights(b: Uint8Array, maps: number): Int16Array {
  const n = b.length / 2;
  if (n !== maps * W * H) throw new Error('heights of the Moon and Mars: wrong size');
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const step = b[i] | (b[n + i] << 8);
    out[i] = i % W ? out[i - 1] + step : step;
  }
  return out;
}

let job: Promise<Record<GlobeName, GlobeMap>> | null = null;
export async function loadGlobe(name: GlobeName): Promise<GlobeMap> {
  job ??= (async () => {
    const packed = await fetchBinary('data/globes.bin');
    const v = unpackHeights(new Uint8Array(await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()), 2);
    return { Moon: new GlobeMap('Moon', v.subarray(0, W * H)), Mars: new GlobeMap('Mars', v.subarray(W * H)) };
  })().catch((err) => {
    job = null;
    throw err;
  });
  return (await job)[name];
}
