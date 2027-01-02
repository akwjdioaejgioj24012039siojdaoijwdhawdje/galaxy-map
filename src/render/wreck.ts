import { BufferGeometry, InstancedBufferAttribute, InstancedBufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RGB } from '../data/ground';
import { mulberry32 } from '../gen/rng';
import { PALE, PLANKS, RUST, RUSTICLE, SILT } from './deepShaders';
import { Flesh } from './seaLife';
import { beam, block } from './saturn';
import { Hull, round, slice, THIN } from './shipHull';
import { METAL } from './shipShaders';

/** The wreck of the Titanic as it lies at 3,800 m: metres, x from the tip of the bow towards the stern, y up from the mud, z towards the port side. Lengths, heights, the gap between
 *  the two parts and what is broken are real; dents, holes and where small things lie are invented. */

export const BOW = 143;
/** where the torn front of the stern part begins; it is 105 m long */
export const STERN = 743;
export const STERN_LONG = 105;

type P = readonly [number, number, number];
const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
const step = (a: number, b: number, x: number): number => {
  const k = clamp((x - a) / (b - a));
  return k * k * (3 - 2 * k);
};
// smooth chance, the same on every visit
const dot = (a: number, b: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const rough2 = (x: number, y: number): number => {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [u, v] = [step(0, 1, x - i), step(0, 1, y - j)];
  return (dot(i, j) * (1 - u) + dot(i + 1, j) * u) * (1 - v) + (dot(i, j + 1) * (1 - u) + dot(i + 1, j + 1) * u) * v - 0.5;
};
export const rough = (x: number, y: number): number => rough2(x, y) + 0.5 * rough2(x * 2.1 + 7, y * 2.1 + 3) + 0.25 * rough2(x * 4.3 + 1, y * 4.3 + 9);

// --- the bow ------------------------------------------------------------------------------------------
/** The keel: 18 m down in the mud at the tip, hardly at the break; the hull is bent under the well deck. */
const keel = (x: number): number => -18 + 16.2 * clamp(x / BOW) ** 0.86 + 0.9 * step(40, 50, x) - 0.9 * step(60, 143, x);
const sheer = (x: number): number => 2.7 * clamp(1 - x / 42) ** 2;
const FORE = 22.1;
const WELL = 19.3;
const BOAT = 27.9;
/** how far the upper decks have come down towards the break */
const sag = (x: number): number => 10.5 * step(114, 144, x) ** 1.5;
/** Top of the side of the hull over the keel. */
const side = (x: number): number => (x < 39 ? FORE + sheer(x) : x < 53 ? WELL + 1.1 : BOAT - 0.1 - sag(x) * 0.85 + (x > 128 ? 2.4 * rough(x * 0.5, 3) : 0));
/** Half the width there. */
const half = (x: number, h: number): number => {
  const at = 14.1 * (1 - (1 - clamp(x / 50, 0, 1)) ** 2.15);
  const up = clamp(h / 21);
  const fine = 1 - step(8, 62, x); // the bow is sharp low down and flares out on top
  const bilge = Math.sqrt(clamp(h / 3.2)) * (1 - fine) + fine;
  return 0.16 + at * (1 - fine * 0.62 * (1 - up) ** 1.3) * (0.25 + 0.75 * bilge);
};
const bulge = (x: number): number => 2.6 * step(122, 143, x);
export const bowTop = (x: number): number => (x < -3 || x > 150 ? -20 : keel(clamp(x, 0, BOW)) + (x < 39 ? FORE + 4.5 : x < 53 ? WELL + 8 : x > 104 ? BOAT + 2 : BOAT + 5) - sag(x) * 0.8);

/** Height of the mud. */
export function mudAt(x: number, z: number): number {
  let h = 0.9 * rough(x * 0.018, z * 0.018) + 0.28 * rough(x * 0.09, z * 0.09);
  // the bow pushed up a bank as it ploughed in
  const dx = x < 0 ? -x : Math.max(0, x - BOW);
  const from = Math.max(0, Math.hypot(dx, Math.max(0, Math.abs(z) - half(clamp(x, 0, BOW), 18))));
  const deep = 1 - step(20, 120, x);
  h += (3.4 * deep + 0.5) * Math.exp(-(((from - 5) / 7) ** 2)) * (x > -14 ? 1 : 0.5) * (0.75 + 0.7 * rough(x * 0.07, z * 0.07));
  const s = Math.hypot(Math.max(0, STERN - 4 - x, x - STERN - STERN_LONG), Math.max(0, Math.abs(z) - 15));
  h += 2.2 * Math.exp(-(((s - 7) / 9) ** 2)) * (0.8 + 0.8 * rough(x * 0.08, z * 0.08));
  return h;
}

const WHITE: RGB = [1, 1, 1];
const DULL: RGB = [0.62, 0.62, 0.62];
const SHUT: RGB = [0.012, 0.014, 0.018];
const RUSTY: RGB = [0.26, 0.13, 0.065];
const BRONZE: RGB = [0.36, 0.33, 0.2];

interface Hang { x: number; y: number; z: number; l: number; w: number }

function bow(hang: Hang[], rnd: () => number): BufferGeometry {
  const f = new Flesh(RUST);
  const h = new Hull();
  const shell = (x: number, up: number, s: number): P => {
    const t = up * side(x);
    const dent = 0.55 * rough(x * 0.16, t * 0.14 + s * 9) * step(3, 14, x) + (x > 100 ? 1.5 * rough(x * 0.22, t * 0.2 + s * 5) * step(100, 140, x) : 0);
    const crease = -0.7 * Math.exp(-(((x - 47) / 1.6) ** 2)) * up;
    return [x + (x > 138 ? 3 * rough(t * 0.4, s * 3) : 0) - (x < 2 ? 0.05 * t * (1 - x / 2) : 0), keel(x) + t, s * (half(x, t) + dent + crease + bulge(x) * Math.sin(up * 2.6))];
  };
  for (const s of [1, -1]) {
    f.grid(190, 30, (u, v) => shell(u * BOW, v, s), () => WHITE, { open: (u, v) => (v < 0.1 ? 0.4 : 1), gone: (u, v) => u > 0.955 && dot(Math.floor(u * 190), Math.floor(v * 9) + s * 4) > 1.05 - (u - 0.955) * 16 });
    // seen from inside, where the side stands over a deck
    f.grid(60, 2, (u, v) => { const x = u * 53; const p = shell(x, 1 - v * 0.055, s); return [p[0], p[1], p[2] - s * 0.16]; }, () => DULL);
    // rows of round windows
    for (const [t, from, to, gap] of [[12.3, 20, 136, 3.1], [14.9, 14, 134, 2.7], [17.6, 9, 132, 2.9], [20.5, 7, 38, 3.2]] as const)
      for (let x = from; x < to; x += gap * (0.8 + 0.4 * rnd())) {
        const p = shell(x, t / side(x), s);
        if (p[1] < mudAt(p[0], p[2]) + 0.4) continue;
        const r = 0.19;
        // a ring, and a dark hole in it
        for (const [k, out, c] of [[r * 1.5, 0.03, RUSTY], [r, 0.06, SHUT]] as const)
          f.grid(1, 10, (u, v) => [p[0] + Math.cos(v * 6.2832) * k * u, p[1] + Math.sin(v * 6.2832) * k * u, p[2] + s * out], () => c, { kind: c === SHUT ? 0 : RUSTICLE, open: () => (c === SHUT ? 0.1 : 1) });
        if (rnd() < 0.5) hang.push({ x: p[0], y: p[1] - 0.25, z: p[2] + s * 0.1, l: 0.5 + 1.6 * rnd(), w: 0.09 });
      }
    // the big windows of the decks for first class
    for (const [t, from, to, gap, w, tall] of [[23.3, 57, 122, 2.1, 0.55, 0.62], [26.1, 63, 124, 1.75, 0.62, 0.78]] as const)
      for (let x = from; x < to; x += gap) {
        const p = shell(x, t / side(x), s);
        if (rnd() < 0.06) continue;
        f.grid(1, 1, (u, v) => [p[0] + (u - 0.5) * 2 * w, p[1] + (v - 0.5) * 2 * tall, p[2] + s * 0.07], () => SHUT, { kind: 0, open: () => 0.1 });
        for (const e of [-1, 1]) block(h, [p[0] + e * (w + 0.06), p[1], p[2] + s * 0.05], [0.07, tall + 0.1, 0.07], RUSTY, RUSTICLE);
        block(h, [p[0], p[1] - tall - 0.05, p[2] + s * 0.07], [w + 0.12, 0.06, 0.11], RUSTY, RUSTICLE);
        for (let i = 0; i < 2; i++) if (rnd() < 0.75) hang.push({ x: p[0] + (rnd() - 0.5) * 1.2, y: p[1] - tall - 0.1, z: p[2] + s * 0.14, l: 0.4 + 1.5 * rnd() ** 2, w: 0.1 });
      }
    // edges of the decks, with rust hanging from them
    for (const [t, from, to] of [[24.7, 55, 128], [BOAT - 0.15, 62, 126]] as const)
      for (let x = from; x < to; x += 2) {
        const [a, b] = [shell(x, t / side(x), s), shell(x + 2, t / side(x + 2), s)];
        beam(h, [a[0], a[1], a[2] + s * 0.1], [b[0], b[1], b[2] + s * 0.1], 0.13, RUSTY, RUSTICLE);
        for (let i = 0; i < 4; i++) hang.push({ x: a[0] + rnd() * 2, y: a[1] - 0.1, z: a[2] + s * 0.2, l: 0.3 + 1.9 * rnd() ** 2, w: 0.12 });
      }
    for (let x = 1; x < 39; x += 0.28) { const p = shell(x, 0.995, s); hang.push({ x: p[0], y: p[1], z: p[2] + s * 0.08, l: 0.25 + 1.5 * rnd() ** 2.5, w: 0.1 }); }
  }
  // the edge that cuts the water, hung with rust
  for (let t = 14; t < FORE + sheer(0) + 0.4; t += 0.8) block(h, [-0.05 * t, keel(0) + t, 0], [0.24, 0.42, 0.24], RUSTY, RUSTICLE);
  for (let i = 0; i < 70; i++) { const t = 17 + 7.5 * rnd(); hang.push({ x: -0.05 * t - 0.2 + 0.8 * rnd(), y: keel(0) + t, z: (rnd() - 0.5) * 0.9, l: 0.6 + 2.6 * rnd() ** 2, w: 0.16 }); }

  // --- decks
  const holes: [number, number, number, number, number][] = [[28.5, 34, -2.6, 2.6, 7], [41.5, 46, -3, 3, 9], [49, 52, -2.6, 2.6, 9], [75.5, 83, -3.6, 3.6, 13], [97, 103.5, -4, 4, 16], [117.5, 124.5, -3.6, 3.6, 11]];
  const deck = (from: number, to: number, at: (x: number) => number, kind: number, inset: number, nx: number, nz = 22): void => {
    const w = (x: number): number => half(x, at(x)) - inset;
    f.grid(nx, nz, (u, v) => {
      const x = from + (to - from) * u;
      const z = (v * 2 - 1) * w(x);
      const worn = 0.18 * rough(x * 0.3, z * 0.3) - sag(x) * (1 + 0.25 * rough(x * 0.2, z * 0.16)) + (x > 120 ? 1.4 * rough(x * 0.3, z * 0.25) * step(120, 140, x) : 0);
      return [x, keel(x) + at(x) + 0.14 * (1 - (z / 14) ** 2) + worn, z];
    }, () => WHITE, { kind, gone: (u, v) => {
      const x = from + (to - from) * u;
      const z = (v * 2 - 1) * w(x);
      return holes.some(([a, b, c, d]) => x > a && x < b && z > c && z < d) || (x > 126 && rough(x * 0.25 + 3, z * 0.22) > 0.42 - (x - 126) * 0.02);
    } });
  };
  deck(0.6, 39, (x) => FORE + sheer(x) - 1.05, PLANKS, 0.2, 76, 30);
  deck(39, 54, () => WELL, PLANKS, 0.15, 30, 30);
  deck(54, 64, () => 25, PLANKS, 0.3, 20);
  deck(62, 143, () => BOAT, PLANKS, 0.1, 162, 30);
  for (const t of [9.6, 12.2, 15, 18, 21, 24.4]) deck(124, 144, () => t, RUST, 1.4, 26, 18);
  // what you see down the holes
  for (const [a, b, c, d, down] of holes) {
    const x = (a + b) / 2;
    const top = keel(x) + (x < 39 ? FORE + sheer(x) - 1 : x < 54 ? WELL : BOAT) + 0.25;
    const ring = [[a, c], [b, c], [b, d], [a, d], [a, c]];
    f.grid(4, 5, (u, v) => { const k = Math.min(3, Math.floor(u * 4)); const t = u * 4 - k; return [ring[k][0] + (ring[k + 1][0] - ring[k][0]) * t, top - v * down, ring[k][1] + (ring[k + 1][1] - ring[k][1]) * t]; }, (_, v) => [0.8 * (1 - v), 0.8 * (1 - v), 0.8 * (1 - v)], { open: (_, v) => 0.5 * (1 - v) });
    f.grid(1, 1, (u, v) => [a + (b - a) * u, top - down, c + (d - c) * v], () => SHUT, { kind: 0, open: () => 0 });
    // the raised edge round it, and the floors it goes down through
    for (let y = top; y > top - down; y -= 2.9)
      for (let k = 0; k < 4; k++) beam(h, [ring[k][0], y, ring[k][1]], [ring[k + 1][0], y, ring[k + 1][1]], y === top ? 0.22 : 0.14, RUSTY, RUSTICLE);
    for (let i = 0; i < 26; i++) { const k = Math.floor(rnd() * 4); const t = rnd(); const fl = Math.floor(rnd() * (down / 2.9)); hang.push({ x: ring[k][0] + (ring[k + 1][0] - ring[k][0]) * t, y: top - fl * 2.9 - 0.1, z: ring[k][1] + (ring[k + 1][1] - ring[k][1]) * t, l: 0.5 + 1.6 * rnd(), w: 0.1 }); }
  }
  // the fronts of the decks over the well deck
  const front = (x: number, low: number, high: number, curve: number): void => {
    f.grid(26, 6, (u, v) => { const z = (u * 2 - 1) * (half(x, high) - 0.1); return [x + curve * (z / 14) ** 2 + 0.25 * rough(z * 0.4, v * 3), keel(x) + low + (high - low) * v, z]; }, () => WHITE);
    for (let z = -11.4; z <= 11.5; z += 1.9) {
      const y = keel(x) + low + (high - low) * 0.56;
      f.grid(1, 1, (u, v) => [x + curve * (z / 14) ** 2 - 0.2, y + (v - 0.5) * 1.15, z + (u - 0.5) * 0.85], () => SHUT, { kind: 0, open: () => 0.1 });
    }
  };
  front(53.6, WELL, 25, 1.4);
  front(61.6, 25, BOAT + 1, 1.2);

  // --- on the forecastle
  const on = (x: number): number => keel(x) + FORE + sheer(x) - 0.95;
  const drum = (x: number, y: number, z: number, r: number, tall: number, c = RUSTY, kind = RUSTICLE): void =>
    h.loft('y', round(18), [slice(y, z, x, r * 1.25, r * 1.25), slice(y + tall * 0.2, z, x, r, r), slice(y + tall * 0.75, z, x, r * 0.82, r * 0.82), slice(y + tall * 0.82, z, x, r * 1.15, r * 1.15), slice(y + tall, z, x, r * 1.05, r * 1.05)], c, kind);
  // two anchor chains, each link as long as an arm
  for (const s of [-1, 1]) {
    for (let i = 0; i < 44; i++) {
      const x = 8.5 + i * 0.36;
      const z = s * (1.35 + 0.25 * Math.sin(i * 0.21));
      const y = on(x) + 0.16 + (i > 38 ? (i - 38) * 0.12 : 0);
      if (i % 2) { for (const e of [-1, 1]) block(h, [x, y, z + e * 0.13], [0.27, 0.07, 0.05], RUSTY, RUSTICLE); } else { for (const e of [-1, 1]) block(h, [x, y + e * 0.13, z], [0.27, 0.05, 0.07], RUSTY, RUSTICLE); }
    }
    drum(24.8, on(24.8), s * 1.6, 0.85, 1.5);
    drum(12, on(12), s * 4.4, 0.55, 1.15, BRONZE, METAL);
    drum(25, on(25), s * 6.3, 0.6, 1.2, BRONZE, METAL);
    for (const x of [6, 17, 35]) for (const e of [0, 1.1]) drum(x + e, on(x), s * (half(x, 22) - 1.1), 0.24, 0.9);
    // the wall that kept waves off the hatch
    f.grid(10, 2, (u, v) => [20.5 + 3.2 * u, on(21) + v * 1.25, s * 8.2 * u], () => WHITE);
    for (const [x, z, r] of [[36.4, 4.6, 0.5], [37, 8.2, 0.42], [14.5, 3, 0.36]]) { drum(x, on(x), s * z, r, 1.9); h.loft('x', round(16), [slice(x - 0.7, s * z, on(x) + 1.95, r * 1.5, r * 1.5), slice(x + 0.3, s * z, on(x) + 1.9, r, r)], RUSTY, RUSTICLE); }
    // an anchor in its place at each side, just over the mud
    const a = shell(7.4, 17.9 / side(7.4), s);
    const [ax, ay, az] = [a[0], Math.max(a[1], mudAt(a[0], a[2]) + 1.5), a[2] + s * 0.35];
    beam(h, [ax, ay - 1.7, az], [ax, ay + 1.5, az - s * 0.05], 0.2, RUSTY, RUSTICLE);
    beam(h, [ax - 1.25, ay - 1.55, az + s * 0.1], [ax + 1.25, ay - 1.55, az + s * 0.1], 0.3, RUSTY, RUSTICLE);
    for (const e of [-1, 1]) beam(h, [ax + e * 1.15, ay - 1.6, az + s * 0.15], [ax + e * 1.35, ay - 0.35, az + s * 0.3], 0.19, RUSTY, RUSTICLE);
    for (let i = 0; i < 16; i++) hang.push({ x: ax - 1.3 + rnd() * 2.6, y: ay - 1.5, z: az + s * 0.3, l: 0.3 + rnd(), w: 0.1 });
  }
  // the crane for the spare anchor, at the very tip
  drum(4.6, on(4.6), 0, 0.42, 2.1);
  beam(h, [4.6, on(4.6) + 1.9, 0], [0.4, on(4.6) + 3.5, 0.1], 0.17, RUSTY, RUSTICLE);
  beam(h, [4.9, on(4.6) + 0.5, 0], [1.2, on(4.6) + 3, 0.1], 0.09, RUSTY, RUSTICLE);
  for (let i = 0; i < 22; i++) { const k = rnd(); hang.push({ x: 4.6 - 4.2 * k, y: on(4.6) + 1.8 + 1.6 * k, z: 0.1 * k, l: 0.3 + 1.2 * rnd(), w: 0.1 }); }
  // the railing; a piece of it on the port side fell off a few years ago
  for (const s of [1, -1]) {
    const at = (x: number): P => { const p = shell(x, 1, s); return [p[0], p[1], p[2] - s * 0.12]; };
    for (let x = 0.2; x < 38.6; x += 1.5) {
      if (s > 0 && x > 2.5 && x < 7.4) continue;
      const [a, b] = [at(x), at(x + 1.5)];
      const lean = 0.25 * rough(x * 0.3, s);
      beam(h, a, [a[0], a[1] + 1.1, a[2] + lean], 0.055, RUSTY, RUSTICLE);
      if (!(s > 0 && x > 1 && x < 2.6)) for (const y of [0.4, 0.75, 1.1]) beam(h, [a[0], a[1] + y, a[2] + lean * y], [b[0], b[1] + y + 0.02 * s, b[2] + 0.25 * rough((x + 1.5) * 0.3, s) * y], 0.04, RUSTY, RUSTICLE);
      for (let i = 0; i < 5; i++) { const k = rnd(); hang.push({ x: a[0] + 1.5 * k, y: a[1] + [0.4, 0.75, 1.1][i % 3], z: a[2] + (b[2] - a[2]) * k, l: 0.12 + 0.5 * rnd() ** 2, w: 0.055 }); }
    }
  }
  // the foremast came down on the bridge
  f.arm([[44.5, keel(44) + WELL + 1, 0.4], [52, keel(52) + 24.4, 0.9], [60, keel(60) + 28.4, 1.6], [67.5, keel(66) + 30.2, 2.4]], 0.48, 0.32, RUSTY, RUSTY, 14);
  for (let i = 0; i < 46; i++) { const k = rnd(); const x = 45 + 21 * k; hang.push({ x, y: keel(x) + WELL + 0.6 + 10.5 * k, z: 0.5 + 1.8 * k, l: 0.3 + 1.1 * rnd(), w: 0.1 }); }
  // cranes in the well deck
  for (const s of [-1, 1]) {
    drum(47.5, keel(47) + WELL, s * 7.2, 0.62, 3.4);
    beam(h, [47.5, keel(47) + WELL + 3.2, s * 7.2], [41.6, keel(42) + WELL + 3 + s * 0.9, s * 8.2], 0.2, RUSTY, RUSTICLE);
    for (let i = 0; i < 14; i++) hang.push({ x: 47 - 5 * rnd(), y: keel(45) + WELL + 3.2, z: s * 7.6, l: 0.3 + 0.9 * rnd(), w: 0.09 });
  }

  // --- on the boat deck
  const up = (x: number): number => keel(x) + BOAT - sag(x) + 0.1;
  const house = (a: number, b: number, c: number, d: number, tall: number, fallen: number): void => {
    for (const z of [c, d]) {
      f.grid(Math.round((b - a) / 1.2), 3, (u, v) => { const x = a + (b - a) * u; return [x, up(x) + tall * v, z + 0.35 * rough(x * 0.35, v * 2 + z)]; }, () => WHITE, { gone: (u, v) => fallen > 0.4 && v > 0.5 && rough(u * 11, z) > 0.28 });
      for (let x = a + 1.2; x < b - 0.6; x += 1.9) f.grid(1, 1, (u, v) => [x + (u - 0.5) * 0.8, up(x) + tall * 0.58 + (v - 0.5) * 0.85, z + Math.sign(z - (c + d) / 2) * 0.16 + 0.35 * rough(x * 0.35, 1.2 + z)], () => SHUT, { kind: 0, open: () => 0.1 });
    }
    for (const x of [a, b]) f.grid(8, 3, (u, v) => [x, up(x) + tall * v, c + (d - c) * u], () => WHITE);
    f.grid(Math.round(b - a), 12, (u, v) => { const x = a + (b - a) * u; const z = c - 0.3 + (d - c + 0.6) * v; return [x, up(x) + tall - fallen * 2.2 * clamp(rough(x * 0.16, z * 0.2) + 0.25), z]; }, () => WHITE, { gone: (u, v) => rough(u * (b - a) * 0.28 + 4, v * (d - c) * 0.3) > 0.62 - fallen * 0.35 });
  };
  house(66, 75.3, -7.5, 7.5, 2.7, 0.9);
  house(83.3, 96.6, -6.6, 6.6, 2.7, 0.5);
  house(104, 117, -7, 7, 2.9, 0.8);
  // what is left of the bridge: the bronze post that held the ship's wheel
  drum(64.6, up(64.6), 0, 0.17, 1.35, BRONZE, METAL);
  h.loft('x', THIN, [slice(64.45, 0, up(64.6) + 1.35, 0.3, 0.3), slice(64.75, 0, up(64.6) + 1.35, 0.3, 0.3)], BRONZE, METAL);
  // arms that lowered the lifeboats; most were torn off
  for (const [x, s, l] of [[66, -1, 1], [72.5, 1, 1], [91, -1, 0.5], [108, 1, 0.8]] as const) {
    const z = s * (half(x, BOAT) - 0.5);
    beam(h, [x - 1.1, up(x), z], [x + 1.1, up(x), z], 0.22, RUSTY, RUSTICLE);
    for (const e of [-1, 1]) beam(h, [x + e * 0.5, up(x), z], [x + e * 0.15, up(x) + 3.1 * l, z + s * 1.7 * l], 0.14, RUSTY, RUSTICLE);
    for (let i = 0; i < 8; i++) hang.push({ x: x + rnd() - 0.5, y: up(x) + 1.5 * l, z: z + s * 0.8 * l, l: 0.3 + 0.9 * rnd(), w: 0.09 });
  }
  for (const s of [1, -1]) for (let x = 63; x < 118; x += 1.6) {
    if (rough(x * 0.13, s * 4) > 0.06) continue;
    const z = s * (half(x, BOAT) - 0.25);
    beam(h, [x, up(x), z], [x, up(x) + 1.05, z + s * 0.2], 0.045, RUSTY, RUSTICLE);
    for (const y of [0.55, 1.05]) beam(h, [x, up(x) + y, z + s * 0.1], [x + 1.6, up(x) + y, z + s * 0.1], 0.035, RUSTY, RUSTICLE);
  }
  for (let i = 0; i < 26; i++) {
    const x = 84 + 50 * rnd();
    const z = (rnd() - 0.5) * 22;
    const a = rnd() * 6.28;
    const l = 1 + 3 * rnd();
    beam(h, [x, up(x) + 0.1 + rnd(), z], [x + Math.cos(a) * l, up(x) + 0.2 + rnd() * 1.4, z + Math.sin(a) * l], 0.06 + 0.1 * rnd(), RUSTY, RUSTICLE);
  }

  // --- the break: boilers in the dark between torn decks
  for (const z of [-7.2, -1.2, 5]) boiler(h, f, [137.5 + 1.4 * Math.sin(z), keel(137) + 3.6, z], 2.35, 6.1, hang, rnd);
  for (let i = 0; i < 44; i++) {
    const z = (rnd() - 0.5) * 26;
    const y = keel(140) + 2 + 15 * rnd();
    beam(h, [136 + 3 * rnd(), y, z], [141 + 5 * rnd(), y - 2.8 * rnd(), z + 3 * (rnd() - 0.5)], 0.08 + 0.12 * rnd(), RUSTY, RUSTICLE);
    hang.push({ x: 139 + 4 * rnd(), y, z, l: 0.5 + 2 * rnd(), w: 0.13 });
  }
  return mergeGeometries([f.build(0.7), h.build([])]);
}

/** A boiler on its side along x, with the doors of its fires in the ends. */
function boiler(h: Hull, f: Flesh, [x, y, z]: P, r: number, long: number, hang: Hang[], rnd: () => number): void {
  f.grid(6, 30, (u, v) => [x + (u - 0.5) * long, y + Math.cos(v * 6.2832) * r, z + Math.sin(v * 6.2832) * r], () => WHITE);
  for (const s of [-1, 1]) {
    const e = x + (s * long) / 2;
    f.grid(3, 30, (u, v) => [e + s * 0.12 * (1 - u), y + Math.cos(v * 6.2832) * r * u, z + Math.sin(v * 6.2832) * r * u], () => DULL);
    for (let i = 0; i < 3; i++) {
      const [dy, dz] = [[-0.95, -0.25, -0.25][i] * (r / 2.35), [0, -1.35, 1.35][i] * (r / 2.35)];
      h.loft('x', round(18), [slice(e - s * 0.1, z + dz, y + dy, 0.56, 0.56), slice(e + s * 0.28, z + dz, y + dy, 0.56, 0.56)], RUSTY, RUSTICLE);
      f.grid(1, 16, (u, v) => [e + s * 0.3, y + dy + Math.cos(v * 6.2832) * 0.42 * u, z + dz + Math.sin(v * 6.2832) * 0.42 * u], () => SHUT, { kind: 0, open: () => 0.05 });
    }
    for (let i = 0; i < 16; i++) { const a = (i / 16) * 6.2832; block(h, [e + s * 0.1, y + Math.cos(a) * r * 0.94, z + Math.sin(a) * r * 0.94], [0.1, 0.09, 0.09], RUSTY, RUSTICLE); }
  }
  for (const k of [-0.3, 0, 0.3]) h.loft('x', round(30), [slice(x + k * long - 0.16, z, y, r * 1.015, r * 1.015), slice(x + k * long + 0.16, z, y, r * 1.015, r * 1.015)], RUSTY, RUSTICLE, { open: true });
  for (let i = 0; i < 30; i++) { const s = rnd() < 0.5 ? -1 : 1; hang.push({ x: x + (rnd() - 0.5) * long, y: y + 0.4 * rnd(), z: z + s * r, l: 0.4 + 1.3 * rnd(), w: 0.11 }); }
}

// --- the stern -----------------------------------------------------------------------------------------
/** A heap: the decks lie on each other and the sides have burst outward. */
const sternTop = (s: number): number => 6.5 + 4.5 * step(20, 45, s) - 2 * step(50, 70, s) + 4.5 * step(74, 96, s);
const sternHalf = (s: number): number => 14.1 * (1 - clamp((s - 58) / 50) ** 2.2 * 0.86);

function stern(hang: Hang[], rnd: () => number): BufferGeometry {
  const f = new Flesh(RUST);
  const h = new Hull();
  for (const s of [1, -1])
    f.grid(120, 22, (u, v) => {
      const a = u * STERN_LONG;
      const t = -3 + (sternTop(a) + 3) * v;
      const out = 5.5 * v ** 1.4 * (0.35 + rough(a * 0.07, s * 6)) * (1 - step(80, 100, a));
      return [STERN + a + 1.6 * rough(t * 0.3, a * 0.2), t + 2.4 * v * rough(a * 0.16, s * 3), s * (sternHalf(a) * (0.72 + 0.28 * v) + out + 1.8 * rough(a * 0.2, t * 0.22 + s * 7))];
    }, () => WHITE, { gone: (u, v) => v > 0.2 && rough(u * 21, v * 4 + s * 3) > 0.34 + 0.3 * step(0.7, 0.95, u) });
  // four decks that came down on each other
  for (let k = 0; k < 5; k++)
    f.grid(86, 20, (u, v) => {
      const a = 14 + (STERN_LONG - 17) * u;
      const z = (v * 2 - 1) * (sternHalf(a) + 1.2 * rough(a * 0.1, k));
      return [STERN + a, sternTop(a) - 0.4 - k * 1.5 + 3.2 * rough(a * 0.1 + k * 3, z * 0.12) + 1.1 * rough(a * 0.4, z * 0.4 + k), z];
    }, () => WHITE, { kind: k ? RUST : PLANKS, gone: (u, v) => rough(u * 17 + k * 5, v * 5) > 0.3 + 0.08 * k });
  // the deck at the very end is peeled back over itself
  f.grid(26, 16, (u, v) => {
    const a = u * 3.3;
    const z = (v * 2 - 1) * 10 * (1 - 0.25 * u);
    return [STERN + 92 - Math.sin(a) * 7.5 - u * 3, sternTop(92) + 3.4 - Math.cos(a) * 3.6 + 1.2 * rough(u * 4, v * 4), z];
  }, () => WHITE, { kind: PLANKS, gone: (u, v) => rough(u * 6, v * 5 + 3) > 0.42 });
  // the two engines, as high as a house of three floors
  for (const z of [-4.6, 4.6]) {
    for (let i = 0; i < 4; i++) {
      const x = STERN + 3 + i * 3.5;
      const r = [1.5, 1.05, 1.3, 1.5][i];
      const y = 6.6 + 0.3 * Math.sin(i * 2 + z);
      h.loft('y', round(24), [slice(y, z, x, r, r), slice(y + 0.3, z, x, r * 1.1, r * 1.1), slice(y + 0.35, z, x, r, r), slice(y + 2.7, z, x, r, r), slice(y + 2.75, z, x, r * 1.1, r * 1.1), slice(y + 3.05, z, x, r * 1.06, r * 1.06)], RUSTY, RUSTICLE);
      for (const s of [-1, 1]) {
        beam(h, [x, 0, z + s * 2.1], [x, y, z + s * 0.9], 0.34, RUSTY, RUSTICLE);
        beam(h, [x + 1, 0.4, z + s * 2], [x - 0.9, y - 0.3, z + s * 1], 0.14, RUSTY, RUSTICLE);
      }
      beam(h, [x, 1, z], [x + 0.25, y, z], 0.2, RUSTY, RUSTICLE);
      for (let j = 0; j < 20; j++) { const a = rnd() * 6.28; hang.push({ x: x + Math.cos(a) * r, y: y + 2.8 * Math.round(rnd()), z: z + Math.sin(a) * r, l: 0.5 + 1.8 * rnd(), w: 0.14 }); }
    }
    beam(h, [STERN + 1, 1.5, z], [STERN + 15, 1.5, z], 0.5, RUSTY, RUSTICLE);
  }
  // wreckage all over it
  for (let i = 0; i < 150; i++) {
    const a = 105 * rnd() ** 0.8;
    const z = (rnd() - 0.5) * 2 * (sternHalf(a) + 5);
    const t = Math.abs(z) > sternHalf(a) ? 0.5 + 2 * rnd() : sternTop(a) + 1.6 * rnd();
    const w = rnd() * 6.28;
    const l = 1.5 + 5 * rnd();
    beam(h, [STERN + a, t, z], [STERN + a + Math.cos(w) * l, t + (rnd() - 0.35) * 2.6, z + Math.sin(w) * l], 0.07 + 0.15 * rnd(), RUSTY, RUSTICLE);
    hang.push({ x: STERN + a, y: t, z, l: 0.5 + 2 * rnd(), w: 0.13 });
  }
  // the rudder, and the two outer screws, bent upward when it hit
  f.grid(6, 8, (u, v) => [STERN + 103 + 4.4 * u, -2 + 9.5 * v, 1.2 * u + 0.15], () => WHITE);
  f.grid(6, 8, (u, v) => [STERN + 103 + 4.4 * u, -2 + 9.5 * v, 1.2 * u - 0.15], () => WHITE);
  for (const s of [-1, 1]) {
    const [x, y, z] = [STERN + 95, 3.9, s * 8.2];
    f.arm([[x - 15, 1.5, s * 5], [x - 7, 2.3, s * 7], [x, y, z]], 0.95, 0.6, RUSTY, RUSTY, 14);
    h.loft('x', round(20), [slice(x - 0.7, z, y, 0.85, 0.85), slice(x + 0.5, z, y, 0.75, 0.75), slice(x + 1.3, z, y, 0.1, 0.1)], BRONZE, METAL);
    for (let b = 0; b < 3; b++) {
      const a0 = (b / 3) * 6.2832 + 0.5;
      f.grid(10, 8, (u, v) => {
        const r = 0.6 + 3 * u;
        const w = 1.25 * Math.sin(Math.PI * clamp(u * 0.86 + 0.14)) ** 0.6 * (v - 0.5) * 2;
        const a = a0 + w / Math.max(1, r);
        return [x + w * (0.75 - 0.4 * u), y + Math.cos(a) * r, z + Math.sin(a) * r];
      }, () => BRONZE, { kind: METAL });
    }
  }
  // five boilers that fell out as it broke
  for (const [x, z, t] of [[-44, 62, 0], [-31, 74, 0.5], [-52, 80, 0.2], [-24, 57, 0.8], [-38, 92, 0.3]]) boiler(h, f, [STERN + x, 1.7 + mudAt(STERN + x, z), z + t], 2.35, 3.6, hang, rnd);
  return mergeGeometries([f.build(0.7), h.build([])]);
}

export function flock(one: BufferGeometry, at: Float32Array, turn: Float32Array): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  for (const k of ['position', 'normal', 'aColor', 'aOpen']) g.setAttribute(k, one.getAttribute(k));
  if (one.index) g.setIndex(one.index);
  g.setAttribute('aAt', new InstancedBufferAttribute(at, 4));
  g.setAttribute('aTurn', new InstancedBufferAttribute(turn, 4));
  g.instanceCount = at.length / 4;
  return g;
}

