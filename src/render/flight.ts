/** How the ship flies. Metres and seconds; forward is -z turned by yaw and pitch, like the camera. No physics lesson: it
 *  hovers, goes where you look and never crashes. */
export interface FlightInput {
  /** -1..1: slower .. faster */
  throttle: number;
  /** -1..1: left .. right */
  turn: number;
  /** -1..1: nose down .. up */
  nose: number;
  /** straight up */
  lift: boolean;
  /** -1..1: dive .. climb, at 45 degrees */
  climb: number;
  /** -1..1: roll to the right .. left */
  roll: number;
  boost: boolean;
}

export type FlightState = 'flying' | 'landing' | 'parked';

/** What is below: the height of land, water or a roof. With `y`, only what someone at that height is above. */
export type GroundAt = (x: number, z: number, y?: number) => number;
/** Is there a building at this height? */
export type WallAt = (x: number, z: number, y: number) => boolean;

/** Height of the middle of the parked ship above the ground, m. */
export const STANCE = 1.65;
const CLEAR = 7;
/** Rolling by hand: once round in a bit over two seconds. */
const ROLL_RATE = 2.9;
const LEVEL = { roll: 0, lean: 0, hand: 0, spin: 0, before: null };
/** the share of its height a diving ship loses every second */
const DIVE = 0.55;
/** and the share that it gains on the way up: slower, so that you see the land grow small */
const RISE = 0.3;
const CLIMB = Math.PI / 4;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

export class Flight {
  state: FlightState = 'parked';
  x = 0;
  y = 0;
  z = 0;
  /** where the ship points */
  yaw = 0;
  pitch = 0;
  /** the lean into turns, and what the pilot adds to it by hand */
  roll = 0;
  private lean = 0;
  private hand = 0;
  private spin = 0;
  /** where the nose was before a climb or dive by key */
  private before: number | null = null;
  /** where the pilot looks: the ship follows */
  lookYaw = 0;
  lookPitch = 0;
  speed = 0;
  /** how this ship compares with the usual one: top speed, how fast it gets there, and how well it turns */
  ship = { speed: 1, pull: 1, turn: 1 };
  private lift = 0;
  private from = { y: 0, yaw: 0 };
  private spot = { x: 0, y: 0, z: 0 };
  private t = 0;

  /** `ceiling`: how high the sky goes; above it you are in space. `fast`: speed up there, and `rise`: how late on the way up it comes. */
  constructor(private readonly ground: GroundAt, readonly ceiling: number, private readonly wall: WallAt | null = null, private readonly fast = ceiling / 18, private readonly rise = 0.8) {}

  get height(): number {
    return this.y - this.ground(this.x, this.z, this.y);
  }

  /** Top speed: slow near the ground, where there is something to look at. Nose down or up it is much more, so that a dive from space takes about 13 s: you
   *  lose the same share of your height every second, and so the ground always comes up fast and never hits you. */
  topSpeed(height = this.height, boost = false): number {
    const k = clamp(height / this.ceiling, 0, 1);
    const usual = (75 + this.fast * k ** this.rise) * (boost ? 2.2 : 1) * this.ship.speed;
    const nose = Math.sin(this.pitch);
    const steep = Math.abs(nose);
    if (steep < 0.15) return usual;
    const way = 60 + Math.min(this.ceiling * 0.4, ((nose < 0 ? DIVE : RISE) * Math.max(0, height)) / steep) * (boost ? 1.35 : 1);
    return Math.max(usual, usual + (way - usual) * clamp((steep - 0.15) / 0.35, 0, 1));
  }

  /** Go on from where another ship was, over other land. */
  resume(o: Flight, x: number, y: number, z: number): void {
    const { state, yaw, pitch, roll, lean, hand, spin, before, lookYaw, lookPitch, speed, lift } = o;
    Object.assign(this, { state: state === 'landing' ? 'flying' : state, yaw, pitch, roll, lean, hand, spin, before, lookYaw, lookPitch, speed, lift, x, z });
    this.y = Math.max(y, this.ground(x, z) + 6);
  }

  park(x: number, z: number, yaw: number): void {
    Object.assign(this, { state: 'parked', x, z, y: this.ground(x, z) + STANCE, yaw, lookYaw: yaw, pitch: 0, lookPitch: 0, ...LEVEL, speed: 0, lift: 0 });
  }

  /** Come in from space, over x, z. */
  arrive(x: number, z: number, yaw: number, y = this.ceiling * 0.86, pitch = -0.36): void {
    // aimed so that x, z lies ahead
    const back = y / Math.tan(-pitch) * 0.8;
    Object.assign(this, { state: 'flying', x: x + Math.sin(yaw) * back, z: z + Math.cos(yaw) * back, y, yaw, lookYaw: yaw, pitch, lookPitch: pitch, ...LEVEL, speed: this.topSpeed(y), lift: 0 });
  }

