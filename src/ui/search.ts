import { MOONS } from '../data/moons';
import { OBJECT_KIND, objectById, OBJECTS, PLACES } from '../data/objects';
import { EARTH_PLACES } from '../data/places';
import { WORLD_PLACES } from '../data/worldPlaces';
import { SHOWS } from '../data/shows';
import { LITTLE_ONES } from '../data/smallBodies';
import { ANDROMEDA_STARS } from '../gen/andromeda';
import { hiddenNamed } from '../gen/hidden';
import type { GenStar } from '../gen/sectors';
import type { HygNameEntry } from '../data/hyg';
import type { SystemRecord } from '../data/systems';
import { FAMOUS, galaxyId, type Galaxy } from '../data/galaxies';

/** What a search result / pick / info panel points at. */
export type StarRef =
  | { kind: 'hyg'; index: number }
  /** a systems.json entry not linked to an HYG star (its own marker) */
  | { kind: 'system'; index: number }
  /** snapshot of a Gaia record (the node may be evicted later); `id` is '' until it has been looked up */
  | { kind: 'gaia'; id: string; node?: string; index?: number; pos: [number, number, number]; absMagQ: number; bpRpQ: number }
  | { kind: 'gen'; star: GenStar }
  /** a black hole, nebula, cluster... (src/data/objects.ts) */
  | { kind: 'object'; id: string }
  /** another galaxy (src/data/galaxies.ts) */
  | { kind: 'galaxy'; id: string };

export function refKey(r: StarRef): string {
  switch (r.kind) {
    case 'hyg':
    case 'system':
      return `${r.kind}:${r.index}`;
    case 'gaia':
      return `gaia:${r.pos.map((v) => v.toFixed(2)).join()}`;
    case 'gen':
      return `gen:${r.star.id}`;
    case 'object':
      return `object:${r.id}`;
    case 'galaxy':
      return `galaxy:${r.id}`;
  }
}

export interface IndexEntry {
  /** the name as written (normalized inside buildIndex) */
  key: string;
  /** display name of the star/system it leads to */
  label: string;
  ref: StarRef;
  /** 0 = proper/system/planet name (listed first), 1 = catalog id. Default 1. */
  rank?: number;
  /** it leads to this planet, moon or spacecraft of the star `ref` */
  body?: string;
}

export interface Result {
  label: string;
  ref: StarRef;
  /** the name that matched (may be an alias of `label`) */
  match: string;
  /** a planet, moon or spacecraft of the star `ref` */
  body?: string;
}

interface Tier {
  /** "\n"-separated normalized keys, with a leading and trailing "\n" */
  text: string;
  /** start offset of each key in `text` */
  starts: Int32Array;
  /** entry index of each key */
  entry: Int32Array;
}

export interface SearchIndex {
  readonly size: number;
  readonly keys: string[];
  readonly raw: string[];
  readonly labels: string[];
  readonly refs: StarRef[];
  readonly bodies: (string | undefined)[];
  readonly ranks: Uint8Array;
  /** one per rank, rank 0 first */
  readonly tiers: Tier[];
}

const GREEK: Record<string, string> = {};
for (const [full, short] of [
  ['alpha', 'alp'], ['beta', 'bet'], ['gamma', 'gam'], ['delta', 'del'], ['epsilon', 'eps'], ['zeta', 'zet'],
  ['eta', 'eta'], ['theta', 'the'], ['iota', 'iot'], ['kappa', 'kap'], ['lambda', 'lam'],
  ['mu', 'mu'], ['nu', 'nu'], ['xi', 'xi'], ['omicron', 'omi'], ['pi', 'pi'], ['rho', 'rho'], ['sigma', 'sig'],
  ['tau', 'tau'], ['upsilon', 'ups'], ['phi', 'phi'], ['chi', 'chi'], ['psi', 'psi'], ['omega', 'ome'],
]) {
  GREEK[full] = short;
  GREEK[short] = short;
}

/** Search key: accents folded, lower case, punctuation/spaces removed; Greek letters and their 3-letter
 *  forms ("alpha", "alp") become one token, "gliese"/"gl"/"gj" become "gj". */
export function normalizeQuery(s: string): string {
  return normalizeTokens(s).join('');
}

