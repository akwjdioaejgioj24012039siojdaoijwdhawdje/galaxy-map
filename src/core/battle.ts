import { Quaternion, Vector3 } from 'three';
import { mulberry32 } from '../gen/rng';

/** A fight between small ships in space: who flies where, who shoots and what gets hit. Metres and seconds; nothing is
 *  drawn here. Ships fly toward their own -z. */

export type Team = 'us' | 'them';
export type Kind = 'you' | 'wing' | 'dart' | 'talon' | 'ace' | 'anvil';
export interface Trait {
  hull: number;
  /** m/s, and how fast it turns, rad/s */
  speed: number;
  turn: number;
  /** radius that bolts hit, m */
  size: number;
  /** what one of its bolts does, and seconds between two */
  sting: number;
  every: number;
  /** rad its aim is off by */
  slip: number;
}
export const TRAITS: Record<Kind, Trait> = {
  you: { hull: 100, speed: 150, turn: 1.25, size: 7, sting: 13, every: 0.13, slip: 0 },
  wing: { hull: 140, speed: 155, turn: 1.1, size: 7, sting: 6, every: 0.28, slip: 0.02 },
  dart: { hull: 26, speed: 165, turn: 1.0, size: 9, sting: 6, every: 0.34, slip: 0.022 },
  talon: { hull: 60, speed: 140, turn: 0.95, size: 11, sting: 9, every: 0.3, slip: 0.018 },
  ace: { hull: 130, speed: 185, turn: 1.25, size: 11, sting: 10, every: 0.24, slip: 0.012 },
  anvil: { hull: 1400, speed: 12, turn: 0.02, size: 60, sting: 11, every: 0.9, slip: 0.02 },
};
/** What each wave brings. The big ship comes last. */
export const WAVES: readonly Partial<Record<Kind, number>>[] = [{ dart: 3 }, { dart: 3, talon: 2 }, { dart: 2, talon: 3, ace: 1 }, { dart: 3, talon: 2, anvil: 1 }];
export const BOLT_SPEED = 950;
const BOLT_LIFE = 1.5;
const ROCKET_SPEED = 430;
export const ROCKETS = 4;
/** The big ship's guns and its middle line, in its own frame. Its hull is hit as a row of balls. */
export const ANVIL_GUNS: readonly (readonly [number, number, number])[] = [[-22, 15.5, -95], [22, 15.5, -95], [-44, 21, 20], [44, 21, 20], [0, -19.5, -60], [0, -23, 70]];
export const ANVIL_BALLS: readonly (readonly [number, number, number, number])[] = [[0, 0, -185, 30], [0, 0, -140, 36], [0, 0, -95, 42], [0, 0, -45, 46], [0, 0, 10, 50], [0, 0, 65, 52], [0, 0, 120, 54], [0, 0, 165, 50], [0, 44, 95, 30]];

export interface Craft {
  id: number;
  kind: Kind;
  team: Team;
  pos: Vector3;
  q: Quaternion;
  speed: number;
  hull: number;
  /** -1..1: how hard it turns right; it leans into that */
  lean: number;
  /** seconds until it can shoot again */
  wait: number;
  /** shots left in this burst */
  burst: number;
  mode: 'hunt' | 'break';
  /** seconds left in this mode */
  timer: number;
  away: Vector3;
  prey: number;
  /** time it was last hit */
  hit: number;
  seed: number;
}
export interface Bolt { on: boolean; team: Team; by: number; pos: Vector3; was: Vector3; vel: Vector3; left: number; sting: number; rocket: boolean; prey: number }
export interface Rock { pos: Vector3; size: number; turn: Vector3 }
export type Happening =
  | { type: 'shot'; by: Craft; at: Vector3; rocket: boolean }
  | { type: 'spark'; at: Vector3; on: Craft | null; team: Team; rocket: boolean }
  | { type: 'gone'; craft: Craft }
  | { type: 'wave'; n: number }
  | { type: 'won' }
  | { type: 'lost' };

/** How you steer: turns to the right, up and roll to the right -1..1, engine -1 (brake) .. 1 (boost). */
export interface Stick { x: number; y: number; roll: number; gas: number; fire: boolean; rocket: boolean }

const MOST_BOLTS = 260;
const FORWARD = new Vector3(0, 0, -1);
export const ahead = (q: Quaternion, out = new Vector3()): Vector3 => out.copy(FORWARD).applyQuaternion(q);

