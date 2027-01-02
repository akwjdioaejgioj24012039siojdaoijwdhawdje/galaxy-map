import { worldOf, worldPlace, type WorldPlace } from './worldPlaces';

/** A place in the log. */
export interface Visit {
  /** the place as a link hash, without "--view" and "--ground" */
  id: string;
  /** real or catalogue name */
  name: string;
  /** e.g. "Planet of Kepler-10" */
  what: string;
  invented: boolean;
  /** your own name for it */
  own: string;
  fav: boolean;
  landed: boolean;
  /** ms since 1970 */
  first: number;
  last: number;
  /** when any of this was changed; the newest copy wins when two devices disagree */
  edited: number;
  gone: boolean;
}

export const placeId = (hash: string): string => hash.replace(/--(view|ground)$/, '');

/** The real place on the Earth, the Moon or Mars that an entry is about, if it is one. */
export const siteOf = (id: string): WorldPlace | undefined => worldPlace(/--at-([a-z0-9-]+?)(--|$)/.exec(id)?.[1] ?? '');
export const siteWhat = (p: WorldPlace): string => `Real place on ${{ Earth: 'Earth', Moon: 'the Moon', Mars: 'Mars' }[worldOf(p.id)]}`;

const MAX_NAME = 40;
export const cleanName = (s: string): string => s.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);

/** Read something that may have come from storage: anything malformed is dropped. */
export function readVisit(v: unknown): Visit | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  const str = (k: string): string => (typeof o[k] === 'string' ? o[k] : '');
  const num = (k: string): number => (typeof o[k] === 'number' && Number.isFinite(o[k]) ? o[k] : 0);
  if (!/^[a-z0-9-]{2,180}$/.test(str('id')) || !str('name')) return null;
  // such places were once written down as the world they are on
  const site = siteOf(str('id'));
  return {
    id: str('id'), name: site?.name ?? str('name').slice(0, 120), what: site ? siteWhat(site) : str('what').slice(0, 160), invented: o.invented === true, own: cleanName(str('own')),
    fav: o.fav === true, landed: o.landed === true, first: num('first'), last: num('last'), edited: num('edited'), gone: o.gone === true,
  };
}

/** Where a copy of the log is kept. */
export interface Store {
  save(v: Visit): void;
}

const KEY = 'galaxy-map.log';

/** Places you have been. Kept in this browser and, where the page's host offers storage, there too. */
export class Logbook {
  private readonly visits = new Map<string, Visit>();
  private readonly stores: Store[] = [];
  /** the log changed */
  onChange: (() => void) | null = null;

  constructor(private readonly local: Pick<Storage, 'getItem' | 'setItem'> | null) {
    try {
      const saved: unknown = JSON.parse(local?.getItem(KEY) ?? '[]');
      if (Array.isArray(saved)) for (const s of saved) {
        const v = readVisit(s);
        if (v) this.visits.set(v.id, v);
      }
    } catch { /* unreadable: start afresh */ }
  }

  /** Most recent first. */
  get all(): Visit[] {
    return [...this.visits.values()].filter((v) => !v.gone).sort((a, b) => b.last - a.last);
  }

  get(id: string): Visit | undefined {
    const v = this.visits.get(id);
    return v?.gone ? undefined : v;
  }

  /** Arrived somewhere. Returns true the first time. */
  arrive(place: Pick<Visit, 'id' | 'name' | 'what' | 'invented' | 'landed'>, now = Date.now()): boolean {
    const old = this.get(place.id);
    this.put({ ...(old ?? { own: '', fav: false, first: now, gone: false }), ...place, landed: place.landed || !!old?.landed, last: now, edited: now });
    return !old;
  }

  change(id: string, to: Partial<Pick<Visit, 'own' | 'fav' | 'gone'>>, now = Date.now()): void {
    const v = this.visits.get(id);
    if (v) this.put({ ...v, ...to, ...(to.own !== undefined && { own: cleanName(to.own) }), edited: now });
  }

  /** Take in copies from elsewhere, then keep that store up to date. */
  join(store: Store, theirs: readonly Visit[]): void {
    this.merge(theirs);
    const known = new Map(theirs.map((v) => [v.id, v.edited]));
    for (const v of this.visits.values()) if ((known.get(v.id) ?? -1) < v.edited) store.save(v);
    this.stores.push(store);
  }

  merge(theirs: readonly Visit[]): void {
    let changed = false;
    for (const v of theirs) {
      if (v.edited <= (this.visits.get(v.id)?.edited ?? -1)) continue;
      this.visits.set(v.id, v);
      changed = true;
    }
    if (changed) this.keep();
  }

  private put(v: Visit): void {
    this.visits.set(v.id, v);
    for (const s of this.stores) s.save(v);
    this.keep();
  }

  private keep(): void {
    try {
      this.local?.setItem(KEY, JSON.stringify([...this.visits.values()]));
    } catch { /* full or not allowed: the log still works until the page is closed */ }
    this.onChange?.();
  }
}
