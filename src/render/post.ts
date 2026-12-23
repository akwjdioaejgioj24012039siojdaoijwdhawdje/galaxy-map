import {
  AdditiveBlending, LinearFilter, Mesh, NoBlending, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, SRGBColorSpace, Vector2, WebGLRenderTarget, type Texture, type WebGLRenderer,
} from 'three';

/** The finishing touches on every picture: a soft glow around what is bright, smooth edges, a little contrast and fine
 *  grain that keeps dark gradients from showing steps. */
export interface Look {
  /** strength of the glow */
  glow: number;
  /** brightness (0..1) above which things glow */
  from: number;
  /** only small bright things glow, not wide haze */
  points: boolean;
  /** 0..1: how much stronger the contrast is */
  contrast: number;
  /** smooth the edges of solid things (points of light don't need it) */
  smooth: boolean;
}
export const LOOKS = {
  galaxy: { glow: 1.1, from: 0.2, points: true, contrast: 0, smooth: false },
  space: { glow: 0.8, from: 0.62, points: false, contrast: 0.12, smooth: true },
  ground: { glow: 0.5, from: 0.8, points: false, contrast: 0.22, smooth: true },
} as const satisfies Record<string, Look>;
export type LookName = keyof typeof LOOKS;

/** Smallest picture of the glow: each is half the size of the one before, starting at a quarter. */
export const STEPS = 5;
/** Larger pictures than this (photos) go without smooth edges: they are fine enough, and it would take a lot of memory. */
const MAX_SMOOTH = 9e6;
const SAMPLES = 4;

/** Sizes of the glow pictures for a drawing of w × h. */
export function glowSizes(w: number, h: number): [number, number][] {
  return Array.from({ length: STEPS }, (_, i) => [Math.max(1, Math.round(w / 4 / 2 ** i)), Math.max(1, Math.round(h / 4 / 2 ** i))]);
}

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;
/** A quarter of the size: four reads between pixels take in all sixteen, so that not even the smallest star is missed. */
const BRIGHT = /* glsl */ `
uniform sampler2D tMap;
uniform vec2 uTexel;
uniform float uFrom;
varying vec2 vUv;
uniform float uPoints;
vec3 read(vec2 at) { return texture2D(tMap, vUv + at * uTexel).rgb; }
vec3 lit(vec3 c, vec3 around) {
  c = max(c - around, 0.0);
  float m = max(c.r, max(c.g, c.b));
  return c * smoothstep(uFrom, uFrom + 0.3, m);
}
void main() {
  vec3 a = read(vec2(-1.0)), b = read(vec2(1.0, -1.0)), c = read(vec2(-1.0, 1.0)), d = read(vec2(1.0));
  // haze is as bright all round: only what stands out from it glows
  vec3 around = uPoints * min(min(min(a, b), min(c, d)), min(min(read(vec2(-5.0, 0.0)), read(vec2(5.0, 0.0))), min(read(vec2(0.0, -5.0)), read(vec2(0.0, 5.0)))));
  gl_FragColor = vec4(0.25 * (lit(a, around) + lit(b, around) + lit(c, around) + lit(d, around)), 1.0);
}
`;
const DOWN = /* glsl */ `
uniform sampler2D tMap;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(tMap, vUv) * 4.0;
  c += texture2D(tMap, vUv + uTexel) + texture2D(tMap, vUv - uTexel);
  c += texture2D(tMap, vUv + vec2(uTexel.x, -uTexel.y)) + texture2D(tMap, vUv - vec2(uTexel.x, -uTexel.y));
  gl_FragColor = c / 8.0;
}
`;
const UP = /* glsl */ `
uniform sampler2D tMap;
uniform vec2 uTexel;
uniform float uGain;
varying vec2 vUv;
void main() {
  vec2 d = uTexel;
  vec3 c = texture2D(tMap, vUv).rgb * 4.0;
  c += 2.0 * (texture2D(tMap, vUv + vec2(d.x, 0.0)).rgb + texture2D(tMap, vUv - vec2(d.x, 0.0)).rgb + texture2D(tMap, vUv + vec2(0.0, d.y)).rgb + texture2D(tMap, vUv - vec2(0.0, d.y)).rgb);
  c += texture2D(tMap, vUv + d).rgb + texture2D(tMap, vUv - d).rgb + texture2D(tMap, vUv + vec2(d.x, -d.y)).rgb + texture2D(tMap, vUv - vec2(d.x, -d.y)).rgb;
  gl_FragColor = vec4(c / 16.0 * uGain, 1.0);
}
`;
const FINISH = /* glsl */ `
uniform sampler2D tMap;
uniform sampler2D tGlow;
uniform float uGlow;
uniform float uContrast;
varying vec2 vUv;
void main() {
  vec3 c = min(texture2D(tMap, vUv).rgb, 1.0);
  vec3 g = texture2D(tGlow, vUv).rgb * uGlow;
  c += (1.0 - exp(-g)) * (1.0 - c);
  c = mix(c, c * c * (3.0 - 2.0 * c), uContrast);
  vec2 p = vUv - 0.5;
  c *= 1.0 - 0.32 * uContrast * smoothstep(0.12, 0.5, dot(p, p));
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  gl_FragColor = vec4(c + (n - 0.5) / 255.0, 1.0);
}
`;

