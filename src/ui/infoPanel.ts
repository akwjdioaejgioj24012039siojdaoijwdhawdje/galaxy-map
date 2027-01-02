import { PROPER_NAMES } from '../data/properNames';
import { fateOf, type Fate } from '../core/stellarFate';
import { absMagFromQ, bpRpFromQ, type DecodedStars } from '../data/decode';
import { HYG_FLAG_HAS_PLANETS, type HygNameEntry } from '../data/hyg';
import type { SystemRecord } from '../data/systems';
import { generatePlanets } from '../gen/planets';
import { apparentMag, estimateTeff, LY_PER_PC, spectralClassFromTeff } from '../core/starPhysics';
import { ANDROMEDA, ANDROMEDA_STARS } from '../gen/andromeda';
import type { StarRef } from './search';
import { hasCloseUp, OBJECT_KIND, objectById } from '../data/objects';
import { objectRows } from '../render/objectView';
import { ABOUT, KIND_WORDS, type Galaxy } from '../data/galaxies';
import { called, nameEl } from './names';
import { el, factNodes, starColourWord } from './plain';

/** What the info panel needs to know about the loaded data (all optional while loading). */
export interface StarContext {
  hyg: DecodedStars | null;
  hygNames: Map<number, HygNameEntry> | null;
  systems: SystemRecord[] | null;
  /** HYG index -> systems.json index */
  hygSystem: Map<number, number> | null;
  galaxies?: readonly Galaxy[];
}

export interface InfoRow {
  label: string;
  value: string;
  /** generated or estimated: shown with class `gen` */
  gen: boolean;
  /** shown under "More details" */
  more?: boolean;
}

export const INVENTED_STAR = 'This star is invented. Real surveys cannot see most stars this far out, so a model of the Milky Way fills them in.';
export const INVENTED_HIDDEN = 'This star is not real. It was hidden on this map for somebody to find.';
export const INVENTED_WORLD = 'This star and its planets are invented. No planet has been found for certain in another galaxy yet.';

export interface StarInfo {
  title: string;
  /** one plain sentence, e.g. "A red star, 40.5 light-years from the Sun, with 7 known planets." */
  lead: string;
  /** e.g. "From the HYG star catalogue" */
  source: string;
  /** source is generated */
  generated: boolean;
  /** other catalog names, "" if none */
  ids: string;
  rows: InfoRow[];
  planets: { text: string; gen: boolean; names: string[] };
  pos: [number, number, number];
  /** label of the button that opens its close-up; null: there is none. Default "Open system". */
  closeUp?: string | null;
  /** a nebula to fly through */
  through?: boolean;
  /** how the star will end, where that can be told */
  fate?: Fate | null;
  teff?: number | null;
  /** shown under the facts */
  note?: string;
  /** other places to go from here */
  visits?: { title: string; refs: StarRef[] };
}

export const UNKNOWN = 'unknown';

const fmt = (v: number | null | undefined, digits = 2): string =>
  v === null || v === undefined || !Number.isFinite(v) ? UNKNOWN : v.toFixed(digits);
const sig = (v: number): string =>
  Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-US') : Number(v.toPrecision(3)).toString();

/** 2540000 -> "2.54 million" */
function bigText(v: number, unit: string): string {
  if (v < 1e6) return `${Number(v.toPrecision(2)).toLocaleString('en-US')}${unit}`;
  const [n, word] = v < 1e9 ? [v / 1e6, 'million'] : [v / 1e9, 'billion'];
  return `${Number(n.toPrecision(3))} ${word}${unit}`;
}

/** Years since the light left a galaxy that is `ly` light-years away now: fewer than that, as space has grown since. */
export function lookBack(ly: number): number {
  const hubbleLy = 13.97e9;
  const z = ly / hubbleLy;
  return ly * (1 - z / 2);
}

function distanceText(d: number): string {
  if (!Number.isFinite(d)) return UNKNOWN;
  if (d < 1e-3) return 'here (the Sun)';
  return `${sig(d * LY_PER_PC)} light-years`;
}

