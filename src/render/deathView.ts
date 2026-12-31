import { Color, Scene, Vector3, type CubeTexture, type PerspectiveCamera, type WebGLRenderer } from 'three';
import { lookAt, novaWords, SHOW_S, stagesOf, type Fate, type Stage } from '../core/stellarFate';
import type { SkyObject } from '../data/objects';
import { el, sidebar } from '../ui/plain';
import { StarGlow, teffColor } from './localSky';
import { Nebula, NebulaPass } from './nebula';
import type { CloseUp } from './objectView';

export interface DyingStar {
  name: string;
  teff: number;
  /** from the Sun, pc */
  distPc: number;
  seed: number;
  fate: Fate;
}

export interface DeathHandlers {
  onBack(): void;
  /** go nearer to the neutron star or black hole that is left */
  onRemnant(o: SkyObject): void;
  /** watch the explosion from the Sun */
  onFromEarth(): void;
}

const mix = (stops: readonly [number, Color][], t: number, out: Color): Color => {
  for (let i = 1; i < stops.length; i++) {
    const [a, b] = [stops[i - 1], stops[i]];
    if (t <= b[0]) return out.copy(a[1]).lerp(b[1], Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0]))));
  }
  return out.copy(stops[stops.length - 1][1]);
};
const c = (r: number, g: number, b: number): Color => new Color(r, g, b);
/** colours of the wreck over time: near the middle, and farther out */
const BLAST: Record<'inner' | 'outer', [number, Color][]> = {
  inner: [[7, c(1, 1, 1)], [10, c(1, 0.93, 0.78)], [15, c(1, 0.7, 0.36)], [21, c(0.55, 0.5, 0.7)], [27, c(0.36, 0.6, 1)], [38, c(0.26, 0.66, 0.85)]],
  outer: [[7, c(0.8, 0.9, 1)], [10, c(1, 0.72, 0.4)], [15, c(1, 0.36, 0.14)], [22, c(1, 0.38, 0.2)], [30, c(1, 0.4, 0.26)], [38, c(1, 0.3, 0.32)]],
};
const GIANT = c(1, 0.42, 0.2);
const HOT = c(0.72, 0.84, 1);
const WHITE = c(1, 1, 1);

