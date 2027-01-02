import { Points, type Ray } from 'three';
import { HIDDEN_NEAR_PC, HIDDEN_STARS } from '../gen/hidden';
import type { GenStar } from '../gen/sectors';
import type { Marked } from './labels';
import type { ConePick } from './pickCone';
import { createStarPoints, DEFAULT_MAG_LIMIT, STREAM_MAG_LIMIT } from './starMaterial';

/** The hidden stars as points of light among the others. Only close by do they get a mark and a name. */
export const HIDDEN_MARKS: readonly Marked[] = HIDDEN_STARS.map((s) => ({ id: s.id, name: s.name!, type: 'world', pos: s.pos, within: HIDDEN_NEAR_PC }));

const HERE = HIDDEN_STARS.filter((s) => !s.galaxy); // those in Andromeda are drawn with it

export function hiddenPoints(pixelRatio: number): Points {
  return createStarPoints({
    pos: Float32Array.from(HERE.flatMap((s) => s.pos)),
    bpRpQ: Uint8Array.from(HERE, (s) => Math.round(((s.bpRp + 0.5) / 4.5) * 255)),
    absMagQ: Uint8Array.from(HERE, (s) => Math.round((s.absMag + 10) * 10)),
  }, { pixelRatio, magLimit: STREAM_MAG_LIMIT });
}

/** The one that is pointed at: its mark if it shows, or else the star, if it beats what `cone` holds so far. */
export function pickHidden(ray: Ray, maxAngle: number, cone: ConePick): { star: GenStar; marked: boolean } | null {
  let best: { star: GenStar; marked: boolean } | null = null;
  for (const star of HIDDEN_STARS) {
    const to = star.pos.map((c, k) => c - ray.origin.getComponent(k));
    const d = Math.hypot(...to);
    const along = to.reduce((a, c, k) => a + c * ray.direction.getComponent(k), 0) / Math.max(d, 1e-9);
    if (d < HIDDEN_NEAR_PC && Math.acos(Math.min(1, along)) < maxAngle * 2) return { star, marked: true };
    if (cone.offer(star.pos[0], star.pos[1], star.pos[2], star.absMag, DEFAULT_MAG_LIMIT)) best = { star, marked: false };
  }
  return best;
}
