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

/** The ground below: height of land or water. */
export type GroundAt = (x: number, z: number) => number;

/** Height of the middle of the parked ship above the ground, m. */
export const STANCE = 1.65;
const CLEAR = 7;
/** Rolling by hand: once round in a bit over two seconds. */
const ROLL_RATE = 2.9;
const LEVEL = { roll: 0, lean: 0, hand: 0, spin: 0, before: null };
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
  private lift = 0;
  private from = { y: 0, yaw: 0 };
  private spot = { x: 0, y: 0, z: 0 };
  private t = 0;

  /** `ceiling`: how high the sky goes; above it you are in space. */
  constructor(private readonly ground: GroundAt, readonly ceiling: number) {}

  get height(): number {
    return this.y - this.ground(this.x, this.z);
  }

  /** Top speed: slow near the ground, where there is something to look at. */
  topSpeed(height = this.height, boost = false): number {
    const k = clamp(height / this.ceiling, 0, 1);
    return (75 + (this.ceiling / 18) * k ** 0.8) * (boost ? 2.2 : 1);
  }

  park(x: number, z: number, yaw: number): void {
    Object.assign(this, { state: 'parked', x, z, y: this.ground(x, z) + STANCE, yaw, lookYaw: yaw, pitch: 0, lookPitch: 0, ...LEVEL, speed: 0, lift: 0 });
  }

  /** Come in from space, over x, z. */
  arrive(x: number, z: number, yaw: number): void {
    const y = this.ceiling * 0.86;
    const pitch = -0.36;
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
  land(steep: (x: number, z: number) => number, isWater: (x: number, z: number) => boolean): 'ok' | 'high' | 'nowhere' {
    if (this.height > 1500) return 'high';
    const reach = 60 + this.speed * 1.2;
    const [cx, cz] = [this.x - Math.sin(this.yaw) * this.speed, this.z - Math.cos(this.yaw) * this.speed];
    for (let i = 0; i < 140; i++) {
      const [a, r] = [i * 2.39996, reach * Math.sqrt(i / 60)];
      const [x, z] = [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
      if (isWater(x, z) || steep(x, z) > 0.22) continue;
      this.spot = { x, y: this.ground(x, z) + STANCE, z };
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
    this.speed = clamp(this.speed + i.throttle * top * 0.55 * dt, 0, Math.max(top, this.speed - top * 1.2 * dt));
    if (i.boost && this.speed > 1) this.speed += (top - this.speed) * (1 - Math.exp(-dt * 0.8));
    this.lookYaw -= i.turn * 0.95 * dt;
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
    const swing = clamp(off * 2.2, -1.5, 1.5);
    this.yaw += swing * dt;
    this.pitch += clamp((this.lookPitch - this.pitch) * 2.4, -1.2, 1.2) * dt;
    this.lean += (clamp(swing * 0.75, -0.95, 0.95) - this.lean) * (1 - Math.exp(-dt * 4));
    this.turnOver(dt, i.roll);
    this.lift += ((i.lift ? 14 + top * 0.16 : 0) - this.lift) * (1 - Math.exp(-dt * 1.8));
    const c = Math.cos(this.pitch);
    this.x -= Math.sin(this.yaw) * c * this.speed * dt;
    this.z -= Math.cos(this.yaw) * c * this.speed * dt;
    this.y += (Math.sin(this.pitch) * this.speed + this.lift) * dt;
    // pull up in time: look at the ground under the ship and ahead of it
    let need = this.ground(this.x, this.z) + CLEAR;
    for (const s of [0.4, 0.9, 1.6]) {
      const d = this.speed * c * s;
      need = Math.max(need, this.ground(this.x - Math.sin(this.yaw) * d, this.z - Math.cos(this.yaw) * d) + CLEAR - s * 4);
    }
    if (this.y < need) {
      this.y += (need - this.y) * (1 - Math.exp(-dt * 5));
      if (this.lookPitch < 0) this.lookPitch *= Math.exp(-dt * 3);
      this.y = Math.max(this.y, this.ground(this.x, this.z) + 2.5);
    }
    return false;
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

  /** Rolling by hand goes round and round while the key is held. Let go, and the ship comes upright the short way. */
  private turnOver(dt: number, way: number): void {
    this.spin += (way * ROLL_RATE - this.spin) * (1 - Math.exp(-dt * (way ? 6 : 4)));
    this.hand = wrap(this.hand + this.spin * dt);
    if (!way) this.hand *= Math.exp(-dt * 2.2);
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
    this.y = Math.max(this.spot.y, this.from.y + (this.spot.y - this.from.y) * e, this.t < 1 ? this.ground(this.x, this.z) + STANCE : 0);
    this.pitch *= Math.exp(-dt * 3);
    this.lean *= Math.exp(-dt * 3);
    this.turnOver(dt, 0);
    this.lookPitch += (-0.12 - this.lookPitch) * (1 - Math.exp(-dt * 1.5));
    if (this.t < 1) return false;
    this.park(this.spot.x, this.spot.z, this.yaw);
    return true;
  }
}