export class Post {
  /** 0 off, 1 without smooth edges, 2 everything */
  level = 2;
  private target: WebGLRenderTarget | null = null;
  private smooth = false;
  private readonly chain: WebGLRenderTarget[] = [];
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad = new Mesh(new PlaneGeometry(2, 2));
  private readonly bright = pass(BRIGHT, { uFrom: { value: 1 }, uPoints: { value: 0 } });
  private readonly down = pass(DOWN);
  private readonly up = pass(UP, { uGain: { value: 1 } }, true);
  private readonly finish = pass(FINISH, { tGlow: { value: null }, uGlow: { value: 1 }, uContrast: { value: 0 } });
  private readonly size = new Vector2();
  private busy = false;

  constructor(private readonly renderer: WebGLRenderer) {
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** Everything `draw` puts on the canvas, finished as `look` says. */
  view(name: LookName, draw: () => void): void {
    const r = this.renderer;
    if (this.level < 1 || this.busy || r.getRenderTarget()) return draw();
    const look: Look = LOOKS[name];
    r.getDrawingBufferSize(this.size);
    this.fit(this.size.x, this.size.y, look.smooth && this.level > 1);
    const target = this.target!;
    this.busy = true;
    try {
      r.setRenderTarget(target);
      draw();
      this.glow(target.texture, look);
    } finally {
      this.busy = false;
      r.setRenderTarget(null);
    }
    const u = this.finish.uniforms;
    u.tGlow.value = this.chain[0].texture;
    u.uGlow.value = look.glow;
    u.uContrast.value = look.contrast;
    this.run(this.finish, target.texture, target.width, target.height, null);
  }

  private glow(from: Texture, look: Look): void {
    const c = this.chain;
    this.bright.uniforms.uFrom.value = look.from;
    this.bright.uniforms.uPoints.value = look.points ? 1 : 0;
    this.run(this.bright, from, this.size.x, this.size.y, c[0]);
    for (let i = 1; i < STEPS; i++) this.run(this.down, c[i - 1].texture, c[i - 1].width, c[i - 1].height, c[i]);
    for (let i = STEPS - 1; i > 0; i--) this.run(this.up, c[i].texture, c[i].width, c[i].height, c[i - 1]);
  }

  private run(material: ShaderMaterial, from: Texture, w: number, h: number, to: WebGLRenderTarget | null): void {
    const r = this.renderer;
    const clear = r.autoClear;
    r.autoClear = false; // each pass fills or adds to its picture
    material.uniforms.tMap.value = from;
    (material.uniforms.uTexel.value as Vector2).set(1 / w, 1 / h);
    this.quad.material = material;
    r.setRenderTarget(to);
    r.render(this.scene, this.camera);
    r.autoClear = clear;
  }

  private fit(w: number, h: number, smooth: boolean): void {
    if (w * h > MAX_SMOOTH) smooth = false;
    if (this.target && this.target.width === w && this.target.height === h && this.smooth === smooth) return;
    this.dispose();
    this.smooth = smooth;
    this.target = new WebGLRenderTarget(w, h, { samples: smooth ? SAMPLES : 0, depthBuffer: true, colorSpace: SRGBColorSpace, minFilter: LinearFilter, magFilter: LinearFilter });
    // three.js writes screen colours only to the canvas, and to targets it takes for a headset's. All shaders here are
    // made for screen colours.
    this.target.texture.internalFormat = 'RGBA8'; // no conversion on the way in or out
    (this.target as { isXRRenderTarget?: boolean }).isXRRenderTarget = true;
    this.chain.push(...glowSizes(w, h).map(([a, b]) => new WebGLRenderTarget(a, b, { depthBuffer: false })));
  }

  /** Lets go of the memory; the next picture takes new. */
  dispose(): void {
    this.target?.dispose();
    this.target = null;
    for (const t of this.chain.splice(0)) t.dispose();
  }
}

function pass(fragmentShader: string, uniforms: Record<string, { value: unknown }> = {}, add = false): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: VERT,
    fragmentShader,
    uniforms: { tMap: { value: null }, uTexel: { value: new Vector2() }, ...uniforms },
    blending: add ? AdditiveBlending : NoBlending,
    depthTest: false,
    depthWrite: false,
  });
}
