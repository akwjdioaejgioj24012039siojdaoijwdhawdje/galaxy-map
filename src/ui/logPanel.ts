import { type Logbook, siteOf, type Visit } from '../data/logbook';
import { nameEl, siteKey } from './names';
import { el } from './plain';

/** What its own name is kept under. */
export const keyOf = (v: Pick<Visit, 'id' | 'name'>): string => {
  const site = siteOf(v.id);
  return site ? siteKey(site.id) : v.name;
};

export interface LogHandlers {
  onGo(v: Visit): void;
}

function when(t: number, now = Date.now()): string {
  const day = (ms: number): number => Math.floor((ms - new Date(ms).getTimezoneOffset() * 60_000) / 86_400_000);
  const d = day(now) - day(t);
  if (d <= 0) return 'today';
  if (d === 1) return 'yesterday';
  if (d < 14) return `${d} days ago`;
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** The log of places you've been, and the short note that appears when you reach a new one. */
export class LogPanel {
  private onlyFav = false;
  private renaming = '';
  /** the place you're at now */
  here = '';
  private noteTimer = 0;

  constructor(
    private readonly root: HTMLElement,
    private readonly button: HTMLButtonElement,
    private readonly note: HTMLElement,
    private readonly log: Logbook,
    private readonly handlers: LogHandlers,
  ) {
    button.addEventListener('click', () => {
      this.toggle();
      button.blur();
    });
    root.addEventListener('keydown', (e) => e.stopPropagation());
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  toggle(show = !this.open): void {
    this.root.hidden = !show;
    document.body.toggleAttribute('data-log', show);
    this.button.setAttribute('aria-expanded', String(show));
    this.renaming = '';
    if (show) {
      this.note.hidden = true;
      this.render();
    }
  }

  /** Redraw, unless a name is being typed. */
  refresh(): void {
    if (this.open && !this.renaming) this.render();
  }

  rename(id: string): void {
    this.onlyFav = false;
    if (!this.open) this.toggle(true);
    this.renaming = id;
    this.render();
    const input = this.root.querySelector('input');
    input?.scrollIntoView({ block: 'nearest' });
    input?.select();
  }

  /** "First visit" for a few seconds. */
  announce(v: Visit): void {
    if (this.open) return;
    const name = el('button', '', v.invented ? 'Name it' : 'Give it a name');
    name.addEventListener('click', () => this.rename(v.id));
    const fav = el('button', '', 'Add to favourites');
    fav.addEventListener('click', () => {
      this.log.change(v.id, { fav: true });
      fav.textContent = 'Added';
      this.hideNote(1200);
    });
    const text = el('span', '', `First visit${v.landed ? ' and landing' : ''}: `);
    text.append(nameEl('strong', '', v.name, keyOf(v)));
    this.note.replaceChildren(text, name, fav);
    this.note.hidden = false;
    this.hideNote(7000);
  }

  private hideNote(ms: number): void {
    clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => (this.note.hidden = true), ms);
  }

  private render(): void {
    const all = this.log.all;
    const landings = all.filter((v) => v.landed).length;
    const close = el('button', 'close', '×');
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => this.toggle(false));
    const count = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
    const nodes: HTMLElement[] = [close, el('h2', '', 'Places you’ve been')];
    if (!all.length) {
      nodes.push(el('p', 'lead', 'Nowhere yet. Pick a star and press “Fly here”, and it will be written down.'));
    } else {
      nodes.push(el('p', 'lead', `${count(all.length, 'place')}${landings ? `, ${count(landings, 'landing')}` : ''}`));
      const tabs = el('div', 'actions');
      for (const [text, fav] of [['All', false], ['Favourites', true]] as const) {
        const b = el('button', this.onlyFav === fav ? 'primary' : '', text);
        b.setAttribute('aria-pressed', String(this.onlyFav === fav));
        b.addEventListener('click', () => {
          this.onlyFav = fav;
          this.renaming = '';
          this.render();
        });
        tabs.append(b);
      }
      nodes.push(tabs);
      const shown = this.onlyFav ? all.filter((v) => v.fav) : all;
      if (!shown.length) nodes.push(el('p', 'note', 'No favourites yet. Press the star next to a place to keep it here.'));
      const ul = el('ul', 'visits');
      for (const v of shown) ul.append(this.item(v));
      nodes.push(ul);
    }
    const top = this.root.scrollTop;
    this.root.replaceChildren(...nodes);
    this.root.scrollTop = top;
  }

  private item(v: Visit): HTMLElement {
    const li = el('li');
    if (v.id === this.here) li.setAttribute('aria-current', 'location');
    if (v.id === this.renaming) {
      const form = document.createElement('form');
      const input = document.createElement('input');
      input.maxLength = 40;
      input.value = v.own || v.name;
      input.setAttribute('aria-label', `Your name for ${v.name}`);
      const save = el('button', '', 'Save');
      form.append(input, save);
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        this.renaming = '';
        const own = input.value.trim();
        this.log.change(v.id, { own: own === v.name ? '' : own });
        this.render();
      });
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        this.renaming = '';
        this.render();
      });
      li.append(form);
      return li;
    }
    const go = el('button', 'go');
    const bits = [v.own ? `${v.name}. ${v.what}` : v.what, v.landed ? 'Landed' : '', v.id === this.here ? 'You’re here' : `Visited ${when(v.last)}`];
    go.append(nameEl('span', 'place', v.name, keyOf(v)), el('span', 'type', `${bits.filter(Boolean).join('. ')}.`));
    go.addEventListener('click', () => this.handlers.onGo(v));
    const tool = (text: string, label: string, act: () => void, cls = ''): HTMLElement => {
      const b = el('button', `tool ${cls}`, text);
      b.setAttribute('aria-label', `${label} ${v.own || v.name}`);
      b.title = label;
      b.addEventListener('click', act);
      return b;
    };
    const fav = tool(v.fav ? '★' : '☆', v.fav ? 'Remove from favourites:' : 'Add to favourites:', () => this.log.change(v.id, { fav: !v.fav }));
    fav.setAttribute('aria-pressed', String(v.fav));
    li.append(go, fav, tool('Rename', 'Rename', () => this.rename(v.id), 'text'), tool('×', 'Remove from the log:', () => this.log.change(v.id, { gone: true, fav: false, own: '' })));
    return li;
  }
}
