import { LOG_FC, logZ } from './depth';
import { DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, BufferAttribute, Mesh, Vector2, type ShaderMaterial } from 'three';
import type { CityStyle } from './cityStyle';
import { HEAD_F, HEAD_V, LIT, SHADOW_F } from './surfaceShaders';
import { BLOCK, bigness, density, flats, pick, plot, SUBURB, turn, type Land, type Quarter } from './townHouses';

/** Every town in sight, from beyond the last detailed house to the horizon: plain boxes that stand where the detailed houses will, drawn in two goes.
 *  Near you whole blocks, farther out only what towers over the rest. Towns in front of you come first. */

const PIECE = [4, 6] as const;
const SPAN = [PIECE[0] * BLOCK[0], PIECE[1] * BLOCK[1]] as const;
/** boxes of one piece */
const SLOT = PIECE[0] * PIECE[1] * 3;
/** numbers of one box: x, y, z, turn; width, height, depth, a number of its own; red, green, blue, (front + 1) * 28 or 0: a row of houses */
const N = 12;
/** pieces at once */
const SLOTS = 430;
/** towers a town may show, and all of them */
const TOWN_MOST = 5000;
const TOWERS = 16000;
/** how far off towns are put up, m */
export const SKYLINE_REACH = 90000;
/** higher up than this the painted roofs are enough, m */
export const SKYLINE_UP = 9000;

