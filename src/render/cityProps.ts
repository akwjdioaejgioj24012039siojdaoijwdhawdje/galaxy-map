import { type BufferGeometry, Vector3 } from 'three';
import { crate, turned } from './cityDetails';
import { Bricks } from './cityMesh';

/** Cars, lamps and benches: made once each and drawn many times. The front of everything points along x. */

type RGB = readonly number[];
/** Takes the colour of the car (cityShaders.ts). */
const PAINT: RGB = [255, 255, 255];
const BLACK: RGB = [22, 22, 24];
const DARK: RGB = [46, 47, 50];
const CHROME: RGB = [170, 172, 176];

/** A skin with its outside outside, whichever way its rows run. */
function hull(b: Bricks, rows: Vector3[][], ends = true): void {
  const mid = new Vector3();
  for (const r of rows) for (const p of r) mid.addScaledVector(p, 1 / (rows.length * r.length));
  const [i, j] = [rows.length >> 1, rows[0].length >> 2];
  const [a, c, d] = [rows[i][j], rows[Math.min(rows.length - 1, i + 1)][j], rows[i][j + 1]];
  const out = c.clone().sub(a).cross(d.clone().sub(a)).dot(a.clone().sub(mid)) > 0;
  b.skin(out ? rows : [...rows].reverse());
  if (!ends) return;
  for (const [cap, toward] of [[rows[0], rows[1]], [rows[rows.length - 1], rows[rows.length - 2]]]) {
    const n = cap[1].clone().sub(cap[0]).cross(cap[cap.length - 1].clone().sub(cap[0]));
    const ps = n.dot(cap[0].clone().sub(toward[0])) > 0 ? cap : [...cap].reverse();
    b.fan(ps, ps.map((p) => [p.z, p.y]));
  }
}

/** Across a car, from one side over the top to the other. */
const arch = (x: number, half: number, low: number, top: number, round: number, fine: boolean): Vector3[] => {
  const h = Math.min(top - low, round);
  const side: [number, number][] = fine
    ? [[0.92, low], [1, low + (top - low) * 0.22], [1.015, low + (top - low) * 0.5], [0.995, top - h * 0.7], [0.96, top - h * 0.25], [0.88, top - h * 0.03], [0.5, top + 0.012]]
    : [[0.94, low], [1, top - h * 0.6], [0.88, top]];
  return [...side.map(([w, y]) => new Vector3(x, y, -w * half)), ...[...side].reverse().map(([w, y]) => new Vector3(x, y, w * half))];
};

function wheel(b: Bricks, x: number, z: number, r: number, fine: boolean): void {
  const out = Math.sign(z);
  const ring = (rad: number, at: number, n: number): Vector3[] => Array.from({ length: n + 1 }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return new Vector3(x + Math.cos(a) * rad, r + Math.sin(a) * rad, at);
  });
  const n = fine ? 16 : 8;
  const face = (rad: number, at: number): void => {
    const ps = ring(rad, at, n).slice(0, n);
    b.fan(out > 0 ? ps : ps.reverse(), ps.map((p) => [p.x, p.y]));
  };
  b.small(0, BLACK);
  if (fine) {
    face(r * 1.2, z + out * 0.012); // the arch around it
    b.small(0, [30, 30, 32]);
    hull(b, [ring(r, z - out * 0.18, n), ring(r, z + out * 0.02, n), ring(r * 0.93, z + out * 0.045, n), ring(r * 0.66, z + out * 0.045, n)], false);
  }
  b.small(fine ? 0 : 0, fine ? DARK : BLACK);
  face(fine ? r * 0.67 : r, z + out * (fine ? 0.03 : 0.02));
  if (!fine) return;
  b.small(1, CHROME);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const p = (d: number, w: number): Vector3 => new Vector3(x + c * d - s * w, r + s * d + c * w, z + out * 0.042);
    const ps = [p(0, -0.05), p(r * 0.64, -0.035), p(r * 0.64, 0.035), p(0, 0.05)];
    b.fan(out > 0 ? ps : ps.reverse(), ps.map((v) => [v.x, v.y]));
  }
}

