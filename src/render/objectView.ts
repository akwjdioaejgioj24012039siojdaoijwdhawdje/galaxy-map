import {
  AdditiveBlending, BufferGeometry, Color, ConeGeometry, DoubleSide, Float32BufferAttribute, GLSL3, Group, Line, LineBasicMaterial, Matrix4, Mesh, PlaneGeometry, Scene,
  ShaderMaterial, Vector3, type CubeTexture, type PerspectiveCamera, type WebGLRenderer,
} from 'three';
import { spinText, widthText, type SkyObject } from '../data/objects';
import { LY_PER_PC } from '../core/starPhysics';
import { el, factNodes } from '../ui/plain';
import type { InfoRow } from '../ui/infoPanel';
import { disposeTree, StarGlow, teffColor } from './localSky';
import { noiseVolume } from './noiseTexture';

const lyText = (pc: number): string => `${Number((pc * LY_PER_PC).toPrecision(3)).toLocaleString('en-US')} light-years`;

/** The facts of an object, for the panel in the galaxy and in the close-up view. */
export function objectRows(o: SkyObject): InfoRow[] {
  const row = (label: string, value: string, more = false): InfoRow => ({ label, value, gen: false, ...(more && { more }) });
  const solar = o.mass ? Number(o.mass.replace('about ', '').split(' to ')[0]) : NaN;
  return [
    row('Distance from Sun', lyText(o.distPc)),
    ...(o.radiusPc ? [row('Width', widthText(o.radiusPc))] : []),
    ...(o.mass ? [row('Mass', `${o.mass} × Sun`)] : []),
    ...(o.type === 'blackhole' ? [row('Width', o.id === 'sgr-a' ? '25 million km' : Number.isFinite(solar) ? `about ${Math.round((5.9 * solar) / 5) * 5} km` : 'unknown')] : []),
    ...(o.type === 'neutron' ? [row('Width', 'about 20 to 25 km')] : []),
    ...(o.spinS ? [row('Spins', spinText(o.spinS))] : []),
    ...(o.companion ? [row('Circled by', o.companion)] : []),
    ...(o.found ? [row('Found', o.found)] : []),
  ];
}

const FULLSCREEN_V = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Light rays traced backward from the camera past a black hole of radius 1 (Schwarzschild), through a disc of hot
 *  gas, out to the sky and the companion star. */