/** Index key without Greek component digits ("Alpha1 Cen" -> as "Alpha Cen"), or null if there are none. */
function componentFreeKey(s: string): string | null {
  const t = normalizeTokens(s);
  let changed = false;
  for (let i = 0; i < t.length; i++) {
    const m = /^([a-z]+)\d+$/.exec(t[i]);
    if (m && GREEK[m[1]] === m[1]) {
      t[i] = m[1];
      changed = true;
    }
  }
  return changed ? t.join('') : null;
}

function rawTokens(s: string): string[] {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/);
}

const GREEK_FULL = Object.keys(GREEK)
  .filter((k) => k.length > GREEK[k].length)
  .concat('gliese');
const shortOf = (w: string): string => (w === 'gliese' ? 'gj' : GREEK[w]);

/** Query-only normalization for search-as-you-type: like normalizeQuery, but a token of >= 3 letters that is
 *  a prefix of a Greek name or "gliese" ("alph", "epsil", "gli") maps to the short form, and a leading
 *  Greek/Gliese word is split off a longer token ("alphacma" -> "alp" + "cma"), so that every prefix of
 *  "alpha cma" lands on the same key as the full spelling. */
export function expandQuery(s: string): string {
  const out: string[] = [];
  for (const t of rawTokens(s)) {
    if (!t) continue;
    const m = /^([a-z]+)(\d*)$/.exec(t);
    if (m) {
      const [, L, D] = m;
      if (L.length >= 3) {
        const full = GREEK_FULL.find((w) => w.startsWith(L));
        if (full) {
          out.push(shortOf(full) + D);
          continue;
        }
        const lead = GREEK_FULL.find((w) => L.length > w.length && L.startsWith(w));
        if (lead) {
          out.push(shortOf(lead), ...normalizeTokens(L.slice(lead.length) + D));
          continue;
        }
      }
    }
    out.push(...normalizeTokens(t));
  }
  return out.join('');
}

function normalizeTokens(s: string): string[] {
  const tokens = rawTokens(s);
  const out: string[] = [];
  for (const t of tokens) {
    if (!t) continue;
    const greek = /^([a-z]+)(\d*)$/.exec(t);
    if (greek && GREEK[greek[1]]) {
      out.push(GREEK[greek[1]] + greek[2]);
      continue;
    }
    const gl = /^(?:gliese|gl|gj)(\d.*)?$/.exec(t);
    out.push(gl ? `gj${gl[1] ?? ''}` : t);
  }
  return out;
}

/** Build the name index (cheap enough for ~500k names, but run it after the first render). */
export function buildIndex(entries: readonly IndexEntry[]): SearchIndex {
  const keys: string[] = [];
  const raw: string[] = [];
  const labels: string[] = [];
  const refs: StarRef[] = [];
  const bodies: (string | undefined)[] = [];
  const rankList: number[] = [];
  const push = (k: string, e: IndexEntry): void => {
    keys.push(k);
    raw.push(e.key);
    labels.push(e.label);
    refs.push(e.ref);
    bodies.push(e.body);
    rankList.push(Math.max(0, Math.min(255, e.rank ?? 1)));
  };
  for (const e of entries) {
    const k = normalizeQuery(e.key);
    if (!k) continue;
    push(k, e);
    // "alpha cen" should also find "Alpha1 Cen" / "Alpha2 Cen"
    const alt = /[a-z]\d/i.test(e.key) ? componentFreeKey(e.key) : null;
    if (alt && alt !== k) push(alt, e);
  }
  const ranks = Uint8Array.from(rankList);
  const maxRank = keys.length ? Math.max(...new Set(rankList)) : -1;
  const tiers: Tier[] = [];
  for (let r = 0; r <= maxRank; r++) {
    const parts: string[] = [];
    const starts: number[] = [];
    const entry: number[] = [];
    let off = 1;
    for (let i = 0; i < keys.length; i++) {
      if (ranks[i] !== r) continue;
      parts.push(keys[i]);
      starts.push(off);
      entry.push(i);
      off += keys[i].length + 1;
    }
    if (!parts.length) continue;
    tiers.push({ text: `\n${parts.join('\n')}\n`, starts: Int32Array.from(starts), entry: Int32Array.from(entry) });
  }
  return { size: keys.length, keys, raw, labels, refs, bodies, ranks, tiers };
}

