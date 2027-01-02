import { BufferGeometry, Color, type CubeTexture, Float32BufferAttribute, Group, LineBasicMaterial, LineLoop, Scene, type Object3D, type PerspectiveCamera, Vector2, Vector3, type Texture, type WebGLRenderer } from 'three';
import { PLANET_CLASS_LABELS, planetSeed, solarTypeLabel } from '../core/planetClass';
import { UNKNOWN, type InfoRow } from '../ui/infoPanel';
import { el, factNodes, sidebar } from '../ui/plain';
import { nameEl } from '../ui/names';
import { moonCountText, moonOrbits, moonTilt, SATURN_RINGS, type Moon, type MoonOrbit } from '../data/moons';
import { disposeTree, StarGlow, teffColor } from './localSky';
import { hasTail, periodDays, SMALL_KIND, type SmallBody } from '../data/smallBodies';
import { planetLook, PlanetObject } from './planetMaterial';
import { CometTail, RockObject } from './smallBodyObjects';
import { isVoyager } from '../core/voyage';
import { CraftObject, mirrorSpace } from './craft';
import { EarthClock } from './earthClock';
import { EarthPlanes } from './earthPlanes';
import { loadFlights, type Flights } from '../data/planes';
import { EarthOrbit, goesRound } from './earthOrbit';
import { loadSatellites, type Satellites } from '../data/satellites';
import { CRAFT_DAY, CRAFT_M, lowOrbit, SITES, SPACECRAFT } from '../data/spacecraft';
import { WORLD_PLACES } from '../data/worldPlaces';
import { LandingSites } from './landingSites';
import { solarMap } from './solarMaps';
import { isBarred } from '../gen/hidden';
import { canLand } from './surfaceView';
import type { SysPlanet, SystemModel } from './systemView';

export const GENERATED_NOTE = 'Surface is generated from the data above; no real image of this planet exists';
export const SOLAR_NOTE = 'Real planet; look is a generated approximation';
export const MAP_NOTE = 'Real surface map by Solar System Scope, based on NASA imagery';
export const PLUTO_NOTE =
  'Real surface map by the US Geological Survey, from New Horizons images. They are black and white here, with colour added, and the unseen far south is filled in.';
export const MOON_NOTE = 'Real moon, but there is no map of it here yet, so its surface is generated.';
export const VENUS_NOTE = 'Real radar map of the ground, by Solar System Scope from NASA data. From space you would only see pale cloud.';

/** Discovery methods as the catalogue writes them. */
const METHODS: Record<string, string> = {
  RV: 'by the wobble of its star',
  transit: 'crossing its star',
  imaging: 'in a direct image',
  microlensing: 'by gravitational lensing',
  timing: 'by timing its star',
};

export interface PlanetInfo {
  title: string;
  /** "Planet of TRAPPIST-1" */
  source: string;
  generated: boolean;
  rows: InfoRow[];
  note: string;
}

const sig = (v: number): string =>
  Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-US') : Number(v.toPrecision(3)).toString();
const known = (v: number | null | undefined): v is number => v !== null && v !== undefined && Number.isFinite(v);

/** Panel content for a planet: measured values plain, estimated ones "est." and generated ones
 *  "(generated)" (both with gen: true), missing ones "unknown". Never throws. */
export function describePlanet(p: SysPlanet, model: Pick<SystemModel, 'title' | 'generated' | 'solar'>, mapped = false): PlanetInfo {
  const rows: InfoRow[] = [];
  const row = (field: string, label: string, v: number | null, text: (v: number) => string, more = false): void => {
    const gen = model.generated || p.est.includes(field);
    const suffix = model.generated ? ' (generated)' : p.est.includes(field) ? ' est.' : '';
    rows.push({ label: label + suffix, value: known(v) ? text(v) : UNKNOWN, gen, ...(more && { more }) });
  };
  const solarType = model.solar ? solarTypeLabel(p.name) : null;
  if (solarType) {
    rows.push({ label: 'Type', value: solarType, gen: false });
    if (!mapped) rows.push({ label: 'Look (generated)', value: PLANET_CLASS_LABELS[p.cls], gen: true, more: true });
  } else {
    rows.push({ label: model.generated ? 'Type (generated)' : 'Type est.', value: PLANET_CLASS_LABELS[p.cls], gen: true });
  }
  const vs = (v: number, jupiter: number): string => (v >= jupiter / 3 ? `${sig(v / jupiter)} × Jupiter` : `${sig(v)} × Earth`);
  row('radiusE', 'Radius', p.radiusE, (v) => vs(v, 11.209));
  row('massE', 'Mass', p.massE, (v) => vs(v, 317.83));
  row('periodD', 'Year', p.periodD, (v) => (v > 730 ? `${sig(v / 365.25)} Earth years` : `${sig(v)} days`));
  row('aAU', 'Distance from its star', p.aAU, (v) => `${sig(v)} AU`, true);
  row('ecc', 'Orbit eccentricity', p.ecc, (v) => sig(v), true);
  const moons = model.solar ? moonCountText(p.name) : null;
  if (moons) rows.push({ label: 'Moons', value: moons, gen: false });
  row('teqK', 'Temperature without air', p.teqK, (v) => `${Math.round(v - 273.15)} °C (${Math.round(v)} K)`, true);
  if (!model.generated && (p.method || p.year)) {
    rows.push({ label: 'Discovered', value: [p.year, p.method && (METHODS[p.method] ?? p.method)].filter(Boolean).join(', '), gen: false });
  }
  return {
    title: p.name,
    source: model.solar ? 'In our Solar System' : `${model.generated ? 'Invented planet' : 'Real planet'} of ${model.title}`,
    generated: model.generated,
    rows,
    note: model.solar ? (!mapped ? SOLAR_NOTE : p.name === 'Venus' ? VENUS_NOTE : p.name === 'Pluto' ? PLUTO_NOTE : MAP_NOTE) : GENERATED_NOTE,
  };
}

