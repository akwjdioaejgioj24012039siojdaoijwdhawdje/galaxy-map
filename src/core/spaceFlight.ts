import { Matrix4, Quaternion, Vector3 } from 'three';
import { elementsAt, placeOn, STATIONS, type Satellites } from '../data/satellites';
import type { CraftModel } from '../data/spacecraft';

/** Flying your own ship between the worlds: the sums behind it. */

const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Top speed near a world of radius `size`, `gap` above it, in lengths of the scene a second. You close in on it by the same share of the way
 *  each second, less and less near the ground, so that it grows all the time and nothing ever stops you. `way`: -1 straight down .. 1 straight up;
 *  `miss`: how far past its middle you are heading, in its radii. */
/** the fastest it goes by itself, far from everything; for long ways there is the jump */
export const CRUISE = 0.8;
/** The fastest it ever goes without a jump, however long you boost: you can still steer, and see every world coming. */
export const FASTEST = 1.25;
/** How many times faster a boost (0..1) makes it: much near a world, for the way out and the dive, less in the open. `gap` in radii. */
export const boosted = (boost: number, gap: number): number => 1 + boost * (0.5 + (1 - smooth(1.5, 4, gap)));
export function shipSpeed(gap: number, size: number, way = -1, miss = 0): number {
  const g = Math.max(0, gap / size);
  const share = way < 0 ? 0.42 / Math.max(0.6, -way) : 0.34;
  const free = way > 0 ? 1 + 0.6 * g : 1 + Math.min(40, Math.max(0, miss - 1.1) * smooth(0.1, 0.8, g));
  return Math.min(CRUISE, size * Math.max(0.0025 + 0.003 * smooth(-0.12, 0.25, way), share * g * free));
}

/** How much a world's own up and down count for the ship: all near the ground, not at all far away. `gap` in its radii. */
export const pullOf = (gap: number): number => 1 - smooth(0.06, 0.7, gap);
/** How much the view levels itself with the world below: not out in space, all of it just above the air. */
export const levelling = (gap: number): number => 1 - smooth(0.06, 0.6, gap);
/** How much of its way sideways the ship loses on the way out: the place you leave stays in sight below you. `low`: where space begins, in radii. */
export const straightUp = (gap: number, low: number): number => 0.96 * smooth(low * 0.9, low * 1.8, gap) * (1 - smooth(0.8, 1.6, gap));
/** How bright the stars look from a ship above the air; `day`: 0 by night, 1 over sunlit ground, which blinds the eye to them. The same just below and just above the edge of space. */
export const starsSeen = (day: number): number => 0.42 - 0.2 * day;
/** The steepest way down, as the sine of the angle: the horizon comes into the picture before the ground does. `low`: where the ground takes over, in radii. */
export const steepest = (gap: number, low: number): number => -1 + 0.28 * (1 - smooth(low * 1.5, low * 8, gap));
/** How much of its way down the ship may go on with while the ground below isn't ready: less and less, so that it glides along above it, nose down. */
export const waiting = (gap: number, low: number): number => smooth(low * 1.25, low * 5, gap);
/** How fast the view turns level with the world ahead (rad/s, to the left). It starts far off and stays slow, so that the world never spins in front of you. */
export const evening = (lean: number, gap: number): number => -clamp(lean * 1.1, -0.6, 0.6) * (1 - smooth(0.5, 2.6, gap));

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);

/** How far the ship leans to the side, seen against `up` (rad, to the left); nothing when it points straight up or down. */
export function leanOf(q: Quaternion, up: Vector3): number {
  const right = X.clone().applyQuaternion(q).dot(up);
  const top = Y.clone().applyQuaternion(q).dot(up);
  return Math.hypot(right, top) < 0.12 ? 0 : Math.atan2(right, top);
}

/** Point the ship along `dir`, upright against `up`. */
export function facing(dir: Vector3, up: Vector3): Quaternion {
  const safe = Math.abs(dir.dot(up)) > 0.999 * dir.length() * up.length() ? new Vector3(up.y, up.z, up.x) : up;
  return new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(new Vector3(), dir, safe));
}

/** Yaw and pitch of a direction over flat ground: x east, y up, z south. */
export const aimOf = (d: Vector3): { yaw: number; pitch: number } => ({ yaw: Math.atan2(-d.x, -d.z), pitch: Math.asin(clamp(d.y / d.length(), -1, 1)) });
/** And back. */
export const dirOf = (yaw: number, pitch: number): Vector3 => new Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));

