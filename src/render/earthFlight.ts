import { bearing, earthMap, Patch, placesNear, type EarthMap, type Geo } from '../data/earth';
import { earthPlace, type EarthPlace } from '../data/places';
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
const FOUND_UP = 5000;

const KEY = 'places-found';
export function foundPlaces(): Set<string> {
  try {
    return new Set((localStorage.getItem(KEY) ?? '').split(',').filter((id) => earthPlace(id)));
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
  prepare(at: Geo, map: EarthMap, city?: City): Promise<SurfaceView | null>;
  /** show it in place of the old one */
  swap(next: SurfaceView): void;
  /** it is not needed after all */
  drop(next: SurfaceView): void;
}

/** Flying round the real Earth. The ground under you is a flat piece with its middle near you. Before you come to its edge, or to a real place,
 *  another piece is made ready while you fly on; when all of it is there, it takes over from one picture to the next. */
export class EarthFlight {
  readonly found = foundPlaces();
  /** a place was seen from close by; `first`: for the first time */
  onFound: ((place: EarthPlace, first: boolean, count: number) => void) | null = null;
  /** a place lies below, but you are too high to see it well */
  onPass: ((place: EarthPlace) => void) | null = null;
  private readonly hud = new FlightHud();
  /** you fly over the Earth for the first time since the map was opened */
  onStart: ((left: number) => void) | null = null;
  private told = false;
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
    const map = earthMap();
    if (!at || !map) return;
    s.found = this.found;
    if (s.flying && !s.still) this.hud.update(map, at, (g) => s.spotOf(g), s.course, this.found, w, h, w > 720 && document.body.dataset.menus !== 'off' ? 268 : 0);
    else this.hud.hide();
    if (!this.told && s.flying) {
      this.told = true;
      this.onStart?.(14 - this.found.size);
    }
    const places = placesNear(at);
    const [{ place, far }] = places;
    this.meet(place, far, at.up, s);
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
    const here = s.placeId;
    // it takes some seconds to put up a city, so start earlier when you come fast
    const lead = Math.max(NEAR, Math.min(400000, at.speed * 14));
    // the one you fly towards comes first, even if another lies nearer behind you
    const next = places.find((p) => p.far < lead && (p.far < 25000 || Math.cos(bearing(at, p.place) - at.heading) > 0.2));
    if (next && here !== next.place.id && performance.now() > (this.failed.get(next.place.id) ?? 0)) void this.move(next.place, next.place.id);
    else if ((here && far > GONE) || at.out > REACH) void this.move(this.further(at));
  }

  /** The middle of the next piece: where you will soon be. */
  private further(at: Geo & { heading: number; speed: number }): Geo {
    const p = new Patch(at);
    const d = Math.min(REACH * 0.6, at.speed * 20);
    const g = p.geo(Math.sin(at.heading) * d, -Math.cos(at.heading) * d);
    return { lat: Math.max(-80, Math.min(80, g.lat)), lon: g.lon };
  }

  private async move(to: Geo, id = ''): Promise<void> {
    const map = earthMap();
    if (!map) return;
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
      next = await this.host.prepare(to, map, city);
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

  private meet(place: EarthPlace, far: number, up: number, s: SurfaceView): void {
    if (far > FOUND * 2 && this.greeted === place.id) this.greeted = '';
    if (far > FOUND * 4 && this.passed === place.id) this.passed = '';
    if (far < FOUND * 1.6 && up > FOUND_UP && this.passed !== place.id && this.greeted !== place.id) {
      this.passed = place.id;
      this.onPass?.(place);
    }
    if (far > FOUND || up > FOUND_UP || this.greeted === place.id || s.placeId !== place.id) return;
    this.greeted = place.id;
    const first = !this.found.has(place.id);
    this.found.add(place.id);
    if (first)
      try {
        localStorage.setItem(KEY, [...this.found].join(','));
      } catch {
        /* storage is not allowed here: it counts for this visit */
      }
    this.onFound?.(place, first, this.found.size);
  }
}
