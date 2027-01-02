import { Group, LinearMipmapLinearFilter, Matrix3, Matrix4, PerspectiveCamera, Quaternion, Texture, Vector3, type Points, type Ray, type ShaderMaterial, type WebGLRenderer } from 'three';
import { loadPicture } from '../data/shapes';
import { HIDDEN_STARS } from '../gen/hidden';
import { ACROSS, ANDROMEDA_STARS, fromAndromeda, MIDDLE, RADIUS, toAndromeda, UP } from '../gen/andromeda';
import { mulberry32 } from '../gen/rng';
import { makeStar, selectSectors, SECTOR_STAR_BUDGET, type GenStar } from '../gen/sectors';
import { GalaxyGlow, glsl, type GlowKind } from './galaxyGlow';
import type { Marked } from './labels';
import { SectorLayer } from './sectorLayer';
import { createStarPoints, STREAM_MAG_LIMIT } from './starMaterial';
import { StarField } from './starField';

/** Andromeda from within. From far away it is a picture (galaxyLayer.ts); close to it, that gives way to the same three
 *  things the Milky Way is made of: the glow of its disc, a field of specks, and single stars around the camera. They
 *  are all worked out as if Andromeda lay where the Milky Way is, and turned into place at the end. */

/** Half the width of the map: as far as the picture reaches, pc. */
const HALF = 1.2 * RADIUS;
/** Distances from the middle between which the picture takes over, pc. */
const NEAR = 21_000;
const FAR = 37_000;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** 1 in Andromeda .. 0 so far out that its picture shows it. `d`: distance from its middle, pc. */
export const within = (d: number): number => 1 - smooth(NEAR, FAR, d);
/** The two stars are marked from this near, pc. */
export const MARKED_PC = 150_000;

/** The real picture, sharpened with clouds and dust that it is too coarse to show. */
const MAP = /* glsl */ `
precision highp sampler3D;
uniform sampler3D uNoise;
uniform sampler2D tPic;
varying vec2 vUv;
float n3(vec2 p, float cell, float layer) { return texture(uNoise, vec3(p / cell / 6.0, layer)).r; }
float ridge(vec2 p, float cell, float layer) { return texture(uNoise, vec3(p / cell / 6.0, layer)).g; }
vec3 seen(vec2 g, float soft) {
  vec3 c = textureLod(tPic, g / ${glsl(2 * HALF)} + 0.5, soft).rgb;
  return -log(1.0 - min(c, 0.985)) * 0.8;
}
float blueOf(vec3 c) { return max(0.0, c.b - 0.66 * c.r); }
void main() {
  vec2 g = (vUv * 2.0 - 1.0) * ${glsl(HALF)};
  vec2 bend = vec2(n3(g, 1300.0, 0.13) + 0.5 * n3(g, 420.0, 0.4), n3(g, 1300.0, 0.57) + 0.5 * n3(g, 420.0, 0.9)) - 0.75;
  vec2 q = g + bend * 1000.0 * smoothstep(1500.0, 6000.0, length(g));
  float R = max(length(q), 1.0);
  vec2 out2 = q / R;
  // soft, as the real picture is drawn out to one side and holds stars of our own galaxy
  float ring = 0.5 * blueOf(seen(q, 3.0)) + 0.5 * blueOf(seen(q, 4.0));
  ring = clamp(ring * 2.6, 0.0, 1.3);
  float beyond = clamp(1.3 * (blueOf(seen(q + out2 * 1100.0, 4.0)) + blueOf(seen(q + out2 * 700.0, 4.0))), 0.0, 1.3);
  // clouds are drawn out along the way everything turns
  float w = log(R / 9000.0) / 0.2;
  vec2 u = vec2(cos(w) * g.x + sin(w) * g.y, -sin(w) * g.x + cos(w) * g.y);
  float big = n3(u, 1200.0, 0.31), mid = n3(u, 480.0, 0.72), small = n3(g, 150.0, 0.05), web = ridge(u, 900.0, 0.44), fine = ridge(g, 330.0, 0.86);
  float clump = smoothstep(0.3, 0.75, 0.5 * big + 0.35 * mid + 0.25 * small);
  float young = ring * (0.2 + 1.9 * clump * clump);
  young += 2.4 * ring * smoothstep(0.62, 0.84, 0.55 * small + 0.5 * n3(g + 700.0, 90.0, 0.63)) * smoothstep(0.35, 0.7, big);
  float pink = 1.3 * smoothstep(0.64, 0.84, 0.5 * n3(g, 110.0, 0.21) + 0.55 * mid) * ring * ring;
  // dust lies along the inner edge of the ring and in feathers all over the disc
  float env = smoothstep(1800.0, 5200.0, R) * (1.0 - smoothstep(14000.0, 20000.0, R));
  float lane = max(0.0, beyond - 0.35 * ring);
  float dust = lane * (0.5 + 1.6 * fine * web) + env * 1.1 * smoothstep(0.58, 0.92, 0.65 * web + 0.45 * fine) * (0.55 + ring);
  // two dark spirals wind out of the middle
  float turn = atan(g.y, g.x) * 2.0 - log(R / 2000.0) * 7.0 + 2.5 * (mid - 0.5);
  dust += 0.5 * pow(0.5 + 0.5 * cos(turn), 7.0) * smoothstep(700.0, 2200.0, R) * (1.0 - smoothstep(6000.0, 8500.0, R)) * (0.4 + fine);
  float old = 0.34 + 0.5 * big + 0.25 * mid + 0.2 * ring;
  float rim = 1.0 - smoothstep(15500.0, 21500.0, length(g));
  gl_FragColor = vec4(vec3(young * 0.55, pink * 0.8, dust * 0.6) * rim, old * 0.5 * rim);
}
`;

