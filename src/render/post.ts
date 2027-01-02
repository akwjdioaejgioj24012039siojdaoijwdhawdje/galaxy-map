import { depthBack } from './depth';
import {
  AdditiveBlending, DepthTexture, FloatType, HalfFloatType, LinearFilter, Matrix3, Matrix4, Mesh, NoBlending, OrthographicCamera, PlaneGeometry, Quaternion, Scene, ShaderMaterial, SRGBColorSpace, Vector2, WebGLRenderTarget, type PerspectiveCamera, type Texture, type WebGLRenderer,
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
  /** 0..1: how far faint things sink into black; bright ones stay as they are */
  deep: number;
  /** smooth the edges of solid things (points of light don't need it) */
  smooth: boolean;
  /** what dark and bright parts are multiplied by */
  shade: [number, number, number];
  light: [number, number, number];
  /** 0..1: how much pale colours are strengthened */
  vivid: number;
  /** 0..1: how much glaring greens are calmed */
  calm: number;
}

/** Sharp at one distance, blurred in front of it and behind it. For photos. */
export interface Lens {
  /** 0..1 */
  blur: number;
  /** the place in the picture that is sharp, 0..1 from the lower left */
  x: number;
  y: number;
  /** the camera's far limit, needed to read distances */
  far: number;
  /** more samples, for a picture that is kept */
  fine: boolean;
}
/** A sun in the picture that throws shafts of light past whatever stands in front of it. */
export interface Shafts {
  /** its place, 0..1 from the lower left; it may lie outside the picture */
  x: number;
  y: number;
  /** 0..1 */
  strength: number;
  /** how quickly they fade away from it; air carries them far, space hardly */
  fade?: number;
}