const V = /* glsl */ `
${HEAD_V}
attribute vec3 aFace;
attribute vec4 iPlace, iSize, iHue;
uniform vec2 uRing; // m: nearer than this stand the detailed houses; from there on there is nothing
${LOG_FC}
varying vec3 vP;
flat varying vec3 vN;
varying vec2 vWall;
flat varying vec4 vHue;
flat varying vec2 vOwn; // a number of its own, and whether this is the roof
flat varying float vSize; // depth
flat varying float vTop; // where the walls end and the crown begins, m
void main() {
  float d = distance(iPlace.xz, uEye.xz);
  float here = step(0.5, iSize.y) * smoothstep(uRing.x * 0.72, uRing.x * 0.86, d) * (1.0 - smoothstep(uRing.y * 0.9, uRing.y, d + uRing.y * 0.3 * fract(iSize.w * 37.0))); // they thin out, without an edge
  float c = cos(iPlace.w), s = sin(iPlace.w);
  vec2 q = position.xz * iSize.xz;
  float up = iSize.y * here;
  // high ones carry a smaller storey for the machines, and the highest step back once more
  float tier = floor(position.y * 0.5), lid = position.y - 2.0 * tier;
  float crown_ = step(0.05, iHue.a) * step(45.0, iSize.y) * here, slim = step(0.45, fract(iSize.w * 23.0));
  float thin = 0.78 - 0.24 * fract(iSize.w * 51.0), more = (slim > 0.5 ? 0.13 * iSize.y : 4.0 + 3.0 * fract(iSize.w * 71.0)) * crown_;
  if (tier > 0.5) q *= thin * step(0.5, crown_);
  vTop = slim > 0.5 ? iSize.y * 1.13 - 3.0 : iSize.y;
  float y = tier > 0.5 ? up + lid * more : mix(-9.0, up, lid);
  vec3 p = vec3(iPlace.x + c * q.x + s * q.y, iPlace.y + y, iPlace.z - s * q.x + c * q.y);
  vN = vec3(c * aFace.x + s * aFace.z, aFace.y, -s * aFace.x + c * aFace.z);
  vP = p;
  vWall = aFace.y > 0.5 ? q + 0.5 * iSize.xz : vec2(dot(q, vec2(abs(aFace.z), abs(aFace.x))) + 0.5 * dot(iSize.xz, vec2(abs(aFace.z), abs(aFace.x))), p.y - iPlace.y);
  vHue = iHue;
  vSize = iSize.z;
  vOwn = vec2(iSize.w, aFace.y);
  gl_Position = here > 0.0 ? projectionMatrix * viewMatrix * vec4(bent(p), 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
  gl_Position.z = ${logZ('gl_Position.w')} * gl_Position.w;
}
`;
const F = /* glsl */ `
${HEAD_F}
${SHADOW_F}
${LIT}
varying vec3 vP;
flat varying vec3 vN;
varying vec2 vWall;
flat varying vec4 vHue;
flat varying vec2 vOwn;
flat varying float vSize;
flat varying float vTop;
float own(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + vOwn.x * 37.0) * 43758.5453); }
void main() {
  aboveWater(vP);
  float dist = length(vP - uEye);
  vec3 v = (uEye - vP) / dist, n = vN;
  bool roof = vOwn.y > 0.5;
  gGrey = 0.5; gSun = 1.85; gFill = 1.4;
  gOpen = roof ? 1.0 : mix(0.5, 1.0, smoothstep(0.0, 30.0, vWall.y));
  float shade = cloudShade(vP), day = smoothstep(-0.12, 0.1, uSun.y), dark = 1.0 - smoothstep(-0.1, 0.03, uSun.y);
  vec3 col = vHue.rgb, glow = vec3(0.0);
  float glass = 0.0;
  // a row of houses is one box: each still has a roof, a wall and a yard of its own
  vec2 lot = vWall / (roof ? vec2(15.33, 12.0) : vec2(15.33, 1e6));
  float px = max(length(dFdx(vWall)), length(dFdy(vWall)));
  float row = step(vHue.a, 0.05) * step(vSize, 24.5) * (1.0 - smoothstep(6.0, 22.0, px));
  float n1 = own(floor(lot)), n2 = own(floor(lot) + 7.0);
  vec2 e0 = (0.5 - abs(fract(lot) - 0.5)) * vec2(15.33, 12.0);
  float gap = roof ? 1.0 - smoothstep(0.9, 1.0 + px, min(e0.x, e0.y)) : 1.0 - smoothstep(0.5, 0.6 + px, e0.x);
  if (roof) {
    vec3 cover = n1 < 0.34 ? vec3(0.52, 0.33, 0.25) : n1 < 0.62 ? vec3(0.44, 0.42, 0.4) : n1 < 0.85 ? vec3(0.6, 0.57, 0.52) : vec3(0.32, 0.33, 0.36);
    vec3 plain = mix(vec3(dot(col, vec3(0.33))), vec3(0.5, 0.47, 0.44), 0.6) * (0.75 + 0.4 * vOwn.x);
    cover = mix(cover, vec3(0.24, 0.3, 0.15), step(0.86, n2));
    col = mix(plain, cover * (1.0 - 0.6 * gap), row);
  } else {
    col *= 1.0 + row * (0.5 * (n1 - 0.5) - 0.55 * gap);
    // the same fronts as in cityShaders.ts, with less on them
    float front = floor(vHue.a * 255.0 / 28.0 + 0.5) - 1.0;
    bool high = front > -0.5;
    vec2 cell = high ? vec2(front == 6.0 ? 3.6 : front == 1.0 || front == 5.0 ? 1.6 : 2.9, front == 6.0 ? 3.1 : 3.9) : vec2(3.1, 3.2);
    vec2 w = vWall / cell, e = max(fwidth(w), 1e-4);
    float size = max(e.x, e.y);
    vec2 melt = smoothstep(0.35, 0.9, e), f = fract(w);
    vec2 wide = !high ? vec2(0.52, 0.56) : front == 0.0 ? vec2(0.46, 0.66) : front == 1.0 ? vec2(0.89, 0.8) : front == 2.0 ? vec2(1.0, 0.6) : front == 3.0 ? vec2(0.6, 0.5) : front == 4.0 ? vec2(0.78, 0.78) : front == 5.0 ? vec2(0.95, 0.92) : vec2(0.94, 0.64);
    vec2 in_ = mix(step(abs(f - 0.5), 0.5 * wide), wide, melt);
    float pane = in_.x * in_.y;
    bool sleek = front == 1.0 || front == 5.0;
    vec3 under = front == 0.0 ? vec3(0.2) + 0.12 * col : sleek ? col * 0.55 : col * 0.94;
    if (high) col = mix(under, col, 1.0 - in_.x);
    // every dozen floors one for the machines; the crown has none to look out of
    float plant = high && front != 6.0 ? max(step(mod(floor(w.y) + floor(vOwn.x * 11.0), 17.0), 0.5) * step(6.0, w.y) * (1.0 - melt.y), step(vTop, vWall.y)) : 0.0;
    pane *= 1.0 - plant;
    col = mix(mix(col, col * 0.62, plant), high ? mix(vec3(0.05, 0.062, 0.075), vHue.rgb * 0.18, 0.35) : vec3(0.1, 0.11, 0.12), pane);
    glass = pane * (!high ? 0.3 : sleek ? 0.92 : 0.7);
    // lit windows; farther off a few of them share a light, which fades into an even glow
    float k = max(log2(size * 1.6), 0.0), a = exp2(floor(k));
    float lit = mix(pow(own(floor(w / a) + a), 6.0), pow(own(floor(w / (2.0 * a)) + 2.0 * a), 6.0), fract(k));
    lit = mix(lit, 0.143, clamp(k * 0.22, 0.0, 0.85));
    glow = pane * dark * (0.12 + 2.3 * lit) * (0.35 + 0.9 * fract(vOwn.x * 91.0)) * mix(vec3(1.0, 0.7, 0.36), vec3(0.82, 0.88, 1.0), step(0.7, fract(vOwn.x * 57.0)) * step(0.05, vHue.a));
  }
  vec3 c = col * (light(n, shade) + uSunColor * vec3(0.2, 0.188, 0.17) * smoothstep(-0.03, 0.3, uSun.y) * (1.0 - 0.75 * shade) * gOpen);
  if (glass > 0.0) {
    vec3 r = reflect(-v, n);
    vec3 sky = mix(vec3(0.38) * (uSunColor * 0.5 + 0.2) * day, skyMirror(vec3(r.x, max(r.y, 0.02), r.z)), smoothstep(-0.12, 0.1, r.y));
    c = mix(c, sky, glass * mix(0.55, 1.0, pow(1.0 - max(dot(n, v), 0.0), 5.0)));
  }
  c += glow + col * vec3(1.0, 0.72, 0.42) * (1.0 - day) * 0.3 * exp(-max(vWall.y, 0.0) / 16.0) * (roof ? 0.25 : 1.0);
  gl_FragColor = vec4(shoulder(haze(c, vP, dist)), 1.0);
}
`;
export const SKYLINE_SHADERS = [V, F] as const;