const kind = (picture: Texture): GlowKind => ({
  map: MAP, picture, half: HALF, edge: 22_000, deep: 2600, fall: 5300, share: within,
  // a round, wide bulge, bigger than ours
  middle: /* glsl */ `
vec3 middle(vec3 p, float h) {
  float r = length(vec3(p.x, p.y * 1.35, p.z));
  return vec3(1.0, 0.8, 0.57) * (1.5 * exp(-r / 1000.0) + 2.6 * exp(-r / 300.0)) * (1.0 - smoothstep(1700.0, 2600.0, h));
}
`,
});

const TURN = new Matrix4().makeBasis(new Vector3(...ACROSS), new Vector3(...UP), new Vector3(...ACROSS).cross(new Vector3(...UP)));
const WAY = new Quaternion().setFromRotationMatrix(TURN);
const BACK = WAY.clone().invert();

/** How the two stars are marked while they are not selected. */
export const MARKS: readonly Marked[] = ANDROMEDA_STARS.map((s) => ({ id: s.id, name: s.name!, type: 'world', pos: s.pos, radiusPc: 0.01 }));

const COMPANY = 1100;

export class Andromeda {
  /** everything in it; add it to the main scene */
  readonly group = new Group();
  private readonly glow: GalaxyGlow;
  private readonly field: StarField;
  readonly stars: SectorLayer;
  private readonly two: Points[];
  /** the camera as it would stand in the Milky Way */
  private readonly eye = new PerspectiveCamera();
  /** 0..1: how much the view from within is what you see */
  share = 0;
  /** 0..1: how far into the disc it is; above it the sky is as full of galaxies as it is outside */
  deep = 0;

  static async load(pixelRatio: number): Promise<Andromeda> {
    const t = new Texture(await loadPicture('NGC0224'));
    t.minFilter = LinearMipmapLinearFilter;
    t.needsUpdate = true;
    return new Andromeda(t, pixelRatio);
  }

