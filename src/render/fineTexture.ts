import { DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, RGBAFormat } from 'three';
import { mulberry32 } from '../gen/rng';

/** Detail finer than the maps of the real worlds, worked out once and kept as pictures that repeat: reading them costs the graphics
 *  card far less than working the same out for every pixel. Red: height, green and blue: which way it rises, alpha: a second height. */
const SIZE = 256;

/** Smooth hills of several sizes that fit together at the edges, about -1..1. */
function hills(r: () => number, from: number, steps: number): Float32Array {
  const out = new Float32Array(SIZE * SIZE);
  let power = 1;
  for (let s = 0, n = from; s < steps; s++, n *= 2, power *= 0.56) {
    const knots = Float32Array.from({ length: n * n }, () => r() * 2 - 1);
    const at = Array.from({ length: SIZE }, (_, i) => {
      const t = (i / SIZE) * n, a = Math.floor(t), f = t - a;
      return { a, b: (a + 1) % n, f: f * f * f * (f * (f * 6 - 15) + 10) };
    });
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const [u, v] = [at[x], at[y]];
      const low = knots[v.a * n + u.a] * (1 - u.f) + knots[v.a * n + u.b] * u.f;
      const high = knots[v.b * n + u.a] * (1 - u.f) + knots[v.b * n + u.b] * u.f;
      out[y * SIZE + x] += power * (low * (1 - v.f) + high * v.f);
    }
  }
  return out;
}

/** Craters as they really come: a few large ones, very many small ones, most of them worn. */
function craters(r: () => number): Float32Array {
  const out = hills(r, 8, 5).map((v) => v * 0.1);
  for (let i = 0; i < 900; i++) {
    const wide = Math.min(26, 1.7 / Math.sqrt(1 - 0.996 * r()));
    const [cx, cy, deep] = [r() * SIZE, r() * SIZE, (0.25 + 0.75 * r() * r()) * wide * 0.055];
    const reach = Math.ceil(wide * 2);
    for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) {
      const px = Math.floor(cx) + x, py = Math.floor(cy) + y;
      const d = Math.hypot(px - cx, py - cy) / wide;
      if (d > 2) continue;
      const bowl = d < 1 ? -deep * (1 - d * d) + deep * 0.3 * d ** 6 : deep * 0.3 * (2 - d) ** 3;
      out[((py + SIZE) % SIZE) * SIZE + ((px + SIZE) % SIZE)] += bowl;
    }
  }
  return out;
}

const made = new Map<string, DataTexture>();
export function fineTexture(kind: 'hills' | 'craters'): DataTexture {
  let t = made.get(kind);
  if (t) return t;
  const r = mulberry32(kind === 'hills' ? 77 : 78);
  const h = kind === 'hills' ? hills(r, 4, 6) : craters(r);
  const other = hills(r, 4, 6);
  const byte = (v: number): number => Math.max(0, Math.min(255, Math.round(127.5 + 127.5 * v)));
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const i = y * SIZE + x;
    const dx = h[y * SIZE + ((x + 1) % SIZE)] - h[y * SIZE + ((x + SIZE - 1) % SIZE)];
    const dy = h[((y + 1) % SIZE) * SIZE + x] - h[((y + SIZE - 1) % SIZE) * SIZE + x];
    data.set([byte(h[i] * 0.7), byte(dx * 1.6), byte(dy * 1.6), byte(other[i] * 0.7)], i * 4);
  }
  t = new DataTexture(data, SIZE, SIZE, RGBAFormat);
  t.colorSpace = NoColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  made.set(kind, t);
  return t;
}

/**
 * Reads it on a ball, from three sides. `px`: how much of the ball one pixel covers. `.xyz`: which way it rises, `.w`:
 * how high; `other`: the second height. A side that would hardly show isn't read, and neither is what is too fine to see.
 */
export const FINE_GLSL = /* glsl */ `
uniform sampler2D uFine;
vec4 fineAt(vec3 o, float f, float px, out float other) {
  other = 0.0;
  float lod = log2(max(px * f * 190.0, 1.0));
  if (lod > 6.0) return vec4(0.0);
  vec3 w = abs(o);
  w = max(w * w * w - 0.04, 0.0);
  w /= w.x + w.y + w.z;
  vec4 a = vec4(0.0), b = vec4(0.0), c = vec4(0.0);
  if (w.x > 0.0) a = textureLod(uFine, o.zy * f + 0.11, lod) - 0.498;
  if (w.y > 0.0) b = textureLod(uFine, o.xz * f + 0.37, lod) - 0.498;
  if (w.z > 0.0) c = textureLod(uFine, o.xy * f + 0.71, lod) - 0.498;
  other = 2.0 * (a.a * w.x + b.a * w.y + c.a * w.z);
  return 2.0 * vec4(vec3(0.0, a.b, a.g) * w.x + vec3(b.g, 0.0, b.b) * w.y + vec3(c.g, c.b, 0.0) * w.z, a.r * w.x + b.r * w.y + c.r * w.z);
}
`;