/** Entry whose key contains text offset `pos`. */
function entryAt(t: Tier, pos: number): number {
  let lo = 0;
  let hi = t.starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (t.starts[mid] <= pos) lo = mid;
    else hi = mid - 1;
  }
  return t.entry[lo];
}

/** Prefix candidates considered per tier before ranking by length (bounds the work for 1-letter queries). */
const PREFIX_SCAN = 3000;
/** Substring occurrences examined per tier (bounds the work; dedupe and prefix hits may drop many). */
const SUBSTRING_SCAN = 20000;

/** Exact normalized matches first, then prefix matches (names before catalog ids, shorter first), then
 *  substring matches. One result per star. Empty or punctuation-only query -> []. */
export function search(index: SearchIndex, q: string, limit = 12): Result[] {
  const nq = normalizeQuery(q);
  const out: Result[] = [];
  if (!nq || limit <= 0) return out;
  // "the moon" is the Moon
  const bare = q.replace(/^\s*the\s+(?=\S)/i, '');
  if (bare !== q) {
    out.push(...search(index, bare, limit));
    if (out.length < limit) runSearch(index, nq, limit, out, new Set(out.map((r) => resultKey(r.ref, r.body))));
    return out;
  }
  const nx = expandQuery(q);
  // the plain key first (names such as "Alphard" start with a Greek word), then the prefix/split reading
  runSearch(index, nq, limit, out, new Set());
  if (nx && nx !== nq && out.length < limit) runSearch(index, nx, limit, out, new Set(out.map((r) => resultKey(r.ref, r.body))));
  return out;
}

/** Each planet, moon and spacecraft is a result of its own, next to its star. */
const resultKey = (ref: StarRef, body?: string): string => refKey(ref) + (body ? `/${body}` : '');

function runSearch(index: SearchIndex, nq: string, limit: number, out: Result[], seen: Set<string>): Result[] {
  const add = (i: number): boolean => {
    const k = resultKey(index.refs[i], index.bodies[i]);
    if (!seen.has(k)) {
      seen.add(k);
      out.push({ label: index.labels[i], ref: index.refs[i], match: index.raw[i], ...(index.bodies[i] && { body: index.bodies[i] }) });
    }
    return out.length >= limit;
  };

  const whole = `\n${nq}\n`;
  for (const t of index.tiers) {
    for (let p = t.text.indexOf(whole); p >= 0; p = t.text.indexOf(whole, p + 1)) if (add(entryAt(t, p + 1))) return out;
  }

  const needle = `\n${nq}`;
  for (const t of index.tiers) {
    const cands: number[] = [];
    for (let p = t.text.indexOf(needle); p >= 0 && cands.length < PREFIX_SCAN; p = t.text.indexOf(needle, p + 1)) {
      const i = entryAt(t, p + 1);
      if (index.keys[i] !== nq) cands.push(i);
    }
    cands.sort((a, b) => {
      const la = index.labels[a];
      const lb = index.labels[b];
      return index.keys[a].length - index.keys[b].length || (la < lb ? -1 : la > lb ? 1 : a - b);
    });
    for (const i of cands) if (add(i)) return out;
  }

  for (const t of index.tiers) {
    let n = 0;
    for (let p = t.text.indexOf(nq); p >= 0 && n < SUBSTRING_SCAN; p = t.text.indexOf(nq, p + 1)) {
      n++;
      if (t.text.charCodeAt(p - 1) === 10) continue; // a prefix match, already listed
      if (add(entryAt(t, p))) return out;
    }
  }
  return out;
}

