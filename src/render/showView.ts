import { Vector3, type CubeTexture, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';
import type { InfoRow } from '../ui/infoPanel';
import { el, factNodes, sidebar } from '../ui/plain';
import type { CloseUp } from './objectView';

export interface ShowStage {
  at: number;
  title: string;
  text: string;
}

/** Something that happens over time: it can be played, paused and wound back and forth. */
export interface Show {
  /** small line over the title */
  name: string;
  seconds: number;
  scene: Scene;
  stages: ShowStage[];
  notes: string[];
  facts?: InfoRow[];
  /** other versions of the same thing */
  choices?: { id: string; label: string; on: boolean }[];
  /** things to do at the end */
  after?: { label: string; act(): void }[];
  /** seconds into the show at which something bangs */
  bangs?: number[];
  /** when it flashes, and how long the thunder takes to get here */
  thunder?: (readonly [at: number, wait: number])[];
  /** which way the camera looks at the start */
  from: Vector3;
  /** camera distance at `t` */
  distance(t: number): number;
  /** how far you may zoom in and out from there */
  reach?: [number, number];
  /** a line of text that goes with the moment: a clock, for instance */
  clock?(t: number): string;
  /** Has the real stars behind it, drawn as points of light. The show may turn them about the vertical (radians). */
  realSky?: { turn: number };
  /** more buttons beside Play */
  actions?: HTMLElement[];
  /** It doesn't play until told to; this is on the button. */
  waits?: string;
  onStart?(): void;
  /** set by the view: go to that second, and hold there or play on */
  onSeek?: (t: number, play?: boolean) => void;
  /** seconds in which the zoom goes back to the show's own distance */
  settle?: number;
  /** something extra for the panel, kept up to date by `frame` */
  extra?: HTMLElement;
  /** a note that is held: pitch and loudness (0..1) */
  tone?(t: number): { hz: number; gain: number };
  /** how loud engines roar, 0..1 */
  roar?(t: number): number;
  frame(t: number, time: number, dt: number): void;
  dispose(): void;
}
export type MakeShow = (sky: CubeTexture, renderer: WebGLRenderer, camera: PerspectiveCamera) => Show;

/** Plays a show in the close-up view. */
export class ShowView implements CloseUp {
  viewDistance = 10;
  onBang: (() => void) | null = null;
  onThunder: ((wait: number) => void) | null = null;
  onStage: ((title: string, text: string) => void) | null = null;
  /** another version was chosen */
  onChoice: ((id: string) => void) | null = null;
  private show: Show | null = null;
  private t = 0;
  private playing = true;
  private waiting = false;
  /** true while the show is still fading in: it waits at its first moment */
  held = false;
  private from = 1;
  private readonly panel = el('aside', 'planet-panel object-panel death');
  private readonly title = el('h2');
  private readonly text = el('p', 'lead');
  private readonly clock = el('p', 'show-clock');
  private readonly slider = document.createElement('input');
  private readonly play = el('button', 'primary') as HTMLButtonElement;
  private readonly after = el('div', 'actions');
  private shown = -1;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly camera: PerspectiveCamera,
    private readonly onBack: () => void,
  ) {
    this.panel.hidden = true;
    Object.assign(this.slider, { type: 'range', min: '0', step: '0.05' });
    this.slider.setAttribute('aria-label', 'Moment');
    this.slider.addEventListener('input', () => {
      this.playing = false;
      if (!this.show?.onStart) this.waiting = false;
      this.go(Number(this.slider.value));
    });
    this.play.addEventListener('click', () => {
      if (this.show && this.t >= this.show.seconds) {
        this.go(0);
        this.playing = true;
        this.show.onStart?.();
      } else this.playing = !this.playing;
      if (this.playing && this.waiting) this.show?.onStart?.();
      if (this.playing) this.waiting = false;
      this.tell();
    });
    this.title.setAttribute('aria-live', 'polite');
    sidebar().append(this.panel);
  }

  open(make: MakeShow, sky: CubeTexture): Show {
    this.close();
    const s = make(sky, this.renderer, this.camera);
    this.show = s;
    this.playing = !s.waits;
    this.waiting = !!s.waits;
    s.onSeek = (t, play = false) => {
      this.playing = play;
      this.waiting = false;
      this.go(t);
    };
    this.slider.max = String(s.seconds);
    this.viewDistance = this.from = s.distance(0);
    this.go(0);
    return s;
  }

  /** The show that is on. */
  get current(): Show | null {
    return this.show;
  }
  /** Seconds into it. */
  get at(): number {
    return this.t;
  }
  get tone(): { hz: number; gain: number } | null {
    return (this.playing && !this.held && this.show?.tone?.(this.t)) || null;
  }

  get roar(): number {
    return (this.playing && !this.held && this.show?.roar?.(this.t)) || 0;
  }

  go(t: number): void {
    this.t = Math.min(this.show?.seconds ?? 0, Math.max(0, t));
    this.tell();
  }

  /** The camera keeps to the show's distance; how near you have zoomed stays. */
  steer(dt: number, distance: number): number {
    const s = this.show;
    if (!s) return distance;
    if (this.playing && !this.held) {
      const before = this.t;
      this.t = Math.min(s.seconds, this.t + Math.min(dt, 0.1));
      if (s.bangs?.some((b) => before < b && this.t >= b)) this.onBang?.();
      for (const [at, wait] of s.thunder ?? []) if (before < at && this.t >= at) this.onThunder?.(wait);
      if (this.t >= s.seconds) this.playing = false;
      this.tell();
    }
    const from = s.distance(this.t);
    const next = (distance * from) / this.from;
    this.from = from;
    if (s.settle && s.settle > 0) {
      s.settle -= dt;
      return next * (from / next) ** (1 - Math.exp(-dt * 5));
    }
    const [near, far] = s.reach ?? [0.3, 4];
    return Math.min(from * far, Math.max(from * near, next));
  }

  frame(time: number, dt: number): void {
    this.show?.frame(this.t, time, this.playing ? dt : 0);
  }

  private tell(): void {
    const s = this.show;
    if (!s) return;
    const { t } = this;
    this.slider.value = String(t);
    this.play.textContent = this.playing ? 'Pause' : this.waiting && (t <= 0 || s.onStart) ? s.waits! : t >= s.seconds ? 'Watch again' : 'Play';
    const clock = s.clock?.(t) ?? '';
    if (this.clock.textContent !== clock) this.clock.textContent = clock;
    let i = 0;
    while (i + 1 < s.stages.length && s.stages[i + 1].at <= t) i++;
    this.after.hidden = !s.after?.length || i < s.stages.length - 1;
    if (this.shown === i) return;
    this.shown = i;
    const stage = s.stages[i];
    this.title.textContent = stage.title;
    this.text.textContent = stage.text;
    this.slider.setAttribute('aria-valuetext', stage.title);
    if (stage.at > 0) this.onStage?.(stage.title, stage.text);
  }

  showPanel(): void {
    const s = this.show!;
    this.shown = -1;
    const back = el('button', 'back', 'Back to the galaxy');
    back.addEventListener('click', this.onBack);
    const actions = el('div', 'actions run');
    actions.append(this.play, this.slider, ...(s.actions ?? []));
    this.after.replaceChildren(
      ...(s.after ?? []).map((a) => {
        const b = el('button', '', a.label);
        b.addEventListener('click', a.act);
        return b;
      }),
    );
    const choices = el('div', 'show-choices');
    for (const c of s.choices ?? []) {
      const b = el('button', '', c.label);
      if (c.on) b.setAttribute('aria-pressed', 'true');
      else b.addEventListener('click', () => this.onChoice?.(c.id));
      choices.append(b);
    }
    this.panel.replaceChildren(
      back, el('p', 'of-star', s.name), this.title, ...(s.clock ? [this.clock] : []), this.text, actions, this.after,
      ...(s.extra ? [s.extra] : []), ...(s.facts ? factNodes(s.facts) : []), ...(s.choices ? [el('h3', '', 'Watch another one'), choices] : []), ...s.notes.map((n) => el('p', 'note', n)),
    );
    this.panel.scrollTop = 0;
    this.panel.hidden = false;
    this.tell();
  }

  close(): void {
    this.panel.hidden = true;
    this.shown = -1;
    this.show?.dispose();
    this.show = null;
  }
}