/** A box one metre each way without a floor, standing on the ground, and a second one (2 higher) for its crown. */
function box(crowned: boolean): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  const [pos, face, idx]: number[][] = [[], [], []];
  for (const [nx, ny, nz, up] of (crowned ? [0, 2] : [0]).flatMap((k) => [[1, 0, 0, k], [-1, 0, 0, k], [0, 0, 1, k], [0, 0, -1, k], [0, 1, 0, k]])) {
    const at = pos.length / 3;
    for (const [a, b] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
      if (ny) pos.push(a / 2, up + 1, 0.5 - b);
      else pos.push(nx ? nx / 2 : (a * nz) / 2, up + b, nz ? nz / 2 : (-a * nx) / 2);
      face.push(nx, ny, nz);
    }
    idx.push(at, at + 1, at + 2, at, at + 2, at + 3);
  }
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('aFace', new BufferAttribute(new Int8Array(face), 3));
  g.setIndex(idx);
  return g;
}

class Boxes {
  readonly mesh: Mesh;
  private readonly place: InstancedBufferAttribute;
  private readonly size: InstancedBufferAttribute;
  private readonly hue: InstancedBufferAttribute;
  constructor(readonly most: number, mat: ShaderMaterial, crowned: boolean) {
    const g = box(crowned);
    this.place = new InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(DynamicDrawUsage);
    this.size = new InstancedBufferAttribute(new Float32Array(most * 4), 4).setUsage(DynamicDrawUsage);
    this.hue = new InstancedBufferAttribute(new Uint8Array(most * 4), 4, true).setUsage(DynamicDrawUsage);
    g.setAttribute('iPlace', this.place).setAttribute('iSize', this.size).setAttribute('iHue', this.hue);
    g.instanceCount = 0;
    this.mesh = new Mesh(g, mat);
    this.mesh.frustumCulled = this.mesh.matrixAutoUpdate = false;
  }
  get count(): number {
    return (this.mesh.geometry as InstancedBufferGeometry).instanceCount;
  }
  set count(n: number) {
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = n;
  }
  /** Puts boxes at `at`; what is left of `room` stays empty. */
  put(at: number, room: number, list: ArrayLike<number>): void {
    for (let i = 0; i < room; i++) {
      const on = (i + 1) * N <= list.length;
      for (let k = 0; k < 4; k++) {
        this.place.array[(at + i) * 4 + k] = on ? list[i * N + k] : 0;
        this.size.array[(at + i) * 4 + k] = on ? list[i * N + 4 + k] : 0;
        this.hue.array[(at + i) * 4 + k] = on ? list[i * N + 8 + k] : 0;
      }
    }
    for (const a of [this.place, this.size, this.hue]) {
      a.addUpdateRange(at * 4, room * 4);
      a.needsUpdate = true;
    }
  }
}