/** What people call them. */
const NICKNAMES: readonly (readonly [string, ...string[]])[] = [
  ['Sol', 'Sun', 'Our Sun'],
  ['Polaris', 'North Star', 'Pole Star', 'Northern Star'],
  ['Sirius', 'Dog Star', 'Brightest star'],
  ['Mars', 'Red Planet'],
  ['Venus', 'Morning Star', 'Evening Star'],
  ['Moon', 'Luna', 'Our Moon'],
  ['International Space Station', 'Space station'],
  ['Hubble Space Telescope', 'Space telescope'],
  ['James Webb Space Telescope', 'James Webb', 'Webb telescope', 'Space telescope'],
  ['Proxima Centauri', 'Proxima', 'Nearest star', 'Closest star'],
  ['Proxima Centauri b', 'Proxima b', 'Nearest exoplanet', 'Closest exoplanet'],
  ['Proxima Centauri c', 'Proxima c'],
  ['Proxima Centauri d', 'Proxima d'],
  ...['Perseverance', 'Curiosity', 'Opportunity', 'Spirit', 'Zhurong', 'Pathfinder'].map((n) => [n, 'Mars rover'] as const),
  ...['Viking 1', 'Viking 2', 'InSight', 'Phoenix'].map((n) => [n, 'Mars lander'] as const),
  ['Pathfinder', 'Sojourner'],
  ['Perseverance', 'Ingenuity', 'Mars helicopter'],
  ...['Lunokhod 1', 'Chang’e 3', 'Chang’e 4', 'Chandrayaan-3'].map((n) => [n, 'Moon rover'] as const),
  ...['Apollo 11', 'Apollo 12', 'Apollo 14', 'Apollo 15', 'Apollo 16', 'Apollo 17'].map((n) => [n, 'Moon landing', 'Moon lander'] as const),
];

/** "Planet of the Sun", "Moon of Jupiter"... */
export function bodyWhat(name: string, ref: StarRef, star: string): string {
  const solar = ref.kind === 'hyg' && ref.index === 0;
  const moon = solar && MOONS.find((m) => m.name === name);
  const small = solar && LITTLE_ONES.find((b) => b.name === name);
  if (moon) return `Moon of ${moon.planet}`;
  if (small) return small.craft?.invented ? 'Invented space station' : small.craft ? 'Spacecraft' : 'Small world of the Sun';
  if (solar && name === 'Pluto') return 'Dwarf planet of the Sun';
  return `${ref.kind === 'gen' ? 'Invented planet' : 'Planet'} of ${solar ? 'the Sun' : star}`;
}

/** Search sources: HYG display + catalog names, system names + alt names, planet names (incl. the Solar System's). */
export function searchEntries(names: Map<number, HygNameEntry>, systems: readonly SystemRecord[], galaxies: readonly Galaxy[] = []): IndexEntry[] {
  const out: IndexEntry[] = [];
  for (const s of SHOWS) for (const key of [s.name, ...s.alt]) out.push({ key, label: s.name, ref: { kind: 'object', id: `show:${s.id}` }, rank: 0 });
  for (const p of Object.values(WORLD_PLACES).flat()) for (const key of [p.name, ...p.alt]) out.push({ key, label: p.name, ref: { kind: 'object', id: `place:${p.id}` }, rank: 0 });
  // objects first, so that they win over a star of the same name
  for (const o of OBJECTS) for (const key of [o.name, ...o.alt]) out.push({ key, label: o.name, ref: { kind: 'object', id: o.id }, rank: 0 });
  for (const g of galaxies) for (const key of [g.name, ...g.alt]) out.push({ key, label: g.name, ref: { kind: 'galaxy', id: g.id }, rank: /^(PGC|IC|NGC)/.test(key) ? 1 : 0 });
  for (const s of ANDROMEDA_STARS) {
    const ref: StarRef = { kind: 'gen', star: s };
    out.push({ key: s.name!, label: s.name!, ref, rank: 0 });
    for (const p of s.planets!) out.push({ key: p.name, label: p.name, body: p.name, ref, rank: 0 });
  }
  for (const [i, n] of names) {
    const ref: StarRef = { kind: 'hyg', index: i };
    if (n.name) out.push({ key: n.name, label: n.name, ref, rank: /^(HD|HIP|HR|Gliese) /.test(n.name) ? 1 : 0 });
    if (/^Alpha[12] Cen;/.test(n.altNames)) out.push({ key: 'Alpha Centauri', label: n.name, ref, rank: 0 });
    if (n.altNames) for (const a of n.altNames.split('; ')) if (a) out.push({ key: a, label: n.name || a, ref, rank: 1 });
  }
  systems.forEach((s, i) => {
    const ref: StarRef = s.hyg !== null ? { kind: 'hyg', index: s.hyg } : { kind: 'system', index: i };
    const label = s.hyg !== null ? names.get(s.hyg)?.name || s.name : s.name;
    if (s.name) out.push({ key: s.name, label, ref, rank: 0 });
    for (const k of s.alt) if (k) out.push({ key: k, label, ref, rank: 1 });
    for (const p of s.planets) {
      if (!p.name) continue;
      out.push({ key: p.name, label: p.name, body: p.name, ref, rank: 0 });
      // the other names of the star go for its planets too
      if (i && p.name.startsWith(`${s.name} `)) for (const k of s.alt) if (k) out.push({ key: k + p.name.slice(s.name.length), label: p.name, body: p.name, ref, rank: 1 });
    }
    if (i !== 0) return;
    for (const m of MOONS) out.push({ key: m.name, label: m.name, body: m.name, ref, rank: 0 });
    for (const b of LITTLE_ONES) for (const key of [b.name, ...(b.alt ?? [])]) out.push({ key, label: b.name, body: b.name, ref, rank: 0 });
  });
  const byLabel = new Map<string, IndexEntry>();
  for (const e of out) if (!e.rank && !byLabel.has(e.label) && !(e.ref.kind === 'object' && e.ref.id.startsWith('show:'))) byLabel.set(e.label, e);
  for (const [label, ...keys] of NICKNAMES) {
    const e = byLabel.get(label);
    if (e) for (const key of keys) out.push({ ...e, key });
  }
  return out;
}