export type Car = 'saloon' | 'hatch' | 'van' | 'suv';
export function car(kind: Car, fine: boolean): BufferGeometry {
  const b = new Bricks();
  const van = kind === 'van';
  const up = kind === 'suv' ? 1.17 : 1; // the same car, higher
  // along the car: x, half its width, underside, top of the body
  const body: [number, number, number, number][] = van
    ? [[-2.5, 0.86, 0.42, 1.7], [-2.44, 0.94, 0.3, 1.98], [-2, 0.97, 0.24, 2.05], [0, 0.98, 0.24, 2.05], [0.9, 0.97, 0.24, 2.02], [1.25, 0.95, 0.24, 1.86], [1.9, 0.94, 0.25, 1.16], [2.35, 0.9, 0.3, 0.98], [2.5, 0.78, 0.4, 0.74]]
    : [[-2.2, 0.72, 0.44, 0.7], [-2.13, 0.84, 0.32, 0.9], [-1.85, 0.89, 0.25, 0.98], [-1, 0.91, 0.22, 0.97], [0, 0.91, 0.2, 0.95], [1, 0.9, 0.22, 0.93], [1.6, 0.88, 0.25, 0.86], [2.05, 0.8, 0.32, 0.74], [2.2, 0.66, 0.42, 0.6]];
  b.small(1, PAINT);
  hull(b, (fine ? body : body.filter((_, i) => i % 2 === 0)).map(([x, w, lo, hi]) => arch(x, w * (up > 1 ? 1.04 : 1), lo + (up - 1) * 0.9, hi * up, van ? 0.35 : 0.2, fine)));
  if (van) {
    b.small(2, [30, 36, 42]);
    const z = 0.985;
    for (const s of [-1, 1]) {
      const q = [new Vector3(0.35, 1.12, s * z), new Vector3(1.5, 1.12, s * 0.965), new Vector3(1.12, 1.78, s * 0.955), new Vector3(0.35, 1.78, s * 0.965)];
      b.fan(s > 0 ? q : q.reverse(), q.map((p) => [p.x, p.y]));
    }
    const w = [new Vector3(1.86, 1.2, 0.8), new Vector3(1.86, 1.2, -0.8), new Vector3(1.3, 1.86, -0.72), new Vector3(1.3, 1.86, 0.72)].map((p) => p.add(new Vector3(0.05, 0.03, 0)));
    b.fan(w, w.map((p) => [p.z, p.y]));
  } else {
    // glass all round, a painted roof and posts
    const tail = kind === 'saloon' ? -1.62 : kind === 'suv' ? -2.1 : -2.02;
    const rear = kind === 'saloon' ? -0.95 : kind === 'suv' ? -1.8 : -1.55;
    const cabin: [number, number, number][] = [[tail, 0.8, 0.96], [rear - 0.12, 0.74, 1.3], [rear + 0.1, 0.71, 1.41], [-0.3, 0.7, 1.46], [0.25, 0.7, 1.43], [0.42, 0.71, 1.36], [1.15, 0.8, 0.92]];
    b.small(2, [26, 31, 36]);
    const over = (x: number, w: number, top: number, lift = 0): Vector3[] => {
      const p: [number, number][] = [[0.86, 0.9], [w + 0.02, top - 0.07], [w - 0.06, top], [0.3, top + 0.02]];
      return [...p.map(([a, y]) => new Vector3(x, y * up + lift, -a)), ...[...p].reverse().map(([a, y]) => new Vector3(x, y * up + lift, a))];
    };
    hull(b, (fine ? cabin : cabin.filter((_, i) => i % 2 === 0)).map(([x, w, top]) => over(x, w, top)), false);
    b.small(1, PAINT);
    hull(b, cabin.slice(2, 6).map(([x, w, top]) => over(x, w, top, 0.012).slice(1, 7)), false);
    if (fine) for (const s of [-1, 1]) for (const [x0, x1, top] of [[-0.28, -0.2, 1.4], [rear - 0.3, rear + 0.14, 1.33], [0.98, 0.42, 1.33]]) {
      const q = [new Vector3(x0, 0.93 * up, s * 0.875), new Vector3(x0 + 0.1, 0.93 * up, s * 0.875), new Vector3(x1 + 0.08, top * up, s * 0.745), new Vector3(x1, top * up, s * 0.745)];
      b.fan(s > 0 ? q : q.reverse(), q.map((p) => [p.x, p.y]));
    }
  }
  const [front, rear] = van ? [2.47, -2.49] : [2.15, -2.19];
  if (fine) {
    b.small(0, DARK);
    crate(b, front - 0.12, 0.3, 0, 0.32, 0.17, van ? 1.7 : 1.52, 0);
    crate(b, rear + 0.14, 0.34, 0, 0.32, 0.17, van ? 1.75 : 1.56, 0);
    crate(b, front - 0.16, 0.52, 0, 0.3, 0.09, 0.8, 0);
    // mirrors and number plates
    for (const s of [-1, 1]) crate(b, van ? 1.45 : 0.78, van ? 1.2 : 0.95, s * 1, 0.1, 0.14, 0.18, 0);
    b.small(0, [226, 224, 210]);
    crate(b, front + 0.02, 0.4, 0, 0.05, 0.1, 0.46, 0);
    crate(b, rear - 0.02, 0.58, 0, 0.05, 0.1, 0.46, 0);
  }
  for (const s of [-1, 1]) {
    b.small(3, [255, 246, 220], 128);
    crate(b, front - 0.17, van ? 0.78 : 0.58, s * 0.62, 0.22, 0.12, 0.26, 0);
    b.small(3, [220, 24, 16], 128);
    crate(b, rear + 0.05, van ? 0.9 : 0.68, s * 0.68, 0.12, 0.14, 0.24, 0);
    const [w, r] = van ? [0.98, 0.35] : up > 1 ? [0.955, 0.38] : [0.915, 0.32];
    wheel(b, van ? 1.62 : 1.36, s * w, r, fine);
    wheel(b, van ? -1.55 : -1.32, s * w, r, fine);
  }
  return b.geometry();
}