/** Panel content for a moon. `mapped`: its real map is shown. */
export function describeMoon(m: Moon, mapped: boolean): PlanetInfo {
  const row = (label: string, value: string, more = false): InfoRow => ({ label, value, gen: false, ...(more && { more }) });
  const rows = [
    row('Radius', `${sig(m.radiusKm)} km`),
    ...(m.name === 'Moon' ? [] : [row('Mass', m.massMoons < 1e-4 ? 'tiny' : `${sig(m.massMoons)} × our Moon`)]),
    row('Goes around in', m.periodD < 1 ? `${sig(m.periodD * 24)} hours` : `${sig(m.periodD)} days`),
    ...(m.found ? [row('Discovered', m.found)] : []),
    row(`Distance from ${m.planet}`, `${sig(m.orbitKm)} km`, true),
  ];
  const credit = m.name === 'Moon' ? 'Solar System Scope, based on NASA imagery' : 'the US Geological Survey, from spacecraft images';
  return {
    title: m.name === 'Moon' ? 'The Moon' : m.name,
    source: `Moon of ${m.planet}`,
    generated: false,
    rows,
    note: mapped ? `Real surface map by ${credit}.${m.note ? ` ${m.note}` : ''}` : MOON_NOTE,
  };
}

/** Panel content for an asteroid, comet, dwarf planet or interstellar visitor. */
export function describeSmall(b: SmallBody, mapped: boolean): PlanetInfo {
  if (b.craft) return describeCraft(b, b.craft);
  const row = (label: string, value: string, more = false): InfoRow => ({ label, value, gen: false, ...(more && { more }) });
  const days = periodDays(b);
  const years = days === null ? null : days / 365.25;
  const rows = [
    row('Size', b.size),
    row('Goes round the Sun in', years === null ? 'never: just passing' : years < 2 ? `${Math.round(days!)} days` : `${Number(years.toPrecision(years < 10 ? 2 : 3)).toLocaleString('en-US')} years`),
    row('Discovered', b.found),
    row('Closest to the Sun', `${sig(b.q)} AU`, true),
    row('Tilt of its path', `${Math.round(b.inc)}°`, true),
    row('Orbit eccentricity', sig(b.e), true),
  ];
  const where = b.kind === 'visitor' ? '' : ' in our Solar System';
  return {
    title: b.name,
    source: `${SMALL_KIND[b.kind]}${where}. ${b.about}`,
    generated: false,
    rows,
    note: mapped
      ? `Real surface map by the US Geological Survey, from Dawn spacecraft images. ${b.name === 'Vesta' ? 'The far north was in darkness and is filled in.' : 'They are black and white, with a slight tint added.'}`
      : `${b.name === 'ʻOumuamua' ? 'Its shape is a best guess' : 'Its overall shape and colour follow what is known'}; the surface detail is invented.`,
  };
}

const LIGHT_HOURS_PER_AU = 0.138612;

/** Panel content for a spacecraft. */
function describeCraft(b: SmallBody, c: NonNullable<SmallBody['craft']>): PlanetInfo {
  const row = (label: string, value: string, more = false): InfoRow => ({ label, value, gen: false, ...(more && { more }) });
  const rows = [row(c.invented ? 'Built' : 'Launched', c.launched), row('Now', c.state)];
  const away = c.away;
  if (away) {
    const h = away.au * LIGHT_HOURS_PER_AU;
    const hours = Math.floor(h);
    rows.push(
      row('Distance from the Sun', `${(away.au * 0.1495979).toFixed(1)} billion km`),
      row('Light needs', `${hours} hours ${Math.round((h - hours) * 60)} minutes`),
      row('Leaving at', `${Math.round(away.kmS * 3600).toLocaleString('en-US')} km/h`),
    );
  } else if (c.nearEarthKm) {
    const a = EARTH_KM + c.nearEarthKm;
    if (c.invented) rows.push(row('Distance from the Earth', `${c.nearEarthKm.toLocaleString('en-US')} km`));
    else if (c.nearEarthKm < 1e5) rows.push(row('Height', `about ${c.nearEarthKm.toLocaleString('en-US')} km`), row('Goes round the Earth in', b.name === 'Vanguard 1' ? '132 minutes' : goesRound((2 * Math.PI * Math.sqrt(a ** 3 / 398600.44)) / 86400)));
    else rows.push(row('Distance from the Earth', '1.5 million km, about 4 times as far as the Moon'));
  } else {
    rows.push(row('Goes round the Sun in', `${Math.round(periodDays(b)!)} days`), row('Closest to the Sun', `${Number((b.q * 149.6).toPrecision(3))} million km`));
  }
  rows.push(row('Size', b.size), ...(c.more ?? []).map(([l, v]) => row(l, v)));
  return {
    title: b.name,
    source: b.about,
    generated: !!c.invented,
    rows,
    note: c.invented ? 'The Death Star comes from the Star Wars films. This one was modelled from scratch for the map' : `Built from drawings and photos; the small parts are simplified${away ? `. Distance and direction are those of ${CRAFT_DAY}` : ''}`,
  };
}

const EARTH_KM = 6371;
/** Outer edge of the rings as drawn; Saturn's follow its map. */
export const ringEdge = (p: SysPlanet, outer = 1): number => (p.name === 'Saturn' && solarMap('Saturn')?.ring ? SATURN_RINGS : outer);
/** Distance at which a moon's planet is drawn behind it, at its apparent size. */
const PARENT_DIST = 300;
const STAR_DIST = 600;
const STATION_KM = CRAFT_M.station / 1000;
/** moons are never drawn smaller than this, as a radius in pixels */
const MOON_PX = 1.7;

/** Where the Death Star hangs over the Earth (radii from its middle) for someone who looks along `viewDir`: in front of the night, near the edge. */
export const stationPlace = (viewDir: Vector3, out: Vector3): Vector3 => out.set(-viewDir.x, 0, -viewDir.z).normalize().applyAxisAngle(new Vector3(0, 1, 0), 1.05).setY(0.42).normalize().multiplyScalar(1 + 1000 / EARTH_KM);
/** how large the Earth looks from Webb (rad) */
const FROM_WEBB = 0.09;