const HOLE_F = /* glsl */ `
#include <common>
precision highp sampler3D;
uniform sampler3D uNoise;
uniform mat4 uInvProj;
uniform mat4 uCamWorld;
uniform vec3 uCamPos;
uniform vec3 uStarDir;    // toward the companion star
uniform vec3 uStarColor;
uniform float uStarSize;  // its apparent radius (rad), 0: none
uniform float uDisc;      // 0: none, else brightness
uniform vec3 uHot, uCool;
uniform float uTime;
uniform samplerCube uSky;
in vec2 vUv;
out vec4 fragColor;

const float R_IN = 3.0;
const float R_OUT = 13.0;

// the real sky around the hole
vec3 sky(vec3 d) {
  vec3 c = textureLod(uSky, d, 0.0).rgb;
  return c * 1.15;
}

vec3 companion(vec3 d) {
  if (uStarSize <= 0.0) return vec3(0.0);
  float a = acos(clamp(dot(d, uStarDir), -1.0, 1.0)) / uStarSize;
  float body = 1.0 - smoothstep(0.96, 1.02, a);
  float limb = sqrt(max(0.0, 1.0 - a * a));
  vec3 c = mix(uStarColor, vec3(1.0), 0.6 * limb) * (0.65 + 0.35 * limb) * body;
  return c * 1.3 + uStarColor * (0.5 * exp(-max(a - 1.0, 0.0) * 1.6) + 0.1 / (1.0 + a * a * 0.4)) * (1.0 - body);
}

// gas crossing the disc plane at p, seen along v
vec4 disc(vec3 p, vec3 v) {
  float r = length(p.xz);
  float a = atan(p.z, p.x);
  float omega = 2.4 * pow(r, -1.5);
  float glow = 0.0;
  // two copies of the swirl fade in and out in turn, so that it never winds up
  for (int k = 0; k < 2; k++) {
    float ph = fract(uTime * 0.045 + 0.5 * float(k));
    float turn = a - omega * (ph - 0.5) * 22.0;
    vec3 q = vec3(cos(turn) * 0.3, sin(turn) * 0.3, r * 0.24 + float(k) * 0.37);
    float s = texture(uNoise, q).r * 0.6 + texture(uNoise, vec3(q.xy * 0.8, r * 0.9)).g * 0.4;
    glow += (1.0 - abs(2.0 * ph - 1.0)) * smoothstep(0.22, 0.95, s);
  }
  float inner = smoothstep(R_IN, R_IN + 0.5, r);
  float outer = 1.0 - smoothstep(R_OUT * 0.55, R_OUT, r);
  float heat = pow(R_IN / r, 1.6);
  // brighter where the gas comes toward us, dimmer where it moves away
  float beta = sqrt(0.5 / max(r - 1.0, 0.5));
  vec3 flow = normalize(vec3(-p.z, 0.0, p.x));
  float g = sqrt(max(0.05, 1.0 - 1.5 / r)) / (1.0 + beta * dot(flow, v));
  float shine = g * g * g;
  vec3 c = mix(uCool, uHot, clamp(heat * g * 1.25, 0.0, 1.0));
  float dens = inner * outer * (0.18 + 1.25 * glow);
  return vec4(c * dens * heat * shine * 3.4 * uDisc, clamp(dens * 0.95, 0.0, 0.96) * min(1.0, uDisc * 1.5));
}

void main() {
  vec4 e = uInvProj * vec4(vUv, 1.0, 1.0);
  vec3 v = normalize(mat3(uCamWorld) * (e.xyz / e.w));
  vec3 p = uCamPos;
  // someone hovering here sees space squeezed: close to the edge the whole sky shrinks to a disc overhead
  float r0 = length(p);
  float hold = sqrt(max(1e-4, 1.0 - 1.0 / r0)); // how much slower time runs here
  vec3 up = p / r0;
  float rad = dot(v, up);
  v = normalize(up * rad + (v - up * rad) / hold);
  // far away space is flat: jump to where it matters
  float far = 34.0;
  float b = dot(p, v);
  float c0 = dot(p, p) - far * far;
  vec3 col = vec3(0.0);
  float clear = 1.0;
  bool lost = false;
  bool near = true;
  if (c0 > 0.0) {
    float q = b * b - c0;
    if (q <= 0.0 || b > 0.0) near = false;
    else p += v * (-b - sqrt(q));
  }
  if (near) {
    vec3 L = cross(p, v);
    float h2 = dot(L, L);
    for (int i = 0; i < 190; i++) {
      float r2 = dot(p, p);
      float r = sqrt(r2);
      if (r < 1.0) { lost = true; break; }
      if (r > far * 1.01 && dot(p, v) > 0.0) break;
      float dt = clamp((r - 0.9) * 0.13, 0.025, 2.2);
      // land on the disc rather than step over its thin inner edge
      vec3 a1 = -1.5 * h2 * p / (r2 * r2 * r);
      vec3 vm = v + a1 * dt * 0.5;
      vec3 pn = p + vm * dt;
      float rn2 = dot(pn, pn);
      v = vm - 1.5 * h2 * pn / (rn2 * rn2 * sqrt(rn2)) * dt * 0.5;
      if (uDisc > 0.0 && p.y * pn.y < 0.0) {
        vec3 hit = mix(p, pn, p.y / (p.y - pn.y));
        float rh = length(hit);
        if (rh > R_IN && rh < R_OUT) {
          vec4 g = disc(hit, normalize(vm));
          col += clear * g.rgb;
          clear *= 1.0 - g.a;
          if (clear < 0.02) break;
        }
      }
      p = pn;
    }
  }
  if (!lost) {
    v = normalize(v);
    vec3 s = companion(v);
    col += clear * (s + sky(v) * min(2.5, 1.0 / hold) * (1.0 - clamp(max(s.r, s.b), 0.0, 1.0)));
  }
  col = col / (1.0 + 0.35 * max(col.r, max(col.g, col.b)));
  fragColor = vec4(min(col * 1.18, vec3(1.0)), 1.0);
}
`;

