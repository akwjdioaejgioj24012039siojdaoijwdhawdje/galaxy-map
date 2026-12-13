import { absMagFromQ, bpRpFromQ, type DecodedStars } from '../data/decode';
import { HYG_FLAG_HAS_PLANETS, type HygNameEntry } from '../data/hyg';
import type { SystemRecord } from '../data/systems';
import { generatePlanets } from '../gen/planets';
import { apparentMag, estimateTeff, LY_PER_PC, spectralClassFromTeff } from '../core/starPhysics';
import type { StarRef } from './search';

/** What the info panel needs to know about the loaded data (all optional while loading). */
export interface StarContext {
  hyg: DecodedStars | null;
  hygNames: Map<number, HygNameEntry> | null;
  systems: SystemRecord[] | null;
  /** HYG index -> systems.json index */
  hygSystem: Map<number, number> | null;
}

export interface InfoRow {
  label: string;
  value: string;
  /** generated or estimated: shown with class `gen` */
  gen: boolean;
}

export interface StarInfo {
  title: string;
  /** e.g. "Real star · HYG catalogue" */
  source: string;
  /** source is generated */
  generated: boolean;
  /** other catalog names, "" if none */
  ids: string;
  rows: InfoRow[];
  planets: { text: string; gen: boolean; names: string[] };
  pos: [number, number, number];
}

export const UNKNOWN = 'unknown';

const fmt = (v: number | null | undefined, digits = 2): string =>
  v === null || v === undefined || !Number.isFinite(v) ? UNKNOWN : v.toFixed(digits);
const sig = (v: number): string =>
  Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-US') : Number(v.toPrecision(3)).toString();

function distanceText(d: number): string {
  if (!Number.isFinite(d)) return UNKNOWN;
  if (d < 1e-3) return 'here (the Sun)';
  return `${sig(d * LY_PER_PC)} ly · ${sig(d)} pc`;
}

/** Display name for hover labels and results. */
export function starName(ref: StarRef, ctx: StarContext): string {
  switch (ref.kind) {
    case 'hyg':
      return ctx.hygNames?.get(ref.index)?.name || `HYG ${ref.index}`;
    case 'system':
      return ctx.systems?.[ref.index]?.name ?? `System ${ref.index}`;
    case 'gaia':
      return `Gaia DR3 ${ref.id}`;
    case 'gen':
      return ref.star.id;
  }
}