/** The end of a star, played like a film that can be paused and wound back and forth. */
export class DeathView implements CloseUp {
  viewDistance = 7;
  onBoom: (() => void) | null = null;
  /** the next part of the story begins */
  onStage: ((title: string, text: string) => void) | null = null;
  private readonly scene = new Scene();
  private star: StarGlow | null = null;
  private flash: StarGlow | null = null;
  private cloud: Nebula | null = null;
  private pass: NebulaPass | null = null;
  private subject: DyingStar | null = null;
  private stages: Stage[] = [];
  private t = 0;
  private playing = true;
  private from = 7;
  private readonly panel = el('aside', 'planet-panel object-panel');
  private readonly title = el('h2');
  private readonly text = el('p', 'lead');
  private readonly slider = document.createElement('input');
  private readonly play = el('button', 'primary') as HTMLButtonElement;
  private readonly after = el('div', 'actions');
  private readonly own = new Color();
  private readonly tint = new Color();
  private readonly inner = new Color();
  private readonly outer = new Color();

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly camera: PerspectiveCamera,
    private readonly on: DeathHandlers,
  ) {
    this.panel.hidden = true;
    Object.assign(this.slider, { type: 'range', min: '0', max: String(SHOW_S), step: '0.05' });
    this.slider.setAttribute('aria-label', 'Moment');
    this.slider.addEventListener('input', () => {
      this.playing = false;
      this.go(Number(this.slider.value));
    });
    this.play.addEventListener('click', () => {
      if (this.t >= SHOW_S) this.go(0);
      else this.playing = !this.playing;
      if (this.t === 0) this.playing = true;
      this.tell();
    });
    sidebar().append(this.panel);
  }

  open(s: DyingStar, sky: CubeTexture): Scene {
    this.close();
    this.subject = s;
    this.stages = stagesOf(s.fate, s.name, s.distPc);
    this.own.copy(teffColor(s.teff));
    this.scene.background = sky;
    this.star = new StarGlow(this.own, 1, 3.4);
    this.flash = new StarGlow(WHITE, 0.01, 1);
    // round shells and winged ones, by star
    const shape = s.fate.kind === 'supernova' ? 'blast' : s.seed % 3 === 0 && s.distPc > 1e-3 ? 'bipolar' : 'shell';
    this.cloud = new Nebula({ pos: [0, 0, -1], radiusPc: 1, look: { shape, inner: [1, 1, 1], outer: [1, 1, 1] } }, s.seed % 97);
    this.cloud.mesh.position.set(0, 0, 0);
    this.pass = new NebulaPass();
    this.scene.add(this.star.group, this.cloud.mesh, this.pass.quad, this.flash.group);
    this.playing = true;
    this.from = this.viewDistance;
    this.go(0);
    return this.scene;
  }

  private go(t: number): void {
    this.t = Math.min(SHOW_S, Math.max(0, t));
    this.tell();
  }

  /** The camera draws back as it grows; how near you have zoomed stays. */
  steer(dt: number, distance: number): number {
    if (!this.subject) return distance;
    if (this.playing) {
      const before = this.t;
      this.t = Math.min(SHOW_S, this.t + Math.min(dt, 0.1));
      if (this.subject.fate.kind === 'supernova' && before < 7 && this.t >= 7) this.onBoom?.();
      if (this.t >= SHOW_S) this.playing = false;
      this.tell();
    }
    const from = lookAt(this.subject.fate.kind, this.t).from;
    const next = (distance * from) / this.from;
    this.from = from;
    return Math.min(from * 2.6, Math.max(from * 0.22, next));
  }

  frame(time: number): void {
    const s = this.subject;
    if (!s || !this.star || !this.cloud || !this.pass || !this.flash) return;
    const { t } = this;
    const l = lookAt(s.fate.kind, t);
    const quiet = s.fate.kind === 'quiet';
    const red = t < 7.2 || quiet ? Math.min(1, Math.max(0, (5200 - s.teff) / 1500)) : 0;
    this.tint.copy(this.own).lerp(GIANT, 0.7 * red);
    if (quiet) {
      this.tint.lerp(GIANT, l.turned);
      if (t > 14) this.tint.lerp(HOT, l.age);
      this.inner.setRGB(0.28, 0.8, 0.88);
      this.outer.setRGB(1, 0.42, 0.26);
    } else {
      if (t > 7) this.tint.copy(HOT);
      mix(BLAST.inner, t, this.inner);
      mix(BLAST.outer, t, this.outer);
    }
    // a black hole doesn't shine
    const dark = (s.fate.leaves === 'blackhole' && t > 7.2) || l.flash > 0.3;
    this.star.group.visible = !dark;
    this.star.set(this.tint.multiplyScalar(l.shine), l.star, Math.max(l.star * 3.4, quiet && l.age > 0.5 ? 1.6 : l.star < 0.2 ? 1.5 : 0), 0.55 - 0.4 * Math.max(l.turned * (quiet ? 1 : 0), red));
    this.star.update(time);
    this.flash.group.visible = l.flash > 0.004;
    this.flash.set(this.inner.clone().lerp(WHITE, 0.6).multiplyScalar(Math.min(4, l.flash * 5)), 0.01, 10 + 34 * l.flash);
    this.cloud.become(l.cloud, l.age, l.glow * (quiet ? 1.5 : 1.2 + 1.6 * Math.exp(-Math.max(0, t - 7.2) * 0.9)), this.inner, this.outer);
    const height = this.renderer.domElement.height;
    this.cloud.update(this.camera, height);
    this.cloud.mesh.visible &&= l.glow > 0.01;
    this.pass.sort([this.cloud]);
    this.pass.quad.visible &&= l.glow > 0.01;
    this.pass.render(this.renderer, this.camera);
    this.renderer.render(this.scene, this.camera);
  }

  private shown = '';
  private tell(): void {
    const { t } = this;
    this.slider.value = String(t);
    const stage = this.stages.filter((x) => x.at <= t).pop();
    this.play.textContent = this.playing ? 'Pause' : t >= SHOW_S ? 'Watch again' : 'Play';
    this.after.hidden = !this.subject || t < this.stages[this.stages.length - 1].at;
    if (!stage || this.shown === stage.title) return;
    this.shown = stage.title;
    this.title.textContent = stage.title;
    this.text.textContent = stage.text;
    if (stage.at > 0) this.onStage?.(stage.title, stage.text);
    this.slider.setAttribute('aria-valuetext', stage.title);
  }

  showPanel(): void {
    const s = this.subject!;
    this.shown = '';
    const back = el('button', 'back', 'Back to the galaxy');
    back.addEventListener('click', () => this.on.onBack());
    this.title.setAttribute('aria-live', 'polite');
    const actions = el('div', 'actions');
    actions.append(this.play);
    this.after.replaceChildren();
    const boom = s.fate.kind === 'supernova';
    if (boom) {
      const closer = el('button', '', s.fate.leaves === 'blackhole' ? 'Go to the black hole' : 'Go to the neutron star');
      closer.addEventListener('click', () => this.on.onRemnant(remnantOf(s)));
      this.after.append(closer);
      if (s.distPc < 40_000) {
        const home = el('button', '', 'See it from Earth');
        home.addEventListener('click', () => this.on.onFromEarth());
        this.after.append(home);
      }
    }
    const nodes = [back, el('p', 'of-star', s.name), this.title, this.text, actions, this.slider, this.after];
    const about = boom
      ? `This should really happen ${s.fate.when}. Seen from Earth it would be ${novaWords(s.distPc)}.`
      : `This should really happen ${s.fate.when}.`;
    nodes.push(el('p', 'note', about), el('p', 'note', 'Worked out from how bright and how hot the star is today. The shapes are invented, and time runs faster or slower to fit it all in.'));
    this.panel.classList.add('death');
    this.panel.replaceChildren(...nodes);
    this.panel.scrollTop = 0;
    this.panel.hidden = false;
    this.tell();
  }

  close(): void {
    this.panel.hidden = true;
    this.subject = null;
    this.scene.background = null;
    this.pass?.dispose();
    for (const x of [this.star, this.flash, this.cloud]) x?.dispose();
    this.scene.clear();
    this.star = this.flash = this.cloud = this.pass = null;
  }
}

/** The neutron star or black hole that would be left, for its close-up. */
export function remnantOf(s: DyingStar): SkyObject {
  const hole = s.fate.leaves === 'blackhole';
  return {
    id: 'remnant', name: hole ? 'The new black hole' : 'The new neutron star', alt: [], type: hole ? 'blackhole' : 'neutron', pos: [0, 0, 0], distPc: s.distPc, found: '',
    about: hole ? `What would be left of ${s.name}: a third or so of its mass, squeezed until not even light gets out.` : `What would be left of ${s.name}. Fresh from the explosion, it spins about 30 times a second.`,
    ...(hole ? { mass: `about ${Math.max(5, Math.round(s.fate.mass / 3))}`, disc: 'faint' as const } : { mass: 'about 1.4', spinS: 0.033 }),
  };
}

/** Straight ahead at the start. */
export const DEATH_VIEW = new Vector3(-0.15, -0.12, -1);
