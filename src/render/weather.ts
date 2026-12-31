import { BufferAttribute, Color, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Vector2, Vector3, type IUniform, type Scene, type ShaderMaterial } from 'three';
import type { Air } from '../data/ground';
import { spell, type Climate, type WeatherKind, type WeatherMode } from '../data/weather';
import { mulberry32 } from '../gen/rng';
import { FALLING_F, FALLING_V } from './surfaceShaders';

/** half width (m), streak length (s of travel; 0 is a round flake), how many, opacity, and how much flakes wander */
const LOOK: Record<WeatherKind, { width: number; streak: number; count: number; alpha: number; wander: number; colour: [number, number, number] }> = {
  rain: { width: 0.006, streak: 0.06, count: 9000, alpha: 0.5, wander: 0, colour: [0.95, 1, 1.05] },
  snow: { width: 0.021, streak: 0, count: 11000, alpha: 0.9, wander: 0.35, colour: [0.95, 0.97, 1] },
  dust: { width: 0.011, streak: 0.045, count: 6000, alpha: 0.4, wander: 0.5, colour: [1, 1, 1] },
  ash: { width: 0.02, streak: 0, count: 5000, alpha: 0.85, wander: 0.6, colour: [0.16, 0.14, 0.13] },
};
const BOX = new Vector3(30, 15, 30);
const ease = (rate: number, dt: number): number => 1 - Math.exp(-dt * rate);