/** Another planet of the system: where and how large, in radii of the body being visited. */
export interface Neighbour { p: SysPlanet; at: Vector3; size: number; /** where its light comes from */ toStar: Vector3 }
/** What is far off: the other planets, and how large the star looks (rad). */
export interface Around { others: readonly Neighbour[]; sun: number }
/** Where something `far` away is drawn, when nearer things reach out to `front` and nothing may lie beyond `back`: what is farther stays behind. */
export const layBehind = (far: number, front: number, back: number): number => front + (back - front) * (far / (far + back));
/** smaller than this (rad) they aren't worth drawing */
const LEAST = 0.006;

/** Something in the planet view that can be clicked: a moon, or the planet behind the moon being visited. */
interface Spot {
  /** name of the moon; '' for the planet */
  moon: string;
  obj: PlanetObject | CraftObject;
  size: number;
  orbit: MoonOrbit | null;
  /** where a moon is when the page opens (rad) */
  start?: number;
  /** the Death Star, over the Earth */
  craft?: true;
  label: HTMLElement;
  screen: { x: number; y: number; r: number; seen: boolean };
}

/** Small choices that are kept in this browser. */
const remembered = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // not allowed here
  }
};
const remember = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* not allowed here */
  }
};

/** Is the unit sphere at the origin between the camera and p? */
export function behindPlanet(camera: Vector3, p: Vector3): boolean {
  const d = p.clone().sub(camera);
  const t = -camera.dot(d) / d.lengthSq();
  return t > 0 && t < 1 && d.multiplyScalar(t).add(camera).lengthSq() < 1;
}