export interface Wreck {
  bow: BufferGeometry;
  stern: BufferGeometry;
  /** what hangs from it: rust like icicles */
  rust: InstancedBufferGeometry;
  /** pieces between the two parts */
  bits: InstancedBufferGeometry;
  plates: InstancedBufferGeometry;
}

export function titanicWreck(): Wreck {
  const rnd = mulberry32(1912);
  const hang: Hang[] = [];
  const parts = { bow: bow(hang, rnd), stern: stern(hang, rnd) };
  const drop = new Flesh(RUSTICLE);
  drop.grid(5, 6, (u, v) => [Math.cos(v * 6.2832) * (1 - u) ** 0.7 * (1 + 0.3 * Math.sin(u * 9)), -u, Math.sin(v * 6.2832) * (1 - u) ** 0.7 * (1 + 0.3 * Math.sin(u * 9))], (u) => [0.34 + 0.14 * u, 0.155 + 0.07 * u, 0.06 + 0.02 * u]);
  const rust = flock(drop.build(3), new Float32Array(hang.flatMap((k) => [k.x, k.y, k.z, rnd()])), new Float32Array(hang.flatMap((k) => [k.w * (0.6 + 0.7 * rnd()), k.l, k.w * (0.6 + 0.7 * rnd()), rnd() * 6.28])));

  const lump = new Flesh(RUST);
  lump.grid(5, 8, (u, v) => { const r = Math.sin(u * Math.PI) * (0.75 + 0.5 * dot(Math.round(v * 8) % 8, Math.round(u * 5))); return [Math.cos(v * 6.2832) * r, Math.cos(u * Math.PI) * (0.8 + 0.3 * dot(3, Math.round(u * 5))), Math.sin(v * 6.2832) * r]; }, () => DULL);
  const [a, t]: number[][] = [[], []];
  for (let i = 0; i < 900; i++) {
    // thickest near the stern, where the ship broke
    const x = i < 260 ? 100 + 90 * rnd() : i < 420 ? 190 + 400 * rnd() : STERN - 90 + 210 * rnd();
    const z = (rnd() + rnd() + rnd() - 1.5) * (i < 260 ? 46 : 70) + (i > 420 ? 18 : 0);
    if (x < BOW + 3 && Math.abs(z) < 16) continue;
    const big = 0.06 + 1.1 * rnd() ** 5;
    a.push(x, mudAt(x, z) + big * 0.1, z, rnd());
    t.push(big * (0.6 + 2 * rnd() ** 3), big * (0.15 + 0.6 * rnd()), big * (0.6 + rnd()), rnd() * 6.28);
  }
  const bits = flock(lump.build(0.5), new Float32Array(a), new Float32Array(t));

  const dish = new Flesh(PALE);
  dish.grid(5, 18, (u, v) => [Math.cos(v * 6.2832) * u * 0.13, 0.018 * u ** 3, Math.sin(v * 6.2832) * u * 0.13], (u) => (u > 0.75 && u < 0.9 ? [0.3, 0.36, 0.5] : [0.8, 0.8, 0.76]));
  const [pa, pt]: number[][] = [[], []];
  for (let row = 0; row < 9; row++) {
    const [x, z] = [STERN - 20 - 60 * rnd(), 26 + 40 * rnd()];
    const w = rnd() * 6.28;
    for (let i = 0; i < 12; i++) {
      const [px, pz] = [x + Math.cos(w) * i * 0.12 + 0.05 * rnd(), z + Math.sin(w) * i * 0.12 + 0.05 * rnd()];
      pa.push(px, mudAt(px, pz) + 0.02 + 0.03 * rnd(), pz, rnd());
      pt.push(1, 1 + 4 * rnd(), 1, rnd() * 6);
    }
  }
  const plates = flock(dish.build(), new Float32Array(pa), new Float32Array(pt));
  return { ...parts, rust, bits, plates };
}

/** The mud round one of the two parts. */
export function mud(from: number, to: number, wide: number, size: number): BufferGeometry {
  const f = new Flesh(SILT);
  f.grid(Math.round((to - from) / size), Math.round((2 * wide) / size), (u, v) => { const [x, z] = [from + (to - from) * u, (v * 2 - 1) * wide]; return [x, mudAt(x, z), z]; }, () => [0.5, 0.455, 0.35]);
  return f.build(3);
}
