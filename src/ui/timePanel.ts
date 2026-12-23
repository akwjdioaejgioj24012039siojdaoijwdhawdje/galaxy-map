import { MOST_YEARS, whenText, years } from '../core/time';
import { el } from './plain';

export interface TimeHost {
  /** what is needed to move the stars; rejects when it can't be loaded */
  load(): Promise<void>;
  setTime(y: number): void;
  /** e.g. "Closest star: Ross 248, about 3.2 light-years" */
  nearest(): string;
  /** turn to a constellation as seen from the Sun */
  lookAt(shape: string): void;
  changed(open: boolean): void;
}

/** Years per second while playing. */
const PACE = 5000;

/** The time slider: a bar at the foot of the page. Closing it brings back today. */
export class TimePanel {
  private readonly title = el('h2', '', 'Today');
  private readonly near = el('p', 'lead');
  private readonly slider = document.createElement('input');
  private readonly play = el('button', 'primary', 'Play') as HTMLButtonElement;
  private readonly today = el('button', '', 'Back to today') as HTMLButtonElement;
  private frame = 0;
  private ready = false;

  constructor(
    private readonly root: HTMLElement,
    private readonly button: HTMLButtonElement,
    shapes: readonly string[],
    private readonly host: TimeHost,
  ) {
    const close = el('button', 'close', '×');
    close.setAttribute('aria-label', 'Close and go back to today');
    close.addEventListener('click', () => this.toggle(false));
    Object.assign(this.slider, { type: 'range', min: String(-MOST_YEARS), max: String(MOST_YEARS), step: '100', value: '0' });
    this.slider.setAttribute('aria-label', 'Years from now');
    this.slider.addEventListener('input', () => {
      this.stop();
      this.go(Number(this.slider.value));
    });
    this.play.addEventListener('click', () => (this.frame ? this.stop() : this.start()));
    this.today.addEventListener('click', () => {
      this.stop();
      this.go(0);
    });
    const ends = el('div', 'time-ends');
    ends.append(el('span', '', '100,000 years ago'), el('span', '', 'Today'), el('span', '', 'In 100,000 years'));
    const actions = el('div', 'actions');
    actions.append(this.play, this.today);
    const look = el('div', 'planet-list time-look');
    look.append(el('span', '', 'Watch it change:'));
    for (const s of shapes) {
      const b = el('button', '', s);
      b.addEventListener('click', () => {
        this.host.lookAt(s);
        b.blur();
      });
      look.append(b);
    }
    const words = el('div', 'time-words');
    words.append(this.title, this.near);
    const head = el('div', 'time-head');
    head.append(words, actions);
    this.title.setAttribute('aria-live', 'polite');
    root.append(close, head, this.slider, ends, look);
    button.addEventListener('click', () => {
      this.toggle();
      button.blur();
    });
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  toggle(show = !this.open): void {
    if (show === this.open) return;
    this.root.hidden = !show;
    this.button.setAttribute('aria-expanded', String(show));
    document.body.toggleAttribute('data-time', show);
    if (show) void this.prepare();
    else {
      this.stop();
      if (this.ready) this.go(0);
    }
    this.host.changed(show);
  }

  private async prepare(): Promise<void> {
    this.lock(!this.ready);
    if (!this.ready) this.near.textContent = 'Loading how the stars move…';
    try {
      await this.host.load();
      this.ready = true;
      this.lock(false);
      this.go(years());
      this.host.changed(this.open);
    } catch (err) {
      console.error('star movements failed to load', err);
      this.near.textContent = 'Couldn’t load how the stars move. Close this and open it again to try once more.';
    }
  }

  private lock(on: boolean): void {
    for (const b of this.root.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button:not(.close), input')) b.disabled = on;
  }

  private go(y: number): void {
    this.host.setTime(y);
    this.slider.value = String(y);
    this.title.textContent = whenText(y);
    this.near.textContent = this.host.nearest();
    this.slider.setAttribute('aria-valuetext', whenText(y));
    this.today.disabled = !y;
  }

  private start(): void {
    let last = performance.now();
    if (years() >= MOST_YEARS) this.go(-MOST_YEARS);
    this.play.textContent = 'Pause';
    const step = (t: number): void => {
      const y = Math.min(MOST_YEARS, years() + (Math.min(100, Math.max(0, t - last)) / 1000) * PACE);
      last = t;
      this.go(y);
      if (y >= MOST_YEARS) this.stop();
      else this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  private stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.play.textContent = 'Play';
  }
}