/** Close orbit around one planet: 128-segment sphere with the generated surface, its star in the sky. */
export class PlanetView {
  /** camera distance on arrival (planet radius 1) */
  viewDistance = 3.2;
  /** closest the camera may come */
  minDistance = 1.15;
  /** and the farthest */
  maxDistance = 40;
  /** open the list of satellites as soon as the Earth is there */
  wantSatellites = false;
  /** the dots are drawn whenever the Earth is on screen */
  private satellitesOn = remembered('satellites') === 'on';
  private satellites: Satellites | null = null;
  private orbit: EarthOrbit | null = null;
  /** open the planes as soon as the Earth is there */
  wantPlanes = false;
  private flights: Flights | null = null;
  private planes: EarthPlanes | null = null;
  /** the time for both of them */
  private clock: EarthClock | null = null;
  private sites: LandingSites | null = null;
  private readonly toStar = new Vector3();
  private name = '';
  private small: SmallBody | null = null;
  readonly scene = new Scene();
  private planet: PlanetObject | RockObject | CraftObject | null = null;
  private tail: CometTail | null = null;
  private readonly away = new Vector3();
  private readonly along = new Vector3();
  private info: { panel: PlanetInfo; moons: boolean; land: boolean } | null = null;
  private parent: PlanetObject | null = null;
  /** the Moon, seen from Webb */
  private second: PlanetObject | null = null;
  /** the other planets, near enough to make out */
  private others: { at: Neighbour; obj: PlanetObject }[] = [];
  private star: StarGlow | null = null;
  private readonly panel: HTMLElement;
  /** the moons and their orbits, in the plane of the planet's equator */
  private moonRoot = new Group();
  private spots: Spot[] = [];
  private readonly labels = el('div', 'sys-labels');
  private readonly ring = el('div', 'sys-hover-ring');
  /** index in `spots` under the pointer, or -1 */
  private hovered = -1;
  /** the planet or moon being visited, on screen */
  private readonly disc = { x: 0, y: 0, r: 0 };
  /** angle of the moons at the time of arrival, and seconds since then */
  private moonTime = 0;
  private moonPace = 1;
  /** the moons stop where they are */
  moonsHeld = false;
  private readonly v = new Vector3();
  private readonly size = new Vector2();

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly camera: PerspectiveCamera,
    private readonly handlers: { onBack(): void; onLand(): void; onFlyDown(): void; onPlace(id: string): void; onVisit(name: string): void; onHelm(): void; onFight(): void; onWarm(o: Scene): Promise<void>; sky(): Texture; onStandBack(distance: number, from?: Vector3, near?: boolean): void; onBeside(flights: Flights, i: number, ms: number): void; onTrouble(text: string): void; onRoute(name: string): void },
  ) {
    this.panel = document.createElement('aside');
    this.panel.className = 'planet-panel';
    this.panel.hidden = true;
    this.ring.hidden = true;
    document.body.append(this.labels);
    sidebar().append(this.panel);
  }

  /** `viewDir`: where the camera will look, so that a moon's planet can hang in view behind it. */
  open(model: SystemModel, p: SysPlanet, toStar: Vector3, light: Color, viewDir: Vector3, moon?: Moon, around: Around = { others: [], sun: 0.05 }): Scene {
    this.close();
    const small = p.small;
    if (small?.craft) mirrorSpace(this.renderer, this.handlers.sky);
    const planet = small?.craft
      ? new CraftObject(small, true)
      : small
      ? small.round
        ? new PlanetObject(p.cls, p.seed, { solarName: p.name, segments: 128, detail: 1, moon: true })
        : new RockObject(small, 200)
      : moon
      ? new PlanetObject('unknown-rocky', planetSeed(moon.name), { solarName: moon.name, segments: 128, detail: 1, moon: true })
      : new PlanetObject(p.cls, p.seed, { solarName: model.solar ? p.name : undefined, segments: 128, detail: 1 });
    if (small?.round && small.shape) planet.body.scale.set(...small.shape);
    if (small && hasTail(small)) {
      this.tail = new CometTail(46, 2.6, 0.02, 600);
      this.away.copy(toStar).negate();
      this.along.crossVectors(toStar, new Vector3(0, 1, 0)).normalize();
      this.scene.add(this.tail.points);
    }
    this.toStar.copy(toStar).normalize();
    // where the invented one hangs is ours to pick: with the Sun on its face, and the Earth behind its shoulder
    if (small?.craft?.invented) toStar = this.toStar.set(-viewDir.x, 0, -viewDir.z).normalize().applyAxisAngle(new Vector3(0, 1, 0), 1.2).setY(0.45).normalize().clone();
    this.name = moon?.name ?? p.name;
    this.small = small ?? null;
    this.maxDistance = 40;
    this.minDistance = small?.craft?.invented ? 1.3 : 1.15;
    if (model.solar && this.name === 'Earth' && !small) {
      const station = new CraftObject(SPACECRAFT.find((c) => c.craft.invented)!, false);
      stationPlace(viewDir, station.group.position);
      station.setLight(toStar, light);
      station.face(viewDir);
      this.scene.add(station.group);
      this.addSpot('Death Star', 'Death Star', station, CRAFT_M.station / 1000 / EARTH_KM, null);
      this.spots[this.spots.length - 1].craft = true;
    }
    const near = small?.craft?.nearEarthKm;
    if (near) {
      // the Earth: right below, or for Webb a small ball next to the Sun
      const invented = !!small?.craft?.invented;
      const low = lowOrbit(small?.craft);
      const parent = new PlanetObject('temperate-rocky', planetSeed('Earth'), { solarName: 'Earth', segments: low || invented ? 256 : 48, detail: 1 });
      parent.group.scale.setScalar(low ? PARENT_DIST : invented ? EARTH_KM / STATION_KM : PARENT_DIST * FROM_WEBB);
      if (low) parent.group.position.set(viewDir.x, 0, viewDir.z).normalize().multiplyScalar(0.34).setY(-1).normalize().multiplyScalar((PARENT_DIST * (EARTH_KM + near)) / EARTH_KM);
      else if (invented) parent.group.position.set(viewDir.x, 0, viewDir.z).normalize().applyAxisAngle(new Vector3(0, 1, 0), 0.5).setY(-0.75).normalize().multiplyScalar((EARTH_KM + near) / STATION_KM);
      else parent.group.position.copy(toStar).applyAxisAngle(new Vector3(0, 1, 0), 0.34).normalize().multiplyScalar(PARENT_DIST);
      this.toStar.y += low ? 0.55 : 0;
      this.toStar.normalize();
      parent.setLight(this.toStar, light);
      this.parent = parent;
      this.scene.add(parent.group);
      if (low) this.maxDistance = 12;
      else {
        this.addSpot('', 'Earth', parent, parent.group.scale.x, null);
        // and the Moon beside it
        const moon = new PlanetObject('unknown-rocky', planetSeed('Moon'), { solarName: 'Moon', segments: 24, detail: 0, moon: true });
        const [way] = moonOrbits('Earth', EARTH_KM);
        const unit = parent.group.scale.x;
        moon.group.scale.setScalar(way.size * unit);
        moon.group.position.copy(parent.group.position).addScaledVector(this.away.crossVectors(toStar, new Vector3(0, 1, 0)).normalize(), way.orbit * unit);
        moon.setLight(this.toStar, light);
        this.second = moon;
        this.scene.add(moon.group);
        this.addSpot('Moon', 'The Moon', moon, moon.group.scale.x, null);
      }
    }
    toStar = this.toStar;
    if (moon) {
      if (moon.shape) planet.body.scale.set(...moon.shape);
      const parent = new PlanetObject(p.cls, p.seed, { solarName: p.name, segments: 96, detail: 1 });
      parent.group.scale.setScalar(PARENT_DIST / moonOrbits(p.name, (p.radiusE ?? 1) * EARTH_KM).find((o) => o.moon === moon)!.orbit);
      parent.group.position.copy(viewDir).applyAxisAngle(new Vector3(0, 1, 0), 0.3).add(new Vector3(0, 0.22, 0)).normalize().multiplyScalar(PARENT_DIST);
      parent.setLight(toStar, light);
      this.parent = parent;
      this.scene.add(parent.group);
      this.addSpot('', p.name, parent, parent.group.scale.x, null);
    }
    planet.setLight(toStar, light);
    if (planet.mapped) planet.showMapCentre(viewDir);
    const places = model.solar && (this.name === 'Earth' || this.name === 'Moon' || this.name === 'Mars') ? WORLD_PLACES[this.name] : null;
    const sites = places ? places : model.solar || moon ? SITES[this.name] : undefined;
    if (sites && planet.mapped) {
      this.sites = new LandingSites(sites, planet, toStar.clone().normalize(), this.camera, this.renderer, places ? (id) => this.handlers.onPlace(id) : null);
      this.sites.onTurn = (dir) => this.handlers.onStandBack(0, dir.negate());
    }
    if (planet instanceof CraftObject) planet.face(viewDir);
    this.planet = planet;
    this.scene.add(planet.group);
    this.viewDistance = this.distanceFor(model, p, moon);
    this.moonRoot = new Group();
    this.moonRoot.rotation.z = moonTilt(this.name, planet.look.tilt);
    this.scene.add(this.moonRoot);
    this.moonTime = 0;
    this.moonsHeld = false;
    this.satellitesOn = remembered('satellites') === 'on';
    if (model.solar && !moon && !small) {
      this.addMoons(p, toStar, light);
      this.spreadMoons(viewDir, planet.look.rings?.outer ?? 1);
    }
    // the planet of this moon, or the moons of this planet, are all nearer than any other planet
    const front = Math.min(STAR_DIST * 0.7, this.spots.reduce((m, s) => Math.max(m, (s.orbit?.orbit ?? s.obj.group.position.length()) + 2.5 * s.size), 2));
    for (const at of around.others) {
      const far = at.at.length();
      if (at.size / far < LEAST) continue;
      const obj = new PlanetObject(at.p.cls, at.p.seed, { solarName: model.solar ? at.p.name : undefined, segments: 64, detail: 0 });
      // never beyond the star
      const near = layBehind(far, front, STAR_DIST * 0.85) / far;
      obj.group.scale.setScalar(at.size * near);
      obj.group.position.copy(at.at).multiplyScalar(near);
      obj.setLight(at.toStar, light);
      this.others.push({ at, obj });
      this.scene.add(obj.group);
    }
    // the star as large as it was in the system
    const core = Math.min(140, Math.max(2.5, STAR_DIST * around.sun));
    this.star = new StarGlow(teffColor(model.star.teff), core, core * 5 + 30);
    this.star.group.position.copy(toStar).normalize().multiplyScalar(STAR_DIST);
    this.scene.add(this.star.group);
    this.info = {
      panel: small ? describeSmall(small, planet.mapped) : moon ? describeMoon(moon, planet.mapped) : describePlanet(p, model, planet.mapped),
      moons: this.spots.some((s) => s.orbit) && !moon && !small,
      land: isBarred(p) || canLand(p, moon, model.solar ? p.name : undefined), // trying is free
    };
    if (this.name === 'Earth' && model.solar && (this.wantSatellites || this.satellitesOn)) void this.putUpSatellites();
    if (this.name === 'Earth' && model.solar && this.wantPlanes) void this.showPlanes();
    return this.scene;
  }

  /** Camera distance on arrival (in radii of the body): far enough for its rings and moons. */
  distanceFor(model: Pick<SystemModel, 'solar'>, p: SysPlanet, moon?: Moon): number {
    if (moon) return 3.2;
    if (p.small?.craft) return 3.3 * Math.min(1.5, Math.max(1, 1.2 / this.camera.aspect));
    if (p.small) return hasTail(p.small) ? 6.5 : p.small.shape && p.small.shape[0] > 1.3 ? 4.6 : 3.8;
    const rings = planetLook(p.cls, p.seed, model.solar ? p.name : undefined).rings;
    const base = rings ? 5.4 : 3.2;
    return (rings ? base : model.solar ? 3.9 : base) * Math.min(moonOrbits(p.name, (p.radiusE ?? 1) * EARTH_KM).some((o) => o.size > 0.4) ? 2.2 : 1.7, Math.max(1, 1.1 / this.camera.aspect)); // room for a big moon beside it
  }

  /** The body being visited: how it hangs in space, and what stands in its sky. */
  get visited(): { body: Object3D; spots: { name: string; at: Vector3; size: number }[]; others: readonly Neighbour[] } | null {
    if (!this.planet) return null;
    return { body: this.planet.body, spots: this.spots.filter((s) => !s.craft).map((s) => ({ name: s.moon, at: s.obj.group.getWorldPosition(new Vector3()), size: s.size })), others: this.others.map((o) => o.at) };
  }

  /** Fill in and show the panel (the scene may be ready well before it is on screen). */
  showPanel(): void {
    if (this.info) this.renderPanel(this.info.panel, this.info.moons, this.info.land);
  }

  private addMoons(p: SysPlanet, toStar: Vector3, light: Color): void {
    const orbits = moonOrbits(p.name, (p.radiusE ?? 1) * EARTH_KM);
    for (const o of orbits) {
      const obj = new PlanetObject('unknown-rocky', planetSeed(o.moon.name), { solarName: o.moon.name, segments: 32, detail: 0, moon: true });
      if (o.moon.shape) obj.body.scale.set(...o.moon.shape);
      obj.group.scale.setScalar(o.size);
      obj.setLight(toStar, light);
      this.moonRoot.add(obj.group);
      const pts: number[] = [];
      for (let k = 0; k < 160; k++) {
        const a = (k / 160) * Math.PI * 2;
        pts.push(Math.cos(a) * o.orbit, 0, Math.sin(a) * o.orbit);
      }
      const g = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(pts, 3));
      this.moonRoot.add(new LineLoop(g, new LineBasicMaterial({ color: 0xb9c0cc, transparent: true, opacity: 0.22, depthWrite: false })));
      this.addSpot(o.moon.name, o.moon.name === 'Moon' ? 'The Moon' : o.moon.name, obj, o.size, o);
    }
  }

  /** Start each moon where it can be seen on arrival: beside the planet, clear of its rings and of the other moons, and not about to go behind it. */
  private spreadMoons(viewDir: Vector3, edge: number): void {
    const look = viewDir.clone().normalize();
    const right = new Vector3().crossVectors(look, new Vector3(0, 1, 0)).normalize();
    const up = new Vector3().crossVectors(right, look);
    const tall = Math.tan((this.camera.fov * Math.PI) / 360);
    const d = this.viewDistance;
    const taken: [number, number][] = [];
    for (const s of this.spots) {
      if (!s.orbit) continue;
      let best = s.orbit.phase;
      let most = -Infinity;
      let spot: [number, number] = [0, 0];
      for (let k = 0; k < 120; k++) {
        const a = s.orbit.phase + (k / 120) * Math.PI * 2;
        const { orbit, rate } = s.orbit;
        const seen = (turn: number): { x: number; y: number; far: number; inside: number; clear: number } => {
          const at = new Vector3(Math.cos(turn) * orbit, 0, Math.sin(turn) * orbit).applyEuler(this.moonRoot.rotation);
          const far = at.dot(look) + d;
          // in halves of the height of the picture
          const [x, y] = [at.dot(right) / far / tall, at.dot(up) / far / tall];
          const inside = Math.min((this.camera.aspect < 1 ? 0.95 : 0.55) * this.camera.aspect - Math.abs(x), 0.62 - Math.abs(y)) - s.size / far / tall;
          return { x, y, far, inside, clear: Math.hypot(x, y) - (edge > 1.3 && Math.abs(y) < 0.3 ? Math.min(edge, 1.6) : 1.15) / d / tall - s.size / far / tall };
        };
        const { x, y, far, clear, inside } = seen(a);
        if (far < d * 0.4) continue;
        let hidden = 0;
        for (let t = 8; t <= 32; t += 8) {
          const q = seen(a - Math.min(2.6, rate * t));
          if (q.far > d) hidden += Math.min(0, q.clear);
          if (s.size > 0.3) hidden += Math.max(-0.5, Math.min(0, q.inside)) * 0.5;
        }
        const apart = taken.reduce((m, [u, v]) => Math.min(m, Math.hypot((u - x) * 0.5, v - y)), 1);
        const score = Math.min(0.06, clear) * 6 + hidden * 2 + Math.min(0, inside) * 5 + Math.min(0.14, apart) * 2;
        if (score > most) {
          [most, best, spot] = [score, a, [x, y]];
        }
      }
      s.start = best;
      taken.push(spot);
    }
  }

  private addSpot(moon: string, name: string, obj: PlanetObject | CraftObject, size: number, orbit: MoonOrbit | null): void {
    const label = el('div', 'sys-label', name);
    label.style.display = 'none';
    this.labels.append(label);
    this.spots.push({ moon, obj, size, orbit, label, screen: { x: 0, y: 0, r: 0, seen: false } });
  }

  /** Satellites on or off, from now on. */
  private toggleSatellites(): void {
    this.satellitesOn = !this.satellitesOn;
    remember('satellites', this.satellitesOn ? 'on' : 'off');
    if (this.satellitesOn) void this.putUpSatellites();
    else {
      this.orbit?.dispose();
      this.orbit = null;
    }
    this.showPanel();
  }

  /** Open the satellites' own panel, with the clock and the search; the Moon steps aside. */
  async showSatellites(): Promise<void> {
    this.wantSatellites = true;
    await this.putUpSatellites();
  }

  /** Every plane in the air, with a panel of its own; the satellites and the Moon step aside. */
  async showPlanes(): Promise<void> {
    this.wantPlanes = true;
    const { planet } = this;
    try {
      this.flights ??= await loadFlights();
    } catch (err) {
      console.error('planes did not load', err);
      this.wantPlanes = false;
      this.handlers.onTrouble('The planes didn’t load. Check your connection and try again.');
      return;
    }
    if (this.planet !== planet || this.name !== 'Earth' || !(planet instanceof PlanetObject) || !this.wantPlanes || this.planes) return;
    if (this.orbit?.open) this.hideSatellites();
    this.planes = new EarthPlanes(this.renderer, this.camera, this.scene, planet, this.toStar, this.time(planet), this.labels, this.flights, {
      onHide: () => this.hidePlanes(),
      onFace: (dir) => this.handlers.onStandBack(1.75, dir.negate(), true),
      onBeside: (i, ms) => this.handlers.onBeside(this.flights!, i, ms),
    });
    this.stepAside(true);
    if (!this.panel.hidden) {
      this.showPanel();
      this.handlers.onStandBack(2.7 * Math.max(1, 0.9 / this.camera.aspect), this.planes.busiest().negate(), true);
    }
  }

  hidePlanes(): void {
    this.wantPlanes = false;
    if (!this.planes) return;
    this.planes.dispose();
    this.planes = null;
    this.stepAside(false);
    this.showPanel();
  }

  /** The Moon and the satellites make room, or come back. */
  private stepAside(away: boolean): void {
    this.moonRoot.visible = !away;
    if (away) for (const s of this.spots) s.label.style.display = 'none';
    if (this.orbit) this.orbit.layer.group.visible = !away;
  }

  private time(planet: PlanetObject): EarthClock {
    return (this.clock ??= new EarthClock(planet, this.toStar));
  }

  private openList(): void {
    if (!this.orbit || this.orbit.open) return;
    this.orbit.open = true;
    this.moonRoot.visible = false;
    for (const s of this.spots) s.label.style.display = 'none';
    if (!this.panel.hidden) {
      this.showPanel();
      this.handlers.onStandBack(4.2);
    }
  }

  private async putUpSatellites(): Promise<void> {
    const { planet } = this;
    try {
      this.satellites ??= await loadSatellites();
    } catch (err) {
      console.error('satellites did not load', err);
      this.wantSatellites = false;
      return;
    }
    if (this.planet !== planet || this.name !== 'Earth' || !(planet instanceof PlanetObject) || !(this.wantSatellites || this.satellitesOn)) return;
    this.orbit ??= new EarthOrbit(this.renderer, this.camera, this.scene, this.time(planet), this.labels, this.satellites, {
      onVisit: (name) => this.handlers.onVisit(name),
      onHide: () => this.hideSatellites(),
      onFace: (dir) => this.handlers.onStandBack(0, dir.applyAxisAngle(new Vector3(0, 1, 0), 0.35).negate()),
    });
    if (this.planes) this.orbit.layer.group.visible = false;
    else if (this.wantSatellites) this.openList();
  }

  /** Back from the list to the Earth; the dots stay. */
  hideSatellites(): void {
    this.wantSatellites = false;
    if (this.orbit) {
      this.orbit.open = false;
      this.orbit.select(-1);
    }
    if (!this.satellitesOn) {
      this.orbit?.dispose();
      this.orbit = null;
    }
    this.moonRoot.visible = true;
    this.showPanel();
  }

  get planesUp(): boolean {
    return !!this.planes;
  }

  /** The satellites or the planes, if their list is open. */
  get satellitesUp(): EarthOrbit | EarthPlanes | null {
    return this.planes ?? (this.orbit?.open ? this.orbit : null);
  }

  /** A click at these canvas coordinates while the satellites are up. True: it was dealt with. */
  clickSatellite(x: number, y: number): boolean {
    if (this.planes) {
      this.planes.click(x, y);
      return true;
    }
    if (!this.orbit) return false;
    if (!this.orbit.open) {
      if (this.pick(x, y) !== null && this.hovered >= 0) return false; // the Moon
      if (!this.orbit.hover(x, y)) return false;
      this.wantSatellites = true;
      this.openList();
    }
    this.orbit.click(x, y);
    return true;
  }

  /** The moon ('' for the planet) at these canvas coordinates, or null. Also marks it as hovered. */
  pick(x: number, y: number): string | null {
    if (this.satellitesUp) return this.satellitesUp.hover(x, y) ? '' : null;
    let bestD = Infinity;
    this.hovered = -1;
    const onDisc = Math.hypot(this.disc.x - x, this.disc.y - y) < this.disc.r;
    this.spots.forEach((s, i) => {
      if (onDisc && !s.orbit && !s.craft) return; // the visited moon covers its planet here
      const d = Math.hypot(s.screen.x - x, s.screen.y - y);
      if (s.screen.seen && d < Math.max(16, s.screen.r + 6) && d < bestD) {
        bestD = d;
        this.hovered = i;
      }
    });
    if (this.hovered < 0) return this.orbit?.hover(x, y) ? '' : null;
    this.orbit?.clearHover();
    return this.spots[this.hovered].moon;
  }

  /** Where its star is drawn. */
  starAt(out: Vector3): Vector3 | null {
    return this.star ? out.copy(this.star.group.position) : null;
  }

  /** A moon in this view: where it is and how large. */
  moonPlace(name: string, out: Vector3): number {
    const s = this.spots.find((q) => q.moon === name && q.orbit);
    if (!s) return 0;
    this.placeMoons();
    this.moonRoot.updateMatrixWorld(true);
    s.obj.group.getWorldPosition(out);
    return s.size;
  }

  /** Turned like this body that it takes over from. */
  matchTurn(spin: number): void {
    if (this.planet instanceof PlanetObject || this.planet instanceof CraftObject) this.planet.spin = spin;
  }
  /** The moons stand where they stood in the view that this one takes over from. */
  matchMoons(time: number, moons: readonly MoonOrbit[]): void {
    for (const s of this.spots) if (s.orbit) s.start = moons.find((m) => m.moon.name === s.moon)?.phase ?? s.orbit.phase;
    this.moonTime = time;
  }
  /** The other way round: the view that takes over from this one puts the moons where they are now. */
  handMoons(time: number, moons: readonly MoonOrbit[]): void {
    for (const m of moons) {
      const s = this.spots.find((q) => q.moon === m.moon.name);
      if (s?.orbit && s.start !== undefined) m.phase = s.start + (time - this.moonTime) * m.rate;
    }
  }
  get turn(): number {
    return this.planet instanceof PlanetObject ? this.planet.spin : 0;
  }

  /** The moon at these canvas coordinates ('' for the planet of the moon you are at), or null. */
  moonAt(x: number, y: number): string | null {
    if (Math.hypot(this.disc.x - x, this.disc.y - y) < this.disc.r) return null;
    const s = this.spots.find((q) => q.screen.seen && !q.craft && Math.hypot(q.screen.x - x, q.screen.y - y) < Math.max(28, q.screen.r * 1.3));
    return s ? s.moon : null;
  }

  /** There is ground to fly down to. */
  get landable(): boolean {
    return !!this.info?.land;
  }

  clearHover(): void {
    this.hovered = -1;
    this.orbit?.clearHover();
    this.planes?.clearHover();
  }

  private placeLabels(): void {
    const { x: w, y: h } = this.renderer.getSize(this.size);
    const cam = this.camera;
    cam.updateMatrixWorld();
    const pxPerUnit = h / 2 / Math.tan((cam.fov * Math.PI) / 360);
    const c = this.v.set(0, 0, 0).project(cam);
    this.disc.x = (c.x * 0.5 + 0.5) * w;
    this.disc.y = (-c.y * 0.5 + 0.5) * h;
    const far = cam.position.length();
    this.disc.r = pxPerUnit / Math.sqrt(Math.max(1e-6, far * far - 1));
    this.spots.forEach((s, i) => {
      const at = s.obj.group.getWorldPosition(this.v);
      const dist = cam.position.distanceTo(at);
      const hidden = behindPlanet(cam.position, at);
      at.project(cam);
      const seen = !hidden && at.z < 1;
      const x = (at.x * 0.5 + 0.5) * w;
      const y = (-at.y * 0.5 + 0.5) * h;
      s.screen = { x, y, r: (s.size * pxPerUnit) / Math.max(dist, 1e-6), seen };
      // the name of a planet that is mostly behind its moon would land on the moon
      const covered = !s.orbit && !s.craft && Math.hypot(x + s.screen.r + 30 - this.disc.x, y - this.disc.y) < this.disc.r + 40;
      s.label.style.display = seen && !covered ? '' : 'none';
      s.label.style.transform = `translate(${x + s.screen.r + 6}px, ${y - 10}px)`;
      s.label.classList.toggle('hover', i === this.hovered);
    });
    const s = this.spots[this.hovered];
    this.ring.hidden = !s?.screen.seen;
    if (s && !this.ring.hidden) {
      const r = Math.max(9, s.screen.r + 5);
      this.ring.style.width = this.ring.style.height = `${2 * r}px`;
      this.ring.style.transform = `translate(${s.screen.x - r}px, ${s.screen.y - r}px)`;
    }
  }

  private placeMoons(): void {
    // never smaller than a dot that can be found
    const dot = (MOON_PX * 2 * Math.tan((this.camera.fov * Math.PI) / 360)) / Math.max(1, this.renderer.getSize(this.size).y);
    for (const s of this.spots) {
      if (s.craft) this.nearStation(s, dot);
      if (!s.orbit) continue;
      const a = s.start! - this.moonTime * s.orbit.rate; // anticlockwise seen from the north, like the planets
      s.obj.group.position.set(Math.cos(a) * s.orbit.orbit, 0, Math.sin(a) * s.orbit.orbit);
      if (s.obj instanceof PlanetObject) s.obj.group.rotation.y = Math.PI - a; // one face to its planet, always
      s.obj.group.scale.setScalar(Math.max(s.size, dot * this.camera.position.distanceTo(s.obj.group.getWorldPosition(this.v))));
    }
  }

  private nearStation(s: Spot, dot: number): void {
    const craft = s.obj as CraftObject;
    const d = this.camera.position.distanceTo(craft.group.position);
    craft.group.scale.setScalar(Math.max(s.size, dot * d));
    craft.fit((s.size * MOON_PX) / (dot * d), () => mirrorSpace(this.renderer, this.handlers.sky), this.handlers.onWarm);
  }

  close(): void {
    this.info = null;
    this.orbit?.dispose();
    this.orbit = null;
    this.planes?.dispose();
    this.planes = null;
    this.clock = null;
    this.sites?.dispose();
    this.sites = null;
    if (this.tail) {
      this.scene.remove(this.tail.points);
      this.tail.dispose();
      this.tail = null;
    }
    for (const s of this.spots) if (s.orbit || s.craft) {
      if (s.craft) this.scene.remove(s.obj.group);
      s.obj.dispose();
    }
    this.spots = [];
    this.hovered = -1;
    this.labels.replaceChildren(this.ring);
    this.ring.hidden = true;
    this.scene.remove(this.moonRoot);
    disposeTree(this.moonRoot);
    if (this.planet) {
      this.scene.remove(this.planet.group);
      this.planet.dispose();
      this.planet = null;
    }
    if (this.parent) {
      this.scene.remove(this.parent.group);
      this.parent.dispose();
      this.parent = null;
    }
    for (const o of this.others) {
      this.scene.remove(o.obj.group);
      o.obj.dispose();
    }
    this.others = [];
    if (this.second) {
      this.scene.remove(this.second.group);
      this.second.dispose();
      this.second = null;
    }
    if (this.star) {
      this.scene.remove(this.star.group);
      this.star.dispose();
      this.star = null;
    }
    this.panel.hidden = true;
    this.panel.replaceChildren();
  }

  frame(dt: number, time: number): void {
    if (this.orbit || this.planes) this.clock?.step(dt);
    if (!this.planes) this.orbit?.frame(dt);
    this.planes?.frame(dt);
    this.planet?.update(dt, time, this.orbit || this.planes ? 0 : this.sites?.open ? 0 : 0.035);
    for (const o of this.others) o.obj.update(dt, time, 0.01);
    this.parent?.update(dt, time, this.small?.craft ? 0.004 : 0.01);
    if (lowOrbit(this.small?.craft) && this.parent) this.parent.group.rotation.x += dt * 0.004;
    this.star?.update(time);
    this.tail?.update(this.away, this.along, 1, time, this.renderer.domElement.height / 2 / Math.tan((this.camera.fov * Math.PI) / 360));
    // the moons stand still while one of them is being zoomed in on
    this.moonPace += ((this.moonsHeld ? 0 : 1) - this.moonPace) * (1 - Math.exp(-dt * 6));
    this.moonTime += dt * this.moonPace;
    this.placeMoons();
    for (const s of this.spots) if (s.orbit) s.obj.update(dt, time, 0);
    this.renderer.render(this.scene, this.camera);
    if (this.satellitesUp) this.ring.hidden = true;
    else this.placeLabels();
    this.sites?.frame(dt);
  }

  private renderPanel(info: PlanetInfo, moons: boolean, land: boolean): void {
    const { satellitesUp: list } = this;
    this.panel.classList.toggle('orbit', !!list);
    if (list) {
      this.panel.replaceChildren(...list.panel());
      this.panel.scrollTop = 0;
      this.panel.hidden = false;
      return;
    }
    const craft = this.small?.craft;
    const actions = el('div', 'actions');
    const extra = (text: string, act: () => void): void => {
      const b = el('button', '', text);
      b.addEventListener('click', act);
      actions.append(b);
    };
    if (land) {
      const fly = el('button', 'primary', 'Fly down');
      fly.addEventListener('click', () => this.handlers.onFlyDown());
      const b = el('button', '', 'Land here');
      b.addEventListener('click', () => this.handlers.onLand());
      actions.append(fly, b);
    }
    if (this.name === 'Earth' && this.info?.panel.title === 'Earth' && !info.generated && info.source === 'In our Solar System') {
      extra(this.satellitesOn ? 'Hide satellites' : 'Show satellites', () => this.toggleSatellites());
      if (this.satellitesOn) extra('Find a satellite', () => void this.showSatellites().then(() => document.querySelector<HTMLInputElement>('.orbit-find')?.focus()));
      extra('Planes in the sky', () => void this.showPlanes());
    }
    if (this.name === 'Earth' && this.info?.panel.title === 'Earth' && !info.generated) extra('Fly the Death Star', () => this.handlers.onHelm());
    if (this.small === undefined || this.small === null) extra('Space battle here', () => this.handlers.onFight());
    if (craft?.invented) {
      const b = el('button', 'primary', 'Fly it');
      b.addEventListener('click', () => this.handlers.onHelm());
      actions.append(b);
    }
    if (isVoyager(this.small?.name ?? '')) extra('Follow its route', () => this.handlers.onRoute(this.small!.name));
    if (lowOrbit(craft)) extra('See all the satellites', () => {
      this.wantSatellites = true;
      this.handlers.onVisit('Earth');
    });
    const { sites } = this;
    const back = el('button', 'back', 'Back to system');
    back.addEventListener('click', () => this.handlers.onBack());
    this.panel.replaceChildren(
      back,
      nameEl('h2', '', info.title),
      el('p', 'lead', info.source),
      ...(actions.childElementCount ? [actions] : []),
      ...factNodes(info.rows),
      ...(sites ? [sites.list()] : []),
      ...(land || craft ? [] : [el('p', 'note', 'There is no ground to land on: it is gas and cloud all the way down.')]),
      ...(moons ? [el('p', 'note', 'Click a moon to visit it. Real moons are smaller and much further out; here they are drawn bigger and closer, in their true order.')] : []),
      el('p', 'note', `${info.note}.`.replace('..', '.')),
    );
    this.panel.scrollTop = 0;
    this.panel.hidden = false;
  }
}