/** Places to go, listed while the search box is empty. */
export const suggestions = (): Result[] => [
  ...SHOWS.map((s): Result => ({ label: s.name, ref: { kind: 'object', id: `show:${s.id}` }, match: 'Watch it' })),
  ...EARTH_PLACES.map((p): Result => ({ label: p.name, ref: { kind: 'object', id: `place:${p.id}` }, match: 'Real place on Earth' })),
  ...(['Mars', 'Moon'] as const).flatMap((w) => WORLD_PLACES[w].filter((p) => !p.id.includes('-at-')).map((p): Result => ({ label: p.name, ref: { kind: 'object', id: `place:${p.id}` }, match: w === 'Mars' ? 'Real place on Mars' : 'Real place on the Moon' }))),
  ...PLACES.map((id) => objectById(id)!).map((o): Result => ({ label: o.name, ref: { kind: 'object', id: o.id }, match: OBJECT_KIND[o.type] })),
  ...ANDROMEDA_STARS.map((star): Result => ({ label: star.name!, ref: { kind: 'gen', star }, match: 'Star in Andromeda' })),
  ...FAMOUS.map((name): Result => ({ label: name, ref: { kind: 'galaxy', id: galaxyId(name) }, match: 'Galaxy' })),
];

const U64_MAX = (1n << 64n) - 1n;

/** "Gaia DR4 <id>" (any case/spacing, "DR4" optional) or a bare number of >= 10 digits -> the id; else null. */
export function parseGaiaQuery(q: string): bigint | null {
  const s = q.trim().toLowerCase().replace(/\s+/g, ' ');
  const m = /^gaia ?(?:dr[34])? ?(\d{1,20})$/.exec(s) ?? /^(\d{10,20})$/.exec(s);
  if (!m) return null;
  const id = BigInt(m[1]);
  return id <= U64_MAX ? id : null;
}

export interface SearchBoxOptions {
  /** current index, or null while it is being built */
  index(): SearchIndex | null;
  /** loaded Gaia star with this id, as a result, or null */
  findGaia(id: bigint): Promise<Result | null>;
  onChoose(r: Result): void;
  /** the name of a star */
  nameOf(ref: StarRef): string;
}

/** Dropdown of results under the search input: arrows move, Enter chooses (the first by default), Esc closes. */
export class SearchBox {
  private readonly list: HTMLUListElement;
  private results: Result[] = [];
  private active = -1;
  /** the Gaia number being looked up; result undefined while waiting */
  private gaia: { id: bigint | null; result: Result | null | undefined } = { id: null, result: undefined };