interface Job {
  far: number;
  run(until: number): boolean;
}
const keyOf = (q: Quarter): string => q.own.toFixed(5);

/** What towers over a town, highest first; works until time is up, and gives back whether it is done. */
export function* towers(q: Quarter, land: Pick<Land, 'height' | 'sea'>, style: Pick<CityStyle, 'tall' | 'houses' | 'modest'>, clear = 0): Generator<undefined, Float32Array> {
  const [c, s] = turn(q.own);
  const big = bigness(q, style.tall);
  const angle = Math.fround(q.own) * 6.283;
  const reach = q.radius * 0.72;
  const [u0, v0] = [c * q.x - s * q.z, s * q.x + c * q.z];
  const found: { h: number; at: number[] }[] = [];
  for (let bj = Math.floor((v0 - reach) / BLOCK[1]); bj <= (v0 + reach) / BLOCK[1]; bj++) {
    for (let bi = Math.floor((u0 - reach) / BLOCK[0]); bi <= (u0 + reach) / BLOCK[0]; bi++) {
      const [mu, mv] = [(bi + 0.5) * BLOCK[0], (bj + 0.5) * BLOCK[1]];
      const centre = 1 - Math.hypot(mu - u0, mv - v0) / q.radius;
      if (centre < 0.3) continue;
      for (const t of flats(bi, bj, big, centre, style)) {
        const [x, z] = [c * t.u + s * t.v, -s * t.u + c * t.v];
        if (Math.hypot(x, z) < clear || density(c * mu + s * mv, -s * mu + c * mv, q) < 0.45) break;
        found.push({ h: t.h, at: [x, 0, z, angle, t.w, t.h, t.d, t.seed, t.wall[0] * 0.86, t.wall[1] * 0.86, t.wall[2] * 0.86, (t.face + 1) * 28] });
      }
    }
    yield;
  }
  found.sort((a, b) => b.h - a.h);
  const out: number[] = [];
  for (let i = 0; i < found.length && out.length < TOWN_MOST * N; i++) {
    const { at } = found[i];
    at[1] = land.height(at[0], at[2]);
    if (at[1] > land.sea + 0.9) out.push(...at);
    if (i % 24 === 0) yield;
  }
  return new Float32Array(out);
}

export class Skyline {
  readonly group = new Group();
  private readonly near: Boxes;
  private readonly far: Boxes;
  private readonly slots = new Map<string, number>();
  private readonly free: number[] = [];
  private queue: Job[] = [];
  private readonly known = new Map<string, Float32Array | null>();
  private list: Quarter[] = [];
  private around: Quarter[] = [];
  private outskirts: { q: Quarter; land: Land } | null = null;
  private at = '';
  private dirty = false;
  clear = 0;

  /** `mats`: for the blocks near you and for the towers far off; they differ in `uRing`. */
  constructor(private readonly land: Land, private readonly style: CityStyle, private readonly mats: readonly [ShaderMaterial, ShaderMaterial]) {
    this.near = new Boxes(SLOTS * SLOT, mats[0], false);
    this.far = new Boxes(TOWERS, mats[1], true);
    for (let i = SLOTS - 1; i >= 0; i--) this.free.push(i);
    this.group.add(this.near.mesh, this.far.mesh);
  }