/** Where someone who flies along `dir` comes down on a ball around 0: a place on it (unit), or null when they fly past or away. */
export function landfall(at: Vector3, dir: Vector3, size: number): Vector3 | null {
  const b = at.dot(dir);
  const c = at.lengthSq() - size * size;
  const d = b * b - c;
  if (b >= 0 || d < 0) return null;
  return at.clone().addScaledVector(dir, -b - Math.sqrt(d)).normalize();
}

/** How far a globe has to be turned about its own axis (rad), so that the place at `lon` degrees stands where `out` points. `frame`: how its axis lies. */
export function turnFor(frame: Quaternion, out: Vector3, lon: number): number {
  const v = out.clone().applyQuaternion(frame.clone().invert());
  return Math.atan2(-v.z, v.x) - (lon * Math.PI) / 180;
}

/** The way from the middle of a globe to a place on it. */
export function outOf(lat: number, lon: number, body: Quaternion): Vector3 {
  const [a, o] = [(lat * Math.PI) / 180, (lon * Math.PI) / 180];
  return new Vector3(Math.cos(a) * Math.cos(o), Math.sin(a), -Math.cos(a) * Math.sin(o)).applyQuaternion(body);
}

/** How a globe has to stand so that the place at `lat`, `lon` (degrees) points to `up`, with `north` to its north: the ground you leave then lies right below you. */
export function standing(up: Vector3, north: Vector3, lat: number, lon: number): Quaternion {
  const [a, o] = [(lat * Math.PI) / 180, (lon * Math.PI) / 180];
  const frame = (u: Vector3, n: Vector3): Quaternion => {
    const e = new Vector3().crossVectors(n, u).normalize();
    return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(e, u.clone().normalize(), new Vector3().crossVectors(e, u).normalize()));
  };
  const u = new Vector3(Math.cos(a) * Math.cos(o), Math.sin(a), -Math.cos(a) * Math.sin(o));
  const n = new Vector3(-Math.sin(a) * Math.cos(o), Math.cos(a), Math.sin(a) * Math.sin(o));
  return frame(up, north).multiply(frame(u, n).invert());
}

/** Where on its path (rad) a moon has to be, so that someone at home on it sees its star over the meridian `noon` (rad, east). `star`: toward the star, in the
 *  plane of the path, where the moon stands at (cos, 0, sin) and keeps its middle to its planet. */
export const moonAt = (star: Vector3, noon: number): number => Math.PI - Math.atan2(-star.z, star.x) + noon;

/** How long it takes (s) to fly `way` lengths straight to a world of radius `size`, at a share `go` of what the ship can do. */
export function flyingTime(way: number, size: number, go: number): number {
  let t = 0;
  let left = way - size;
  const end = size * 0.5;
  for (let i = 0; i < 60 && left > end; i++) {
    const v = Math.max(1e-6, go * shipSpeed(left, size));
    const dt = Math.max(0.2, (left - end) / v / 12);
    left -= v * dt;
    t += dt;
  }
  return t;
}

/** A way from `a` to `b` that starts off clear of the ball at `near` and goes round the other `balls`: a cubic curve, its two inner points. */
export function wayRound(a: Vector3, b: Vector3, near: { at: Vector3; size: number } | null, balls: readonly { at: Vector3; size: number }[]): [Vector3, Vector3] {
  const long = a.distanceTo(b);
  const way = b.clone().sub(a).normalize();
  const c1 = way.clone();
  if (near) {
    // not through the world you are at, but off over its edge
    const up = a.clone().sub(near.at);
    const edge = -Math.sqrt(Math.max(0, 1 - Math.min(1, (near.size * 1.08) / up.length()) ** 2)) + 0.12;
    up.normalize();
    const now = way.dot(up);
    if (now < edge) {
      const flat = way.clone().addScaledVector(up, -now);
      if (flat.lengthSq() < 1e-6) flat.set(up.y, up.z, up.x).cross(up);
      c1.copy(flat.normalize()).multiplyScalar(Math.sqrt(1 - Math.min(1, edge * edge))).addScaledVector(up, edge).normalize();
    }
  }
  c1.multiplyScalar(long * 0.33).add(a);
  const c2 = b.clone().addScaledVector(way, -long * 0.33);
  for (const o of balls) {
    const t = Math.max(0.02, Math.min(0.98, o.at.clone().sub(a).dot(way) / long));
    const off = a.clone().addScaledVector(way, long * t).sub(o.at);
    const d = off.length();
    const room = o.size * 2.6;
    if (d >= room) continue;
    if (d < 1e-6 * long) off.set(way.z, 0.3, -way.x);
    off.setLength((room - d) * Math.min(4, 1 / (3 * t * (1 - t))));
    c1.add(off);
    c2.add(off);
  }
  return [c1, c2];
}