/** A bus of the city, 11 m long; `decks`: London's have two. */
export function bus(paint: RGB, decks: 1 | 2, fine: boolean): BufferGeometry {
  const b = new Bricks();
  const [half, top] = [1.25, decks === 2 ? 4.35 : 3.05];
  b.small(1, paint);
  const body: [number, number, number][] = [[-5.5, 1.14, 0.5], [-5.42, 1.24, 0.34], [-5.1, half, 0.3], [5.1, half, 0.3], [5.4, 1.22, 0.34], [5.5, 1.08, 0.5]];
  hull(b, body.map(([x, w, low]) => arch(x, w, low, top, 0.28, fine)));
  for (let d = 0; d < decks; d++) {
    const [lo, hi] = d ? [2.95, 3.85] : [1.22, decks === 2 ? 2.2 : 2.5];
    // panes between posts, all round
    b.small(2, [24, 29, 34]);
    for (const s of [-1, 1]) for (let i = 0; i < (fine ? 7 : 1); i++) {
      const [x0, x1] = fine ? [-5 + i * 1.42, -5 + i * 1.42 + 1.34] : [-5, 4.9];
      const q = [[x0, lo], [x1, lo], [x1, hi], [x0, hi]].map(([x, y]) => new Vector3(x, y, s * (half * 1.016 + 0.012)));
      b.fan(s > 0 ? q : q.reverse(), q.map((p) => [p.x, p.y]));
    }
    for (const e of [-1, 1]) {
      const q = [[1, d || e < 0 ? lo : 1], [-1, d || e < 0 ? lo : 1], [-1, hi], [1, hi]].map(([z, y]) => new Vector3(e * 5.53, y, z * e * 1.02));
      b.fan(q, q.map((p) => [p.z, p.y]));
    }
  }
  if (fine) {
    b.small(3, [255, 190, 60], 90); // where it goes
    crate(b, 5.5, decks === 2 ? 2.42 : 2.62, 0, 0.1, 0.26, 1.5, 0);
    b.small(0, DARK);
    for (const e of [-1, 1]) crate(b, e * 5.42, 0.34, 0, 0.24, 0.26, 2.2, 0);
    for (const s of [-1, 1]) crate(b, 5.62, 1.9, s * 1.32, 0.12, 0.5, 0.2, 0);
    b.small(0, [214, 216, 214]);
    if (decks === 1) crate(b, -0.6, top, 0, 3.4, 0.26, 1.7, 0);
    // doors on both sides, so that it does where people drive on the left
    b.small(0, [30, 32, 34]);
    for (const s of [-1, 1]) for (const x of [4.3, 0.3]) crate(b, x, 0.42, s * (half + 0.005), 1.15, 0.82, 0.05, 0);
  }
  for (const s of [-1, 1]) {
    b.small(3, [255, 246, 220], 128);
    crate(b, 5.48, 0.66, s * 0.92, 0.1, 0.16, 0.3, 0);
    b.small(3, [220, 24, 16], 128);
    crate(b, -5.48, 0.8, s * 1.0, 0.1, 0.3, 0.16, 0);
    for (const x of [3.3, -3]) wheel(b, x, s * 1.27, 0.48, fine);
  }
  return b.geometry();
}

/** A street lamp: an old lantern or a modern one that reaches over the road. */
export function lampPost(old: boolean, fine: boolean): BufferGeometry {
  const b = new Bricks();
  const n = fine ? 10 : 5;
  if (old) {
    b.small(1, [34, 44, 40]);
    turned(b, 0, 0, 0, fine ? [[0.24, 0], [0.24, 0.14], [0.15, 0.22], [0.13, 0.7], [0.16, 0.76], [0.07, 0.86], [0.055, 3.3], [0.1, 3.36], [0.05, 3.44], [0.16, 3.6]] : [[0.17, 0], [0.12, 0.7], [0.06, 0.9], [0.06, 3.6]], n);
    if (fine) crate(b, 0, 3.1, 0, 0.05, 0.05, 0.9, 0);
    b.small(3, [255, 214, 150], 128);
    turned(b, 0, 3.6, 0, [[0.15, 0], [0.23, 0.5]], 6);
    b.small(1, [34, 44, 40]);
    turned(b, 0, 4.1, 0, [[0.27, 0], [0.24, 0.06], [0.09, 0.22], [0.06, 0.3], [0.02, 0.42]], 6);
  } else {
    b.small(1, [116, 120, 124]);
    turned(b, 0, 0, 0, [[0.14, 0], [0.13, 0.9], [0.09, 0.95], [0.06, 7.6]], n);
    crate(b, 0.9, 7.5, 0, 1.9, 0.09, 0.09, 0);
    crate(b, 1.75, 7.44, 0, 0.75, 0.13, 0.28, 0);
    b.small(3, [255, 226, 176], 128);
    crate(b, 1.75, 7.41, 0, 0.62, 0.05, 0.22, 0);
  }
  return b.geometry();
}