function leadText(teff: number | null, d: number, planets: number, known: string): string {
  const colour = starColourWord(teff);
  const star = colour ? `${/^[aeiou]/.test(colour) ? 'An' : 'A'} ${colour} star` : 'A star';
  const where = !Number.isFinite(d) ? '' : d < 1e-3 ? ', our own' : `, ${distanceText(d)} from the Sun`;
  const with_ = planets ? `${where ? ',' : ''} with ${planets} ${known}planet${planets === 1 ? '' : 's'}` : '';
  return `${star}${where}${with_}.`;
}

/** Pluto is listed with the planets of the Sun, but it isn't counted as one. */
export function planetCount(ps: readonly { name: string }[]): string {
  const n = ps.length;
  return ps.some((p) => p.name === 'Pluto') ? `${n - 1} planets and dwarf planet Pluto` : `${n} known planet${n === 1 ? '' : 's'}`;
}

const ARCSEC = Math.PI / (180 * 3600);

/** Index of the systems.json entry at the same place as a Gaia star, or -1: within 0.002 pc, or within
 *  2 arcsec on the sky and 10 % in distance (Gaia and the exoplanet catalogues differ in precision). */
export function matchSystemByPosition(pos: readonly number[], systems: readonly SystemRecord[] | null): number {
  if (!systems || !pos.every(Number.isFinite)) return -1;
  const d = Math.hypot(pos[0], pos[1], pos[2]);
  let best = -1;
  let bestSep = Infinity;
  for (let i = 0; i < systems.length; i++) {
    const p = systems[i].pos;
    const sep = Math.hypot(p[0] - pos[0], p[1] - pos[1], p[2] - pos[2]);
    let ok = sep <= 0.002;
    if (!ok && d > 0) {
      const ds = Math.hypot(p[0], p[1], p[2]);
      if (ds > 0 && Math.abs(ds - d) <= 0.1 * d) {
        const cos = (p[0] * pos[0] + p[1] * pos[1] + p[2] * pos[2]) / (ds * d);
        ok = Math.acos(Math.min(1, Math.max(-1, cos))) <= 2 * ARCSEC;
      }
    }
    if (ok && sep < bestSep) {
      best = i;
      bestSep = sep;
    }
  }
  return best;
}

/** Display name for hover labels and results. */
export function starName(ref: StarRef, ctx: StarContext): string {
  switch (ref.kind) {
    case 'hyg':
      return ctx.hygNames?.get(ref.index)?.name || PROPER_NAMES.get(ref.index) || `HYG ${ref.index}`;
    case 'system':
      return ctx.systems?.[ref.index]?.name ?? `System ${ref.index}`;
    case 'gaia':
      return ref.id ? `Gaia DR4 ${ref.id}` : 'Gaia star';
    case 'gen':
      return ref.star.name ?? ref.star.id;
    case 'object':
      return objectById(ref.id)?.name ?? ref.id;
    case 'galaxy':
      return ctx.galaxies?.find((g) => g.id === ref.id)?.name ?? ref.id;
  }
}