const BEAM_V = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
varying float vT;
varying vec3 vN;
varying vec3 vView;
void main() {
  vT = 0.5 - position.y;
  vN = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vView = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;
const BEAM_F = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor;
varying float vT;
varying vec3 vN;
varying vec3 vView;
void main() {
  float mid = abs(dot(normalize(vN), normalize(vView)));
  float a = mid * mid * exp(-vT * 3.4) * 0.6 + exp(-vT * 16.0) * mid * 0.8;
  gl_FragColor = vec4(uColor * a, 1.0);
  #include <logdepthbuf_fragment>
}
`;

/** Slowest and fastest turn shown (seconds): a real pulsar would be a blur. */
export const shownSpin = (s: number): number => Math.min(9, Math.max(2.4, s));

/** Half the width of its dark disc in the sky (rad) for someone hovering at `r` times its size. */
export function shadowAngle(r: number): number {
  const s = Math.asin(Math.min(1, (2.598 / r) * Math.sqrt(Math.max(0, 1 - 1 / r))));
  return r < 1.5 ? Math.PI - s : s;
}

/** Mass in Suns; the middle where only a range is known. */
export function holeSuns(o: SkyObject): number {
  if (!o.mass) return 10;
  const n = o.mass.replace('about ', '').split(' to ').map((x) => parseFloat(x));
  return (n.reduce((a, b) => a + b, 0) / n.length) * (o.mass.includes('million') ? 1e6 : 1);
}

export function distanceWords(km: number): string {
  if (km < 1) return `${Math.max(1, Math.round(km * 1000))} m`;
  if (km < 1e6) return `${Number(km.toPrecision(2)).toLocaleString('en-US')} km`;
  return `${Number((km / 1e6).toPrecision(2)).toLocaleString('en-US')} million km`;
}

/** What an hour is worth at `r` times the size of the hole. */
export function slowWords(r: number): string {
  const minutes = 60 / Math.sqrt(Math.max(1e-7, 1 - 1 / r));
  const text = minutes < 90 ? `${Math.round(minutes)} minutes` : minutes < 60 * 48 ? `${(minutes / 60).toFixed(1)} hours` : `${Math.round(minutes / 1440)} days`;
  return `One hour here is ${text} back home.`;
}

/** One thing seen up close, with a panel beside it. */
export interface CloseUp {
  readonly viewDistance: number;
  steer(dt: number, distance: number): number;
  frame(time: number, dt: number): void;
  showPanel(): void;
  close(): void;
}

/** A black hole or neutron star up close. */
export class ObjectView implements CloseUp {
  viewDistance = 24;
  minDistance = 1.8;
  maxDistance = 120;
  /** called when you have fallen in */
  onLost: (() => void) | null = null;
  private falling = 0;
  private readonly dark = el('div', 'hole-dark');
  private readout: HTMLElement | null = null;
  private fallButton: HTMLButtonElement | null = null;
  private readonly scene = new Scene();
  private hole: Mesh | null = null;
  private star: { root: Group; spin: Group; glow: StarGlow } | null = null;
  private object: SkyObject | null = null;
  private readonly panel: HTMLElement;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly camera: PerspectiveCamera,
    private readonly onBack: () => void,
  ) {
    this.panel = el('aside', 'hud planet-panel object-panel');
    this.panel.hidden = true;
    this.dark.hidden = true;
    document.body.append(this.dark, this.panel);
  }

  /** Builds the scene; returns it with its camera so that the caller can compile the shaders first. */
  open(o: SkyObject, sky: CubeTexture): Scene {
    this.close();
    this.object = o;
    if (o.type === 'blackhole') this.buildHole(o, sky);
    else this.buildStar(o, sky);
    return this.scene;
  }

  private buildHole(o: SkyObject, stars: CubeTexture): void {
    const giant = o.id === 'sgr-a';
    const disc = o.disc === 'bright' ? 1 : o.disc === 'faint' ? 0.55 : 0;
    this.viewDistance = disc ? 27 : 17;
    this.minDistance = 1.04;
    this.maxDistance = 90;
    this.hole = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        glslVersion: GLSL3,
        vertexShader: FULLSCREEN_V,
        fragmentShader: HOLE_F,
        depthTest: false,
        depthWrite: false,
        uniforms: {
          uNoise: { value: noiseVolume() },
          uInvProj: { value: new Matrix4() },
          uCamWorld: { value: new Matrix4() },
          uCamPos: { value: new Vector3() },
          uStarDir: { value: new Vector3(0, 0, -1) },
          uStarColor: { value: teffColor(o.companionK ?? null) },
          uStarSize: { value: o.companionK ? (o.companionK > 20000 ? 0.16 : 0.1) : 0 },
          uDisc: { value: disc },
          uHot: { value: giant ? new Color(1, 0.82, 0.5) : new Color(0.92, 0.95, 1) },
          uCool: { value: giant ? new Color(0.85, 0.24, 0.05) : new Color(1, 0.4, 0.12) },
          uTime: { value: 0 },
          uSky: { value: stars },
        },
      }),
    );
    this.hole.frustumCulled = false;
    this.scene.add(this.hole);
  }

  private buildStar(o: SkyObject, stars: CubeTexture): void {
    this.viewDistance = 9;
    this.minDistance = 1.6;
    this.maxDistance = 60;
    const tint = o.magnetar ? new Color(0.8, 0.62, 1) : new Color(0.62, 0.8, 1);
    const root = new Group();
    const spin = new Group();
    root.rotation.z = 0.35;
    root.add(spin);
    const glow = new StarGlow(tint, 0.55, 3.2);
    root.add(glow.group);
    const magnet = new Group(); // the magnetic poles are off the axis it spins on, so the beams sweep round
    magnet.rotation.z = 0.75;
    spin.add(magnet);
    const beam = new ConeGeometry(1.5, 1, 48, 24, true);
    const mat = new ShaderMaterial({
      vertexShader: BEAM_V, fragmentShader: BEAM_F, uniforms: { uColor: { value: tint } }, side: DoubleSide, transparent: true, depthWrite: false, blending: AdditiveBlending,
    });
    for (const s of [1, -1]) {
      const m = new Mesh(beam, mat);
      m.scale.set(1, 26, 1);
      m.position.y = 13.3 * s;
      m.rotation.x = s > 0 ? Math.PI : 0; // narrow end at the star
      magnet.add(m);
    }
    // dipole field lines: r = L sin²θ
    const lines = new LineBasicMaterial({ color: tint, transparent: true, opacity: o.magnetar ? 0.42 : 0.2, depthWrite: false, blending: AdditiveBlending });
    for (const L of o.magnetar ? [1.6, 2.4, 3.6, 5.2] : [1.9, 3.2])
      for (let k = 0; k < (o.magnetar ? 14 : 10); k++) {
        const phi = (k / (o.magnetar ? 14 : 10)) * Math.PI * 2;
        const pts: number[] = [];
        for (let i = 0; i <= 48; i++) {
          const th = (i / 48) * Math.PI;
          const r = L * Math.sin(th) ** 2;
          if (r < 0.5) continue;
          pts.push(r * Math.sin(th) * Math.cos(phi), r * Math.cos(th), r * Math.sin(th) * Math.sin(phi));
        }
        magnet.add(new Line(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(pts, 3)), lines));
      }
    this.scene.background = stars;
    this.scene.add(root);
    this.star = { root, spin, glow };
  }

  /** Distance on the next frame: closer while falling. */
  steer(dt: number, distance: number): number {
    if (!this.falling) return Math.min(this.maxDistance, Math.max(this.minDistance, distance));
    this.falling += dt;
    // as fast as something dropped from rest far away; the last stretch is stretched out so that it can be seen
    const next = Math.max(1.0006, distance - dt * Math.min(9 / Math.sqrt(distance), 0.75 * (distance - 1) + 0.015) * Math.min(1, this.falling / 1.5));
    if (next < 1.012 && this.dark.hidden) {
      this.dark.hidden = false;
      this.dark.replaceChildren(el('p', '', 'You’ve crossed the edge. Nothing comes back from here, not even light.'));
      const out = el('button', 'back', 'Go back in time');
      out.addEventListener('click', () => this.climbOut());
      this.dark.append(out);
      out.focus({ preventScroll: true });
    }
    return next;
  }

  private fall(): void {
    this.falling = this.falling ? 0 : 1e-3;
    this.tell(true);
  }

  private climbOut(): void {
    this.falling = 0;
    this.dark.hidden = true;
    this.tell(true);
    this.onLost?.();
  }

  private told = 0;
  /** How far the edge is, and what that does to time. */
  private tell(now = false): void {
    const t = performance.now();
    if (!this.readout || !this.object || (!now && t - this.told < 150)) return;
    this.told = t;
    const r = this.camera.position.length();
    const km = 2.953 * holeSuns(this.object) * (r - 1);
    this.readout.textContent = `${distanceWords(km)} from the edge. ${slowWords(r)}`;
    this.fallButton!.textContent = this.falling ? 'Stop falling' : 'Fall in';
  }

  frame(time: number): void {
    const cam = this.camera;
    this.tell();
    if (this.hole) {
      // close in it fills the view: look up along its edge, and at last back at the sky
      const wide = shadowAngle(cam.position.length());
      const t = Math.min(1, Math.max(0, (wide - 0.35) / 0.65));
      cam.rotateX(t * t * (3 - 2 * t) * (wide - 0.12));
      cam.updateMatrixWorld();
      const u = (this.hole.material as ShaderMaterial).uniforms;
      (u.uInvProj.value as Matrix4).copy(cam.projectionMatrixInverse);
      (u.uCamWorld.value as Matrix4).copy(cam.matrixWorld);
      (u.uCamPos.value as Vector3).copy(cam.position);
      u.uTime.value = time;
      const a = time * 0.11 + 2.2;
      (u.uStarDir.value as Vector3).set(Math.cos(a), 0.12 * Math.sin(a), Math.sin(a)).normalize();
    }
    if (this.star && this.object?.spinS) {
      this.star.spin.rotation.y = (time * Math.PI * 2) / shownSpin(this.object.spinS);
      this.star.glow.update(time);
    }
    this.renderer.render(this.scene, cam);
  }

  showPanel(): void {
    const o = this.object!;
    const back = el('button', 'back', 'Back to the galaxy');
    back.addEventListener('click', this.onBack);
    const nodes = [back, el('h2', '', o.name), el('p', 'lead', o.about)];
    this.readout = this.fallButton = null;
    if (o.type === 'blackhole') {
      const actions = el('div', 'actions');
      this.fallButton = el('button', 'primary', 'Fall in') as HTMLButtonElement;
      this.fallButton.addEventListener('click', () => this.fall());
      actions.append(this.fallButton);
      this.readout = el('p', 'flight');
      nodes.push(actions, this.readout);
      if (!matchMedia('(pointer: coarse)').matches) nodes.push(el('p', 'hint', 'W to go closer, S to back off, A, D, J and K to circle it.'));
    }
    this.panel.replaceChildren(...nodes, ...factNodes(objectRows(o)), el('p', 'note', note(o)));
    this.tell(true);
    this.panel.scrollTop = 0;
    this.panel.hidden = false;
  }

  close(): void {
    this.panel.hidden = this.dark.hidden = true;
    this.object = null;
    this.falling = 0;
    if (this.hole) {
      this.scene.remove(this.hole);
      this.hole.geometry.dispose();
      (this.hole.material as ShaderMaterial).dispose();
      this.hole = null;
    }
    if (this.star) {
      this.star.glow.dispose();
      this.scene.remove(this.star.root);
      disposeTree(this.star.root);
      this.scene.background = null;
      this.star = null;
    }
  }
}

function note(o: SkyObject): string {
  if (o.type === 'neutron') {
    const slowed = o.spinS !== undefined && shownSpin(o.spinS) !== o.spinS;
    return `Drawn from what we know, not from a photo. The beams of radio waves would be invisible.${slowed ? ` It really turns ${spinText(o.spinS!)}, too fast to see, so it is slowed down here.` : ''}`;
  }
  const light = 'The bending of light around it is worked out from Einstein’s equations, as someone hovering there would see it. The stars behind it are the real sky at that place.';
  if (o.disc === 'none') return `${light} The hole itself is invisible: you only notice it by how it warps the stars behind it. Its companion is drawn much closer than it is.`;
  return `${light} The glowing disc is gas falling in; its detail is invented.${o.companion ? ' Its companion is drawn smaller and closer than it is.' : ''}`;
}