/** Weather on the ground: turns the air, the light and the wind, and lets things fall. */
export class Weather {
  mode: WeatherMode = 'changing';
  /** 0 calm .. 1 as bad as it gets */
  strength = 0;
  /** a flash; the thunder comes `seconds` later */
  onLightning: ((seconds: number) => void) | null = null;
  private readonly mesh: Mesh;
  private readonly base: { density: number; clouds: number; fog: number; zenith: Color; horizon: Color; sunset: Color; cloud: Color; sun: Color };
  private readonly sky: Color;
  private readonly moved = new Vector3();
  private readonly vel = new Vector3();
  private age = 0;
  private next = 6;
  private flash = 0;
  private readonly rand: () => number;
  /** flashing light can be harmful: none for people who asked for less motion */
  private readonly still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(
    readonly climate: Climate,
    air: Air,
    private readonly u: Record<string, IUniform>,
    private readonly seed: number,
    scene: Scene,
    material: (v: string, f: string, extra: object) => ShaderMaterial,
  ) {
    this.rand = mulberry32(seed ^ 0x3c6ef372);
    this.base = {
      density: air.density, clouds: air.clouds, fog: u.uFog.value as number,
      zenith: new Color(...air.zenith), horizon: new Color(...air.horizon), sunset: new Color(...air.sunset), cloud: new Color(...air.cloudColour),
      sun: (u.uSunColor.value as Color).clone(),
    };
    this.sky = new Color(...climate.sky);
    const look = LOOK[climate.kind];
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    const n = look.count;
    const seeds = new Float32Array(n * 4);
    for (let i = 0; i < n * 4; i++) seeds[i] = this.rand();
    g.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4));
    g.instanceCount = n;
    const slow = climate.kind === 'rain' && climate.fall < 4; // big, slow drops
    const tint = climate.kind === 'dust' ? this.sky.clone().multiplyScalar(1.25) : new Color(...look.colour);
    this.mesh = new Mesh(g, material(FALLING_V, FALLING_F, {
      transparent: true, depthWrite: false, side: DoubleSide,
      uniforms: {
        ...u,
        uMoved: { value: this.moved }, uVel: { value: this.vel }, uBox: { value: BOX },
        uWidth: { value: slow ? 0.018 : look.width }, uStreak: { value: slow ? 0.07 : look.streak }, uAlpha: { value: look.alpha }, uWander: { value: look.wander },
        uTint: { value: tint }, uEmbers: { value: climate.kind === 'ash' ? 1 : 0 },
      },
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.layers.set(1);
    scene.add(this.mesh);
  }

  /** Go on as another one left off. */
  resume(o: Weather): void {
    Object.assign(this, { mode: o.mode, strength: o.strength, age: o.age, next: o.next });
  }

  /** `above`: 0 on the ground .. 1 over the clouds, where the weather stays behind. */
  update(dt: number, above = 0): void {
    this.age += dt;
    const goal = this.mode === 'calm' ? 0 : this.mode === 'storm' ? 1 : spell(this.age, this.seed);
    this.strength += (goal - this.strength) * ease(this.mode === 'changing' ? 1.5 : 0.55, dt);
    if (Math.abs(goal - this.strength) < 0.002) this.strength = goal;
    const { u, base: b, climate: c } = this;
    const s = this.strength * (1 - above);
    const dust = c.kind === 'dust' || c.kind === 'ash';
    // the sky goes first, then things start to fall
    const sky = Math.min(1, s * 1.35);
    u.uDensity.value = b.density + (Math.max(b.density, 0.97) - b.density) * sky;
    (u.uZenith.value as Color).copy(b.zenith).lerp(this.sky, sky * 0.93).multiplyScalar(1 - 0.18 * sky);
    (u.uHorizon.value as Color).copy(b.horizon).lerp(this.sky, sky * 0.95);
    (u.uSunset.value as Color).copy(b.sunset).lerp(this.sky, sky * 0.8);
    (u.uCloudColor.value as Color).copy(b.cloud).lerp(this.sky, sky * 0.9);
    if (b.clouds < 0.99) u.uClouds.value = b.clouds + ((dust ? 0.3 : 0.96) - b.clouds) * sky;
    u.uFog.value = Math.exp(Math.log(b.fog) + (Math.log(1 / c.view) - Math.log(b.fog)) * sky ** 1.5);
    (u.uSunColor.value as Color).copy(b.sun).multiplyScalar(1 - (dust ? 0.72 : 0.74) * sky);
    u.uStorm.value = s;
    u.uWet.value += ((c.kind === 'rain' ? s : 0) - u.uWet.value) * ease(c.kind === 'rain' && s > u.uWet.value ? 0.25 : 0.04, dt);
    u.uBlow.value = c.kind === 'dust' ? 0.12 + 0.88 * s : c.kind === 'snow' ? 0.2 + 0.8 * s : 0;

    const breeze = 1.2 + (c.wind - 1.2) * s;
    const gust = 0.8 + 0.2 * Math.sin(this.age * 0.9) + 0.12 * Math.sin(this.age * 2.3);
    const dir = u.uDuneDir.value as Vector2;
    this.vel.set(dir.x * breeze * gust, -c.fall, dir.y * breeze * gust);
    this.moved.addScaledVector(this.vel, dt);
    for (const k of ['x', 'y', 'z'] as const) this.moved[k] = ((this.moved[k] % BOX[k]) + BOX[k]) % BOX[k];
    u.uWind.value = breeze * gust;
    u.uSway.value += dt * (0.9 + 0.13 * breeze);
    this.mesh.visible = s > 0.12;

    // lightning
    this.flash *= Math.exp(-dt * 7);
    if (c.lightning && s > 0.6 && !this.still) {
      this.next -= dt;
      if (this.next < 0) {
        this.next = 7 + 12 * this.rand();
        this.flash = 1;
        const a = this.rand() * Math.PI * 2;
        (u.uBolt.value as Vector3).set(Math.cos(a), Math.sin(a), this.rand());
        this.onLightning?.(0.7 + 3.5 * this.rand());
      }
    }
    u.uFlash.value = this.flash;
  }

  /** 0..1 for the sound of the wind. */
  get wind(): number {
    return Math.min(1, this.base.density) * (0.55 + 0.45 * this.strength) + 0.5 * this.strength * (this.climate.wind / 22);
  }

  get rain(): number {
    return this.climate.kind === 'rain' ? Math.max(0, this.strength - 0.12) * Math.min(1, 0.35 + this.climate.fall / 12) : 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }
}
