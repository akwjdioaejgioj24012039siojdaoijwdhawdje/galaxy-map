/** Two heavy things circling closer and closer until they meet, on the time scale of the show. Lengths are in units
 *  of the final black hole. */

/** the moment they meet, seconds into the show */
export const MEET_S = 22;
const APART = 11;
const TURNS = 60;
const FLOOR = 3e-4;
const PLUNGE = 0.16;

const left = (t: number): number => Math.max(FLOOR, 1 - t / MEET_S);
/** Distance between the two at `t`. The waves take energy away ever faster (Peters 1964). */
export function apart(t: number): number {
  const s = APART * left(t) ** 0.25;
  return t < MEET_S ? s : s * Math.max(0, 1 - (t - MEET_S) / PLUNGE);
}
const LAST = (TURNS * 0.625 * FLOOR ** -0.375) / MEET_S;
/** How fast they go round, rad/s of the show. */
export const turnRate = (t: number): number => (t < MEET_S ? (TURNS * 0.625 * left(t) ** -0.375) / MEET_S : LAST);
/** The angle at `t`. */
export function turned(t: number): number {
  const edge = MEET_S * (1 - FLOOR);
  return t < edge ? TURNS * (1 - left(t) ** 0.625) : TURNS * (1 - FLOOR ** 0.625) + LAST * (t - edge);
}
/** Strength of the waves, 1 at the end. After that it rings out like a bell. */
export const loudness = (t: number): number => (t < MEET_S ? (FLOOR / left(t)) ** 0.25 : Math.exp(-(t - MEET_S) / 0.55));
/** What a detector would feel. */
export const wave = (t: number): number => loudness(t) * Math.cos(2 * turned(t));

/** What the ear would hear: the real pitch at the end (Hz), and lower before, as they really went. */
export const pitch = (t: number, suns: number): number => (Math.min(1400, 14_000 / suns) * turnRate(Math.min(t, MEET_S))) / LAST;

export interface Merger {
  id: string;
  label: string;
  /** Suns */
  pair: [number, number];
  left: number;
  /** when and how it was found */
  found: string;
  when: string;
  /** gas glowing around them */
  gas?: boolean;
}

/** Real ones, with the masses published by LIGO, Virgo and KAGRA, and an invented pair of giants. */
export const MERGERS: readonly Merger[] = [
  { id: 'first', label: 'The first one heard', pair: [35.6, 30.6], left: 63.1, when: 'about 1.3 billion years ago', found: 'The waves reached Earth on 14 September 2015. It was the first time anyone had felt space shake. They moved LIGO’s mirrors by far less than the width of an atom’s core.' },
  { id: 'heavy', label: 'The heaviest', pair: [137, 101], left: 222, when: 'a few billion years ago', found: 'The waves reached Earth on 23 November 2023. Stars probably can’t leave black holes this heavy, so these two may have come from earlier collisions.' },
  { id: 'loud', label: 'The loudest', pair: [33.6, 32.2], left: 62.7, when: 'about 1.3 billion years ago', found: 'The waves reached Earth on 14 January 2025, so clear that the ringing at the end could be checked against Einstein’s and Hawking’s predictions. Both passed.' },
  { id: 'giants', label: 'Two giants with gas', pair: [6e6, 3e6], left: 8.6e6, when: '', gas: true, found: 'This pair is invented, but when galaxies merge, the giants in their middles should do the same. Nobody has caught two of them at it yet.' },
];