export function trafficLight(): BufferGeometry {
  const b = new Bricks();
  b.small(1, [40, 42, 44]);
  turned(b, 0, 0, 0, [[0.1, 0], [0.09, 0.8], [0.055, 0.85], [0.055, 3.4]], 8);
  b.small(0, [26, 28, 28]);
  crate(b, 0.12, 2.35, 0, 0.2, 0.95, 0.32, 0);
  [[255, 40, 28], [70, 52, 12], [16, 60, 34]].forEach((c, i) => {
    b.small(i ? 0 : 3, c, i ? 0 : 255);
    crate(b, 0.235, 3.02 - i * 0.29, 0, 0.03, 0.2, 0.2, 0);
    b.small(0, [20, 22, 22]);
    crate(b, 0.3, 3.23 - i * 0.29, 0, 0.18, 0.02, 0.24, 0);
  });
  b.small(0, [26, 28, 28]);
  crate(b, 0, 2, 0.14, 0.22, 0.4, 0.16, 0);
  return b.geometry();
}

export function bench(): BufferGeometry {
  const b = new Bricks();
  b.small(0, [124, 84, 52]);
  for (let i = 0; i < 4; i++) crate(b, 0.05 + i * 0.12, 0.44, 0, 0.1, 0.04, 1.8, 0);
  for (let i = 0; i < 3; i++) crate(b, -0.08 - i * 0.03, 0.56 + i * 0.14, 0, 0.035, 0.1, 1.8, 0);
  b.small(1, [36, 40, 38]);
  for (const z of [-0.75, 0.75]) {
    crate(b, 0.38, 0, z, 0.05, 0.44, 0.06, 0);
    crate(b, -0.05, 0, z, 0.05, 0.96, 0.06, 0);
    crate(b, 0.17, 0.4, z, 0.5, 0.05, 0.06, 0);
    crate(b, 0.2, 0.64, z, 0.44, 0.04, 0.07, 0);
  }
  return b.geometry();
}
export function bin(): BufferGeometry {
  const b = new Bricks();
  b.small(1, [42, 58, 50]);
  turned(b, 0, 0, 0, [[0.2, 0], [0.24, 0.05], [0.27, 0.8], [0.29, 0.82], [0.29, 0.88], [0.2, 0.88], [0.18, 0.6], [0.02, 0.6]], 12);
  return b.geometry();
}
/** A post against cars on the pavement. */
export function bollard(): BufferGeometry {
  const b = new Bricks();
  b.small(1, [44, 46, 48]);
  turned(b, 0, 0, 0, [[0.11, 0], [0.11, 0.08], [0.07, 0.12], [0.065, 0.74], [0.09, 0.78], [0.09, 0.84], [0.06, 0.92], [0.02, 0.95]], 9);
  return b.geometry();
}
export function hydrant(): BufferGeometry {
  const b = new Bricks();
  b.small(1, [168, 38, 30]);
  turned(b, 0, 0, 0, [[0.18, 0], [0.18, 0.06], [0.12, 0.08], [0.12, 0.5], [0.16, 0.52], [0.16, 0.56], [0.12, 0.6], [0.05, 0.72], [0.02, 0.74]], 10);
  crate(b, 0, 0.32, 0, 0.12, 0.12, 0.42, 0);
  crate(b, 0.1, 0.3, 0, 0.2, 0.16, 0.16, 0);
  return b.geometry();
}
/** A tub of green, as cafés and squares have. */
export function planter(): BufferGeometry {
  const b = new Bricks();
  b.small(0, [128, 112, 96]);
  crate(b, 0, 0, 0, 1.3, 0.5, 0.55, 0);
  b.small(6, [74, 104, 48]);
  hull(b, [-0.62, -0.5, -0.2, 0.15, 0.48, 0.62].map((x, i) => arch(x, i % 5 ? 0.3 : 0.16, 0.44, i % 5 ? 0.92 + 0.12 * Math.sin(i * 2.4) : 0.6, 0.3, true)));
  return b.geometry();
}
