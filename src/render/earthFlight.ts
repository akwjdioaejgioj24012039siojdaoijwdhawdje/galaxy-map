import { bearing, distance, earthMap, Patch, type Geo } from '../data/earth';
import { WORLD_PLACES, worldOf, worldPlace, type World, type WorldPlace } from '../data/worldPlaces';
import { GLOBES } from '../live/globes';
import { FlightHud } from '../ui/flightHud';
import type { City } from './city';
import type { SurfaceView } from './surfaceView';

/** How near a real place its buildings are put up, and how far away they are taken down again, m. */
const NEAR = 110000;
const GONE = 145000;
/** A flat piece of land is good for this far around its middle, m. */
const REACH = 700000;
/** Low and close: you have found it. */
const FOUND = 9000;

const KEY = 'places-found';
export function foundPlaces(): Set<string> {
  try {
    return new Set((localStorage.getItem(KEY) ?? '').split(',').filter((id) => worldPlace(id)));
  } catch {
    return new Set();
  }
}

export interface FlightHost {
  /** the ground you see now */
  surface(): SurfaceView;
  /** download a place and put it together, while you fly on */
  load(id: string): Promise<City | undefined>;
  /** make other ground ready behind the scenes; gives it back when it can be shown */
  prepare(at: Geo, city?: City): Promise<SurfaceView | null>;
  /** show it in place of the old one */
  swap(next: SurfaceView): void;
  /** it is not needed after all */
  drop(next: SurfaceView): void;
}

/** m */
export const worldRadius = (w: World): number => (w === 'Earth' ? 6371000 : GLOBES[w].radius);

/** Flying round the real Earth, Moon or Mars. The ground under you is a flat piece with its middle near you. Before you come to its edge, or to a real place,
 *  another piece is made ready while you fly on; when all of it is there, it takes over from one picture to the next. */
export class EarthFlight {
  readonly found = foundPlaces();
  /** a place was seen from close by; `first`: for the first time */
  onFound: ((place: WorldPlace, first: boolean, count: number, of: number) => void) | null = null;
  /** a place lies below, but you are too high to see it well */
  onPass: ((place: WorldPlace) => void) | null = null;
  private readonly hud = new FlightHud();
  /** you fly over this world for the first time since the map was opened */
  onStart: ((left: number) => void) | null = null;
  private readonly told = new Set<World>();
  private passed = '';
  private busy = false;
  private next: SurfaceView | null = null;
  private greeted = '';
  /** don't try a place that failed to load again and again */
  private failed = new Map<string, number>();

  constructor(private readonly host: FlightHost) {}

  /** Once a frame while on or over the Earth. */
  update(w: number, h: number): void {
    const s = this.host.surface();
    const at = s.over;
    const { world } = s;
    const map = world === 'Earth' ? earthMap() : null;
    if (!at || !world || (world === 'Earth' && !map)) return;
    const list = WORLD_PLACES[world];
    const r = worldRadius(world);
    s.found = this.found;
    if ((s.flying || (world !== 'Earth' && s.onFoot && !!s.landed)) && !s.still) this.hud.update(map, list, r, at, (g) => s.spotOf(g), s.course, this.found, w, h, w > 720 && document.body.dataset.menus !== 'off' ? 268 : 0);
    else this.hud.hide();
    if (!this.told.has(world) && s.flying) {
      this.told.add(world);
      this.onStart?.(list.filter((p) => !this.found.has(p.id)).length);
    }
    const places = list.map((place) => ({ place, far: distance(at, place, r) })).sort((a, b) => a.far - b.far);
    // a small place inside a large one comes first
    const { place, far } = places.reduce((a, b) => (b.far / (b.place.wide ?? FOUND) < a.far / (a.place.wide ?? FOUND) ? b : a));
    this.meet(place, far, at.up, s, list);
    if (s.still) return;
    if (this.next) {
      // the last tiles for where you are now
      if (!this.next.catchUp(s)) return;
      const next = this.next;
      this.next = null;
      this.busy = false;
      this.host.swap(next);
      return;
    }
    if (this.busy || !s.flying) return;
    if (world !== 'Earth') {
      if (at.out > (REACH * r) / 6371000) void this.move(this.further(at, r));
      return;
    }
    const here = s.placeId;
    // it takes some seconds to put up a city, so start earlier when you come fast
    const lead = Math.max(NEAR, Math.min(400000, at.speed * 14));
    // the one you fly towards comes first, even if another lies nearer behind you
    const next = places.find((p) => p.far < lead && (p.far < 25000 || Math.cos(bearing(at, p.place) - at.heading) > 0.2));
    if (next && here !== next.place.id && performance.now() > (this.failed.get(next.place.id) ?? 0)) void this.move(next.place, next.place.id);
    else if ((here && far > GONE) || at.out > REACH) void this.move(this.further(at, r));
  }

  /** The middle of the next piece: where you will soon be. */
  private further(at: Geo & { heading: number; speed: number }, r: number): Geo {
    const p = new Patch(at, r);
    const d = Math.min((REACH * 0.6 * r) / 6371000, at.speed * 20);
    const g = p.geo(Math.sin(at.heading) * d, -Math.cos(at.heading) * d);
    return { lat: Math.max(-88.5, Math.min(88.5, g.lat)), lon: g.lon };
  }

  private async move(to: Geo, id = ''): Promise<void> {
    this.busy = true;
    const run = ++this.run;
    let next: SurfaceView | null = null;
    try {
      const city = id ? await this.host.load(id) : undefined;
      if (run !== this.run || (id && !city)) {
        city?.dispose();
        if (id && !city) this.failed.set(id, performance.now() + 30000);
        return;
      }
      next = await this.host.prepare(to, city);
      if (run !== this.run) return;
      this.next = next;
      next = null;
    } catch (err) {
      console.error('could not make the next piece of land', err);
      if (id) this.failed.set(id, performance.now() + 30000);
    } finally {
      if (next) this.host.drop(next);
      if (run === this.run && !this.next) this.busy = false;
    }
  }
  private run = 0;

  /** You left, or went somewhere else: what was being made is not needed. */
  stop(): void {
    this.run++;
    if (this.next) this.host.drop(this.next);
    this.next = null;
    this.busy = false;
    this.greeted = this.passed = '';
    this.hud.hide();
  }

  private meet(place: WorldPlace, far: number, up: number, s: SurfaceView, list: readonly WorldPlace[]): void {
    const FOUND = place.wide ?? 9000;
    const FOUND_UP = place.wide ? Math.max(5000, place.wide * 0.35) : 5000;
    if (far > FOUND * 2 && this.greeted === place.id) this.greeted = '';
    if (far > FOUND * 4 && this.passed === place.id) this.passed = '';
    if (far < FOUND * 1.6 && up > FOUND_UP && this.passed !== place.id && this.greeted !== place.id) {
      this.passed = place.id;
      this.onPass?.(place);
    }
    if (far > FOUND || up > FOUND_UP || this.greeted === place.id || (worldOf(place.id) === 'Earth' && s.placeId !== place.id)) return;
    this.greeted = place.id;
    const first = !this.found.has(place.id);
    this.found.add(place.id);
    if (first)
      try {
        localStorage.setItem(KEY, [...this.found].join(','));
      } catch {
        /* storage is not allowed here: it counts for this visit */
      }
    this.onFound?.(place, first, list.filter((p) => this.found.has(p.id)).length, list.length);
  }
}