  /** Towns on the horizon, and the outskirts of a real place. */
  towns(list: Quarter[], outskirts: { q: Quarter; land: Land } | null): void {
    this.list = list;
    this.outskirts = outskirts;
    this.around = outskirts ? [outskirts.q, ...list] : list;
    this.at = '';
    const wanted = new Set(list.map(keyOf));
    for (const key of this.known.keys()) if (!wanted.has(key)) {
      this.known.delete(key);
      this.dirty = true;
    }
  }

  /** Towns whose towers stand. */
  get ready(): number {
    return [...this.known.values()].filter(Boolean).length;
  }
  get waiting(): number {
    return this.queue.length;
  }

  /** Once a frame. `houses`: how far the detailed houses reach now, m; `heading`: where you look, from north clockwise. */
  update(x: number, z: number, up: number, share: number, houses: number, heading: number): void {
    this.group.visible = up < SKYLINE_UP;
    if (!this.group.visible) return;
    const reach = Math.min(4700, 2300 + 2400 * share);
    (this.mats[0].uniforms.uRing.value as Vector2).set(houses, reach);
    (this.mats[1].uniforms.uRing.value as Vector2).set(houses, SKYLINE_REACH);
    const at = `${Math.round(x / 200)},${Math.round(z / 200)},${Math.round(heading * 2)},${reach}`;
    if (at !== this.at) {
      this.at = at;
      this.plan(x, z, reach, heading);
    }
    const until = performance.now() + 2;
    while (this.queue.length && performance.now() < until) if (this.queue[0].run(until)) this.queue.shift();
    if (this.dirty) this.gather(share);
  }

  private plan(x: number, z: number, reach: number, heading: number): void {
    const [lx, lz] = [Math.sin(heading), -Math.cos(heading)];
    // what you face counts as up to three times nearer than what lies behind you
    const rank = (dx: number, dz: number): number => {
      const d = Math.hypot(dx, dz);
      return d * (1 - (0.5 * (dx * lx + dz * lz)) / Math.max(d, 1));
    };
    const wanted = new Map<string, Job>();
    const half = Math.hypot(...SPAN) / 2;
    for (const q of this.around) {
      if (Math.hypot(q.x - x, q.z - z) > q.radius * 1.4 + reach) continue;
      const [c, s] = turn(q.own);
      const [u, v] = [c * x - s * z, s * x + c * z];
      for (let i = Math.floor((u - reach) / SPAN[0]); i <= (u + reach) / SPAN[0]; i++)
        for (let j = Math.floor((v - reach) / SPAN[1]); j <= (v + reach) / SPAN[1]; j++) {
          const [mu, mv] = [(i + 0.5) * SPAN[0], (j + 0.5) * SPAN[1]];
          if (Math.hypot(mu - u, mv - v) > reach + half) continue;
          const [mx, mz] = [c * mu + s * mv, -s * mu + c * mv];
          if (Math.hypot(mx - q.x, mz - q.z) > q.radius * 1.4) continue;
          const key = `${keyOf(q)},${i},${j}`;
          wanted.set(key, { far: rank(mx - x, mz - z), run: () => this.make(key, q, i, j) });
        }
    }
    for (const [key, slot] of this.slots) if (!wanted.has(key)) {
      if (slot >= 0) {
        this.near.put(slot * SLOT, SLOT, []);
        this.free.push(slot);
      }
      this.slots.delete(key);
    }
    this.queue = [...wanted].filter(([key]) => !this.slots.has(key)).map(([, job]) => job);
    for (const q of this.list) {
      const key = keyOf(q);
      if (this.known.get(key)) continue;
      const away = Math.hypot(q.x - x, q.z - z);
      if (away > SKYLINE_REACH + q.radius) continue;
      const work = this.works.get(key) ?? towers(q, this.land, this.style, this.clear);
      this.works.set(key, work);
      // the silhouette of a whole town matters more than one more block of houses
      this.queue.push({ far: Math.min(away * 0.02, rank(q.x - x, q.z - z) * 0.03), run: (until) => {
        for (;;) {
          const r = work.next();
          if (r.done) {
            this.works.delete(key);
            this.known.set(key, r.value);
            return (this.dirty = true);
          }
          if (performance.now() > until) return false;
        }
      } });
    }
    this.queue.sort((a, b) => a.far - b.far);
  }
  private readonly works = new Map<string, Generator<undefined, Float32Array>>();