/** Panel content for a star. Never throws on missing values: they read "unknown". */
export function describeStar(ref: StarRef, ctx: StarContext): StarInfo {
  const rows: InfoRow[] = [];
  const row = (label: string, value: string, gen = false): void => {
    rows.push({ label, value, gen });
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

  if (ref.kind === 'gen') {
    const s = ref.star;
    const d = Math.hypot(...s.pos);
    const ps = generatePlanets(s);
    row('Distance from Sun (generated)', distanceText(d), true);
    row('Apparent magnitude (generated)', fmt(apparentMag(s.absMag, d)), true);
    row('Absolute magnitude (generated)', fmt(s.absMag), true);
    row('Spectral type (generated)', s.spect || UNKNOWN, true);
    row('Temperature (generated)', `${Math.round(s.teff)} K`, true);
    row('Mass (generated)', `${sig(s.massSun)} M☉`, true);
    return {
      title,
      source: 'Generated star',
      generated: true,
      ids: '',
      rows,
      planets: {
        text: ps.length ? `${ps.length} planet${ps.length === 1 ? '' : 's'} (generated)` : 'No planets (generated)',
        gen: true,
        names: ps.map((p) => p.name),
      },
      pos: s.pos,
    };
  }

  if (ref.kind === 'hyg') {
    source = 'Real star · HYG catalogue';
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
    source = 'Real star · Gaia DR3';
    pos = ref.pos;
    absMag = absMagFromQ(ref.absMagQ);
    bpRp = bpRpFromQ(ref.bpRpQ);
  } else {
    source = 'Exoplanet host · planet catalogue';
    system = ctx.systems?.[ref.index] ?? null;
    if (system) pos = system.pos;
  }

  if (system) {
    const others = [system.name, ...system.alt].filter((x) => x && x !== title && !ids.split('; ').includes(x));
    if (others.length) ids = ids ? `${ids}; ${others.join('; ')}` : others.join('; ');
    if (!spect) spect = system.star.spect ?? '';
    const ps = system.planets;
    if (ps.length) planets = { text: `${ps.length} known planet${ps.length === 1 ? '' : 's'}`, gen: false, names: ps.map((p) => p.name) };
  }

  const d = Math.hypot(...pos);
  row('Distance from Sun', distanceText(d));
  row('Apparent magnitude', absMag === null ? UNKNOWN : fmt(apparentMag(absMag, d)));
  row('Absolute magnitude', fmt(absMag));

  const measuredTeff = system?.star.teff ?? null;
  const estTeff = measuredTeff === null ? estimateTeff(bpRp) : null;
  if (spect) row('Spectral type', spect);
  else if (measuredTeff !== null) row('Spectral type est.', spectralClassFromTeff(measuredTeff), true);
  else if (estTeff !== null) row('Spectral type est.', spectralClassFromTeff(estTeff), true);
  else row('Spectral type', UNKNOWN);
  if (measuredTeff !== null) row('Temperature', `${Math.round(measuredTeff)} K`);
  else if (estTeff !== null) row('Temperature est.', `${Math.round(estTeff)} K`, true);
  else row('Temperature', UNKNOWN);
  if (bpRp !== null) row('Colour BP−RP', fmt(bpRp));
  if (system?.star.mass != null) row('Mass', `${sig(system.star.mass)} M☉`);
  if (system?.star.radius != null) row('Radius', `${sig(system.star.radius)} R☉`);

  return { title, source, generated: false, ids, rows, planets, pos };
}

export interface InfoPanelHandlers {
  onFly(ref: StarRef): void;
  onOpenSystem(ref: StarRef): void;
  onClose(): void;
}

/** The #info aside: renders a StarInfo with "Fly here" and "Open system" buttons. Text only (no HTML). */
export class InfoPanel {
  current: StarRef | null = null;

  constructor(
    private readonly el: HTMLElement,
    private readonly handlers: InfoPanelHandlers,
  ) {}

  show(ref: StarRef, info: StarInfo): void {
    this.current = ref;
    const h = (tag: string, cls = '', text = ''): HTMLElement => {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text) e.textContent = text;
      return e;
    };
    const close = h('button', 'close', '×');
    close.title = 'Close';
    close.addEventListener('click', () => this.hide());
    const title = h('h2', '', info.title);
    const source = h('div', info.generated ? 'source gen' : 'source', info.source);
    const nodes: HTMLElement[] = [close, title, source];
    if (info.ids) nodes.push(h('div', 'ids', info.ids));
    const dl = h('dl');
    for (const r of info.rows) {
      const dt = h('dt', r.gen ? 'gen' : '', r.label);
      const dd = h('dd', r.gen ? 'gen' : '', r.value);
      dl.append(dt, dd);
    }
    nodes.push(dl);
    const pl = h('div', info.planets.gen ? 'planets gen' : 'planets', info.planets.text);
    nodes.push(pl);
    if (info.planets.names.length) {
      const ul = h('ul', info.planets.gen ? 'planet-list gen' : 'planet-list');
      for (const n of info.planets.names.slice(0, 12)) ul.append(h('li', '', n));
      if (info.planets.names.length > 12) ul.append(h('li', '', `… ${info.planets.names.length - 12} more`));
      nodes.push(ul);
    }
    const fly = h('button', 'fly', 'Fly here');
    fly.addEventListener('click', () => this.handlers.onFly(ref));
    const open = h('button', 'open', 'Open system');
    open.addEventListener('click', () => this.handlers.onOpenSystem(ref));
    const actions = h('div', 'actions');
    actions.append(fly, open);
    nodes.push(actions);
    this.el.replaceChildren(...nodes);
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
