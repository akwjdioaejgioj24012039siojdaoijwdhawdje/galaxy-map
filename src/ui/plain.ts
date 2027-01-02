import type { InfoRow } from './infoPanel';

const timers = new WeakMap<Element, number>();
/** Show a short message for a while. A later message, even the same one again, gets its full time. */
export function tell(line: Element, text: string, ms: number): void {
  clearTimeout(timers.get(line));
  line.textContent = text;
  timers.set(line, window.setTimeout(() => line.textContent === text && (line.textContent = ''), ms));
}

export function el(tag: string, cls = '', text = ''): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** How far the sidebar reaches over the picture, px. */
export const sidebarEdge = (): number => (innerWidth > 720 && document.body.dataset.menus !== 'off' && !document.body.hasAttribute('data-tour') ? 268 : 0);

/** Where panels go: into the sidebar. */
export const sidebar = (): HTMLElement => document.getElementById('side-body') ?? document.body;
/** The words on a button that also has a picture. */
export const relabel = (b: HTMLElement, text: string): void => void ((b.querySelector('span') ?? b).textContent = text);

/** A row as people read it: "Temperature est." + "5770 K" -> "Temperature", "about 5770 K". Rows of an
 *  invented star lose their "(generated)": the panel says so once, at the top. */
export function plainRow(r: InfoRow): { label: string; value: string } {
  if (r.label.endsWith(' (generated)')) return { label: r.label.slice(0, -' (generated)'.length), value: r.value };
  if (!r.label.endsWith(' est.')) return { label: r.label, value: r.value };
  const word = r.value === 'unknown' ? '' : /^[-\d]/.test(r.value) ? 'about ' : 'probably ';
  return { label: r.label.slice(0, -' est.'.length), value: word + r.value };
}

/** The main facts as a list, the rest folded under "More details". */
export function factNodes(rows: readonly InfoRow[], extra: readonly HTMLElement[] = []): HTMLElement[] {
  const list = (rs: readonly InfoRow[]): HTMLElement => {
    const dl = el('dl', 'facts');
    for (const r of rs) {
      const p = plainRow(r);
      dl.append(el('dt', '', p.label), el('dd', p.value === 'unknown' ? 'unknown' : '', p.value));
    }
    return dl;
  };
  const nodes = [list(rows.filter((r) => !r.more))];
  const more = rows.filter((r) => r.more);
  if (more.length || extra.length) {
    const d = el('details', 'more');
    d.append(el('summary', '', 'More details'));
    if (more.length) d.append(list(more));
    d.append(...extra);
    nodes.push(d);
  }
  return nodes;
}

const COLOURS: [number, string][] = [
  [10000, 'blue'],
  [7500, 'blue-white'],
  [6000, 'white'],
  [5200, 'yellow'],
  [3700, 'orange'],
  [0, 'red'],
];

/** Everyday colour of a star from its temperature (K), or "" when unknown. */
export const starColourWord = (teff: number | null): string =>
  teff === null || !Number.isFinite(teff) ? '' : COLOURS.find(([t]) => teff >= t)![1];