  /** The towers of all towns behind each other; on slower machines only the highest of each. */
  private gather(share: number): void {
    this.dirty = false;
    let n = 0;
    for (const list of this.known.values()) {
      if (!list) continue;
      const some = Math.min(TOWERS - n, Math.ceil((list.length / N) * (0.35 + 0.65 * share)));
      if (some <= 0) break;
      this.far.put(n, some, list.subarray(0, some * N));
      n += some;
    }
    this.far.count = n;
  }

  private make(key: string, q: Quarter, pi: number, pj: number): boolean {
    if (!this.free.length) return true;
    const own = this.outskirts?.q === q ? this.outskirts : null;
    const list = blocks(q, pi, pj, own?.land ?? this.land, this.style, own ? 0 : this.clear);
    if (!list.length) {
      this.slots.set(key, -1);
      return true;
    }
    const slot = this.free.pop()!;
    this.slots.set(key, slot);
    this.near.put(slot * SLOT, SLOT, list);
    this.near.count = Math.max(this.near.count, (slot + 1) * SLOT);
    return true;
  }

  dispose(): void {
    this.near.mesh.geometry.dispose();
    this.far.mesh.geometry.dispose();
    this.group.clear();
  }
}

/** One piece of a town as plain boxes: rows of houses as one, tall buildings on their own. */
export function blocks(q: Quarter, pi: number, pj: number, land: Land, style: Pick<CityStyle, 'tall' | 'houses' | 'modest'>, clear: number): number[] {
  const out: number[] = [];
  const [c, s] = turn(q.own);
  const angle = Math.fround(q.own) * 6.283;
  const big = bigness(q, style.tall);
  const add = (u: number, v: number, w: number, h: number, d: number, seed: number, wall: readonly number[], face: number): void => {
    const [x, z] = [c * u + s * v, -s * u + c * v];
    if (land.seen && land.seen(x, z)[3] !== 1) return;
    const y = land.height(x, z);
    if (y > land.sea + 0.9) out.push(x, y, z, angle, w, h, d, seed, wall[0] * 0.86, wall[1] * 0.86, wall[2] * 0.86, (face + 1) * 28);
  };
  for (let bi = pi * PIECE[0]; bi < (pi + 1) * PIECE[0]; bi++)
    for (let bj = pj * PIECE[1]; bj < (pj + 1) * PIECE[1]; bj++) {
      const [u0, v0] = [bi * BLOCK[0], bj * BLOCK[1]];
      const [x, z] = [c * (u0 + 52) + s * (v0 + 34), -s * (u0 + 52) + c * (v0 + 34)];
      const thick = q.own === SUBURB && !q.town ? 0.9 : density(x, z, q);
      if (thick < 0.45 || plot(bi, bj, 2) >= 0.93 || Math.hypot(x, z) < clear) continue;
      const centre = Math.max(0, 1 - Math.hypot(x - q.x, z - q.z) / q.radius);
      const high = flats(bi, bj, big, centre, style);
      for (const t of high) add(t.u, t.v, t.w, t.h, t.d, t.seed, t.wall, t.face);
      if (high.length) continue;
      const floors = (n: number): number => 3.2 * (1.5 + Math.floor(thick * centre * Math.min(4.2, q.people ** 0.22) * (0.5 + 0.7 * n) + n));
      const [a, b, d] = [plot(bi, bj, 21), plot(bi, bj, 22), plot(bi, bj, 23)];
      const cut = 24 + 40 * a;
      add(u0 + 6 + cut / 2, v0 + 19.5, cut - 4, floors(b), 24, b, pick(style.houses, d), -1);
      add(u0 + 6 + cut + (92 - cut) / 2, v0 + 19.5, 92 - cut - 4, floors(d), 24, d, pick(style.houses, a), -1);
      add(u0 + 52, v0 + 47.5, 88, floors(a), 24, a, pick(style.houses, b), -1);
    }
  return out;
}