/** How far below level the edge of a world lies, `high` radii above it (rad). */
export const dipOf = (high: number): number => Math.acos(1 / (1 + Math.max(0, high)));

/** 0 in the shadow of a world of radius `size` in the middle, 1 in the light. `sun`: unit, toward the star. */
export function inLight(at: Vector3, sun: Vector3, size: number): number {
  const along = at.dot(sun);
  if (along >= 0) return 1;
  return smooth(size * 0.985, size * 1.01, Math.sqrt(Math.max(0, at.lengthSq() - along * along)));
}

// --- satellites ------------------------------------------------------------------------------------------

/** The ones worth a sign in the sky. */
export const FAMOUS: readonly number[] = [25544, 48274, 20580, 5, 27386];

/** What each satellite looks like: its own model where there is one, else one of its kind. `own`: it is that very one. */
export function looksLike(s: Satellites, i: number): { model: CraftModel; own: boolean } {
  const [id, name, group] = [s.id[i], s.names[i], s.group[i]];
  if (id === 25544 || /part of the ISS/.test(name)) return { model: 'iss', own: true };
  if (id === 48274 || /part of Tiangong/.test(name)) return { model: 'tiangong', own: true };
  if (id === 20580) return { model: 'hubble', own: true };
  if (id === 5) return { model: 'vanguard', own: true };
  if (/^Rocket /.test(name) || /^Rocket that/.test(name) || group === 7) return { model: 'stage', own: false };
  if (/^Piece of/.test(name) || /wreck/.test(name)) return { model: 'shard', own: false };
  if (group === 0 || /^starlink/i.test(name)) return { model: 'starlink', own: group === 0 };
  if (group === 2) return { model: 'gps', own: false };
  if (group === 3) return { model: 'comsat', own: false };
  if (group === STATIONS) return { model: /dragon|soyuz|progress|shenzhou|tianzhou|cygnus/i.test(name) ? 'capsule' : 'relay', own: false };
  if (group === 4 || id === 27386) return { model: 'watcher', own: false };
  return { model: 'relay', own: false };
}

/** What kind of thing it is, in a few words. */
export const KINDS: readonly string[] = ['Internet satellite', 'Internet and phone satellite', 'Navigation satellite', 'TV and radio satellite', 'Watches the Earth or the sky', 'Goes with a space station', 'Working satellite', 'Empty rocket', 'Space junk'];

export interface Meeting { i: number; /** km from you */ km: number }

/** Looks through all satellites for one to meet, a part at a time, so that no picture has to wait for it. */
export class Lookout {
  private at = 0;
  private best: (Meeting & { score: number }) | null = null;
  private readonly from = new Vector3();
  /** numbers of those met already, newest last */
  readonly met: number[] = [];

  constructor(private readonly s: Satellites) {}

  /** `you`: in Earth radii, in the axes of the sky. Gives an answer once the round is done; null until then. */
  look(you: Vector3, ms: number, part = 1600): Meeting | 'none' | null {
    const { s } = this;
    if (!this.at) {
      this.from.copy(you);
      this.best = null;
    }
    const days = (ms - s.epoch) / 86_400_000;
    const end = Math.min(s.count, this.at + part);
    const high = you.length();
    // up high they are far apart, so you see farther
    const reach = high < 1.35 ? 1400 : 1400 + (high - 1.35) * 2600;
    for (let i = this.at; i < end; i++) {
      if (this.met.includes(s.id[i])) continue;
      const e = elementsAt(s, i, days);
      const [x, y, z] = placeOn(e, e[4]);
      const km = Math.hypot(x - this.from.x, y - this.from.y, z - this.from.z) * 6378;
      const known = FAMOUS.includes(s.id[i]) || s.group[i] === STATIONS;
      if (km > reach * (known ? 1.6 : 1)) continue;
      // something else than last time, and well-known ones first
      const score = km * (known ? 0.05 : 1) * (this.groups.includes(s.group[i]) ? 5 : 1) * (s.group[i] === 0 ? 1.8 : 1);
      if (!this.best || score < this.best.score) this.best = { i, km, score };
    }
    this.at = end;
    if (end < s.count) return null;
    this.at = 0;
    return this.best ? { i: this.best.i, km: this.best.km } : 'none';
  }
  private readonly groups: number[] = [];
  meet(i: number): void {
    this.met.push(this.s.id[i]);
    if (this.met.length > 60) this.met.shift();
    this.groups.push(this.s.group[i]);
    if (this.groups.length > 2) this.groups.shift();
  }
}