/** Panel content for a star. Never throws on missing values: they read "unknown". */
export function describeStar(ref: StarRef, ctx: StarContext): StarInfo {
  const rows: InfoRow[] = [];
  const row = (label: string, value: string, gen = false): void => {
    rows.push({ label, value, gen });
  };
  const more = (label: string, value: string, gen = false): void => {
    rows.push({ label, value, gen, more: true });
  };
  const title = starName(ref, ctx);

  let pos: [number, number, number] = [NaN, NaN, NaN];
  let absMag: number | null = null;
  let bpRp: number | null = null;
  let spect = '';
  let system: SystemRecord | null = null;
  let ids = '';
  let source = '';
  let planets: StarInfo['planets'] = { text: 'No known planets', gen: false, names: [] };

  if (ref.kind === 'object') {
    const o = objectById(ref.id)!;
    return {
      title, lead: `${OBJECT_KIND[o.type]}. ${o.about}`, source: '', generated: false, ids: o.alt.filter((a) => a.replace("'", '’') !== o.name).join('; '), rows: objectRows(o),
      planets: { text: '', gen: false, names: [] }, pos: o.pos, closeUp: hasCloseUp(o) ? 'See it up close' : null, through: o.type === 'nebula',
      ...(o.type === 'nebula' && { note: 'Its place, size and main colours are real. The detail of the cloud is invented.' }),
      ...(o.type === 'globular' && { note: 'The cluster is real. Its single stars are invented and can’t be selected.' }),
    };
  }

  if (ref.kind === 'galaxy') {
    const g = ctx.galaxies?.find((x) => x.id === ref.id);
    const empty = { text: '', gen: false, names: [] };
    if (!g) return { title, lead: 'A galaxy.', source: '', generated: false, ids: '', rows: [], planets: empty, pos, closeUp: null };
    const home = g.id === 'milky-way';
    const far = Math.hypot(...g.pos) * LY_PER_PC;
    const about = g.rough ? ' est.' : '';
    if (!home) row(`Distance${about}`, bigText(far, ' light-years'), g.rough);
    row('Width est.', bigText(2 * g.radiusPc * LY_PER_PC, ' light-years'), true);
    if (!home) row(`Its light left${about}`, bigText(lookBack(far), ' years ago'), g.rough);
    if (g.hubble) more('Type', g.hubble);
    more('Absolute magnitude', fmt(g.absMag, 1));
    return {
      title, lead: ABOUT[g.id] ?? `${KIND_WORDS[g.kind]}.`, source: home ? '' : 'From the OpenNGC catalogue', generated: false, ids: g.alt.join('; '), rows, planets: empty, pos: g.pos, closeUp: null,
      ...(!home && { note: galaxyNote(g) }),
      ...(g.id === ANDROMEDA && { visits: { title: 'Stars you can visit', refs: ANDROMEDA_STARS.map((star): StarRef => ({ kind: 'gen', star })) } }),
    };
  }

  if (ref.kind === 'gen') {
    const s = ref.star;
    const d = Math.hypot(...s.pos);
    const ps = generatePlanets(s);
    const word = starColourWord(s.teff);
    row('Distance from Sun (generated)', s.galaxy ? bigText(d * LY_PER_PC, ' light-years') : distanceText(d), true);
    more('Apparent magnitude (generated)', fmt(apparentMag(s.absMag, d)), true);
    more('Absolute magnitude (generated)', fmt(s.absMag), true);
    row('Spectral type (generated)', s.spect || UNKNOWN, true);
    row('Temperature (generated)', `${Math.round(s.teff)} K`, true);
    row('Mass (generated)', `${sig(s.massSun)} × Sun`, true);
    return {
      title,
      lead: s.galaxy ? `${/^[aeiou]/.test(word ?? '') ? 'An' : 'A'} ${word ? `${word} ` : ''}star in the Andromeda Galaxy, with ${ps.length} planets. ${s.about}` : leadText(s.teff, d, ps.length, '') + (s.hidden ? ` ${s.about}` : ''),
      source: s.hidden ? 'Hidden star' : 'Generated star',
      generated: true,
      ids: '',
      rows,
      planets: {
        text: ps.length ? `${ps.length} planet${ps.length === 1 ? '' : 's'} (generated)` : 'No planets (generated)',
        gen: true,
        names: ps.map((p) => p.name),
      },
      pos: s.pos,
      teff: s.teff,
      fate: fateOf({ absMag: s.absMag, teff: s.teff, mass: s.massSun }),
    };
  }

  if (ref.kind === 'hyg') {
    source = 'From the HYG star catalogue';
    const h = ctx.hyg;
    if (h && ref.index >= 0 && ref.index < h.absMagQ.length) {
      pos = [h.pos[ref.index * 3], h.pos[ref.index * 3 + 1], h.pos[ref.index * 3 + 2]];
      absMag = absMagFromQ(h.absMagQ[ref.index]);
      bpRp = bpRpFromQ(h.bpRpQ[ref.index]);
    }
    const n = ctx.hygNames?.get(ref.index);
    ids = n?.altNames ?? '';
    spect = n?.spect ?? '';
    const si = ctx.hygSystem?.get(ref.index);
    if (si !== undefined) system = ctx.systems?.[si] ?? null;
    else if (!ctx.systems && h?.flags && h.flags[ref.index] & HYG_FLAG_HAS_PLANETS) {
      planets = { text: 'Known planets: loading…', gen: false, names: [] };
    }
  } else if (ref.kind === 'gaia') {
    source = 'Measured by the Gaia space telescope';
    pos = ref.pos;
    absMag = absMagFromQ(ref.absMagQ);
    bpRp = bpRpFromQ(ref.bpRpQ);
    // a catalogued exoplanet host that is also in Gaia (>200 pc hosts are not linked to the HYG)
    const si = matchSystemByPosition(ref.pos, ctx.systems);
    if (si >= 0) system = ctx.systems![si];
  } else {
    source = 'From the Open Exoplanet Catalogue';
    system = ctx.systems?.[ref.index] ?? null;
    if (system) pos = system.pos;
  }

  if (system) {
    const others = [system.name, ...system.alt].filter((x) => x && x !== title && !ids.split('; ').includes(x));
    if (others.length) ids = ids ? `${ids}; ${others.join('; ')}` : others.join('; ');
    if (!spect) spect = system.star.spect ?? '';
    const ps = system.planets;
    if (ps.length) planets = { text: planetCount(ps), gen: false, names: ps.map((p) => p.name) };
  }

  const d = Math.hypot(...pos);
  row('Distance from Sun', distanceText(d));
  more('Distance in parsecs', Number.isFinite(d) ? sig(d) : UNKNOWN);
  more('Apparent magnitude', absMag === null ? UNKNOWN : fmt(apparentMag(absMag, d)));
  more('Absolute magnitude', fmt(absMag));

  const measuredTeff = system?.star.teff ?? null;
  const estTeff = measuredTeff === null ? estimateTeff(bpRp) : null;
  if (spect) row('Spectral type', spect);
  else if (measuredTeff !== null) row('Spectral type est.', spectralClassFromTeff(measuredTeff), true);
  else if (estTeff !== null) row('Spectral type est.', spectralClassFromTeff(estTeff), true);
  else row('Spectral type', UNKNOWN);
  if (measuredTeff !== null) row('Temperature', `${Math.round(measuredTeff)} K`);
  else if (estTeff !== null) row('Temperature est.', `${Math.round(estTeff)} K`, true);
  else row('Temperature', UNKNOWN);
  // HYG has no BP−RP: the pipeline derives it from B−V, so it is an estimate there
  if (bpRp !== null) {
    if (ref.kind === 'hyg') more('Colour BP−RP est.', fmt(bpRp), true);
    else more('Colour BP−RP', fmt(bpRp));
  }
  if (system?.star.mass != null) row('Mass', `${sig(system.star.mass)} × Sun`);
  if (system?.star.radius != null) row('Radius', `${sig(system.star.radius)} × Sun`);

  const lead = leadText(measuredTeff ?? estTeff, d, system?.planets.filter((p) => p.name !== 'Pluto').length ?? 0, system?.planets.some((p) => p.name === 'Pluto') ? '' : 'known ');
  const teff = measuredTeff ?? estTeff;
  return { title, lead, source, generated: false, ids, rows, planets, pos, teff, fate: fateOf({ absMag, teff, mass: system?.star.mass }) };
}