  private constructor(picture: Texture, pixelRatio: number) {
    this.glow = new GalaxyGlow(kind(picture));
    this.field = new StarField(pixelRatio, this.glow.lightThrough, { map: this.glow.above, width: 2 * HALF });
    this.field.place(new Matrix3().setFromMatrix4(TURN));
    this.stars = new SectorLayer(pixelRatio, undefined, (cam) => selectSectors(cam, SECTOR_STAR_BUDGET, -1));
    // its stars are laid out round our own galaxy's middle
    this.stars.group.quaternion.copy(WAY);
    this.stars.group.position.set(...toAndromeda([0, 0, 0]));
    this.two = [...ANDROMEDA_STARS, ...HIDDEN_STARS.filter((s) => s.galaxy)].map((s) => {
      const p = createStarPoints({ pos: new Float32Array(3), bpRpQ: Uint8Array.of(Math.round(((s.bpRp + 0.5) / 4.5) * 255)), absMagQ: Uint8Array.of(Math.round((s.absMag + 10) * 10)) }, { pixelRatio, magLimit: STREAM_MAG_LIMIT });
      p.position.set(...s.pos);
      return p;
    });
    // a few old stars keep Cassia company up there, where there are hardly any
    const rand = mulberry32(0xca551a);
    const n = COMPANY;
    const [pos, bpRpQ, absMagQ] = [new Float32Array(n * 3), new Uint8Array(n), new Uint8Array(n)];
    for (let i = 0; i < n; i++) {
      const s = makeStar(0.6 + 0.6 * rand(), rand() < 0.45, rand);
      const r = 4 + 260 * rand() ** 0.6;
      const z = rand() * 2 - 1;
      const a = rand() * Math.PI * 2;
      const f = Math.sqrt(1 - z * z);
      pos.set([r * f * Math.cos(a), r * z, r * f * Math.sin(a)], i * 3);
      bpRpQ[i] = Math.round(((s.bpRp + 0.5) / 4.5) * 255);
      absMagQ[i] = Math.round((s.absMag + 10) * 10);
    }
    const old = createStarPoints({ pos, bpRpQ, absMagQ }, { pixelRatio, magLimit: STREAM_MAG_LIMIT });
    old.position.set(...ANDROMEDA_STARS[0].pos);
    this.two.push(old);
    this.group.add(this.glow.group, this.field.group, this.stars.group, ...this.two);
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    this.glow.setSize(width, height, pixelRatio);
    this.field.setPixelRatio(pixelRatio);
    this.stars.setPixelRatio(pixelRatio);
    for (const p of this.two) (p.material as ShaderMaterial).uniforms.uPixelRatio.value = pixelRatio;
  }
  setDensity(k: number): void {
    this.field.setDensity(k);
  }

  /** `haze`: brightness of the glow, 0..1 */
  update(camera: PerspectiveCamera, haze = 1): void {
    const d = camera.position.distanceTo(new Vector3(...MIDDLE));
    this.at.copy(camera.position);
    this.share = within(d);
    this.group.visible = this.share > 0;
    if (!this.share) return;
    const eye = this.eye;
    eye.position.set(...fromAndromeda(camera.position.toArray()));
    eye.quaternion.copy(camera.quaternion).premultiply(BACK);
    eye.projectionMatrix.copy(camera.projectionMatrix);
    eye.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    this.deep = this.share * (1 - smooth(1200, 4800, Math.abs(eye.position.y)));
    this.glow.update(eye, haze);
    this.field.show(this.share);
    this.field.update(eye, 0);
    this.stars.update(eye);
  }

  /** Single stars near the camera. */
  get near(): number {
    const [x, y, z] = ANDROMEDA_STARS[0].pos;
    const seen = Math.hypot(this.at.x - x, this.at.y - y, this.at.z - z) < 600 ? COMPANY : 0;
    return this.stars.shownStarCount + seen;
  }
  private readonly at = new Vector3();

  /** Call before the main scene is drawn. */
  render(renderer: WebGLRenderer): void {
    if (this.share) this.glow.render(renderer, this.eye);
  }
}

/** The one of the two that is pointed at. */
export function pickWorld(ray: Ray, maxAngle: number): GenStar | null {
  let best: GenStar | null = null;
  let least = maxAngle;
  const to = new Vector3();
  for (const s of ANDROMEDA_STARS) {
    const d = to.set(...s.pos).sub(ray.origin).length();
    if (d > MARKED_PC) continue;
    const a = to.angleTo(ray.direction);
    if (a < least) [best, least] = [s, a];
  }
  return best;
}


/** From one of the two, the direction to look in to have Andromeda's middle beside it. */
export function galaxyBeside(star: GenStar): Vector3 {
  const to = new Vector3(...MIDDLE).sub(new Vector3(...star.pos)).normalize();
  return to.addScaledVector(new Vector3(0, 1, 0).cross(to).normalize(), 0.35).normalize();
}
