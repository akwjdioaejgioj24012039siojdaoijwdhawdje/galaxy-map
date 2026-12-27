import { bpRpToRGB } from '../../core/starColor';
import { absMagFromQ, bpRpFromQ, type DecodedStars } from '../../data/decode';
import type { HygNameEntry } from '../../data/hyg';

export type Names = ReadonlyMap<number, Pick<HygNameEntry, 'name' | 'altNames'>>;
export interface Picked {
  /** places in the catalogue */
  index: number[];
  pos: Float32Array;
  color: Float32Array;
  mag: Float32Array;
}

/** The catalogue's stars that pass `take` (distance in pc, absolute magnitude); never the Sun. */
export function pickStars(stars: DecodedStars, take: (pc: number, M: number, i: number) => boolean): Picked {
  const index: number[] = [];
  for (let i = 1; i < stars.absMagQ.length; i++) {
    const M = absMagFromQ(stars.absMagQ[i]);
    if (M !== null && take(Math.hypot(stars.pos[i * 3], stars.pos[i * 3 + 1], stars.pos[i * 3 + 2]), M, i)) index.push(i);
  }
  const pos = new Float32Array(index.length * 3);
  const color = new Float32Array(index.length * 3);
  const mag = new Float32Array(index.length);
  index.forEach((i, k) => {
    pos.set(stars.pos.subarray(i * 3, i * 3 + 3), k * 3);
    color.set(bpRpToRGB(bpRpFromQ(stars.bpRpQ[i])), k * 3);
    mag[k] = absMagFromQ(stars.absMagQ[i])!;
  });
  return { index, pos, color, mag };
}

/** A name people use, not a number in a catalogue. */
export const properName = (name: string): boolean => /^[A-Z][a-z’'-]+( [A-Z][a-z’'-]+)*$/.test(name);