/** Where to aim at something that moves, from a shooter that moves too. */
export function lead(from: Vector3, at: Vector3, vel: Vector3, speed = BOLT_SPEED): Vector3 {
  const d = at.clone().sub(from);
  const a = vel.lengthSq() - speed * speed;
  const b = 2 * d.dot(vel);
  const c = d.lengthSq();
  const root = Math.sqrt(Math.max(0, b * b - 4 * a * c));
  const t = Math.max(0, Math.min(4, (-b - root) / (2 * a)));
  return at.clone().addScaledVector(vel, t);
}
/** Does the way from a to b come within r of c? */
export function crosses(a: Vector3, b: Vector3, c: Vector3, r: number): boolean {
  const ab = b.clone().sub(a);
  const t = Math.max(0, Math.min(1, c.clone().sub(a).dot(ab) / Math.max(1e-9, ab.lengthSq())));
  return a.clone().addScaledVector(ab, t).distanceToSquared(c) < r * r;
}
/** Turn q so that it looks along dir, by at most `most` rad. Returns how far off it still was. */
export function turnTo(q: Quaternion, dir: Vector3, most: number): number {
  const now = ahead(q);
  const off = now.angleTo(dir);
  if (off < 1e-5) return 0;
  const axis = now.clone().cross(dir);
  if (axis.lengthSq() < 1e-10) axis.set(0, 1, 0).applyQuaternion(q);
  q.premultiply(new Quaternion().setFromAxisAngle(axis.normalize(), Math.min(off, most))).normalize();
  return off;
}

export class Battle {
  readonly crafts: Craft[] = [];
  readonly bolts: Bolt[] = Array.from({ length: MOST_BOLTS }, () => ({ on: false, team: 'us', by: -1, pos: new Vector3(), was: new Vector3(), vel: new Vector3(), left: 0, sting: 0, rocket: false, prey: -1 }));
  readonly rocks: Rock[] = [];
  readonly you: Craft;
  /** what happened since it was last emptied */
  news: Happening[] = [];
  now = 0;
  wave = -1;
  shield = 1;
  rockets = ROCKETS;
  kills = 0;
  over: '' | 'won' | 'lost' = '';
  /** seconds until the next wave */
  pause = 2.6;
  /** what a rocket would go for */
  locked: Craft | null = null;
  private lastHurt = -9;
  private next = 0;
  private id = 0;
  private held = false;
  private readonly rand: () => number;

