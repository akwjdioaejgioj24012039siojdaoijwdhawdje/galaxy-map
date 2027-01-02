import { TextureLoader } from 'three';
import type { DiveId } from '../core/dive';

/** The real sea floor round a dive: 256 × 256 depths over `SPAN` km, north at the top, west on the left (see pipeline/seafloor.py). */
export interface SeaFloor {
  size: number;
  /** metres, below zero under the sea */
  height: Float32Array;
}
export const SPAN = 260;
const kept = new Map<DiveId, Promise<SeaFloor>>();

export function loadSeaFloor(id: DiveId): Promise<SeaFloor> {
  let p = kept.get(id);
  if (!p) {
    p = new TextureLoader().loadAsync(`data/ocean/${id}.webp`).then((t) => {
      const im = t.image as HTMLImageElement;
      const c = document.createElement('canvas');
      c.width = c.height = im.width;
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.drawImage(im, 0, 0);
      const d = g.getImageData(0, 0, im.width, im.width).data;
      t.dispose();
      return { size: im.width, height: Float32Array.from({ length: im.width ** 2 }, (_, i) => d[i * 4] * 256 + d[i * 4 + 1] - 12_000) };
    });
    p.catch(() => kept.delete(id)); // the next visit tries again
    kept.set(id, p);
  }
  return p;
}