  constructor(
    private readonly input: HTMLInputElement,
    private readonly opts: SearchBoxOptions,
  ) {
    this.list = document.createElement('ul');
    this.list.id = 'search-results';
    this.list.setAttribute('role', 'listbox');
    this.list.hidden = true;
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-controls', this.list.id);
    input.setAttribute('aria-autocomplete', 'list');
    input.insertAdjacentElement('afterend', this.list);
    input.addEventListener('input', () => this.update());
    input.addEventListener('focus', () => {
      input.select(); // a new word takes the place of the old one
      this.update();
    });
    input.addEventListener('keydown', this.onKey);
    input.addEventListener('blur', () => this.close());
    // mousedown (not click) so the input's blur does not close the list first
    this.list.addEventListener('mousedown', (e) => {
      if (e.button) return; // only a plain click or tap
      const li = (e.target as HTMLElement).closest('li');
      const i = li ? Number(li.dataset.i) : -1;
      if (i >= 0 && this.results[i]) {
        e.preventDefault();
        this.choose(i);
      }
    });
  }

  /** Empty the box, e.g. when a star was picked in the sky instead. */
  clear(): void {
    this.input.value = '';
    this.results = [];
    this.close();
  }

  /** Run the query in the input (also used after the index becomes ready). */
  update(): void {
    const q = this.input.value;
    const t0 = performance.now();
    const index = this.opts.index();
    let results: Result[] = [];
    const gaiaId = parseGaiaQuery(q);
    if (gaiaId !== null) {
      if (gaiaId !== this.gaia.id) {
        const mine = (this.gaia = { id: gaiaId, result: undefined as Result | null | undefined });
        this.opts.findGaia(gaiaId).catch(() => null).then((r) => {
          mine.result = r;
          if (this.gaia === mine && document.activeElement === this.input) this.update();
        });
      }
      if (this.gaia.result) results.push(this.gaia.result);
    } else if (!q.trim()) {
      results = suggestions();
    } else if (index) {
      results = search(index, q);
    }
    const secret = gaiaId === null && hiddenNamed(q);
    if (secret) results.unshift({ label: secret.body ?? secret.star.name!, ref: { kind: 'gen', star: secret.star }, match: 'Hidden star', ...(secret.body && { body: secret.body }) });
    this.results = results;
    this.active = results.length && q.trim() ? 0 : -1;
    this.render(q, gaiaId !== null ? this.gaia.result !== undefined : index !== null, gaiaId !== null);
    if (gaiaId === null) this.gaia = { id: null, result: undefined };
    this.input.dataset.searchMs = (performance.now() - t0).toFixed(2);
  }

  private render(q: string, ready: boolean, gaia: boolean): void {
    const items: HTMLLIElement[] = this.results.map((r, i) => {
      const li = document.createElement('li');
      li.dataset.i = String(i);
      li.setAttribute('role', 'option');
      if (i === this.active) li.className = 'active';
      li.textContent = r.label;
      const note = r.body ? bodyWhat(r.body, r.ref, this.opts.nameOf(r.ref)) : r.match && normalizeQuery(r.match) !== normalizeQuery(r.label) ? r.match : '';
      if (note) {
        const alias = document.createElement('span');
        alias.className = 'alias';
        alias.textContent = note;
        li.append(alias);
      }
      return li;
    });
    if (!items.length && normalizeQuery(q)) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = !ready ? (gaia ? 'Looking it up…' : 'Indexing names…') : gaia ? 'No loaded Gaia star with that id' : 'No matches';
      items.push(li);
    }
    this.list.replaceChildren(...items);
    this.list.hidden = items.length === 0 || document.activeElement !== this.input;
  }

  private close(): void {
    this.list.hidden = true;
  }

  private choose(i: number): void {
    const r = this.results[i];
    if (!r) return;
    this.input.value = r.label;
    this.close();
    this.input.blur();
    this.opts.onChoose(r);
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    const n = this.results.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!n) return;
      this.active = e.key === 'ArrowDown' ? (this.active + 1) % n : (Math.max(this.active, 0) + n - 1) % n;
      this.list.querySelectorAll('li').forEach((li, k) => {
        li.classList.toggle('active', k === this.active);
        if (k === this.active) li.scrollIntoView({ block: 'nearest' });
      });
      this.list.hidden = false;
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (this.active >= 0) this.choose(this.active);
    } else if (e.key === 'Escape') {
      this.close();
      this.input.blur();
    }
  };
}