  /** `level` 0, 1, 2 …: how hard; `ship`: what you fly, against the usual one. */
  constructor(seed: number, readonly level = 0, private ship = { speed: 1, turn: 1 }) {
    this.rand = mulberry32(seed);
    const r = this.rand;
    this.you = this.add('you', new Vector3(), new Quaternion());
    for (const s of [-1, 1]) this.add('wing', new Vector3(s * 38, 4, 30), new Quaternion());
    for (let i = 0; i < 64; i++) {
      // a belt of rocks across the field, with room where you start
      const a = r() * Math.PI * 2;
      const d = 260 + 1700 * r() ** 0.8;
      this.rocks.push({ pos: new Vector3(Math.cos(a) * d, (r() - 0.5) * (160 + d * 0.5), Math.sin(a) * d), size: 7 + 52 * r() ** 4, turn: new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.3) });
    }
  }

  change(ship: { speed: number; turn: number }): void {
    this.ship = ship;
  }
  /** Your speed between braking and boosting, m/s. */
  get top(): number {
    return TRAITS.you.speed * Math.sqrt(this.ship.speed);
  }
  velocity(c: Craft, out = new Vector3()): Vector3 {
    return ahead(c.q, out).multiplyScalar(c.speed);
  }
  foes(): Craft[] {
    return this.crafts.filter((c) => c.team === 'them');
  }
  get left(): number {
    return this.foes().length;
  }

  private add(kind: Kind, pos: Vector3, q: Quaternion): Craft {
    const t = TRAITS[kind];
    const hard = kind === 'you' || kind === 'wing' ? 1 : 1 + 0.25 * this.level;
    const c: Craft = { id: this.id++, kind, team: kind === 'you' || kind === 'wing' ? 'us' : 'them', pos, q, speed: t.speed, hull: t.hull * hard, lean: 0, wait: 1 + this.rand(), burst: 0, mode: 'hunt', timer: 0, away: new Vector3(), prey: -1, hit: -9, seed: this.rand() };
    this.crafts.push(c);
    return c;
  }

  private begin(n: number): void {
    this.wave = n;
    const r = this.rand;
    const f = ahead(this.you.q);
    const side = new Vector3(1, 0, 0).applyQuaternion(this.you.q);
    const up = new Vector3(0, 1, 0).applyQuaternion(this.you.q);
    let i = 0;
    for (const [kind, many] of Object.entries(WAVES[n]) as [Kind, number][]) {
      const extra = kind === 'dart' || kind === 'talon' ? this.level : 0;
      for (let k = 0; k < many + extra; k++, i++) {
        const big = kind === 'anvil';
        const at = this.you.pos.clone().addScaledVector(f, big ? 1500 : 950 + 260 * r()).addScaledVector(side, big ? 420 : (r() - 0.5) * 700).addScaledVector(up, big ? 60 : (r() - 0.5) * 300);
        const q = new Quaternion();
        // the big one shows its side, the others come at you
        const to = big ? side.clone().negate().addScaledVector(f, -0.5).normalize() : this.you.pos.clone().sub(at).normalize();
        q.copy(this.you.q);
        turnTo(q, to, 9);
        this.add(kind, at, q);
        if (big) for (const rock of this.rocks) if (rock.pos.distanceTo(at) < 320) rock.pos.addScaledVector(up, rock.pos.y < at.y ? -500 : 500);
      }
    }
    this.news.push({ type: 'wave', n });
  }

  shoot(c: Craft, at: Vector3, dir: Vector3, rocket = false): void {
    let b: Bolt | undefined;
    for (let i = 0; i < MOST_BOLTS && !b; i++) {
      this.next = (this.next + 1) % MOST_BOLTS;
      if (!this.bolts[this.next].on) b = this.bolts[this.next];
    }
    if (!b) return;
    b.on = true;
    b.team = c.team;
    b.by = c.id;
    b.pos.copy(at);
    b.was.copy(at);
    b.vel.copy(dir).multiplyScalar(rocket ? ROCKET_SPEED : BOLT_SPEED).add(rocket ? new Vector3() : this.velocity(c));
    b.left = rocket ? 6 : BOLT_LIFE;
    b.sting = rocket ? 130 : TRAITS[c.kind].sting * (c.team === 'them' ? 1 + 0.15 * this.level : 1);
    b.rocket = rocket;
    b.prey = rocket ? (this.locked?.id ?? -1) : -1;
    this.news.push({ type: 'shot', by: c, at: at.clone(), rocket });
  }

  /** One step. `wide`: rad within which your shots find the way by themselves. */
  step(dt: number, stick: Stick, wide = 0.07): void {
    this.now += dt;
    if (this.over !== 'lost') this.steer(dt, stick, wide);
    for (const c of this.crafts) if (c.kind === 'anvil') this.sail(c, dt);
      else if (c !== this.you) this.think(c, dt);
    this.fly(dt);
    for (const r of this.rocks) for (const c of this.crafts) this.bump(c, r, dt);
    if (this.over) return;
    if (this.now - this.lastHurt > 3) this.shield = Math.min(1, this.shield + dt * 0.16);
    if (this.left) return;
    if (this.pause <= 0) this.pause = 3.4; // the wave was just finished
    this.pause -= dt;
    if (this.wave === WAVES.length - 1) {
      this.over = 'won';
      this.news.push({ type: 'won' });
    } else if (this.pause <= 0) {
      if (this.wave >= 0) {
        // patched up on the way
        this.you.hull = Math.min(TRAITS.you.hull, this.you.hull + 35);
        this.rockets = Math.min(ROCKETS + 2, this.rockets + 3);
      }
      this.begin(this.wave + 1);
    }
  }

  private steer(dt: number, s: Stick, wide: number): void {
    const c = this.you;
    const rate = TRAITS.you.turn * Math.sqrt(this.ship.turn) * (s.gas > 0.5 ? 0.7 : s.gas < -0.5 ? 1.25 : 1);
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -s.x * rate * dt);
    turn.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), s.y * rate * dt));
    turn.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -s.roll * 2.2 * dt));
    c.q.multiply(turn).normalize();
    if (!s.roll) {
      // rolls upright by itself, unless it points nearly straight up or down
      const side = new Vector3(1, 0, 0).applyQuaternion(c.q);
      const up = new Vector3(0, 1, 0).applyQuaternion(c.q);
      const flat = Math.hypot(side.y, up.y);
      if (flat > 0.3) c.q.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -Math.atan2(side.y, up.y) * (1 - Math.exp(-dt * 1.1 * flat)))).normalize();
    }
    c.lean += (s.x - c.lean) * (1 - Math.exp(-dt * 5));
    const want = this.top * (s.gas > 0 ? 1 + 1.3 * s.gas : 1 + 0.65 * s.gas);
    c.speed += (want - c.speed) * (1 - Math.exp(-dt * 2.2));
    c.pos.addScaledVector(ahead(c.q), c.speed * dt);
    // --- what is in front ---
    const f = ahead(c.q);
    let best: Craft | null = null;
    let least = 0.3;
    for (const e of this.foes()) {
      const to = e.pos.clone().sub(c.pos);
      const a = to.angleTo(f) * (e === this.locked ? 0.6 : 1);
      if (to.length() < 1900 && a < least) [best, least] = [e, a];
    }
    this.locked = best;
    c.wait -= dt;
    if (s.fire && c.wait <= 0 && this.over !== 'won') {
      c.wait = TRAITS.you.every;
      c.burst ^= 1;
      const at = new Vector3(c.burst ? 2.6 : -2.6, -0.2, -3).applyQuaternion(c.q).add(c.pos);
      this.shoot(c, at, this.aim(at, f, wide));
    }
    if (s.rocket && !this.held && this.rockets > 0 && !this.over) {
      this.rockets--;
      this.shoot(c, new Vector3(0, -1.4, -2).applyQuaternion(c.q).add(c.pos), f, true);
    }
    this.held = s.rocket;
  }

  /** The way a shot of yours takes: to where a ship will be, if that is nearly where you point. */
  private aim(at: Vector3, f: Vector3, wide: number): Vector3 {
    let dir = f.clone();
    let least = wide;
    const own = this.velocity(this.you);
    for (const e of this.foes()) {
      const spots = e.kind === 'anvil' ? ANVIL_BALLS.map(([x, y, z]) => new Vector3(x, y, z).applyQuaternion(e.q).add(e.pos)) : [e.pos];
      for (const p of spots) {
        if (p.distanceTo(at) > 1500) continue;
        const to = lead(at, p, this.velocity(e).sub(own)).sub(at).normalize();
        const a = to.angleTo(f);
        if (a < least) [dir, least] = [to, a];
      }
    }
    return dir;
  }

  /** The big ship keeps going, and its guns turn to whoever is near. */
  private sail(c: Craft, dt: number): void {
    c.pos.addScaledVector(ahead(c.q), c.speed * dt);
    c.wait -= dt;
    if (c.wait > 0 || this.over === 'lost') return;
    const gun = (c.burst = (c.burst + 1) % ANVIL_GUNS.length);
    c.wait = TRAITS.anvil.every / (1 + 0.3 * this.level);
    const at = new Vector3(...ANVIL_GUNS[gun]).applyQuaternion(c.q).add(c.pos);
    const sees = this.crafts.filter((e) => e.team === 'us' && e.pos.distanceTo(at) < 1100 && !ANVIL_BALLS.some(([x, y, z, r]) => crosses(at, e.pos, new Vector3(x, y, z).applyQuaternion(c.q).add(c.pos), r * 0.55)));
    const e = sees[Math.floor(this.rand() * sees.length)];
    if (!e) return;
    for (let i = 0; i < 2; i++) this.shoot(c, at, this.miss(lead(at, e.pos, this.velocity(e).sub(this.velocity(c))).sub(at).normalize(), TRAITS.anvil.slip));
  }

  private miss(dir: Vector3, slip: number): Vector3 {
    const r = this.rand;
    return dir.add(new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(slip * 2.4)).normalize();
  }

  private think(c: Craft, dt: number): void {
    const t = TRAITS[c.kind];
    const r = this.rand;
    c.timer -= dt;
    c.wait -= dt;
    let prey = this.crafts.find((e) => e.id === c.prey);
    if (!prey || (c.mode === 'hunt' && c.timer < -7)) {
      const them = this.crafts.filter((e) => e.team !== c.team && (e !== this.you || this.over !== 'lost'));
      // not everyone goes for you at once
      const after = this.crafts.filter((e) => e.prey === this.you.id && e !== c).length;
      prey = c.team === 'them' && after < 2 + this.level && this.over !== 'lost' ? this.you : them.sort((a, b) => a.pos.distanceTo(c.pos) * (a.kind === 'anvil' ? 2 : 1) - b.pos.distanceTo(c.pos) * (b.kind === 'anvil' ? 2 : 1))[0];
      c.prey = prey?.id ?? -1;
      c.timer = 0;
    }
    const f = ahead(c.q);
    const want = new Vector3();
    let pace = 1;
    if (!prey) {
      // nobody left: back beside you
      want.set(c.id % 2 ? -38 : 38, 4, 45).applyQuaternion(this.you.q).add(this.you.pos).addScaledVector(ahead(this.you.q), 90).sub(c.pos);
      pace = Math.min(1.9, 0.6 + want.length() / 160);
    } else {
      const to = prey.pos.clone().sub(c.pos);
      const far = to.length();
      const near = prey.kind === 'anvil' ? 330 : 130;
      if (c.mode === 'hunt' && (far < near || c.timer < -9 || (this.now - c.hit < 0.1 && r() < 12 * dt))) {
        c.mode = 'break';
        c.timer = 1.6 + 2 * r();
        c.away.set(r() - 0.5, r() - 0.5, r() - 0.5).normalize().multiplyScalar(0.9).addScaledVector(f, 0.55).addScaledVector(to, -0.45 / far).normalize();
      }
      if (c.mode === 'break') {
        want.copy(c.away);
        pace = 1.25;
        if (c.timer <= 0) Object.assign(c, { mode: 'hunt', timer: 0 });
      } else {
        const aim = lead(c.pos, prey.pos, this.velocity(prey).sub(this.velocity(c)));
        want.copy(aim).sub(c.pos);
        // a little weaving on the way in
        if (far > 380) want.normalize().add(new Vector3(Math.sin(this.now * 1.3 + c.seed * 20), Math.cos(this.now * 1.1 + c.seed * 31), 0).multiplyScalar(0.16));
        pace = far > 700 ? 1.3 : prey === this.you && far < 300 ? Math.max(0.62, Math.min(1, (this.you.speed * 0.95) / t.speed)) : 1;
        const off = f.angleTo(aim.sub(c.pos));
        if (c.wait <= 0 && far < 800 && off < 0.12) {
          if (c.burst <= 0) c.burst = 3 + Math.floor(r() * 3);
          const at = f.clone().multiplyScalar(t.size).add(c.pos);
          this.shoot(c, at, this.miss(lead(at, prey.pos, this.velocity(prey).sub(this.velocity(c))).sub(at).normalize(), t.slip / (1 + 0.3 * this.level)));
          c.burst--;
          c.wait = c.burst > 0 ? t.every : 0.9 + 1.3 * r();
        }
      }
    }
    // round rocks, and round each other
    want.normalize();
    const clear = (at: Vector3, size: number): void => {
      const to = at.clone().sub(c.pos);
      const along = to.dot(f);
      if (along < -size || along > 60 + c.speed * 1.5 + size) return;
      const side = to.addScaledVector(f, -along);
      const room = size + t.size + 16;
      const d = side.length();
      if (d > room) return;
      if (d < 1) side.set(0, 1, 0).applyQuaternion(c.q);
      want.addScaledVector(side.normalize(), -1.6 * (1.15 - d / room));
    };
    for (const k of this.rocks) clear(k.pos, k.size);
    for (const e of this.crafts) {
      if (e === c) continue;
      if (e.kind === 'anvil') for (const [x, y, z, b] of ANVIL_BALLS) clear(new Vector3(x, y, z).applyQuaternion(e.q).add(e.pos), b);
      else if (e !== prey || c.mode === 'break') clear(e.pos, 9);
    }
    want.normalize();
    const side = new Vector3(1, 0, 0).applyQuaternion(c.q).dot(want);
    c.lean += (Math.max(-1, Math.min(1, side * 2.5)) - c.lean) * (1 - Math.exp(-dt * 3));
    turnTo(c.q, want, t.turn * (c.mode === 'break' ? 1.25 : 1) * dt);
    c.speed += (t.speed * pace - c.speed) * (1 - Math.exp(-dt * 1.4));
    c.pos.addScaledVector(ahead(c.q), c.speed * dt);
  }

  private fly(dt: number): void {
    for (const b of this.bolts) {
      if (!b.on) continue;
      b.left -= dt;
      if (b.left <= 0) {
        b.on = false;
        if (b.rocket) this.news.push({ type: 'spark', at: b.pos.clone(), on: null, team: b.team, rocket: true });
        continue;
      }
      if (b.rocket) {
        const prey = this.crafts.find((c) => c.id === b.prey);
        if (prey) {
          const dir = b.vel.clone().normalize();
          const to = lead(b.pos, prey.pos, this.velocity(prey), ROCKET_SPEED).sub(b.pos).normalize();
          const off = dir.angleTo(to);
          if (off > 1e-4) dir.lerp(to, Math.min(1, (2.6 * dt) / off)).normalize();
          b.vel.copy(dir).multiplyScalar(ROCKET_SPEED);
        }
      }
      b.was.copy(b.pos);
      b.pos.addScaledVector(b.vel, dt);
      for (const c of this.crafts) {
        if (c.team === b.team || (c === this.you && this.over)) continue;
        const more = b.rocket ? 8 : 0;
        const on = c.kind === 'anvil'
          ? ANVIL_BALLS.some(([x, y, z, r]) => crosses(b.was, b.pos, new Vector3(x, y, z).applyQuaternion(c.q).add(c.pos), r * 0.75))
          : crosses(b.was, b.pos, c.pos, TRAITS[c.kind].size + more);
        if (!on) continue;
        b.on = false;
        const at = c.kind === 'anvil' ? b.pos.clone() : c.pos.clone().lerp(b.was, Math.min(1, (TRAITS[c.kind].size * 0.6) / Math.max(1, c.pos.distanceTo(b.was))));
        this.news.push({ type: 'spark', at, on: c, team: b.team, rocket: b.rocket });
        this.hurt(c, b.sting, b.by);
        break;
      }
      if (!b.on) continue;
      for (const r of this.rocks) if (crosses(b.was, b.pos, r.pos, r.size * 0.9)) {
        b.on = false;
        this.news.push({ type: 'spark', at: r.pos.clone().lerp(b.was, Math.min(1, r.size / Math.max(1, r.pos.distanceTo(b.was)))), on: null, team: b.team, rocket: b.rocket });
        break;
      }
    }
  }

  hurt(c: Craft, much: number, by = -1): void {
    if (c === this.you && this.over) return; // it is decided
    c.hit = this.now;
    if (c === this.you) {
      this.lastHurt = this.now;
      // the shield takes it first
      const held = Math.min(this.shield * 100, much);
      this.shield -= held / 100;
      c.hull -= much - held;
      if (c.hull > 0) return;
      c.hull = 0;
      this.over = 'lost';
      this.crafts.splice(this.crafts.indexOf(c), 1);
      this.news.push({ type: 'gone', craft: c }, { type: 'lost' });
      return;
    }
    c.hull -= much;
    if (c.hull > 0) return;
    const i = this.crafts.indexOf(c);
    if (i < 0) return;
    this.crafts.splice(i, 1);
    if (by === this.you.id) this.kills++;
    this.news.push({ type: 'gone', craft: c });
  }

  /** Rocks are hard, and so is the big ship. */
  private bump(c: Craft, r: Rock, dt: number): void {
    if (c.kind === 'anvil') return;
    const gap = r.size * 0.95 + TRAITS[c.kind].size * 0.5;
    const to = c.pos.clone().sub(r.pos);
    const d = to.length();
    if (d >= gap) return;
    c.pos.copy(r.pos).addScaledVector(to.divideScalar(Math.max(d, 1e-6)), gap);
    if (c === this.you) {
      if (this.now - c.hit > 0.4 && !this.over) {
        this.news.push({ type: 'spark', at: c.pos.clone().addScaledVector(to, -4), on: c, team: 'them', rocket: false });
        this.hurt(c, 22);
      }
      c.speed *= Math.exp(-dt * 6);
    }
  }

  /** The big ship is solid to you. Called with the rest of a step. */
  wall(dt: number): void {
    if (this.over === 'lost') return;
    for (const e of this.crafts) if (e.kind === 'anvil') for (const [x, y, z, r] of ANVIL_BALLS) this.bump(this.you, { pos: new Vector3(x, y, z).applyQuaternion(e.q).add(e.pos), size: r * 0.8, turn: e.away }, dt);
  }
}