/** What smears when the camera turns or races ahead, as it does on film. */
export interface Motion {
  camera: PerspectiveCamera;
  /** how much turning smears, 0..1 */
  turn: number;
  /** how much speed smears, 0..1 */
  rush: number;
  /** the middle stays sharp, out to this far (1: the edge) */
  keep: number;
}
export const LOOKS = {
  galaxy: { glow: 1.1, from: 0.2, points: true, contrast: 0.06, deep: 0.7, smooth: false, shade: [0.95, 0.99, 1.08], light: [1.01, 1, 0.98], vivid: 0.24, calm: 0 },
  space: { glow: 0.8, from: 0.62, points: false, contrast: 0.2, deep: 0.5, smooth: true, shade: [0.92, 0.99, 1.1], light: [1.04, 1.01, 0.96], vivid: 0.18, calm: 0 },
  /** Earth: closer to a photograph, without a tint of its own */
  earth: { glow: 0.45, from: 0.85, points: false, contrast: 0.2, deep: 0, smooth: true, shade: [0.97, 0.995, 1.035], light: [1.005, 1, 0.985], vivid: -0.1, calm: 0.3 },
  ground: { glow: 0.5, from: 0.8, points: false, contrast: 0.3, deep: 0, smooth: true, shade: [0.9, 0.99, 1.14], light: [1.06, 1.01, 0.93], vivid: 0.08, calm: 0.45 },
} as const satisfies Record<string, Look>;
export type LookName = keyof typeof LOOKS;
/** A look on its way to another one, so that nothing changes where one place meets the next. */
export function blend(a: Look, b: Look, k: number): Look {
  const m = (x: number, y: number): number => x + (y - x) * k;
  const m3 = (x: Look['shade'], y: Look['shade']): Look['shade'] => [m(x[0], y[0]), m(x[1], y[1]), m(x[2], y[2])];
  return { glow: m(a.glow, b.glow), from: m(a.from, b.from), points: a.points, contrast: m(a.contrast, b.contrast), deep: m(a.deep, b.deep), smooth: a.smooth, shade: m3(a.shade, b.shade), light: m3(a.light, b.light), vivid: m(a.vivid, b.vivid), calm: m(a.calm, b.calm) };
}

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
const FOCUS_V = /* glsl */ `
uniform sampler2D tDepth;
uniform vec2 uFocus;
uniform float uFar;
varying vec2 vUv;
flat varying float vSharp;
float away(vec2 at) {
  float d = texture2D(tDepth, at).r;
  return d >= 1.0 ? uFar : ${depthBack('d', 'uFar')};
}
void main() {
  vUv = uv;
  // the nearest of a few reads, so that thin things can be hit
  vec2 e = vec2(0.004, 0.006);
  vSharp = max(0.3, min(away(uFocus), min(min(away(uFocus + e), away(uFocus - e)), min(away(uFocus + vec2(e.x, -e.y)), away(uFocus - vec2(e.x, -e.y))))));
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;
/** Each pixel gathers those around it whose own blur reaches this far. */
const FOCUS_F = /* glsl */ `
uniform sampler2D tMap;
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform float uFar;
uniform float uMost; // widest blur, pixels
uniform float uTaps;
varying vec2 vUv;
flat varying float vSharp;
float away(vec2 at) {
  float d = texture2D(tDepth, at).r;
  return d >= 1.0 ? uFar : ${depthBack('d', 'uFar')};
}
float blurAt(float d) { return uMost * clamp(abs(1.0 - vSharp / max(d, 0.05)), 0.0, 1.0); }
void main() {
  float here = away(vUv);
  float mine = blurAt(here);
  vec3 sum = texture2D(tMap, vUv).rgb;
  float all = 1.0;
  float turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  for (int i = 0; i < 96; i++) {
    if (float(i) >= uTaps) break;
    float r = sqrt((float(i) + 0.5) / uTaps) * uMost;
    float a = turn + float(i) * 2.39996;
    vec2 at = vUv + vec2(cos(a), sin(a)) * r * uTexel;
    float d = away(at);
    float b = blurAt(d);
    // what lies behind doesn't spill over sharp things in front of it
    if (d > here) b = min(b, mine * 2.0);
    vec3 c = texture2D(tMap, at).rgb;
    float m = max(c.r, max(c.g, c.b));
    float w = smoothstep(r - 1.0, r + 1.0, b) * (1.0 + 3.0 * m * m * m * m); // small lights open into discs
    sum += c * w;
    all += w;
  }
  gl_FragColor = vec4(sum / all, 1.0);
}
`;
/** Light smeared away from the sun: dark things in front of it leave dark lanes. Drawn small. */
const SHAFTS = /* glsl */ `
uniform sampler2D tMap;
uniform vec2 uSunAt;
uniform float uWide; // width over height
uniform float uFade;
varying vec2 vUv;
void main() {
  vec2 way = uSunAt - vUv;
  // only the last stretch counts, so spend every look there
  float from = max(0.0, 1.0 - 0.42 / max(length(way * vec2(uWide, 1.0)), 1e-3));
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 28; i++) {
    float t = mix(from, 1.0, (float(i) + 0.5) / 28.0);
    vec2 at = vUv + way * t;
    vec2 off = (at - uSunAt) * vec2(uWide, 1.0);
    vec2 in_ = step(vec2(0.0), at) * step(at, vec2(1.0));
    // only what shines near the sun, not every bright thing on the way
    sum += texture2D(tMap, at).rgb * exp(-dot(off, off) * 22.0) * (0.25 + 0.75 * t) * in_.x * in_.y;
  }
  vec2 far = way * vec2(uWide, 1.0);
  gl_FragColor = vec4(sum / 28.0 * (1.0 - from) * exp(-dot(far, far) * uFade), 1.0);
}
`;
const FINISH = /* glsl */ `
uniform sampler2D tMap;
uniform sampler2D tGlow;
uniform float uGlow;
uniform float uContrast;
uniform float uDeep;
uniform vec3 uShade;
uniform vec3 uLight;
uniform float uVivid;
uniform float uCalm;
uniform sampler2D tShafts;
uniform float uShafts;
uniform float uSmear;  // 0: nothing moves
uniform mat3 uBack;    // from this view to the one a moment ago
uniform vec4 uLens;    // how the camera projects: scale x, y and shift x, y
uniform float uRush, uKeep;
varying vec2 vUv;
uniform vec2 uTexel;
uniform float uEdges;
/** Steps along an edge are smoothed by looking along it: cheap enough for a phone, where extra samples aren't. */
vec3 even(vec3 m) {
  vec3 k = vec3(0.299, 0.587, 0.114);
  float nw = dot(texture2D(tMap, vUv + vec2(-1.0, 1.0) * uTexel).rgb, k), ne = dot(texture2D(tMap, vUv + uTexel).rgb, k);
  float sw = dot(texture2D(tMap, vUv - uTexel).rgb, k), se = dot(texture2D(tMap, vUv + vec2(1.0, -1.0) * uTexel).rgb, k), o = dot(m, k);
  float lo = min(o, min(min(nw, ne), min(sw, se))), hi = max(o, max(max(nw, ne), max(sw, se)));
  if (hi - lo < max(0.03, hi * 0.1)) return m;
  vec2 way = vec2(sw + se - nw - ne, nw + sw - ne - se);
  float small = 1.0 / (min(abs(way.x), abs(way.y)) + max((nw + ne + sw + se) * 0.03, 0.008));
  way = clamp(way * small, -8.0, 8.0) * uTexel;
  vec3 a = 0.5 * (texture2D(tMap, vUv - way / 6.0).rgb + texture2D(tMap, vUv + way / 6.0).rgb);
  vec3 b = 0.5 * a + 0.25 * (texture2D(tMap, vUv - way * 0.5).rgb + texture2D(tMap, vUv + way * 0.5).rgb);
  float l = dot(b, k);
  return l < lo || l > hi ? a : b;
}
vec2 smear() {
  vec2 at = vUv * 2.0 - 1.0;
  vec3 before = uBack * vec3((at + uLens.zw) / uLens.xy, -1.0);
  vec2 was = before.xy * uLens.xy / max(-before.z, 0.1) - uLens.zw;
  float r = length(at);
  vec2 v = ((at - was) * uSmear + at * uRush) * 0.5 * smoothstep(uKeep, uKeep + 0.45, r);
  float l = length(v);
  return v * min(1.0, 0.03 / max(l, 1e-5));
}
void main() {
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 c = min(texture2D(tMap, vUv).rgb, 1.0);
  if (uEdges > 0.0) c = mix(c, min(even(c), 1.0), uEdges);
  if (uSmear > 0.0) {
    vec2 v = smear();
    if (dot(v, v) > 4e-7) {
      for (int i = 0; i < 9; i++) c += min(texture2D(tMap, vUv + v * ((float(i) + n) / 9.0 - 0.5)).rgb, 1.0);
      c *= 0.1;
    }
  }
  vec3 g = texture2D(tGlow, vUv).rgb * uGlow;
  c += (1.0 - exp(-g)) * (1.0 - c);
  if (uShafts > 0.0) c += (1.0 - exp(-texture2D(tShafts, vUv).rgb * uShafts)) * (1.0 - c);
  // greens that glare
  float over = max(0.0, c.g - max(c.r, c.b)) * uCalm;
  c += over * vec3(0.3, -0.7, 0.1);
  // pale colours grow stronger, strong ones stay
  float grey = dot(c, vec3(0.3, 0.55, 0.15));
  float high = max(c.r, max(c.g, c.b));
  float full = (high - min(c.r, min(c.g, c.b))) / max(high, 1e-3);
  c = max(mix(vec3(grey), c, 1.0 + uVivid * (1.0 - full)), 0.0);
  c *= mix(uShade, uLight, smoothstep(0.08, 0.7, grey));
  c = min(c, 1.0);
  // a film curve: dark parts sink a little, bright ones roll off softly
  c = mix(c, c * c * (3.0 - 2.0 * c), uContrast);
  // like the eye on a clear night: what is faint sinks into black, what is bright stays. By the strongest colour, so that none turns into another
  high = max(c.r, max(c.g, c.b));
  c *= mix(1.0, (high + 0.004) / (high + 0.13 * (1.0 - high) + 0.004), uDeep);
  vec2 p = vUv - 0.5;
  c *= 1.0 - 0.32 * uContrast * smoothstep(0.12, 0.5, dot(p, p));
  gl_FragColor = vec4(c + (n - 0.5) / 255.0, 1.0);
}
`;

export class Post {
  /** 0 only even edges and colours, no glow; 1 everything, with edges evened out afterwards; 2 everything, with edges drawn four times as fine */
  level = 2;
  /** set while a view is taken through a lens with a focus */
  lens: Lens | null = null;
  /** set to be handed the next picture before the glow and the colour changes, 16-bit floats, bottom row first */
  onRaw: ((data: Uint16Array, width: number, height: number) => void) | null = null;
  /** set before or while a picture is drawn */
  sun: Shafts | null = null;
  motion: Motion | null = null;
  /** what the light of this place does to dark and bright parts, on top of the look */
  mood: { shade: [number, number, number]; light: [number, number, number] } | null = null;
  private readonly still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly before = new Quaternion();
  private beforeAt = 0;
  private beforeCamera: PerspectiveCamera | null = null;
  private readonly turned = new Quaternion();
  private readonly m4 = new Matrix4();
  private rays: WebGLRenderTarget | null = null;
  private deep = false;
  private soft: WebGLRenderTarget | null = null;
  private target: WebGLRenderTarget | null = null;
  private smooth = false;
  private readonly chain: WebGLRenderTarget[] = [];
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad = new Mesh(new PlaneGeometry(2, 2));
  private readonly bright = pass(BRIGHT, { uFrom: { value: 1 }, uPoints: { value: 0 } });
  private readonly down = pass(DOWN);
  private readonly up = pass(UP, { uGain: { value: 1 } }, true);
  private readonly finish = pass(FINISH, { tGlow: { value: null }, uGlow: { value: 1 }, uContrast: { value: 0 }, uDeep: { value: 0 }, uShade: { value: null }, uLight: { value: null }, uVivid: { value: 0 }, uCalm: { value: 0 }, tShafts: { value: null }, uShafts: { value: 0 }, uSmear: { value: 0 }, uBack: { value: new Matrix3() }, uLens: { value: [1, 1, 0, 0] }, uRush: { value: 0 }, uKeep: { value: 0 }, uEdges: { value: 0 } });
  private readonly shafts = pass(SHAFTS, { uSunAt: { value: new Vector2() }, uWide: { value: 1 }, uFade: { value: 1 } });
  private readonly focus = pass(FOCUS_F, { tDepth: { value: null }, uFocus: { value: new Vector2() }, uFar: { value: 1 }, uMost: { value: 0 }, uTaps: { value: 30 } }, false, FOCUS_V);
  private readonly size = new Vector2();
  private busy = false;

  constructor(private readonly renderer: WebGLRenderer) {
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** Everything `draw` puts on the canvas, finished as `look` says. `up`: 0..1, how near the edge of space it is seen from. */
  view(name: LookName, draw: () => void, up = 0): void {
    const r = this.renderer;
    const lens = (name === 'ground' || name === 'earth') && this.lens && this.lens.blur > 0 ? this.lens : null;
    const look: Look = up > 0 ? blend(LOOKS[name], LOOKS.space, up) : LOOKS[name];
    const plain = this.level < 1 && !lens && !this.onRaw;
    if (this.busy || r.getRenderTarget()) return draw();
    this.sun = this.motion = this.mood = null;
    r.getDrawingBufferSize(this.size);
    this.fit(this.size.x, this.size.y, look.smooth && this.level > 1, !!lens);
    const target = this.target!;
    let picture = target;
    this.busy = true;
    try {
      r.setRenderTarget(target);
      draw();
      if (lens) this.blur(target, (picture = this.soft!), lens);
      if (this.onRaw) {
        const { width, height } = picture;
        const data = new Uint16Array(width * height * 4);
        r.readRenderTargetPixels(picture, 0, 0, width, height, data);
        this.onRaw(data, width, height);
      }
      if (!plain) this.glow(picture.texture, look);
    } finally {
      this.busy = false;
      r.setRenderTarget(null);
    }
    const u = this.finish.uniforms;
    u.tGlow.value = this.chain[0].texture;
    u.uGlow.value = plain ? 0 : look.glow;
    u.uEdges.value = look.smooth && !this.smooth && name !== 'space' ? 1 - up : 0;
    u.uContrast.value = look.contrast;
    u.uDeep.value = look.deep;
    const mood = this.mood as Post['mood'];
    u.uShade.value = mood ? look.shade.map((v, i) => v * mood.shade[i]) : look.shade;
    u.uLight.value = mood ? look.light.map((v, i) => v * mood.light[i]) : look.light;
    u.uShafts.value = plain ? 0 : this.light(look);
    u.tShafts.value = this.rays?.texture ?? null;
    if (plain) this.motion = null;
    this.move();
    u.uVivid.value = look.vivid;
    u.uCalm.value = look.calm;
    this.run(this.finish, picture.texture, picture.width, picture.height, null);
  }

  /** Shafts of light, from the bright parts that the glow has found. Gives their strength. */
  private light(look: Look): number {
    const s = this.sun as Shafts | null;
    if (!s || s.strength < 0.02 || Math.abs(s.x - 0.5) > 0.95 || Math.abs(s.y - 0.5) > 0.95) return 0;
    const from = this.chain[2];
    this.rays ??= new WebGLRenderTarget(from.width, from.height, { depthBuffer: false });
    const u = this.shafts.uniforms;
    (u.uSunAt.value as Vector2).set(s.x, s.y);
    u.uWide.value = from.width / from.height;
    u.uFade.value = s.fade ?? 1.6;
    this.run(this.shafts, from.texture, from.width, from.height, this.rays);
    // fades as the sun leaves the picture
    const out = Math.max(Math.abs(s.x - 0.5), Math.abs(s.y - 0.5));
    return s.strength * Math.min(1, Math.max(0, (0.95 - out) / 0.4)) * (look.points ? 0.5 : 1) * 5;
  }

  /** How the camera has turned since the picture before. */
  private move(): void {
    const u = this.finish.uniforms;
    const m = this.motion as Motion | null;
    u.uSmear.value = u.uRush.value = 0;
    const now = performance.now();
    const gap = now - this.beforeAt;
    this.beforeAt = now;
    if (!m) {
      this.beforeCamera = null;
      return;
    }
    const q = m.camera.quaternion;
    if (this.beforeCamera === m.camera && gap < 120 && !this.still && !this.onRaw && !this.lens) {
      // as long as a film camera's shutter is open, however fast the pictures come
      const open = Math.min(1, 16.7 / Math.max(1, gap)) * 0.55;
      this.turned.copy(this.before).invert().multiply(q);
      const angle = 2 * Math.acos(Math.min(1, Math.abs(this.turned.w)));
      if (angle * m.turn > 0.0015 || m.rush > 0.01) {
        (u.uBack.value as Matrix3).setFromMatrix4(this.m4.makeRotationFromQuaternion(this.turned));
        const e = m.camera.projectionMatrix.elements;
        u.uLens.value = [e[0], e[5], e[8], e[9]];
        u.uSmear.value = Math.max(1e-4, open * m.turn * (angle < 0.5 ? 1 : 0));
        u.uRush.value = 0.035 * m.rush;
        u.uKeep.value = m.keep;
      }
    }
    this.before.copy(q);
    this.beforeCamera = m.camera;
  }

  private blur(from: WebGLRenderTarget, to: WebGLRenderTarget, lens: Lens): void {
    const u = this.focus.uniforms;
    u.tDepth.value = from.depthTexture;
    (u.uFocus.value as Vector2).set(lens.x, lens.y);
    u.uFar.value = lens.far;
    u.uMost.value = lens.blur * 0.028 * from.height;
    u.uTaps.value = lens.fine ? 90 : 36;
    this.run(this.focus, from.texture, from.width, from.height, to);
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

  private fit(w: number, h: number, smooth: boolean, lens: boolean): void {
    const deep = !!this.onRaw;
    if (w * h > (deep ? MAX_SMOOTH / 2 : MAX_SMOOTH)) smooth = false;
    if (this.target && this.target.width === w && this.target.height === h && this.smooth === smooth && !!this.soft === lens && this.deep === deep) return;
    this.dispose();
    this.smooth = smooth;
    this.deep = deep;
    this.target = new WebGLRenderTarget(w, h, { samples: smooth ? SAMPLES : 0, depthBuffer: true, colorSpace: SRGBColorSpace, minFilter: LinearFilter, magFilter: LinearFilter });
    screenColours(this.target, deep);
    if (lens) {
      this.target.depthTexture = new DepthTexture(w, h, FloatType);
      this.soft = new WebGLRenderTarget(w, h, { depthBuffer: false, colorSpace: SRGBColorSpace, minFilter: LinearFilter, magFilter: LinearFilter });
      screenColours(this.soft, deep);
    }
    this.chain.push(...glowSizes(w, h).map(([a, b]) => new WebGLRenderTarget(a, b, { depthBuffer: false })));
  }

  /** Lets go of the memory; the next picture takes new. */
  dispose(): void {
    this.target?.depthTexture?.dispose();
    this.target?.dispose();
    this.soft?.dispose();
    this.rays?.dispose();
    this.rays = null;
    this.soft = null;
    this.target = null;
    for (const t of this.chain.splice(0)) t.dispose();
  }
}

/** three.js writes screen colours only to the canvas, and to targets it takes for a headset's. All shaders here are made for
 *  screen colours. `deep`: 16 bits for each, which also hold what is brighter than white. */
export function screenColours(t: WebGLRenderTarget, deep: boolean): void {
  if (deep) t.texture.type = HalfFloatType;
  t.texture.internalFormat = deep ? 'RGBA16F' : 'RGBA8'; // no conversion on the way in or out
  (t as { isXRRenderTarget?: boolean }).isXRRenderTarget = true;
}

function pass(fragmentShader: string, uniforms: Record<string, { value: unknown }> = {}, add = false, vertexShader = VERT): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: { tMap: { value: null }, uTexel: { value: new Vector2() }, ...uniforms },
    blending: add ? AdditiveBlending : NoBlending,
    depthTest: false,
    depthWrite: false,
  });
}
