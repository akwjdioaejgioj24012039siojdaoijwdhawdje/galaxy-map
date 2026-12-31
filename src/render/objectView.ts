import {
  AdditiveBlending, BufferGeometry, Color, ConeGeometry, DoubleSide, Float32BufferAttribute, Group, Line, LineBasicMaterial, Mesh, Scene,
  ShaderMaterial, Vector3, type CubeTexture, type PerspectiveCamera, type WebGLRenderer,
} from 'three';
import { spinText, widthText, type SkyObject } from '../data/objects';
import { LY_PER_PC } from '../core/starPhysics';
import { el, factNodes, sidebar } from '../ui/plain';
import type { InfoRow } from '../ui/infoPanel';
import { disposeTree, StarGlow } from './localSky';
import { HoleMesh } from './blackHole';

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

export const BEAM_V = /* glsl */ `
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
export const BEAM_F = /* glsl */ `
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

/** How long a meal lasts, seconds. */
const MEAL_S = 45;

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
  private feedButton: HTMLButtonElement | null = null;
  private readonly scene = new Scene();
  private hole: HoleMesh | null = null;
  private discWas = 0;
  /** seconds since gas was poured on, 0: not fed */
  private fed = 0;
  /** "Feed it a star" was pressed */
  onFeed: ((o: SkyObject) => void) | null = null;
  private star: { root: Group; spin: Group; glow: StarGlow } | null = null;
  private object: SkyObject | null = null;
  private readonly panel: HTMLElement;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly camera: PerspectiveCamera,
    private readonly onBack: () => void,
  ) {
    this.panel = el('aside', 'planet-panel object-panel');
    this.panel.hidden = true;
    this.dark.hidden = true;
    document.body.append(this.dark);
    sidebar().append(this.panel);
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
    this.hole = new HoleMesh(stars, { giant, disc, companionK: o.companionK });
    this.discWas = disc;
    this.fed = 0;
    this.scene.add(this.hole.mesh);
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
  /** as far out as it goes */
  atEdge(distance: number): boolean {
    return !this.falling && distance >= this.maxDistance * 0.98;
  }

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

  frame(time: number, dt: number): void {
    const cam = this.camera;
    this.tell();
    if (this.hole) {
      // close in it fills the view: look up along its edge, and at last back at the sky
      const wide = shadowAngle(cam.position.length());
      const t = Math.min(1, Math.max(0, (wide - 0.35) / 0.65));
      cam.rotateX(t * t * (3 - 2 * t) * (wide - 0.12));
      const u = this.hole.uniforms;
      this.hole.update(cam, time);
      if (this.fed) {
        // a meal: the disc flares up, beams shoot out, and it all dies down again
        this.fed += dt;
        const f = Math.min(1, this.fed / 5) * Math.min(1, Math.max(0, (MEAL_S - this.fed) / 9));
        u.uDisc.value = this.discWas + (1.7 - this.discWas) * f * f;
        u.uJet.value = Math.max(0, f * 1.5 - 0.5);
        if (this.fed > MEAL_S) this.fed = 0;
        this.feedButton!.disabled = this.fed > 0;
        this.feedButton!.textContent = this.fed ? (this.fed < 6 ? 'Gas is pouring in' : this.fed < MEAL_S - 9 ? 'Eating as fast as it can' : 'Nearly gone') : 'Feed it';
      }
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
      this.feedButton = el('button', '', o.id === 'sgr-a' ? 'Feed it a star' : 'Feed it') as HTMLButtonElement;
      this.feedButton.addEventListener('click', () => {
        if (o.id === 'sgr-a') this.onFeed?.(o);
        else this.fed ||= 1e-3;
      });
      actions.append(this.fallButton, this.feedButton);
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
      this.scene.remove(this.hole.mesh);
      this.hole.dispose();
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

