import { SHOWS } from '../data/shows';
import { stay, TOURS, type Tour, type TourStop } from '../data/tours';
import { el } from './plain';

export interface TourHost {
  /** Go there; resolves on arrival. `wanted` turns false when the tour moves on or stops. */
  visit(stop: TourStop, wanted: () => boolean): Promise<void>;
  /** Break off a flight. */
  halt(): void;
  /** the tour began (true) or ended */
  changed(on: boolean): void;
  /** the list of tours was opened */
  listed(): void;
  home(): void;
  /** play one of the shows */
  watch(id: string): void;
}

/** Guided tours: a strip at the foot of the page that says where you are, and moves on by itself. */
export class TourBar {
  private tour: Tour | null = null;
  private at = 0;
  private turn = 0;
  private held = false;
  private arrived = false;
  /** seconds left here */
  private left = 0;
  private work: Promise<void> = Promise.resolve();
  private readonly title = el('h2');
  private readonly text = el('p', 'lead');
  private readonly count = el('span', 'count');
  private readonly prev = el('button', '', 'Back') as HTMLButtonElement;
  private readonly hold = el('button', '', 'Pause') as HTMLButtonElement;
  private readonly next = el('button', 'primary', 'Next') as HTMLButtonElement;
  private readonly bar = el('i', 'tour-time');

  constructor(
    private readonly root: HTMLElement,
    private readonly button: HTMLButtonElement,
    private readonly host: TourHost,
  ) {
    button.addEventListener('click', () => {
      this.toggle();
      button.blur();
    });
    this.prev.addEventListener('click', () => this.go(this.at - 1));
    this.hold.addEventListener('click', () => this.pause(!this.held));
    this.next.addEventListener('click', () => this.forward());
    this.text.setAttribute('aria-live', 'polite');
    let last = performance.now();
    setInterval(() => {
      const now = performance.now();
      this.tick(Math.min(1, (now - last) / 1000));
      last = now;
    }, 250);
  }

  get running(): boolean {
    return !!this.tour;
  }

  /** Open the list of tours, or stop. */
  toggle(): void {
    if (this.tour || !this.root.hidden) this.stop();
    else this.choose();
  }

  private choose(): void {
    this.host.listed();
    const close = this.closer('Close');
    const list = el('ul', 'tour-list');
    for (const t of TOURS) {
      const b = el('button');
      b.append(el('span', 'place', t.name), el('span', 'type', `${t.about} ${t.stops.length} stops, about ${Math.round(t.stops.reduce((s, x) => s + stay(x) + (x.place.kind === 'through' ? 30 : 7), 0) / 60)} minutes.`));
      b.addEventListener('click', () => this.start(t));
      const li = el('li');
      li.append(b);
      list.append(li);
    }
    const shows = el('ul', 'tour-list');
    for (const s of SHOWS) {
      const b = el('button');
      b.append(el('span', 'place', s.name), el('span', 'type', s.about));
      b.addEventListener('click', () => {
        this.stop();
        this.host.watch(s.id);
      });
      const li = el('li');
      li.append(b);
      shows.append(li);
    }
    this.root.replaceChildren(close, el('h2', '', 'Watch'), shows, el('h2', 'second', 'Guided tours'), el('p', 'lead', 'Sit back, and the map flies you there.'), list);
    this.root.hidden = false;
    this.button.setAttribute('aria-expanded', 'true');
    shows.querySelector('button')!.focus({ preventScroll: true });
  }

  private closer(label: string): HTMLElement {
    const b = el('button', 'close', '×');
    b.setAttribute('aria-label', label);
    b.addEventListener('click', () => this.stop());
    return b;
  }

  start(t: Tour): void {
    this.tour = t;
    const words = el('div', 'tour-words');
    words.append(this.title, this.text);
    const actions = el('div', 'actions');
    actions.append(this.prev, this.hold, this.next, this.count);
    this.root.replaceChildren(this.closer('End the tour'), words, actions, this.bar);
    this.host.changed(true);
    this.held = false;
    this.go(0);
  }

  stop(): void {
    this.turn++;
    if (this.tour) {
      this.tour = null;
      this.host.halt();
      this.host.changed(false);
    }
    this.root.hidden = true;
    this.button.setAttribute('aria-expanded', 'false');
  }

  /** Something happens at this stop. */
  say(title: string, text: string): void {
    if (!this.tour) return;
    this.title.textContent = title;
    this.text.textContent = text;
  }

  /** Stay here until told to go on. */
  pause(on: boolean): void {
    if (!this.tour || this.held === on) return;
    this.held = on;
    this.show();
  }

  private forward(): void {
    if (!this.tour) return;
    if (this.at < this.tour.stops.length - 1) this.go(this.at + 1);
    else {
      this.stop();
      this.host.home();
    }
  }

  private go(i: number): void {
    const t = this.tour!;
    this.at = Math.max(0, Math.min(t.stops.length - 1, i));
    const mine = ++this.turn;
    const stop = t.stops[this.at];
    this.arrived = false;
    this.left = stay(stop);
    this.held = false;
    this.show();
    this.host.halt();
    // one at a time: a view that is half open can't be left
    this.work = this.work
      .then(() => (mine === this.turn ? this.host.visit(stop, () => mine === this.turn) : undefined))
      .catch((err) => console.error('could not get to this stop', err))
      .then(() => {
        if (mine === this.turn) this.arrived = true;
      });
  }

  private tick(dt: number): void {
    if (!this.tour) return;
    if (this.arrived && !this.held && !document.hidden && this.at < this.tour.stops.length - 1) {
      this.left -= dt;
      if (this.left <= 0) return this.forward();
    }
    const share = this.at === this.tour.stops.length - 1 ? 0 : 1 - this.left / stay(this.tour.stops[this.at]);
    this.bar.style.transform = `scaleX(${share.toFixed(3)})`;
  }

  private show(): void {
    const t = this.tour!;
    const s = t.stops[this.at];
    const last = this.at === t.stops.length - 1;
    this.title.textContent = s.title;
    this.text.textContent = s.text;
    this.count.textContent = `${this.at + 1} of ${t.stops.length}`;
    this.prev.disabled = this.at === 0;
    this.hold.textContent = this.held ? 'Go on' : 'Pause';
    this.hold.hidden = last;
    this.next.textContent = last ? 'Take me home' : 'Next';
  }
}