export interface InfoPanelHandlers {
  onFly(ref: StarRef): void;
  /** `planet`: go straight to this planet */
  onOpenSystem(ref: StarRef, planet?: string): void;
  onThrough(ref: StarRef): void;
  /** go on to one of the places listed */
  onVisit(ref: StarRef): void;
  /** watch how the star ends */
  onDeath(ref: StarRef, info: StarInfo): void;
  onClose(): void;
}

/** The #info aside: one star in plain words, with "Fly here" and "Open system". Text only (no HTML). */
export class InfoPanel {
  current: StarRef | null = null;

  constructor(
    private readonly el: HTMLElement,
    private readonly handlers: InfoPanelHandlers,
  ) {}

  show(ref: StarRef, info: StarInfo): void {
    this.current = ref;
    const close = el('button', 'close', '×');
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => this.hide());
    const nodes: HTMLElement[] = [close, nameEl('h2', called(info.title).length > 18 ? 'long' : '', info.title), el('p', 'lead', info.lead)];
    if (info.generated) nodes.push(el('p', 'invented', ref.kind !== 'gen' ? INVENTED_STAR : ref.star.hidden ? INVENTED_HIDDEN : ref.star.galaxy ? INVENTED_WORLD : INVENTED_STAR));
    const fly = el('button', 'primary', 'Fly here');
    fly.addEventListener('click', () => this.handlers.onFly(ref));
    const actions = el('div', 'actions');
    actions.append(fly);
    if (info.closeUp !== null) {
      const open = el('button', '', info.closeUp ?? 'Open system');
      open.addEventListener('click', () => this.handlers.onOpenSystem(ref));
      // for a black hole there is nothing to see until you look from close up
      if (info.closeUp) {
        open.className = 'primary';
        fly.className = '';
        actions.prepend(open);
      } else actions.append(open);
    }
    if (info.through) {
      const go = el('button', '', 'Fly through it');
      go.addEventListener('click', () => this.handlers.onThrough(ref));
      actions.append(go);
    }
    if (info.fate) {
      const end = el('button', '', info.fate.kind === 'supernova' ? 'Blow it up' : 'See how it ends');
      end.addEventListener('click', () => this.handlers.onDeath(ref, info));
      actions.append(end);
    }
    nodes.push(actions);
    if (info.visits) {
      nodes.push(el('h3', '', info.visits.title));
      const ul = el('ul', 'planet-list');
      for (const r of info.visits.refs) {
        const b = el('button', '', r.kind === 'gen' ? r.star.name : '');
        b.addEventListener('click', () => this.handlers.onVisit(r));
        const li = el('li');
        li.append(b);
        ul.append(li);
      }
      nodes.push(ul);
    }
    if (info.planets.names.length) {
      nodes.push(el('h3', '', info.planets.text.replace(' (generated)', '')));
      const ul = el('ul', 'planet-list');
      for (const n of info.planets.names) {
        const b = nameEl('button', '', n);
        b.addEventListener('click', () => this.handlers.onOpenSystem(ref, n));
        const li = el('li');
        li.append(b);
        ul.append(li);
      }
      nodes.push(ul);
    }
    const extra: HTMLElement[] = [];
    if (called(info.title) !== info.title) extra.push(el('p', 'ids', `On the map as ${info.title}`));
    if (info.ids) extra.push(el('p', 'ids', `Also called ${info.ids.split('; ').join(', ')}`));
    if (!info.generated && info.source) extra.push(el('p', 'ids', info.source));
    nodes.push(...factNodes(info.rows, extra));
    if (info.note) nodes.push(el('p', 'note', info.note));
    this.el.replaceChildren(...nodes);
    this.el.scrollTop = 0;
    this.el.hidden = false;
  }

  hide(): void {
    if (this.el.hidden) return;
    this.el.hidden = true;
    this.el.replaceChildren();
    this.current = null;
    this.handlers.onClose();
  }
}

/** What is real about a galaxy and what isn't. */
function galaxyNote(g: Galaxy): string {
  if (g.shape === 'picture') return 'Its shape comes from real pictures of the sky, turned to be seen from any side. The colours are chosen to fit, and its single stars are invented.';
  if (g.shape === 'model') return 'Its place and size are real, and it’s modelled on how it really looks. The finer detail and its single stars are invented.';
  if (g.shape === 'borrowed') return 'Its place, size and kind are real. It wears the pattern of another real galaxy of the same kind, so its own arms may look different. Its single stars are invented.';
  return `Its place, size and kind are real. ${g.kind === 'elliptical' ? 'Its single stars are' : 'The pattern of its arms and clouds and its single stars are'} invented.`;
}