  takeOff(): void {
    this.state = 'flying';
    this.lift = 9;
    this.lookYaw = this.yaw;
    this.lookPitch = 0.06;
  }

  /** Start to land on the nearest good place, or say why not. */
  land(steep: (x: number, z: number) => number, isWater: (x: number, z: number) => boolean, roomy?: (x: number, z: number) => boolean): 'ok' | 'high' | 'nowhere' {
    if (this.height > 1500) return 'high';
    const reach = 60 + this.speed * 1.2;
    const [cx, cz] = [this.x - Math.sin(this.yaw) * this.speed, this.z - Math.cos(this.yaw) * this.speed];
    // first where there is room to walk about, then anywhere
    for (let i = roomy ? -140 : 0; i < 140; i++) {
      const k = i < 0 ? i + 140 : i;
      const [a, r] = [k * 2.39996, reach * Math.sqrt(k / 60)];
      const [x, z] = [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
      if (isWater(x, z) || steep(x, z) > 0.22) continue;
      if (i < 0 && !roomy!(x, z)) continue;
      const y = this.ground(x, z) + STANCE;
      if (this.wall && y > this.y + 1) continue; // a roof higher up
      this.spot = { x, y, z };
      this.from = { y: this.y, yaw: this.yaw };
      this.state = 'landing';
      this.t = 0;
      return 'ok';
    }
    return 'nowhere';
  }

  /** True when the ship has just touched down. */
  step(dt: number, i: FlightInput): boolean {
    if (this.state === 'parked') return false;
    if (this.state === 'landing') return this.settle(dt);
    const h = this.height;
    const top = this.topSpeed(h, i.boost);
    // whoever comes in from space is much faster, and slows down little by little
    this.speed = clamp(this.speed + i.throttle * top * 0.55 * this.ship.pull * dt, 0, Math.max(top, this.speed * Math.exp(-dt * 1.3)));
    if (i.boost && this.speed > 1) this.speed += (top - this.speed) * (1 - Math.exp(-dt * 0.8 * this.ship.pull));
    this.lookYaw -= i.turn * 0.95 * this.ship.turn * dt;
    this.lookPitch = clamp(this.lookPitch + i.nose * 0.7 * dt, -1.35, 1.35);
    if (i.climb) this.climb(dt, i.climb, h, top);
    else if (this.before !== null) {
      // back to how it was, unless you steer
      if (i.nose) this.before = null;
      else {
        this.lookPitch += (this.before - this.lookPitch) * (1 - Math.exp(-dt * 2.5));
        if (Math.abs(this.before - this.lookPitch) < 0.01) this.before = null;
      }
    }
    // the nose swings to where you look, and the ship leans into the turn
    const off = wrap(this.lookYaw - this.yaw);
    const swing = clamp(off * 2.2 * this.ship.turn, -1.5 * this.ship.turn, 1.5 * this.ship.turn);
    this.yaw += swing * dt;
    this.pitch += clamp((this.lookPitch - this.pitch) * 2.4, -1.2, 1.2) * this.ship.turn * dt;
    this.lean += (clamp(swing * 0.75, -0.95, 0.95) - this.lean) * (1 - Math.exp(-dt * 4));
    this.turnOver(dt, i.roll);
    this.lift += ((i.lift ? 14 + top * 0.16 : 0) - this.lift) * (1 - Math.exp(-dt * 1.8));
    const c = Math.cos(this.pitch);
    const [x, z] = [this.x - Math.sin(this.yaw) * c * this.speed * dt, this.z - Math.cos(this.yaw) * c * this.speed * dt];
    if (this.wall) this.along(x, z, dt);
    else [this.x, this.z] = [x, z];
    this.y += (Math.sin(this.pitch) * this.speed + this.lift) * dt;
    // pull up in time: look at the ground under the ship and ahead of it
    const over = this.wall ? this.y : undefined;
    let need = this.ground(this.x, this.z, over) + (this.wall ? 4 : CLEAR);
    for (const s of [0.4, 0.9, 1.6]) {
      const d = this.speed * c * s;
      need = Math.max(need, this.ground(this.x - Math.sin(this.yaw) * d, this.z - Math.cos(this.yaw) * d, over) + (this.wall ? 4 : CLEAR) - s * 4);
    }
    if (this.y < need) {
      this.y += (need - this.y) * (1 - Math.exp(-dt * 5));
      if (this.lookPitch < 0) this.lookPitch *= Math.exp(-dt * 3);
      this.y = Math.max(this.y, this.ground(this.x, this.z, over) + 2.5);
    }
    if (this.wall) this.float(dt);
    return false;
  }

  /** Keeps wings, nose and tail out of roofs that are a little higher than the one under the middle of the ship. Over a street it does nothing. */
  private float(dt: number): void {
    const under = this.ground(this.x, this.z, this.y);
    if (this.y - under > 7 || this.lookPitch < -0.3) return;
    const [s, c] = [Math.sin(this.yaw) * 6, Math.cos(this.yaw) * 6];
    let roof = -Infinity;
    for (const [x, z] of [[-s, -c], [s, c], [c, -s], [-c, s]]) {
      const h = this.ground(this.x + x, this.z + z, this.y + 3);
      if (h < under + 4) roof = Math.max(roof, h);
    }
    const low = roof + 3.4 - this.y;
    if (low > 0) this.y += Math.min(low, 9 * dt);
  }

  /** Among buildings: slide along a wall, slow down for it, and rise until there is a way over it. */
  private along(x: number, z: number, dt: number): void {
    const wall = (a: number, b: number): boolean => this.wall!(a, b, this.y);
    const [sx, sz] = [-Math.sin(this.yaw), -Math.cos(this.yaw)];
    const nose = 5;
    if (!wall(x + sx * nose, z + sz * nose)) [this.x, this.z] = [x, z];
    else {
      if (!wall(x + Math.sign(sx) * nose, this.z)) this.x = x;
      else if (!wall(this.x, z + Math.sign(sz) * nose)) this.z = z;
      this.speed *= Math.exp(-dt * 4);
    }
    // brake while a wall is still some way off
    for (const s of [0.4, 0.8, 1.3])
      if (this.speed > 12 && wall(x + sx * (nose + this.speed * s), z + sz * (nose + this.speed * s))) {
        this.speed *= Math.exp(-dt * 1.6);
        this.y += Math.min(60, 12 + this.speed * 0.5) * dt;
        break;
      }
    if (wall(this.x, this.z)) this.y += 40 * dt; // never stuck inside
  }

  private climb(dt: number, way: number, height: number, top: number): void {
    this.before ??= this.lookPitch;
    // a dive flattens out near the ground
    const goal = way > 0 ? CLIMB : -Math.min(CLIMB, Math.max(0, height - 10) / 150);
    this.lookPitch += (goal - this.lookPitch) * (1 - Math.exp(-dt * 3.5));
    this.speed = Math.max(this.speed, Math.min(top * 0.7, this.speed + top * 0.6 * dt)); // also from standing still
  }

  /** The pilot steers by hand: a climb or dive ends where it is. */
  steer(yaw: number, pitch: number): void {
    this.lookYaw += yaw;
    this.lookPitch = clamp(this.lookPitch + pitch, -1.35, 1.35);
    if (pitch) this.before = null;
  }

  /** How far the pilot has rolled the ship. */
  get rolled(): number {
    return this.hand;
  }
  set rolled(a: number) {
    this.hand = a;
    this.spin = 0;
    this.roll = wrap(this.lean + a);
  }

  /** Rolling by hand goes round and round while the key is held. Let go, and the ship stays like that; it comes upright to land. */
  private turnOver(dt: number, way: number): void {
    this.spin += (way * ROLL_RATE * this.ship.turn - this.spin) * (1 - Math.exp(-dt * (way ? 6 : 4)));
    this.hand = wrap(this.hand + this.spin * dt);
    if (!way && (this.state !== 'flying' || Math.abs(this.hand) < 0.1)) this.hand *= Math.exp(-dt * 2.2);
    this.roll = wrap(this.lean + this.hand);
  }

  private settle(dt: number): boolean {
    const long = 2.6 + Math.min(5, (this.from.y - this.spot.y) / 120);
    this.t = Math.min(1, this.t + dt / long);
    const near = 1 - Math.exp(-dt * (0.8 + 5 * this.t));
    this.x += (this.spot.x - this.x) * near;
    this.z += (this.spot.z - this.z) * near;
    this.speed *= Math.exp(-dt * 2.5);
    const e = this.t * this.t * (3 - 2 * this.t);
    this.y = Math.max(this.spot.y, this.from.y + (this.spot.y - this.from.y) * e, this.t < 1 ? this.ground(this.x, this.z, this.wall ? this.y : undefined) + STANCE : 0);
    this.pitch *= Math.exp(-dt * 3);
    this.lean *= Math.exp(-dt * 3);
    this.turnOver(dt, 0);
    this.lookPitch += (-0.12 - this.lookPitch) * (1 - Math.exp(-dt * 1.5));
    if (this.t < 1) return false;
    this.park(this.spot.x, this.spot.z, this.yaw);
    return true;
  }
}
