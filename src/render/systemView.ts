import { zoomGoal } from './zoomGoal';
import {
  ShaderMaterial,
  type Texture,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  LineBasicMaterial,
  Line,
  LineLoop,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Quaternion,
  Scene,
  SphereGeometry,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type CubeTexture,
  type WebGLRenderer,
} from 'three';
import { classifyPlanet, PLANET_CLASS_LABELS, planetSeed, radiusFromMass, solarTypeLabel, type PlanetClass } from '../core/planetClass';
import { roomy, worldSize } from '../core/scale';
import { between, clarity, dotRadius, FAR_OUT, STARLIGHT, starlight, sideways, toGalaxy, toSystem, turnShare } from '../core/journey';
import { estimateTeff, spectralClassFromTeff } from '../core/starPhysics';
import { MOONS, moonOrbits, moonTilt, moonsOf, type MoonOrbit } from '../data/moons';
import { bpRpFromQ } from '../data/decode';
import type { Post } from './post';
import type { SkyObject } from '../data/objects';
import { hasTail, LITTLE_ONES, periodDays, smallBodyAt, smallBodyPath, smallKm, type SmallBody, type SmallKind } from '../data/smallBodies';
import type { SystemPlanet, SystemRecord } from '../data/systems';
import { generatePlanets } from '../gen/planets';
import { describeStar, matchSystemByPosition, planetCount, type StarContext } from '../ui/infoPanel';
import { el, sidebar, sidebarEdge } from '../ui/plain';
import { nameEl } from '../ui/names';
import type { StarRef } from '../ui/search';
import { Controls } from './controls';
import { disposeTree, lightColor, StarGlow, teffColor } from './localSky';
import { PlanetObject } from './planetMaterial';
import { BattleView, type Noise } from './battle';
import { Cruise } from './cruise';
import { StarFlight, type Sky, type World } from './starFlight';
import { dipOf, facing, moonAt, outOf, standing, turnFor } from '../core/spaceFlight';
import { earthTurn, loadSatellites, sunAt, type Satellites } from '../data/satellites';
import { SatelliteLayer } from './satelliteLayer';
import { sunFrame } from './earthClock';
import type { Target } from './smash';
import { CRAFT_M, SPACECRAFT } from '../data/spacecraft';
import { Crossfade, Flash } from './crossfade';
import { ObjectView, type CloseUp } from './objectView';
import { DEATH_VIEW, DeathView, type DyingStar } from './deathView';
import { airborne, geoOf, heightAt, minuteOf, pointAt, wayDone, type Flights } from '../data/planes';
import { PlanetView, stationPlace } from './planetView';
import { NearMoons } from './nearMoons';
import type { SkyGuide } from '../data/nightSky';
import { ShowView, type MakeShow } from './showView';
import { lowOrbit } from '../data/spacecraft';
import { CraftObject, mirrorSpace } from './craft';
import { Belts, CometTail, RockObject } from './smallBodyObjects';
import { loadFineMaps, loadSolarMaps, solarMap } from './solarMaps';
import { City } from './city';
import { siteAt } from './landingSites';
import { earthPlace, loadPlace } from '../data/places';
import { worldPlace, type WorldPlace } from '../data/worldPlaces';
import { loadGlobe } from '../data/globe';
import { GLOBES, type GlobeName } from '../live/globes';
import { liveGlobe } from '../live/liveMap';
import { earthMap, loadEarth, Patch, type Geo } from '../data/earth';
import { compileAhead, drawAhead, likeScreen } from './readiness';
import { live } from '../live/liveMap';
import { EarthFlight } from './earthFlight';
import { GO_AWAY, isBarred } from '../gen/hidden';
import { brimOf, canLand, cityTerrain, moonSite, mousePulls, SurfaceView, type Hung, type Landing } from './surfaceView';

// --- model (pure) -------------------------------------------------------------------------------

export interface SysStar {
  name: string;
  /** K; null when unknown */
  teff: number | null;
  /** teff is an estimate (from colour) or generated */
  teffEst: boolean;
  spect: string;
  massSun: number | null;
  radiusSun: number | null;
}

export interface SysPlanet extends SystemPlanet {
  cls: PlanetClass;
  seed: number;
  /** semi-major axis used for drawing (AU): aAU, else from the period, else a placeholder */
  drawA: number;
  /** period used for the animation (days) */
  drawP: number;
  /** false: the orbit size is unknown and drawn at a placeholder distance */
  orbitKnown: boolean;
  /** mean anomaly at time 0 (rad) */
  phase: number;
  /** set for asteroids, comets and other small bodies: they have their own tilted paths */
  small?: SmallBody;
}

export interface SystemModel {
  title: string;
  /** what its star is called on the map of the galaxy */
  mark: string;
  /** e.g. "From the HYG star catalogue" */
  source: string;
  /** the star (and its planets) are generated */
  generated: boolean;
  /** the Solar System (planet looks get the hand-tuned palettes) */
  solar: boolean;
  star: SysStar;
  planets: SysPlanet[];
  /** "7 known planets" / "No known planets" / "3 planets (generated)" */
  planetsText: string;
}

const DAYS_PER_YEAR = 365.25;
const LENS_FOV = 50;

/** Orbit display radius in local scene units: 2 + 6·log10(1 + 10·a/AU). */
export function orbitDisplayRadius(aAU: number): number {
  return 2 + 6 * Math.log10(1 + Math.max(0, aAU) * 10);
}

function toSysPlanets(planets: readonly SystemPlanet[], massSun: number | null): SysPlanet[] {
  const M = massSun !== null && massSun > 0 ? massSun : 1;
  let lastA = 0.03;
  return planets.map((p) => {
    const ok = (v: number | null): v is number => v !== null && Number.isFinite(v) && v > 0;
    let drawA: number;
    let orbitKnown = true;
    if (ok(p.aAU)) drawA = p.aAU;
    else if (ok(p.periodD)) drawA = Math.cbrt(M * (p.periodD / DAYS_PER_YEAR) ** 2);
    else {
      drawA = lastA * 1.6;
      orbitKnown = false;
    }
    lastA = Math.max(lastA, drawA);
    const drawP = ok(p.periodD) ? p.periodD : DAYS_PER_YEAR * Math.sqrt(drawA ** 3 / M);
    const seed = planetSeed(p.name);
    return {
      ...p,
      cls: classifyPlanet(p),
      seed,
      drawA,
      drawP,
      orbitKnown,
      phase: ((seed % 3600) / 3600) * Math.PI * 2,
    };
  });
}

export function smallToSys(b: SmallBody): SysPlanet {
  return {
    name: b.name, massE: null, radiusE: null, aAU: null, periodD: periodDays(b), ecc: b.e, teqK: null, method: null, year: null, est: [],
    cls: b.kind === 'dwarf' && b.q > 30 ? 'ice' : 'unknown-rocky', seed: planetSeed(b.name), drawA: b.q, drawP: periodDays(b) ?? 1, orbitKnown: true, phase: 0, small: b,
  };
}

/** Where a point given in AU is drawn: same direction, distance squeezed like the planets' orbits. */
export function squeeze(p: readonly [number, number, number], out = new Vector3()): Vector3 {
  const r = Math.hypot(...p);
  return out.set(...p).multiplyScalar(orbitDisplayRadius(r) / Math.max(r, 1e-9));
}

const SMALL_GROUPS: [string, SmallKind[]][] = [
  ['Asteroids and dwarf planets', ['dwarf', 'asteroid']],
  ['Comets', ['comet']],
  ['Visitors from other stars', ['visitor']],
  ['Spacecraft', ['craft']],
];

/** What the system view shows for a star reference. Real stars without a systems.json entry get no
 *  planets ("No known planets"); only generated stars get generated planets. Never throws. */
export function systemModelFor(ref: StarRef, ctx: StarContext): SystemModel {
  const info = describeStar(ref, ctx);
  let record: SystemRecord | null = null;
  let systemIndex = -1;
  let teff: number | null = null;
  let teffEst = false;
  let spect = '';
  let massSun: number | null = null;
  let radiusSun: number | null = null;
  let planets: SysPlanet[] = [];
  let planetsText = 'No known planets';

  if (ref.kind === 'gen') {
    const s = ref.star;
    teff = s.teff;
    teffEst = true;
    spect = s.spect;
    massSun = s.massSun;
    planets = toSysPlanets(generatePlanets(s), s.massSun);
    planetsText = planets.length ? `${planets.length} planet${planets.length === 1 ? '' : 's'} (generated)` : 'No planets (generated)';
    return { title: info.title, mark: info.title, source: info.source, generated: true, solar: false, star: { name: info.title, teff, teffEst, spect, massSun, radiusSun }, planets, planetsText };
  }

  let bpRp: number | null = null;
  if (ref.kind === 'hyg') {
    const si = ctx.hygSystem?.get(ref.index);
    if (si !== undefined) systemIndex = si;
    spect = ctx.hygNames?.get(ref.index)?.spect ?? '';
    const h = ctx.hyg;
    if (h && ref.index >= 0 && ref.index < h.bpRpQ.length) bpRp = bpRpFromQ(h.bpRpQ[ref.index]);
  } else if (ref.kind === 'system') {
    systemIndex = ref.index;
  } else if (ref.kind === 'gaia') {
    bpRp = bpRpFromQ(ref.bpRpQ);
    systemIndex = matchSystemByPosition(ref.pos, ctx.systems);
  }
  if (systemIndex >= 0) record = ctx.systems?.[systemIndex] ?? null;
  if (record) {
    teff = record.star.teff;
    massSun = record.star.mass;
    radiusSun = record.star.radius;
    if (!spect) spect = record.star.spect ?? '';
    planets = toSysPlanets(record.planets, massSun);
    if (planets.length) planetsText = planetCount(planets);
  }
  if (teff === null) {
    teff = estimateTeff(bpRp);
    teffEst = teff !== null;
  }
  const solar = record !== null && systemIndex === 0;
  // the catalogue's system name ("Solar System", "51 Peg") reads better than a bare HYG id
  const title = record ? record.name : info.title;
  return { title, mark: info.title, source: info.source, generated: false, solar, star: { name: title, teff, teffEst, spect, massSun, radiusSun }, planets, planetsText };
}

/** Position on an ellipse of display semi-major axis `A` and eccentricity `e` with the star at a focus,
 *  at mean anomaly `M` (Kepler's equation, Newton iterations). Returns local (x, z). */
export function orbitPoint(A: number, e: number, M: number): [number, number] {
  const ecc = Number.isFinite(e) ? Math.min(Math.max(e, 0), 0.97) : 0;
  const TAU = Math.PI * 2;
  M = Number.isFinite(M) ? M - TAU * Math.floor(M / TAU) : 0; // reduce first: Newton converges poorly for huge M
  let E = ecc < 0.8 ? M : Math.PI;
  for (let i = 0; i < 8; i++) E -= (E - ecc * Math.sin(E) - M) / (1 - ecc * Math.cos(E));
  return [A * (Math.cos(E) - ecc), A * Math.sqrt(1 - ecc * ecc) * Math.sin(E)];
}

/** Rough size (Earth radii) for drawing: radius, else from mass, else a class default. */
export function drawSizeE(p: Pick<SysPlanet, 'radiusE' | 'massE' | 'cls'>): number {
  if (p.radiusE !== null && Number.isFinite(p.radiusE) && p.radiusE > 0) return p.radiusE;
  if (p.massE !== null && Number.isFinite(p.massE) && p.massE > 0) return radiusFromMass(p.massE);
  return p.cls === 'gas-giant' || p.cls === 'hot-jupiter' ? 11 : p.cls === 'ice-giant' || p.cls === 'sub-neptune' ? 3.5 : 1;
}

/** The Earth's radius in the units of this view. */
export const EARTH_R = 0.1;
const KM = EARTH_R / 6371;
/** Scene units for a star of this many Suns. Giants and dwarfs are held back, or they'd swallow their planets or be lost. */
export const starDisplayRadius = (suns: number | null): number => 0.85 * Math.min(1.7, Math.max(0.3, (suns ?? 1) ** 0.6));
/** The planets stand closer together than they really do, so what circles one of them far out is brought in, or it would reach the next planet. */
export const tuck = (r: number, room: number): number => {
  const half = 0.22 * room;
  return r <= half ? r : half + half * (1 - Math.exp(-(r - half) / half));
};
/** the least radius of a star in pixels */
const STAR_PX = 2.6;
/** Nothing is drawn smaller than this, as a radius in pixels: bigger worlds show as bigger dots. */
const leastPx = (p: SysPlanet): number => (p.small ? (p.small.kind === 'dwarf' ? 2 : 1.5) : Math.min(8, Math.max(2.4, 4 + 3 * Math.log10(drawSizeE(p)))));

/** Display radii (scene units) of the planets. */
export const planetDisplayRadii = (planets: readonly SysPlanet[]): number[] => planets.map((p) => EARTH_R * worldSize(drawSizeE(p)));

/** Speed (days per second) for slider value v in 0..100 (0 = paused, 50 = `base`). */
export function sliderSpeed(v: number, base: number): number {
  return v <= 0 ? 0 : base * 10 ** ((v - 50) / 20);
}

export function speedText(daysPerSec: number): string {
  if (daysPerSec <= 0) return 'Paused';
  const s = (x: number) => Number(x.toPrecision(x < 10 ? 2 : 3)).toLocaleString('en-US');
  if (daysPerSec < 1) return `${s(daysPerSec * 24)} hours / s`;
  if (daysPerSec < DAYS_PER_YEAR) return `${s(daysPerSec)} days / s`;
  return `${s(daysPerSec / DAYS_PER_YEAR)} years / s`;
}

/** orbit radius = 2 + 6·log10(1 + 10·a/AU) */
export const SCALE_NOTE = 'Bigger worlds are drawn bigger, but moons and small planets larger than they are, and everything closer together. The numbers in the lists are the real ones.';
/** for other stars */
export const STAR_NOTE = 'Bigger planets are drawn bigger, but small ones larger than they are, and everything closer together. The numbers in the lists are the real ones.';

/** How strongly an orbit is drawn when it is not selected; the asteroids' would only make a tangle. */
const orbitOpacity = (p: SysPlanet): number => (p.small ? (p.small.kind === 'visitor' ? 0.2 : p.small.kind === 'comet' ? 0.13 : p.small.craft?.away ? 0.16 : 0) : p.orbitKnown ? 0.3 : 0.14);

/** Phones: width (px) up to which panels are bottom sheets and the view is centred above them. */
const PHONE_WIDTH = 720;
/** width of the sidebar, as in style.css */
const SIDEBAR = 268;

// --- view ---------------------------------------------------------------------------------------

export type LocalMode = 'galaxy' | 'system' | 'planet' | 'object' | 'surface';

export interface LocalViewHost {
  renderer: WebGLRenderer;
  canvas: HTMLCanvasElement;
  /** galaxy camera controls: saved on open, restored on close */
  galaxyControls: Controls;
  /** 0..1: how much this machine can draw */
  share(): number;
  /** draw the galaxy once, for the still it melts away from */
  drawGalaxy(): void;
  post: Post;
  /** the stars around a place (pc), as points of light on what is being drawn; `off`: how far from it the eye is (pc),
   *  `haze`: how bright the Milky Way's glow is, 0..1 */
  paintSky(camera: PerspectiveCamera, at: Vector3, off: Vector3, haze: number, gain?: number, flying?: boolean): void;
  /** ask for the stars around a place (pc), then a picture of the sky from there */
  loadSky(at: Vector3): void;
  skyFrom(at: Vector3): CubeTexture;
  /** the same ahead of time, a little in each picture */
  skyReady(at: Vector3): Promise<void>;
  /** what to point out in that sky */
  guide(at: Vector3): SkyGuide | null;
}

interface PlanetSlot {
  p: SysPlanet;
  obj: PlanetObject | RockObject | CraftObject;
  orbit: LineLoop | Line;
  tail: CometTail | null;
  A: number;
  size: number;
  label: HTMLElement;
  li: HTMLElement;
  /** its moons as dots beside it */
  moons: MoonOrbit[];
  /** how far it is to the next orbit */
  room: number;
  screen: { x: number; y: number; r: number; /** before a dot is made of it */ real: number; front: boolean };
}

/** During a tour the words are at the foot of the page: the picture moves up by this part of its height. */
export const TOUR_LIFT = 0.1;

const ORBIT_COLOR = 0xb9c0cc;
const SELECTED_COLOR = 0xffc65c;
/** The next frame, or 100 ms when the tab is hidden and no frames are drawn. */
const nextFrame = () => Promise.race([new Promise<void>((r) => requestAnimationFrame(() => r())), sleep(100)]);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The system view (a local scene in its own frame, star at the origin) and, through PlanetView, the
 *  planet view. The galaxy is faded out while it is open and comes back at the same place. */
/** left, top, right, bottom on screen */
type Box = [number, number, number, number];
const meets = (a: Box, b: Box): boolean => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
const onDisc = (b: Box, d: { x: number; y: number; r: number }): boolean =>
  Math.hypot(d.x - Math.max(b[0], Math.min(b[2], d.x)), d.y - Math.max(b[1], Math.min(b[3], d.y))) < d.r;

export interface SystemOpts {
  /** go straight to this planet */
  planet?: string;
  /** keep looking this way */
  along?: Vector3;
  /** zooming leads here: carry on without a cut, if `still` says that this is still wanted once everything is ready */
  still?: () => boolean;
}

const ORIGIN: Readonly<Vector3> = new Vector3();
/** where the camera stops when it comes to a moon, in the moon's radii */
const MOON_AT = 3.2;
/** plain balls, lit by the star in the middle; never quite dark, so that they can be found */
const MOON_DOT_V = `varying vec3 vN; varying vec3 vP;
void main() {
  vec4 p = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vN = mat3(modelMatrix) * mat3(instanceMatrix) * normal;
  vP = p.xyz - modelMatrix[3].xyz; // from the star
  gl_Position = projectionMatrix * viewMatrix * p;
}`;
const MOON_DOT_F = `varying vec3 vN; varying vec3 vP;
void main() {
  float lit = dot(normalize(vN), normalize(-vP));
  gl_FragColor = vec4(vec3(0.34, 0.325, 0.3) * mix(0.16, 1.0, smoothstep(-0.05, 0.7, lit)), 1.0);
  #include <colorspace_fragment>
}`;
/** a planet this big on screen (radius in pixels) gets its moons in full */
const GREY = new Vector3(0.3, 0.3, 0.3);
const MOON_PLANE = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), moonTilt('Earth', 0));
const MOONS_FROM_PX = 3;
/** the Milky Way's glow behind the planets; the stars themselves are as bright as out in the galaxy */
const HAZE = 0.6;
/** the galaxy's lens, taken over on the way in */
const GALAXY_FOV = 60;
/** a planet or moon being zoomed out of gives way to the wider view at this many times its arrival distance */
const LEAVE_AT = 1.5;

export class SystemView {
  /** a system (or planet) view is open or opening */
  isOpen = false;
  /** the local scene is being rendered instead of the galaxy */
  active = false;
  /** how loud the rocket of a show roars, 0..1 */
  get roar(): number {
    return this.active && this.mode === 'object' && this.closeUp === this.showView ? this.showView.roar : 0;
  }
  mode: LocalMode = 'galaxy';
  model: SystemModel | null = null;
  onModeChange: ((mode: LocalMode) => void) | null = null;
  /** a line to show for a moment */
  onHint: ((text: string) => void) | null = null;
  /** a planet has thrown you out */
  onAway: ((text: string) => void) | null = null;

  /** where the open system is in the galaxy (pc) */
  readonly site = new Vector3();
  surface: SurfaceView;
  /** a second one, to make other land ready behind the scenes */
  private otherLand: SurfaceView | null = null;
  readonly voyage: EarthFlight;

  readonly camera = new PerspectiveCamera(LENS_FOV, 1, 0.005, 5000);
  private scene = new Scene();
  private root = new Group();
  private star: StarGlow | null = null;
  private slots: PlanetSlot[] = [];
  private controls: Controls | null = null;
  private planetView: PlanetView;
  /** a second one, in which the next planet or moon is made ready while this one is still on screen */
  private spare: PlanetView;
  private galaxySaved: { focus: Vector3; distance: number; yaw: number; pitch: number } | null = null;
  private systemSaved: { focus: Vector3; distance: number; yaw: number; pitch: number } | null = null;
  private lightCol = new Color(1, 1, 1);
  /** all moons of the system, drawn in one go */
  private moonDots: InstancedMesh | null = null;
  private readonly moonGeo = new SphereGeometry(1, 12, 8);
  private readonly moonMat = new ShaderMaterial({ vertexShader: MOON_DOT_V, fragmentShader: MOON_DOT_F });
  /** the moons of the planet that is close by, as they really look */
  private nearMoons!: NearMoons;
  private hoveredMoon = '';
  private simDays = 0;
  private speed = 1;
  private baseSpeed = 1;
  private time = 0;
  private hovered = -1;
  /** the planet being visited, or last visited: ringed in the view and marked in the list */
  private selected = -1;
  /** name of the moon being visited, or '' */
  private selectedMoon = '';
  private outer = 3;
  private busy = false;
  private downX = NaN;
  private downY = NaN;
  private readonly tmp = new Vector3();
  private readonly size2 = new Vector2();

  // DOM
  private readonly ui: HTMLElement;
  private readonly labels: HTMLElement;
  private readonly fade: Crossfade;
  private readonly objectView: ObjectView;
  readonly deathView: DeathView;
  readonly showView: ShowView;
  /** "Feed it a star" */
  onFeed: (() => void) | null = null;

  /** what 'object' shows */
  private closeUp: CloseUp;
  /** a star has exploded, and the view goes back to Earth to see it */
  onFromEarth: (() => void) | null = null;
  private belts: Belts | null = null;
  /** true while a new scene is being set up under the still of the old one */
  private paused = false;
  /** picture offset (px) that keeps the subject clear of the panels; glides to its new value */
  private readonly shift = { x: 0, y: 0, w: 0, h: 0 };
  /** view being flown to: its picture offset is taken on during the flight */
  private heading: LocalMode | null = null;
  private readonly hoverRing: HTMLElement;
  private readonly selectRing: HTMLElement;
  private readonly backBtn: HTMLElement;
  private readonly slider: HTMLInputElement;
  private readonly speedOut: HTMLElement;

  constructor(private readonly host: LocalViewHost) {
    this.fade = new Crossfade(host.renderer);
    this.flash = new Flash(host.renderer.domElement);
    this.labels = el('div', 'sys-labels');
    this.hoverRing = el('div', 'sys-hover-ring');
    this.hoverRing.hidden = true;
    this.selectRing = el('div', 'sys-hover-ring selected');
    this.selectRing.hidden = true;
    this.backBtn = el('button', 'back');
    this.backBtn.addEventListener('click', () => this.back());
    this.ui = el('section', 'sys-ui');
    this.ui.hidden = true;
    this.slider = document.createElement('input');
    this.slider.type = 'range';
    this.slider.min = '0';
    this.slider.max = '100';
    this.slider.value = '50';
    this.slider.addEventListener('input', () => this.setSpeedFromSlider());
    this.speedOut = el('span', 'speed');
    this.labels.append(this.hoverRing, this.selectRing);
    this.nearMoons = new NearMoons(this.labels);
    this.labels.hidden = true;
    document.body.append(this.labels);
    sidebar().append(this.ui);
    const planetView = (): PlanetView => new PlanetView(host.renderer, this.camera, {
      onBack: () => this.back(),
      onLand: () => void this.land(),
      onFlyDown: () => void this.land(true),
      onPlace: (id) => void this.flyTo(id),
      onVisit: (name) => void this.goToBody(name),
      onHelm: () => void this.flyStation(),
      onFight: () => void this.startBattle(),
      onWarm: (o) => this.warm(o),
      sky: () => host.skyFrom(this.site),
      onRoute: (name) => this.onRoute?.(name),
      onBeside: (flights, i, ms) => void this.flyBeside(flights, i, ms),
      onTrouble: (text) => this.onTrouble?.(text),
      onStandBack: (d, look, near) => {
        const c = this.controls;
        if (c && (look || near || c.distance < d)) void c.flyTo(new Vector3(), near ? d : Math.max(d, c.distance), 1200, look);
      },
    });
    this.planetView = planetView();
    this.spare = planetView();
    this.surface = new SurfaceView(host.renderer, host.canvas, () => this.back());
    this.voyage = new EarthFlight({
      surface: () => this.surface,
      load: (id) => this.city(id, true),
      prepare: (at, city) => this.prepareLand(at, city),
      swap: (next) => this.swapLand(next),
      drop: (next) => next.close(),
    });
    this.cruise = new Cruise({
      canvas: host.canvas,
      leave: () => this.endCruise(),
      hint: (t) => this.onHint?.(t),
      beam: (on) => this.onBeam?.(on),
      targets: () => this.targets,
    });
    this.cruise.smash.onBreak = (t) => {
      this.onBoom?.();
      this.onHint?.(`${t.name} is gone. “Bring planets back” makes everything whole again.`);
    };
    this.battle = new BattleView({
      canvas: host.canvas,
      leave: () => this.endBattle(),
      hint: (t) => this.onHint?.(t),
      noise: (what, loud, side) => this.onNoise?.(what, loud, side),
    });
    this.ship = new StarFlight({
      canvas: host.canvas,
      leave: () => this.endShip(),
      hint: (t) => this.onHint?.(t),
      worlds: () => this.worlds_,
      away: () => this.onAway?.(GO_AWAY),
      light: () => this.lightCol,
      warm: (o) => this.warm(o),
      mirror: () => mirrorSpace(host.renderer, () => host.skyFrom(this.site)),
      pulls: mousePulls,
      left: (key) => this.leftAt(key),
    });
    this.surface.onSpace = () => this.skyward();
    this.objectView = new ObjectView(host.renderer, this.camera, () => this.back());
    this.closeUp = this.objectView;
    this.deathView = new DeathView(host.renderer, this.camera, {
      onBack: () => this.back(),
      onRemnant: (o) => void this.toRemnant(o),
      onFromEarth: () => {
        if (!this.busy) void this.close().then(() => this.onFromEarth?.());
      },
    });
    this.showView = new ShowView(host.renderer, this.camera, () => this.back());
    this.objectView.onFeed = () => this.onFeed?.();
    this.objectView.onLost = () => {
      this.controls?.setView(new Vector3(), this.objectView.viewDistance, new Vector3(-0.2, -0.16, -1));
      this.moveIn();
    };
  }

  // --- flying the Death Star ------------------------------------------------------------------------

  readonly cruise: Cruise;
  onBeam: ((on: boolean) => void) | null = null;
  onRumble: ((power: number, near: number) => void) | null = null;
  onBoom: (() => void) | null = null;
  private station: CraftObject | null = null;
  private targets: Target[] = [];
  /** you went down to a planet from the Death Star, and come back to it */
  private waiting = false;

  /** Take the helm, close to where you are looking. */
  async flyStation(): Promise<void> {
    if (this.busy || this.flying || !this.slots.length) return;
    if (this.mode === 'planet') await this.leavePlanet();
    if (this.mode !== 'system' || !this.controls) return;
    const big = this.slots.filter((s) => !s.p.small);
    const s = (this.slots[this.selected]?.p.small ? null : this.slots[this.selected]) ?? big.find((q) => q.p.name === 'Earth') ?? big[0];
    if (!s) return;
    const at = s.obj.group.position;
    // the sun to one side, so that the planet and the station both show their shape
    const out = at.clone().normalize();
    const from = at.clone().addScaledVector(new Vector3(-out.z, 0.16, out.x).normalize(), s.size * 2.9).addScaledVector(out, -s.size * 1.5);
    this.helm(from, at);
  }

  private helm(from: Vector3, to: Vector3): void {
    const c = this.controls!;
    c.cancelFlight();
    c.enabled = false;
    this.letGo();
    this.select(-1);
    this.waiting = false;
    this.speed = 0;
    if (!this.station) {
      this.station = new CraftObject(SPACECRAFT.find((b) => b.craft?.invented)!, false);
      mirrorSpace(this.host.renderer, () => this.host.skyFrom(this.site));
      this.station.fit(400, () => {}, (o) => this.warm(o));
    }
    this.root.add(this.cruise.group, this.cruise.smash.group);
    this.look();
    this.cruise.start(this.station, from, to, CRAFT_M.station * 0.001 * KM, EARTH_R);
  }

  private endCruise(): void {
    const { cruise, controls: c } = this;
    if (!cruise.on) return;
    cruise.stop();
    if (!c) return;
    c.enabled = true;
    c.setView(cruise.pos.clone().addScaledVector(cruise.forward, cruise.size * 4), cruise.size * 9, cruise.forward);
    void c.flyTo(new Vector3(), this.overview, 1400, new Vector3(0.15, -0.5, -1)).then(() => {
      if (!this.busy) this.setSpeedFromSlider();
    });
  }

  // --- space battles ---------------------------------------------------------------------------------

  readonly battle: BattleView;
  onNoise: ((what: Noise, loud: number, side: number) => void) | null = null;
  /** You are flying something, so the view isn't moved by the controls. */
  private get flying(): boolean {
    return this.cruise.on || this.battle.on || this.ship.on;
  }

  // --- your own ship, from the ground to space and down again ------------------------------------------

  readonly ship: StarFlight;
  private worlds_: World[] = [];
  /** every satellite, as a dot where it is now */
  private swarm: SatelliteLayer | null = null;
  private satellites: Satellites | null = null;
  /** the Earth stands turned by this much against how it really stands now, so that the place you left is still below you */
  private readonly earthLean = new Quaternion();
  private readonly earthQ = new Quaternion();
  private spaceReady: Promise<void> | null = null;
  /** the ground that is being made for the place you fly down to */
  private down: { key: string; spot: Vector3; surface: SurfaceView | null; /** try again then */ failed: number } | null = null;

  /** What is needed in space, made ready while you are still in the air. */
  private readySpace(): Promise<void> {
    return (this.spaceReady ??= (async () => {
      const s = this.slots[this.selected];
      if (s?.obj instanceof PlanetObject) s.obj.refine();
      await this.warm(this.ship.ready());
      await drawAhead(this.host.renderer, this.ship.ready(), this.camera);
      if (s?.moons.length) await this.nearMoons.show(s.p.name, s.moons, this.lightCol, (n) => this.loadMaps(n), (o) => this.warm(o));
      for (const q of this.slots) if (q.p.small?.craft?.invented && q.obj instanceof CraftObject) q.obj.fit(400, () => mirrorSpace(this.host.renderer, () => this.host.skyFrom(this.site)), (o) => this.warm(o)); // the Death Star is close from the start
      if (this.model?.solar) void this.fillSky(); // the satellites may come later: nobody waits for them
      await this.warm(this.scene);
      await drawAhead(this.host.renderer, this.scene, this.camera, () => this.mode === 'surface');
    })().catch((err) => console.error('space is not ready', err)));
  }

  /** The real satellites round the Earth. */
  private async fillSky(): Promise<void> {
    const { root } = this;
    try {
      const data = (this.satellites ??= await loadSatellites());
      if (this.root !== root) return;
      this.ship.satellites = data;
      if (this.swarm) return;
      this.swarm = new SatelliteLayer(data, this.host.renderer.getPixelRatio());
      this.swarm.quiet = true;
      this.swarm.group.visible = false;
      root.add(this.swarm.group);
    } catch (err) {
      console.error('satellites did not load', err);
    }
  }

  /** The ship has left the air. */
  private skyward(): void {
    if (this.busy || this.queued || this.mode !== 'surface') return;
    if (!this.spaceAsked) {
      const at = (this.spaceAsked = performance.now());
      // the ship waits at the edge of the air for that, but not for long
      void Promise.race([this.readySpace(), sleep(2500)]).then(() => {
        if (this.spaceAsked === at) this.spaceOpen = true;
      });
    }
    const s = this.slots[this.selected];
    if (this.spaceOpen && s) this.flare(this.airOf(this.selectedMoon || s.obj, s), this.surface.daylight, () => this.mode === 'surface' && this.surface.flying, () => this.rise());
  }
  private spaceOpen = false;
  private spaceAsked = 0;
  private lookUp = 0;

  private readonly flash: Flash;
  /** A flash in the colour of this air; the views change when it is brightest. `still`: is the change wanted then? */
  private flare(color: readonly number[], day: number, still: () => boolean, change: () => void): void {
    if (this.flash.on) return;
    const lit = 0.3 + 0.7 * day; // no glare at night
    void this.flash.rise(color.map((v) => v * lit)).then(() => {
      if (!still() || this.busy) this.flash.fall(300);
      else this.queued = () => {
        try {
          change();
        } finally {
          this.flash.fall();
        }
      };
    });
  }
  /** The colour of the flash, 0..1 as on screen. */
  private airOf(what: string | { look?: unknown }, s: PlanetSlot): number[] {
    const obj = typeof what === 'string' ? this.nearMoons.all.find((m) => m.name === what)?.obj : s.obj;
    const mix = (c: readonly number[], white: number): number[] => c.map((v) => v + (1 - v) * white);
    if (!(obj instanceof PlanetObject)) return [0.74, 0.74, 0.76];
    if (obj.look.atmStrength > 0.05) return mix(obj.look.atmosphere, 0.42);
    const t = obj.tint;
    const top = Math.max(t.x, t.y, t.z, 0.01);
    return mix([t.x / top, t.y / top, t.z / top], 0.3).map((v) => v * 0.8);
  }

  /** the place on each world that you flew away from */
  private readonly left = new Map<string, { at: Geo; name: string }>();
  /** That place as it stands now: the way to it from the middle of its world. */
  private leftAt(key: string): { out: Vector3; name: string } | null {
    const l = this.left.get(key);
    const me = l && this.targets.find((t) => `${t.slot}/${t.moon}` === key);
    return me ? { out: outOf(l.at.lat, l.at.lon, me.obj.body.getWorldQuaternion(new Quaternion())), name: l.name } : null;
  }

  /** From the air into space, still flying: the globe lies below where the ground was. */
  private rise(): void {
    const s = this.slots[this.selected];
    const out = this.surface.outbound;
    const c = this.controls;
    if (!s || !out || !c || this.mode !== 'surface') return;
    const moon = this.selectedMoon;
    this.fade.hold(() => this.draw(0));
    this.voyage.stop();
    // the ground you leave stays ready, in case you turn round
    const land = this.surface;
    land.rest();
    if (this.otherLand) this.otherLand.close();
    this.surface = this.otherLand ?? new SurfaceView(this.host.renderer, this.host.canvas, () => this.back());
    this.otherLand = land;
    this.pass(land, this.surface); // or nothing would take you up again the next time
    this.planetView.close();
    this.systemSaved = null;
    this.next = null;
    this.setMode('system');
    this.freeCamera(c);
    // the globe stands so that the place you left is right below you, in the same light
    if (!moon && out.at) {
      if (s.p.name === 'Earth') {
        this.earthLean.identity();
        this.earthNow(s);
        this.earthLean.copy(standing(out.up, out.north, out.at.lat, out.at.lon).multiply(s.obj.body.getWorldQuaternion(new Quaternion()).invert()));
      } else if (s.obj instanceof PlanetObject) s.obj.spin = turnFor(s.obj.group.quaternion, out.up, out.at.lon);
    } else this.earthLean.identity();
    const o = s.moons.find((m) => m.moon.name === moon);
    const lay = moon && out.at ? standing(out.up, out.north, out.at.lat, out.at.lon).invert() : null; // from the ground you leave to its globe
    this.stationSpot = s.p.name === 'Earth' && !moon ? land.stationSpot?.clone() ?? null : this.stationSpot;
    if (lay && o) {
      // a moon keeps its face to its planet, so it goes to where on its path the sun stands over you as it did
      const noon = out.toStar.clone().applyQuaternion(lay);
      this.moonTo(s, moon, Math.atan2(-noon.z, noon.x));
    }
    this.placePlanets(0);
    this.survey();
    const key = `${this.slots.indexOf(s)}/${moon}`;
    const w = this.worlds_.find((q) => q.key === key);
    const me = lay && this.targets.find((t) => `${t.slot}/${t.moon}` === key);
    if (me) {
      me.obj.group.updateMatrixWorld(true);
      const now = me.obj.body.getWorldQuaternion(new Quaternion()).multiply(lay);
      for (const v of [out.up, out.way, out.top]) v.applyQuaternion(now);
    }
    const [at, size] = w ? [w.at, w.size] : [s.obj.group.position, s.size];
    this.ship.low = out.high;
    this.ship.start(at.clone().addScaledVector(out.up, size * (1 + out.high)), facing(out.way, out.top), out.go, out.rolled, out.speed * size);
    this.ship.home = key;
    if (w) this.down = { key: w.key, spot: out.up.clone(), surface: land, failed: 0 };
    const star = this.slots.find((q) => q.p.small?.craft?.invented);
    if (star && this.stationSpot) {
      this.placePlanets(0);
      // it shows the side that it showed down there
      const back = this.ship.pos.clone().sub(star.obj.group.position).normalize();
      const right = out.up.clone().cross(back).normalize();
      this.stationTurn.setFromRotationMatrix(new Matrix4().makeBasis(right, back.clone().cross(right), back));
    }
    this.ship.take(out.keys);
    this.shift.w = 0;
    this.draw(0);
    this.fade.release(1, 500);
  }

  /** The controls let go of the camera: something is being flown. */
  private freeCamera(c: Controls): void {
    c.cancelFlight();
    c.enabled = false;
    this.letGo();
    this.select(-1);
    this.waiting = false;
    this.speed = 0;
    if (this.model?.solar) void this.fillSky();
  }

  /** Take your ship out into space, beside the planet you are looking at. */
  async flyShip(): Promise<void> {
    if (this.busy || this.flying || !this.slots.length) return;
    const mine = this.slots[this.selected];
    const moon = this.selectedMoon;
    if (this.mode === 'planet') await this.leavePlanet();
    if (this.mode !== 'system' || !this.controls || this.busy) return;
    const big = this.slots.filter((s) => !s.p.small);
    const s = (mine && !mine.p.small ? mine : null) ?? big.find((q) => q.p.name === 'Earth') ?? big[0];
    if (!s) return;
    this.busy = true;
    try {
      await this.host.skyReady(this.site);
      await this.warm(this.ship.ready());
    } finally {
      this.busy = false;
    }
    if (!this.controls || this.mode !== 'system') return;
    this.fade.hold(() => this.draw(0));
    this.freeCamera(this.controls);
    this.earthLean.identity();
    if (s.obj instanceof PlanetObject) s.obj.refine();
    const at = s.obj.group.position;
    const away = at.clone().normalize();
    // over the day side, looking along the curve of the world
    const up = away.clone().negate().applyAxisAngle(new Vector3(0, 1, 0), -0.75).setY(0.3).normalize();
    const way = new Vector3(0, 1, 0).cross(up).normalize().addScaledVector(up, -0.2).normalize();
    this.survey();
    this.ship.home = `${this.slots.indexOf(s)}/`;
    const from = s === mine ? this.worlds_.find((w) => w.key === `${this.slots.indexOf(s)}/${moon}`) : undefined;
    const back = from && this.turnToLight(s, from);
    if (from && back) {
      // over the place where you were before, which lies ahead of you
      this.ship.home = from.key;
      const side = new Vector3(0, 1, 0).cross(back).normalize();
      const over = back.clone().applyAxisAngle(side, 0.4);
      const here = from.at.clone().addScaledVector(over, from.size * 1.6);
      this.ship.start(here, facing(from.at.clone().addScaledVector(back, from.size).sub(here).normalize(), over), 0.35);
    } else this.ship.start(at.clone().addScaledVector(up, s.size * (isBarred(s.p) ? 2.6 : 1.35)), facing(way, up), 0.35);
    this.shift.w = 0;
    this.draw(0);
    this.fade.release(1, 900);
  }

  /** The way to the place on this world that you left, with the globe turned so that it is day there; null when there is none. */
  private turnToLight(s: PlanetSlot, w: World): Vector3 | null {
    if (s.p.name === 'Earth') this.earthNow(s);
    const moon = w.key.split('/')[1];
    const clock = this.clocks.get(w.key);
    if (clock !== undefined) {
      // the time of day goes on from the ground
      this.setClock(s, moon, clock);
      this.placePlanets(0);
      this.survey();
      return this.leftAt(w.key)?.out ?? null;
    }
    const out = this.leftAt(w.key)?.out;
    if (!out) return null;
    const sun = w.at.clone().negate().normalize();
    if (out.dot(sun) > 0.25) return out;
    if (w.kind === 'moon' || !(s.obj instanceof PlanetObject)) return null;
    const pole = new Vector3(0, 1, 0).applyQuaternion(s.obj.body.getWorldQuaternion(new Quaternion()));
    const flat = (v: Vector3): Vector3 => v.clone().addScaledVector(pole, -v.dot(pole));
    const [a, b] = [flat(out), flat(sun)];
    const by = Math.atan2(a.clone().cross(b).dot(pole), a.dot(b)) - 0.6;
    if (s.p.name === 'Earth') {
      this.earthLean.setFromAxisAngle(pole, by);
      this.earthNow(s);
    } else s.obj.spin += by;
    return out.applyAxisAngle(pole, by);
  }

  private endShip(): void {
    const { ship, controls: c } = this;
    if (!ship.on) return;
    const from = ship.pos.clone();
    const way = ship.forward;
    const size = ship.near ? ship.near.size : 0.1;
    ship.stop();
    this.dropGround();
    if (this.swarm) this.swarm.group.visible = false;
    if (!c) return;
    c.enabled = true;
    const far = size * Math.max(0.4, Math.min(4, ship.gap));
    c.setView(from.clone().addScaledVector(way, far), far, way);
    void c.flyTo(new Vector3(), this.overview, 1400, new Vector3(0.15, -0.5, -1)).then(() => {
      if (!this.busy) this.setSpeedFromSlider();
    });
  }

  /** The Earth as it stands at this moment, with the Sun where the system has it. */
  private earthNow(s: PlanetSlot): void {
    const ms = Date.now();
    sunFrame(s.obj.group.position.clone().negate(), new Vector3(...sunAt(ms)), this.earthQ);
    this.earthQ.premultiply(this.earthLean);
    (s.obj as PlanetObject).hold(this.earthQ, earthTurn(ms));
    s.obj.body.rotation.y = earthTurn(ms);
  }

  /** All that a ship can run into or go down to. */
  private survey(): void {
    this.look();
    const solar = this.model?.solar;
    this.worlds_ = this.targets.filter((t) => !this.cruise.smash.gone(t.name)).map((t): World => {
      const s = this.slots[t.slot];
      const moon = t.moon ? MOONS.find((m) => m.name === t.moon) : undefined;
      return {
        key: `${t.slot}/${t.moon}`, kind: t.moon ? 'moon' : s.p.small ? 'small' : 'planet', name: t.name, at: t.obj.group.position, size: t.size,
        km: moon?.radiusKm ?? (s.p.small ? smallKm(s.p.small) : 6371 * drawSizeE(s.p)),
        barred: isBarred(s.p), solid: canLand(s.p, moon, solar ? s.p.name : undefined), tint: t.obj instanceof PlanetObject ? t.obj.tint : GREY, air: t.obj instanceof PlanetObject && t.obj.look.atmStrength > 0.05,
      };
    });
  }

  private shipOn(dt: number): void {
    const { ship } = this;
    const home = this.model?.solar ? this.slots.findIndex((s) => s.p.name === 'Earth') : -1;
    const e = this.slots[home];
    this.survey();
    let sky: Sky | null = null;
    if (e) {
      this.earthNow(e);
      const earth = this.worlds_.find((w) => w.key === `${home}/`);
      if (earth) sky = { q: this.earthQ, ms: Date.now(), earth };
      const { swarm } = this;
      if (swarm) {
        const { group } = swarm;
        group.visible = !!earth && ship.seesSatellites && ship.pos.distanceTo(earth.at) < earth.size * 9;
        group.position.copy(e.obj.group.position);
        group.scale.setScalar(e.size);
        group.quaternion.copy(this.earthQ);
        if (group.visible) swarm.update(Date.now(), this.tmp.copy(e.obj.group.position).negate().normalize().applyQuaternion(this.earthQ.clone().invert()));
      }
    }
    ship.move(dt, this.camera, this.starR, this.host.share(), sky);
    const { near } = ship;
    if (near && ship.gap < 5) {
      const t = this.targets.find((q) => `${q.slot}/${q.moon}` === near.key);
      if (t?.obj instanceof PlanetObject) t.obj.refine();
      const s = this.slots[Number(near.key.split('/')[0])];
      if (s.moons.length) void this.nearMoons.show(s.p.name, s.moons, this.lightCol, (n) => this.loadMaps(n), (o) => this.warm(o));
    }
    // --- the ground of the world you are flying to, made long before you get there ---
    const aim = ship.aim();
    ship.landReady = false;
    if (!aim || this.busy || this.queued) return;
    const [i, moon] = [Number(aim.world.key.split('/')[0]), aim.world.key.split('/')[1]];
    const s = this.slots[i];
    ship.low = brimOf(this.model?.solar || s.p.small ? moon || s.p.name : null, aim.world.km);
    void this.prepareBody(i, moon);
    if (!this.next?.ready) return;
    const d = this.down;
    const round = !!this.worldOf(s, moon);
    const mine = d?.key === aim.world.key;
    // a little off is no matter: what is ready moves along below you
    const fits = mine && d.spot.distanceTo(aim.spot) < (round ? 0.25 : 0.5);
    if (d?.failed && performance.now() > d.failed) this.down = null;
    else if (!this.digging && (!mine || (!fits && aim.gap > 0.25))) void this.dig(aim.world.key, s, moon, aim.spot);
    const land = mine ? d.surface : null;
    if (!land) return;
    if (near !== aim.world || aim.gap > 1) {
      ship.landReady = true;
      return;
    }
    ship.landReady = land.below(round ? this.geoBelow(s, moon, ship.pos.clone().sub(near.at).normalize()) : null, ship.low);
    if (!ship.landReady && !this.digging) this.down = null;
    // the flash takes a moment to come up, and the ship goes on meanwhile
    const sink = (-ship.speed * ship.forward.dot(ship.pos.clone().sub(near.at).normalize())) / near.size;
    if (ship.landReady && sink > 0 && aim.gap - sink * 0.19 <= ship.low) this.flare(this.airOf(moon || s.obj, s), ship.daylight, () => ship.on && this.down?.surface === land && ship.landReady, () => this.goDown(land, i, moon));
  }

  /** The place on the globe of a world that lies in this direction from its middle. */
  private geoBelow(s: PlanetSlot, moon: string, out: Vector3): Geo | null {
    const me = this.targets.find((t) => this.slots[t.slot] === s && t.moon === moon);
    if (!me) return null;
    const v = out.applyQuaternion(me.obj.body.getWorldQuaternion(new Quaternion()).invert());
    return { lat: (Math.asin(Math.max(-1, Math.min(1, v.y))) * 180) / Math.PI, lon: (Math.atan2(-v.z, v.x) * 180) / Math.PI };
  }

  private digging = false;
  /** Make the ground at a place ready, while you are still on your way to it. `spot`: from the middle of the world. */
  private async dig(key: string, s: PlanetSlot, moon: string, spot: Vector3): Promise<void> {
    const d: NonNullable<typeof this.down> = { key, spot: spot.clone(), surface: null, failed: 0 };
    this.down = d;
    this.digging = true;
    try {
      const here = this.around(s, moon);
      if (!here || !this.model) return;
      const up = spot.clone();
      const toStar = s.obj.group.position.clone().negate().normalize();
      const v = spot.clone().transformDirection(here.body.matrixWorld.clone().invert());
      const at: Geo = { lat: Math.max(-88, Math.min(88, (Math.asin(v.y) * 180) / Math.PI)), lon: (Math.atan2(-v.z, v.x) * 180) / Math.PI };
      // the finer heights come in on the way down
      const found = await this.ground(s, moon, here, up, toStar, { from: this.worldOf(s, moon) ? at : undefined, byShip: true, wait: 0 });
      if (this.down !== d || !this.ship.on) return;
      this.host.loadSky(this.site);
      await this.host.skyReady(this.site);
      const next = (this.otherLand ??= new SurfaceView(this.host.renderer, this.host.canvas, () => this.back()));
      const { p } = s;
      const au = p.small ? Math.hypot(...smallBodyAt(p.small, this.simDays)) : p.orbitKnown ? p.drawA : null;
      next.open({ model: this.model, planet: p, moon: MOONS.find((m) => m.name === moon), toStar, up, light: this.lightCol, body: here.body, ...found, au, stars: this.host.skyFrom(this.site), guide: this.host.guide(this.site), byShip: true, enter: { way: this.ship.forward, go: 0.55 } });
      await next.compile();
      await next.warm();
      if (this.down === d) d.surface = next;
    } catch (err) {
      console.error('could not get the ground ready', err);
      d.failed = performance.now() + 4000;
    } finally {
      this.digging = false;
      if (this.down !== d && !this.down?.surface && this.mode === 'system') this.otherLand?.close();
    }
  }
  private dropGround(): void {
    if (!this.down) return;
    if (!this.digging) this.otherLand?.close();
    this.down = null;
  }

  /** A world as it hangs in the system now, and what stands round it, measured in its radii. */
  private around(s: PlanetSlot, moon: string): NonNullable<PlanetView['visited']> | null {
    const me = this.targets.find((t) => this.slots[t.slot] === s && t.moon === moon);
    if (!me) return null;
    const body = new Group();
    me.obj.body.updateWorldMatrix(true, false);
    me.obj.body.getWorldQuaternion(body.quaternion);
    body.updateMatrixWorld();
    const at = me.obj.group.position;
    const seen = (t: Target): { name: string; at: Vector3; size: number } => ({ name: t.moon, at: t.obj.group.position.clone().sub(at).divideScalar(me.size), size: t.size / me.size });
    const family = this.targets.filter((t) => t !== me && t.slot === me.slot).map(seen);
    const others = this.slots.filter((q) => q !== s && !q.p.small && !this.cruise.smash.gone(q.p.name)).map((q) => ({ p: q.p, at: q.obj.group.position.clone().sub(at).divideScalar(me.size), size: q.size / me.size, toStar: q.obj.group.position.clone().negate() }));
    return { body, spots: family, others };
  }

  /** What hangs round this world now, as its ground has to show it: seen from its middle, in its radii. `turn`: from the directions out here to those of the ground. */
  /** Where a planet or one of its moons is in the system. */
  private placeOf(s: PlanetSlot, moon: string): Vector3 {
    const o = moon && s.moons.find((m) => m.moon.name === moon);
    if (!o) return s.obj.group.position.clone();
    const a = o.phase - this.time * o.rate;
    return new Vector3(Math.cos(a) * o.orbit, 0, Math.sin(a) * o.orbit).applyQuaternion(s.p.name === 'Earth' ? MOON_PLANE : s.obj.group.quaternion).multiplyScalar(s.size).add(s.obj.group.position);
  }
  private hung(s: PlanetSlot, moon: string, turn = new Quaternion()): Hung {
    const all = new Map<string, { at: Vector3; size: number; toStar?: Vector3 }>();
    const earth = s.p.name === 'Earth';
    const plane = earth ? MOON_PLANE : s.obj.group.quaternion;
    const at = s.obj.group.position;
    const spots = s.moons.map((o) => {
      const a = o.phase - this.time * o.rate;
      return { o, at: new Vector3(Math.cos(a) * o.orbit, 0, Math.sin(a) * o.orbit).applyQuaternion(plane).multiplyScalar(s.size).add(at) };
    });
    const me = spots.find((q) => q.o.moon.name === moon);
    const [mid, size] = me ? [me.at, me.o.size * s.size] : [at, s.size];
    const put = (name: string, p: Vector3, big: number, far = false): void => void all.set(name, { at: p.clone().sub(mid).divideScalar(size).applyQuaternion(turn), size: big / size, toStar: far ? p.clone().negate().normalize().applyQuaternion(turn) : undefined });
    for (const q of spots) if (q !== me) put(q.o.moon.name === 'Moon' ? 'the Moon' : q.o.moon.name, q.at, q.o.size * s.size);
    if (me) put(s.p.name, at, s.size);
    for (const q of this.slots) if (q !== s && !q.p.small && !this.cruise.smash.gone(q.p.name)) put(q.p.name, q.obj.group.position, q.size, true);
    return all;
  }
  /** From the directions of the system to those of the ground of a globe, by the two things that both of them have: its pole and its sun. */
  private groundTurn(s: PlanetSlot, moon: string, body: Landing['body'], toStar: Vector3): Quaternion {
    const frame = (pole: Vector3, sun: Vector3): Quaternion => {
      const side = pole.clone().cross(sun).normalize();
      return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(side, pole, side.clone().cross(pole)));
    };
    const north = new Vector3(0, 1, 0);
    const pole = north.clone().applyQuaternion(moon ? (s.p.name === 'Earth' ? MOON_PLANE : s.obj.group.quaternion) : s.obj.body.getWorldQuaternion(new Quaternion()));
    return frame(north.applyQuaternion(body.getWorldQuaternion(new Quaternion())), toStar).multiply(frame(pole, this.placeOf(s, moon).negate()).invert());
  }

  /** the meridian that the sun stands over on each world, as you left it (rad, east): one time of day for the ground and for space */
  private readonly clocks = new Map<string, number>();
  /** Move a moon along its path to where the sun stands over this meridian (rad). It sees the sun a little to the side of where its planet does,
   *  so this comes closer with each step. */
  private moonTo(s: PlanetSlot, moon: string, lon: number): void {
    const o = s.moons.find((m) => m.moon.name === moon)!;
    const flat = (s.p.name === 'Earth' ? MOON_PLANE : s.obj.group.quaternion).clone().invert();
    const star = s.obj.group.position.clone().negate();
    for (let i = 0; i < 5; i++) {
      o.phase = moonAt(star.applyQuaternion(flat), lon) + this.time * o.rate;
      star.copy(this.placeOf(s, moon)).negate();
    }
  }

  /** Turn a world so that the sun stands over this meridian. */
  private setClock(s: PlanetSlot, moon: string, lon: number): void {
    if (s.moons.some((m) => m.moon.name === moon)) return this.moonTo(s, moon, lon);
    const star = s.obj.group.position.clone().negate();
    if (!(s.obj instanceof PlanetObject)) return;
    const now = this.geoBelow(s, '', star.clone().normalize());
    if (!now) return;
    const by = (now.lon * Math.PI) / 180 - lon;
    if (s.p.name === 'Earth') {
      this.earthLean.premultiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0).applyQuaternion(s.obj.body.getWorldQuaternion(new Quaternion())), by));
      this.earthNow(s);
    } else s.obj.spin += by;
  }
  /** where the Death Star hangs while you fly (radii, in the directions of the Earth's globe), and how it is turned */
  private stationSpot: Vector3 | null = null;
  private readonly stationTurn = new Quaternion();

  /** From space into the air, still flying. */
  private goDown(next: SurfaceView, i: number, moon: string): void {
    const c = this.controls;
    const s = this.slots[i];
    const { ship } = this;
    if (!c || !s || !ship.on || !next.landed) return;
    this.fade.hold(() => this.draw(0));
    const { holding, forward, rolled, tilt } = ship;
    const speed = (ship.speed / ship.near!.size) * ship.near!.km * 1000;
    const from = ship.pos.clone();
    const at = ship.near!.at.clone();
    const seen = this.around(s, moon);
    const star = this.slots.find((q) => q.p.small?.craft?.invented);
    const spot = seen && star && s.p.name === 'Earth' && !moon ? star.obj.group.position.clone().sub(at).divideScalar(s.size).applyQuaternion(seen.body.quaternion.clone().invert()) : null;
    if (seen) next.face(seen.body.quaternion, this.placeOf(s, moon).negate().normalize(), from.clone().sub(at).normalize(), this.hung(s, moon), spot);
    ship.stop();
    if (this.swarm) this.swarm.group.visible = false;
    this.down = null;
    // the planet's own page waits behind the scenes, for "Back to space"
    [this.planetView, this.spare] = [this.spare, this.planetView];
    this.next = null;
    this.systemSaved = { focus: new Vector3(), distance: this.overview, yaw: c.yaw, pitch: 0.42 };
    c.floor = 0;
    c.setView(new Vector3(), this.planetView.viewDistance, at.sub(from).normalize());
    this.lag.set(0, 0, 0);
    if (!moon) this.planetView.matchTurn((s.obj as PlanetObject).spin ?? 0);
    this.select(i, moon);
    this.told(i);
    this.pass(this.surface, next);
    this.otherLand = this.surface;
    this.surface = next;
    next.arrive(forward, speed, rolled, holding, tilt);
    this.spaceReady = null;
    this.spaceOpen = false;
    this.spaceAsked = 0;
    this.setMode('surface');
    next.start();
    this.draw(0);
    this.fade.release(1, 500);
  }

  /** A fight beside the planet you are looking at, or the finest one there is. */
  async startBattle(): Promise<void> {
    if (this.busy || this.flying || !this.slots.length) return;
    this.busy = true;
    try {
      await this.compile(this.battle.ready());
    } finally {
      this.busy = false;
    }
    const mine = this.slots[this.selected];
    this.foughtAt = this.mode === 'planet' && mine ? this.selectedMoon || mine.p.name : '';
    if (this.mode === 'planet') await this.leavePlanet();
    if (this.mode !== 'system' || !this.controls || this.busy) return;
    const big = this.slots.filter((s) => !s.p.small && !this.cruise.smash.gone(s.p.name));
    const s = (mine && big.includes(mine) ? mine : null) ?? big.find((q) => q.p.name === 'Earth') ?? big[Math.floor(big.length / 2)];
    if (!s) return;
    const c = this.controls;
    c.cancelFlight();
    c.enabled = false;
    this.letGo();
    this.select(-1);
    this.speed = 0;
    if (s.obj instanceof PlanetObject) s.obj.refine();
    const globe = s.obj.group.position.clone();
    const away = globe.clone().normalize();
    const up = new Vector3(0, 1, 0);
    // the sun shines over your shoulder, and on the side of the planet that you see
    const at = globe.clone().addScaledVector(away.negate().applyAxisAngle(up, -0.35).setY(0.3).normalize(), s.size * 1.95);
    // you look past the planet, so that it fills one side of the sky
    const way = globe.clone().sub(at).normalize().applyAxisAngle(up, -Math.min(0.86, 0.52 + 0.43 * Math.atan(Math.tan((LENS_FOV * Math.PI) / 360) * this.camera.aspect))).setY(-0.02).normalize();
    const look = new Quaternion().setFromRotationMatrix(new Matrix4().lookAt(new Vector3(), way, up));
    const light = new Vector3(this.lightCol.r, this.lightCol.g, this.lightCol.b);
    const tint = s.obj instanceof PlanetObject ? s.obj.tint : new Vector3(0.3, 0.3, 0.3);
    this.fade.hold(() => this.draw(0));
    this.battle.start({ at, look, globe, size: s.size, sun: at.clone().negate().normalize(), light, glow: light.clone().multiply(tint), metre: 0.001 * KM });
    this.near = s.size;
    this.shift.w = 0; // no sidebar any more: to the middle at once
    this.draw(0);
    this.fade.release();
  }
  /** size of the planet you fight beside */
  private near = 1;

  /** the planet or moon whose page the fight was started from: you come back to it */
  private foughtAt = '';
  private endBattle(): void {
    const { controls: c } = this;
    if (!this.battle.on) return;
    const from = this.camera.position.clone();
    const way = new Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    this.battle.stop();
    if (!c) return;
    c.enabled = true;
    c.setView(from.clone().addScaledVector(way, this.near * 3), this.near * 3, way);
    void c.flyTo(new Vector3(), this.overview, 1400, new Vector3(0.15, -0.5, -1)).then(() => {
      if (this.busy) return;
      this.setSpeedFromSlider();
      if (this.foughtAt && this.mode === 'system' && !this.flying) void this.goToBody(this.foughtAt);
    });
  }

  /** What there is to fly to and to shoot at now. */
  private look(): void {
    this.targets = [];
    this.slots.forEach((s, slot) => {
      if (s.p.small?.craft) return;
      this.targets.push({ name: s.p.name, slot, moon: '', obj: s.obj, size: s.size });
      if (this.nearMoons.planet !== s.p.name) return;
      for (const m of this.nearMoons.all) this.targets.push({ name: m.name === 'Moon' ? 'The Moon' : m.name, slot, moon: m.name, obj: m.obj, size: m.size });
    });
  }

  private cruiseOn(dt: number): void {
    const { cruise } = this;
    this.look();
    const into = cruise.move(dt, this.camera, this.starR, this.host.share());
    this.station!.setLight(cruise.pos.clone().negate(), this.lightCol);
    this.station!.fit(400, () => {}, (o) => this.warm(o));
    const next = cruise.ahead();
    if (next?.obj instanceof PlanetObject) next.obj.refine();
    if (this.busy) return;
    const s = next && this.slots[next.slot];
    const solid = (t: Target): boolean => canLand(this.slots[t.slot].p, t.moon ? MOONS.find((m) => m.name === t.moon) : undefined, this.model?.solar ? this.slots[t.slot].p.name : undefined);
    if (s && solid(next)) void this.prepareBody(next.slot, next.moon);
    if (!into) {
      this.touched = '';
      return;
    }
    if (isBarred(this.slots[into.slot].p)) {
      cruise.shove(into.obj.group.position, into.size * 9);
      this.onAway?.(GO_AWAY);
      return;
    }
    if (!solid(into)) {
      if (this.touched !== into.name) this.onHint?.(`${into.name} is made of gas, so there is no ground to go down to. You can still blow it up.`);
      this.touched = into.name;
      return;
    }
    if (this.next?.key === `${into.slot}/${into.moon}` && this.next.ready) this.queued = () => this.dive(into);
  }
  private touched = '';

  /** From the Death Star into a planet or moon: the view goes on closer, and you come out over the ground in your ship. */
  private dive(t: Target): void {
    const c = this.controls;
    const s = this.slots[t.slot];
    if (!c || !this.cruise.on) return;
    const from = this.camera.position.clone();
    const at = t.obj.group.position.clone();
    this.back_.copy(this.cruise.pos).sub(at);
    this.fade.hold(() => this.draw(0), 1.3);
    this.cruise.stop();
    [this.planetView, this.spare] = [this.spare, this.planetView];
    this.next = null;
    this.systemSaved = { focus: new Vector3(), distance: this.overview, yaw: c.yaw, pitch: 0.42 };
    c.floor = 0;
    c.enabled = true;
    c.setView(new Vector3(), from.distanceTo(at) / t.size, at.clone().sub(from).normalize());
    this.lag.set(0, 0, 0);
    if (!t.moon) this.planetView.matchTurn((s.obj as PlanetObject).spin ?? 0);
    this.select(t.slot, t.moon);
    this.told(t.slot);
    this.setMode('planet');
    this.waiting = true;
    this.fade.release(1.15, 300);
    void this.land(true).then(() => {
      if (this.mode === 'surface') this.onHint?.(`You fly on in your own ship. “Back to space” takes you back to the Death Star.`);
    });
  }
  /** where the Death Star waits, seen from the planet */
  private readonly back_ = new Vector3();

  /** the system that is built */
  private built = '';
  /** the one you are on the way to; nothing else may be built in its place */
  private opening = '';
  private making: { key: string; done: Promise<void> } | null = null;

  /** Build a system ahead of time, while the galaxy is still on screen. */
  prepare(key: string, model: () => SystemModel): Promise<void> {
    if (this.isOpen || this.built === key || (this.opening && this.opening !== key)) return Promise.resolve();
    if (this.making?.key === key) return this.making.done;
    const before = this.making?.done.catch(() => {}) ?? Promise.resolve();
    const job = { key, done: before.then(async () => {
      if (this.making !== job || this.isOpen) return;
      this.clear();
      const m = model();
      // real maps for our own planets; if they are slow, small ones are shown until they are here
      if (m.solar) await this.loadMaps(['Earth', ...m.planets.map((p) => p.name), ...LITTLE_ONES.map((b) => b.name)]);
      if (this.making !== job || this.isOpen) return;
      this.build(m);
      this.built = key;
      await this.warm(this.scene);
    }) };
    const over = (): void => {
      if (this.making === job) this.making = null;
    };
    job.done.then(over, over);
    this.making = job;
    return job.done;
  }

  /** Before you start: everything a first flight shows is built and drawn once, out of sight, so that nothing has to stop for it later.
   *  `tell`: how far it is (0..1) and what is being made; `go`: false to stop. */
  async rehearse(key: string, model: () => SystemModel, tell: (share: number, what: string) => void, go: () => boolean): Promise<void> {
    const r = this.host.renderer;
    const step = (from: number, to: number, what: string) => (share = 0): void => tell(from + (to - from) * share, what);
    const still = (): boolean => go() && !this.isOpen && !this.busy && this.built === key;
    let told = step(0, 0.16, 'Planets and moons');
    told();
    const maps = loadFineMaps('Earth').then(() => loadFineMaps('Moon'));
    await this.prepare(key, model);
    if (!still()) return;
    this.placePlanets(0);
    await drawAhead(r, this.scene, this.camera, still, told);
    told = step(0.16, 0.3, 'Your ship');
    told();
    await this.warm(this.ship.ready());
    await drawAhead(r, this.ship.ready(), this.camera, still, told);
    await this.fillSky();
    await this.ship.readyModels();
    if (!still()) return;
    const i = this.slots.findIndex((s) => s.p.name === 'Earth');
    const s = this.slots[i];
    if (!s) return;
    if (s.obj instanceof PlanetObject) s.obj.refine();
    told = step(0.3, 0.4, 'The Earth from above');
    told();
    await this.spare.open(...this.planetArgs(i, '')) ;
    await this.warm(this.spare.scene);
    await drawAhead(r, this.spare.scene, this.camera, still, told);
    this.spare.close();
    await this.nearMoons.show(s.p.name, s.moons, this.lightCol, (n) => this.loadMaps(n), (o) => this.warm(o));
    this.placePlanets(0);
    this.survey();
    const lands: [string, string, Geo, number, number, string][] = [['', 'The ground, towns and clouds', { lat: 28.61, lon: 77.21 }, 0.4, 0.68, ''], ['', 'Famous places', { lat: 27.18, lon: 78.04 }, 0.68, 0.84, 'agra'], ['Moon', 'The Moon', { lat: 0.7, lon: 23.4 }, 0.84, 0.95, '']];
    await this.host.skyReady(this.site);
    for (const [moon, what, at, a, b, place] of lands) {
      if (!still()) return;
      told = step(a, b, what);
      told();
      const here = this.around(s, moon);
      if (!here || !this.model) continue;
      const toStar = s.obj.group.position.clone().negate().normalize();
      const up = siteAt(at).transformDirection(here.body.matrixWorld);
      const city = place ? await this.city(place, true) : undefined;
      const found = await this.ground(s, moon, here, up, toStar, { from: at, byShip: true, wait: 3500, city });
      if (!still()) return;
      told(0.25);
      const next = (this.otherLand ??= new SurfaceView(r, this.host.canvas, () => this.back()));
      try {
        next.open({ model: this.model, planet: s.p, moon: MOONS.find((m) => m.name === moon), toStar: up.clone(), up, light: this.lightCol, body: here.body, ...found, au: 1, stars: this.host.skyFrom(this.site), guide: this.host.guide(this.site), byShip: true, city });
        await next.compile();
        told(0.5);
        await next.warm((k) => told(0.5 + 0.3 * k));
        const tiny = likeScreen(64, 36);
        try {
          await next.rehearse(still, (dt, whole) => {
            if (whole) return this.host.post.view(next.onEarth ? 'earth' : 'ground', () => (next.frame(dt, this.time, 64, 36), next.finish(this.host.post)));
            r.setRenderTarget(tiny);
            next.frame(dt, this.time, 64, 36);
            r.setRenderTarget(null);
          });
        } finally {
          r.setRenderTarget(null);
          tiny.dispose();
        }
      } finally {
        if (!this.isOpen) next.close();
      }
    }
    told = step(0.95, 1, 'Sharp pictures of the Earth and the Moon');
    told();
    await Promise.race([maps, sleep(6000)]);
    for (const n of ['Earth', 'Moon']) for (const t of [solarMap(n)?.surface, solarMap(n)?.cloudsWater]) if (t) {
      r.initTexture(t);
      await nextFrame();
    }
    tell(1, '');
  }

  /** Show this system, or go straight to one of its planets or moons. */
  async open(key: string, model: () => SystemModel, opts: SystemOpts = {}): Promise<void> {
    if (this.busy || this.isOpen) return;
    this.busy = true;
    this.opening = key;
    try {
      // the galaxy stays on screen, and can be moved in, until everything is ready
      await this.prepare(key, model);
      if (this.isOpen || this.built !== key) return;
      if (opts.still) {
        if (opts.still()) this.slipIn();
        return;
      }
      this.leaveGalaxy();
      this.host.loadSky(this.site);
      const solar = this.model!.solar;
      const moon = solar ? MOONS.find((m) => m.name === opts.planet)?.name : undefined;
      const host = moon ? MOONS.find((m) => m.name === moon)!.planet : opts.planet;
      const pi = host ? this.slots.findIndex((s) => s.p.name === host) : -1;
      await this.swap(1.5, async () => {
        this.enter();
        this.frameSystem(opts.along);
        if (pi >= 0) await this.enterPlanet(pi, moon);
        else this.setMode('system');
      });
      this.moveIn();
    } catch (err) {
      await this.recover();
      throw err;
    } finally {
      this.opening = '';
      this.busy = false;
    }
  }

  /** From the galaxy into the system in one movement: the star is a point of light in the same place in both. */
  private slipIn(): void {
    const g = this.host.galaxyControls;
    this.leaveGalaxy();
    this.galaxySaved!.distance = Math.max(0.05, g.distance);
    this.enter();
    this.controls!.takeOver(g, ORIGIN, Math.min(FAR_OUT, toSystem(g.distance)));
    this.shift.w = -1; // starts in the middle, as out there
    this.setMode('system');
  }

  /** And out again the same way. */
  private slipOut(): void {
    const c = this.controls!;
    const { galaxyControls: g } = this.host;
    g.takeOver(c, this.site, toGalaxy(c.distance));
    this.shut();
  }
  /** the route of a spacecraft was asked for */
  onRoute: ((name: string) => void) | null = null;
  onTrouble: ((text: string) => void) | null = null;
  /** something was picked or gone to: the name of a spacecraft far from the Sun, or '' for anything else or nothing */
  onPick: ((craft: string) => void) | null = null;

  /** body that was picked to zoom in on, or -1; it stays so until it is reached or let go */
  private fixed = -1;

  /** Tell the galaxy view, which marks the far spacecraft too. */
  private told(i: number): void {
    this.fixed = -1;
    this.onPick?.(this.slots[i]?.p.small?.craft?.away ? this.slots[i].p.name : '');
  }

  /** Pick one of the small bodies, so that its path lights up. */
  mark(name: string): void {
    const i = this.slots.findIndex((s) => s.p.name === name);
    if (i < 0 || this.mode !== 'system') return;
    this.select(i);
    this.fixed = i;
  }

  /** The camera of the view that is open. */
  get camControls(): Controls | null {
    return this.controls;
  }

  /** Go to the planet in the middle of the picture. */
  pickMiddle(): void {
    const i = this.pickPlanet(innerWidth / 2, innerHeight / 2);
    if (i >= 0) void this.openPlanet(i);
  }

  /** The same for the planes. */
  async showPlanes(): Promise<void> {
    this.planetView.wantPlanes = true;
    if (this.mode === 'planet' && this.slots[this.selected]?.p.name === 'Earth' && !this.selectedMoon) await this.planetView.showPlanes();
  }

  /** The Earth will have its satellites when it is opened, or gets them now. */
  async showSatellites(): Promise<void> {
    this.planetView.wantSatellites = true;
    if (this.mode === 'planet' && this.slots[this.selected]?.p.name === 'Earth' && !this.selectedMoon) await this.planetView.showSatellites();
  }

  /** Resolves when nothing is being opened or closed. */
  async settled(): Promise<void> {
    while (this.busy) await sleep(60);
  }

  /** One of the planets of the system that is open, by name; '' for all of them. False when that isn't open. */
  async goToBody(name: string): Promise<boolean> {
    await this.settled();
    if (!this.model?.solar || (this.mode !== 'planet' && this.mode !== 'system')) return false;
    if (!name) {
      if (this.mode === 'planet') await this.leavePlanet();
      return true;
    }
    if (name === 'Moon') await this.openPlanet(this.slots.findIndex((s) => s.p.name === 'Earth'), name);
    else await this.openPlanet(this.slots.findIndex((s) => s.p.name === name));
    return true;
  }

  /** Show a black hole or neutron star up close. */
  async openObject(o: SkyObject): Promise<void> {
    if (this.busy || this.isOpen) return;
    this.busy = true;
    try {
      this.leaveGalaxy();
      this.galaxySaved!.distance = Math.max(0.05, this.galaxySaved!.distance); // zooming in to it opens this view
      this.site.set(...o.pos);
      await this.compile(this.objectView.open(o, await this.starsHere()));
      await this.swap(1.5, () => {
        this.enter();
        this.show(this.objectView, new Vector3(-0.2, o.type === 'blackhole' ? -0.16 : -0.1, -1));
      });
      this.moveIn();
    } catch (err) {
      await this.recover();
      throw err;
    } finally {
      this.busy = false;
    }
  }

  /** The sky around `site`. */
  private async starsHere(): Promise<CubeTexture> {
    this.host.loadSky(this.site);
    await sleep(350); // the stars near it
    this.host.loadSky(this.site);
    return this.host.skyFrom(this.site);
  }

  private show(view: CloseUp, from: Vector3): void {
    this.closeUp = view;
    this.controls!.circling = true;
    this.controls!.setView(new Vector3(), view.viewDistance, from);
    this.setMode('object');
    view.showPanel();
  }

  /** Watch how a star will end. Set `site` first. */
  async openDeath(s: DyingStar): Promise<void> {
    if (this.busy || this.isOpen) return;
    this.busy = true;
    try {
      this.leaveGalaxy();
      await this.compile(this.deathView.open(s, await this.starsHere()));
      await this.swap(1.5, () => {
        this.enter();
        this.show(this.deathView, DEATH_VIEW);
      });
    } catch (err) {
      await this.recover();
      throw err;
    } finally {
      this.busy = false;
    }
  }

  /** Play something, seen from around `site`. From another close-up it melts straight into it. */
  async openShow(make: MakeShow): Promise<void> {
    if (this.busy || (this.isOpen && this.mode !== 'object')) return;
    const inside = this.isOpen;
    this.busy = true;
    this.showView.held = true;
    try {
      if (!inside) this.leaveGalaxy();
      const sky = await this.starsHere();
      if (inside && this.closeUp === this.showView) {
        // the old one has to go first: both use the same panel
        await this.swap(1.3, async () => {
          const s = this.showView.open(make, sky);
          await this.compile(s.scene);
          this.show(this.showView, s.from);
        });
        return;
      }
      const s = this.showView.open(make, sky);
      await this.compile(s.scene);
      await this.swap(1.5, () => {
        if (inside) {
          this.objectView.close();
          this.deathView.close();
        } else this.enter();
        this.show(this.showView, s.from);
      });
    } catch (err) {
      await this.recover();
      throw err;
    } finally {
      this.showView.held = false;
      this.busy = false;
    }
  }

  /** From the wreck to the black hole or neutron star in it. */
  async toRemnant(o: SkyObject): Promise<void> {
    if (this.busy || this.mode !== 'object') return;
    this.busy = true;
    try {
      const sky = this.host.skyFrom(this.site);
      await this.compile(this.objectView.open(o, sky));
      await this.swap(2.2, () => {
        this.deathView.close();
        this.showView.close();
        this.show(this.objectView, new Vector3(-0.2, -0.16, -1));
      });
      this.moveIn();
    } catch (err) {
      await this.recover();
      throw err;
    } finally {
      this.busy = false;
    }
  }

  private lens = 1;
  /** Zoom for photos. */
  setLens(k: number): void {
    this.lens = k;
    this.surface.setLens(k);
  }

  /** The kind of place on screen. */
  get viewing(): LocalMode {
    return this.mode;
  }

  /** What is being looked at, for share links; null while on the way somewhere. */
  get visiting(): { body?: string; ground: boolean; place?: string } | null {
    if (this.busy || this.mode === 'galaxy') return null;
    if (this.mode === 'object' && this.closeUp === this.showView) return null; // not a place
    if (this.mode === 'system' || this.mode === 'object') return { ground: false };
    return { body: this.selectedMoon || this.slots[this.selected]?.p.name, ground: this.mode === 'surface' && this.surface.onFoot, place: this.mode === 'surface' ? this.surface.nearPlace : undefined };
  }

  private leaveGalaxy(): void {
    this.isOpen = true;
    const g = this.host.galaxyControls;
    g.enabled = false;
    g.cancelFlight(); // a galaxy flyTo in progress would otherwise keep moving the camera we are about to save
    this.galaxySaved = { focus: g.focus.clone(), distance: g.distance, yaw: g.yaw, pitch: g.pitch };
  }

  /** Take over the canvas: input and drawing. */
  private enter(): void {
    this.active = true;
    this.shift.w = 0; // no glide from a view that was not on screen
    this.controls?.dispose();
    this.controls = new Controls(this.camera, this.host.canvas);
    this.controls.least = 1e-11; // a telescope is small
    this.controls.onZoom = this.onZoom;
    // the empty stretch between the stars and the planets goes by quickly
    // small things are far to zoom to: bigger steps, so that each takes about as long as a planet
    this.controls.gain = (d) => {
      if (this.mode !== 'system') return 1.1;
      const s = this.slots[this.aimed];
      const far = s ? Math.log(this.overview / (s.size * 4)) : Math.log(this.overview / (4 * EARTH_R));
      return 1.5 + 1.1 * between(d, this.overview, this.overview * 2) + (d < this.overview ? Math.max(0, far / 5 - 1) * 1.1 : 0);
    };
    this.aimed = -1;
    this.moonAim = '';
    this.next = null;
    this.lag.set(0, 0, 0);
    this.pace = 1;
    this.controls.floor = 0;
    window.addEventListener('keydown', this.onKey);
    const c = this.host.canvas;
    c.addEventListener('pointermove', this.onPointerMove);
    c.addEventListener('pointerdown', this.onPointerDown);
    c.addEventListener('pointerup', this.onPointerUp);
    c.addEventListener('pointerleave', this.onPointerLeave);
  }

  /** Glide the last stretch, so that the new view arrives moving. */
  private moveIn(): void {
    const c = this.controls;
    if (!c || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const d = c.distance;
    c.distance = d * 1.5;
    void c.flyTo(c.focus.clone(), d, 1300);
  }

  /** Swap one view for another under a still of the old one, which then melts away. */
  private async swap(zoom: number, change: () => void | Promise<void>): Promise<void> {
    this.fade.hold(() => (this.active ? this.draw(0) : this.host.drawGalaxy()), zoom);
    this.paused = true;
    try {
      await change();
      if (this.mode === 'planet') await this.compile(this.planetView.scene);
    } finally {
      this.paused = false;
    }
    // draw the new view once before the still starts to fade
    if (this.active) this.draw(0);
    else this.host.drawGalaxy();
    await nextFrame();
    this.fade.release(zoom);
  }

  /** Shaders and textures of a scene, a little at a time, so that its first picture doesn't stall. */
  private async warm(scene: Scene): Promise<void> {
    await this.compile(scene);
    const seen = new Set<Texture>();
    scene.traverse((o) => {
      const m = (o as Mesh).material;
      for (const mat of Array.isArray(m) ? m : m ? [m] : [])
        for (const v of [...Object.values(mat), ...Object.values((mat as ShaderMaterial).uniforms ?? {}).map((u: { value: unknown }) => u.value)]) if ((v as Texture)?.isTexture && !(v as Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture) seen.add(v as Texture);
    });
    for (const t of seen) {
      if (this.warmed.has(t) || !t.image) continue;
      this.warmed.add(t);
      this.host.renderer.initTexture(t);
      await nextFrame();
    }
  }
  private readonly warmed = new WeakSet<Texture>();

  /** Get shaders ready without stalling the picture that is on screen. */
  private async compile(scene: Scene): Promise<void> {
    await Promise.race([compileAhead(this.host.renderer, scene, this.camera), sleep(5000)]).catch(() => {});
  }

  private async loadMaps(names: readonly string[]): Promise<void> {
    await loadSolarMaps(names);
    // send them to the graphics card one frame at a time
    for (const n of names) {
      const t = solarMap(n)?.surface;
      if (!t || this.uploaded.has(n)) continue;
      this.uploaded.add(n);
      this.host.renderer.initTexture(t);
      await nextFrame();
    }
  }
  private readonly uploaded = new Set<string>();

  /** After a failure: return to the galaxy (best effort; never throws, so the original error is the one reported). */
  private async recover(): Promise<void> {
    this.busy = false;
    this.paused = false;
    try {
      await this.close();
    } catch (e) {
      console.error('could not close the local view cleanly', e);
    }
    this.fade.release();
  }

  /** Planet view → system view; system or object view → galaxy. */
  back(): void {
    if (this.busy || !this.isOpen) return;
    if (this.ship.on) this.endShip();
    else if (this.cruise.on) this.endCruise();
    else if (this.battle.on) this.endBattle();
    else if (this.mode === 'surface') void this.takeOff();
    else if (this.mode === 'planet') void this.leavePlanet();
    else void this.close();
  }

  /** Give the canvas back to the galaxy. */
  private shut(): void {
    this.leave();
    this.active = false;
    this.onRumble?.(0, 0);
    this.isOpen = false;
    this.host.galaxyControls.enabled = true;
    window.removeEventListener('keydown', this.onKey);
    const c = this.host.canvas;
    c.removeEventListener('pointermove', this.onPointerMove);
    c.removeEventListener('pointerdown', this.onPointerDown);
    c.removeEventListener('pointerup', this.onPointerUp);
    c.removeEventListener('pointerleave', this.onPointerLeave);
    this.setMode('galaxy');
  }

  /** Back to the galaxy, camera where it was. */
  async close(): Promise<void> {
    await this.settled(); // half open, it can't be left yet
    if (!this.isOpen) return;
    this.busy = true;
    try {
      await this.swap(0.8, () => {
        const g = this.host.galaxyControls;
        const s = this.galaxySaved;
        if (s) {
          g.focus.copy(s.focus);
          Object.assign(g, { distance: s.distance, yaw: s.yaw, pitch: s.pitch, pending: 0 });
          g.update(0);
        }
        this.shut();
      });
    } finally {
      this.busy = false;
    }
  }

  /** Fly up to planet `i`, turning to the view it will be seen from, and melt into the planet view. */
  async openPlanet(i: number, moon = ''): Promise<void> {
    if (this.busy || this.flying || this.mode === 'galaxy' || this.mode === 'object' || this.mode === 'surface' || !this.slots[i] || !this.controls) return;
    this.waiting = false;
    if (this.cruise.smash.gone(this.slots[i].p.name)) {
      this.look();
      this.cruise.smash.mend(this.targets, this.slots[i].p.name);
    }
    if (this.mode === 'planet' && i === this.selected && moon === this.selectedMoon) return;
    this.busy = true;
    this.letGo();
    this.select(i, moon);
    try {
      if (this.mode === 'planet') {
        await this.loadMaps(this.mapNames(i, moon));
        await this.swap(1.25, () => this.enterPlanet(i, moon));
        this.moveIn();
        return;
      }
      const s = this.slots[i];
      this.speed = 0; // hold everything still while flying up to it
      if (this.controls.distance > this.overview * 2) this.controls.distance = this.overview * 2; // from far out
      this.saveSystemCamera();
      try {
        const { viewDir } = this.arrival(s);
        this.heading = 'planet';
        await Promise.all([
          this.controls.flyTo(s.obj.group.position.clone(), s.size * (moon ? 5 : this.planetView.distanceFor(this.model!, s.p)), 1200, viewDir),
          this.loadMaps(this.mapNames(i, moon)).then(() => this.warm(this.planetView.open(...this.planetArgs(i, moon)))),
        ]);
        await this.swap(moon ? 1.25 : 1, () => this.enterPlanet(i, moon, true));
        if (moon) this.moveIn();
      } finally {
        this.setSpeedFromSlider();
        this.heading = null;
      }
    } catch (err) {
      await this.recover();
      throw err;
    } finally {
      this.busy = false;
    }
  }

  /** Take the ship down some way off a real place, with its nose toward it. */
  flyTo(to: string | (Geo & Pick<WorldPlace, 'from'>)): Promise<void> {
    const p = typeof to === 'string' ? worldPlace(to)! : to;
    if (p.from) {
      const world = this.planetView.visited && this.world();
      const r = world && world !== 'Earth' ? GLOBES[world].radius : 6371000;
      const [a, d] = [(p.from.side * Math.PI) / 180, p.from.km * 1000];
      return this.land(true, '', new Patch(p, r).geo(Math.sin(a) * d, -Math.cos(a) * d), p);
    }
    // from the side of the equator, so that the sun is behind you
    const from = { lat: p.lat - (p.lat > 0 ? 0.17 : -0.17), lon: p.lon - 0.12 };
    return this.land(true, '', from, p);
  }

  /** On foot beside a machine on the Moon or Mars. */
  standBeside(id: string): Promise<void> {
    const p = worldPlace(id)!;
    const world = this.world();
    if (world !== 'Moon' && world !== 'Mars') return Promise.resolve();
    const side = ((p.from?.side ?? 180) * Math.PI) / 180;
    return this.land(false, '', new Patch(p, GLOBES[world].radius).geo(Math.sin(side) * 24, -Math.cos(side) * 24), p);
  }

  /** Down from the globe to a plane in the air, to fly beside it. */
  private flyBeside(flights: Flights, i: number, ms: number): Promise<void> {
    const since = airborne(flights, i, minuteOf(ms));
    if (since < 0) return Promise.resolve();
    const spot = (t: number): Geo => geoOf(pointAt(flights, i, wayDone(flights.lasts[i], Math.min(flights.lasts[i], t))));
    const at = spot(since);
    // come in from behind and above
    const ahead = spot(since + 1);
    return this.land(true, '', { lat: at.lat - (ahead.lat - at.lat) * 0.25, lon: at.lon - (ahead.lon - at.lon) * 0.25 }, { ...flights.airports[flights.to[i]], from: { km: 0, side: 0, up: heightAt(flights, i, since) + 500 } }, { flights, i, ms });
  }

  /** The world being visited, if you can fly round its real ground. */
  private world(): 'Earth' | GlobeName | null {
    return this.worldOf(this.slots[this.selected], this.selectedMoon);
  }
  private worldOf(s: PlanetSlot | undefined, moon: string): 'Earth' | GlobeName | null {
    if (!this.model?.solar) return null;
    const name = moon || s?.p.name;
    return name === 'Earth' || name === 'Moon' || name === 'Mars' ? name : null;
  }

  /** What there is at a place on a world or moon: the real land if there is any, and what hangs in its sky. `up` is set to the exact place. */
  private async ground(s: PlanetSlot, moonName: string, seen: NonNullable<PlanetView['visited']>, up: Vector3, toStar: Vector3, { from, place = '', city, byShip = false, wait = 7000 }: { from?: Geo; place?: string; city?: City; byShip?: boolean; /** ms for the first pieces of the real map */ wait?: number }): Promise<Pick<Landing, 'earth' | 'globe' | 'sky'>> {
    const { p } = s;
    const solar = !!this.model?.solar;
    const moon = MOONS.find((m) => m.name === moonName);
    // on Earth you come down where you looked, over the real land
    let earth: Landing['earth'];
    if (solar && p.name === 'Earth' && !moon) {
      const map = await loadEarth().catch((err) => void console.error('could not load the Earth', err));
      if (map) {
        const v = up.clone().transformDirection(seen.body.matrixWorld.clone().invert());
        let at: Geo = from ?? (place ? earthPlace(place)! : { lat: Math.max(-78, Math.min(78, (Math.asin(v.y) * 180) / Math.PI)), lon: (Math.atan2(-v.z, v.x) * 180) / Math.PI });
        if (!byShip && !place) at = map.ashore(at);
        up.copy(siteAt(at)).transformDirection(seen.body.matrixWorld);
        earth = { map, patch: new Patch(at) };
        await live?.scout(at, map.landAt(at), wait);
      }
    }
    // and so on the Moon and Mars
    let globe: Landing['globe'];
    const world = this.worldOf(s, moonName);
    if (world === 'Moon' || world === 'Mars') {
      const map = await loadGlobe(world).catch((err) => void console.error('could not load the heights', err));
      if (map) {
        const v = up.clone().transformDirection(seen.body.matrixWorld.clone().invert());
        const at: Geo = from ?? { lat: Math.max(-80, Math.min(80, (Math.asin(v.y) * 180) / Math.PI)), lon: (Math.atan2(-v.z, v.x) * 180) / Math.PI };
        up.copy(siteAt(at)).transformDirection(seen.body.matrixWorld);
        // near a pole in winter there is no day to see anything by: then it is summer there
        const pole = new Vector3(0, 1, 0).transformDirection(seen.body.matrixWorld);
        const high = toStar.clone().normalize().dot(pole);
        if (Math.abs(at.lat) + (Math.asin(Math.min(1, Math.abs(high))) * 180) / Math.PI > 72 && high * at.lat < 0) toStar.addScaledVector(pole, -2 * toStar.dot(pole));
        globe = { map, patch: new Patch(at, map.radius) };
        await liveGlobe(world)?.scout(at, '', wait && 15000); // what stands there stands on the fine heights, not on the coarse ones
      }
    }
    if (city && !earth) up.copy(siteAt(earthPlace(place)!)).transformDirection(seen.body.matrixWorld);
    const sky: Landing['sky'] = [];
    if (moon) {
      const parent = seen.spots.find((q) => q.name === '')!;
      if (!globe) up.copy(moonSite(parent.at.clone().normalize(), toStar));
    }
    for (const q of seen.spots) {
      const m = MOONS.find((x) => x.name === q.name);
      const object = m
        ? new PlanetObject('unknown-rocky', planetSeed(m.name), { solarName: m.name, segments: 48, detail: 0, moon: true })
        : new PlanetObject(p.cls, p.seed, { solarName: p.name, segments: 96, detail: 1 });
      if (m?.shape) object.body.scale.set(...m.shape);
      // from the real Moon you see the Earth where it really stands: over the middle of the near side
      const dir = globe && !m ? siteAt({ lat: 0, lon: 0 }).transformDirection(seen.body.matrixWorld) : q.at.clone().normalize();
      sky.push({ name: m ? (m.name === 'Moon' ? 'the Moon' : m.name) : p.name, dir, angle: Math.asin(Math.min(0.9, q.size / q.at.length())), object, moon: !!m, odd: !!m?.shape, far: q.at.distanceTo(up) });
    }
    // and the planets next door, if they are big enough to make out
    // (not those whose dark side faces you)
    for (const q of seen.others.filter((o) => o.size / o.at.length() > 0.014 && o.toStar.dot(o.at) < 0.4 * o.at.length()).sort((a, b) => b.size / b.at.length() - a.size / a.at.length()).slice(0, 3)) {
      const object = new PlanetObject(q.p.cls, q.p.seed, { solarName: solar ? q.p.name : undefined, segments: 64, detail: 0 });
      sky.push({ name: q.p.name, dir: q.at.clone().normalize(), angle: Math.asin(q.size / q.at.length()), object, toStar: q.toStar.clone().normalize(), far: 1e6 + q.at.length() });
    }
    return { earth, globe, sky };
  }

  /** Nobody lands here: the view is flung back into space. */
  private async throwOut(c: Controls): Promise<void> {
    this.busy = true;
    try {
      // a moment too close, and out
      if (c.distance > this.planetView.minDistance * 1.5) await c.flyTo(new Vector3(), this.planetView.minDistance * 1.25, 900);
      this.onAway?.(GO_AWAY);
      await c.flyTo(new Vector3(), this.planetView.viewDistance * 1.42, 750);
    } finally {
      this.busy = false;
      this.push = { what: '', by: 0, at: 0 };
    }
  }

  /** Come down on the planet or moon being visited, on foot or flying the ship: on the side facing you, or where a moon's planet stands in the sky. */
  async land(byShip = false, place = '', from?: Geo, toward?: Geo & Pick<WorldPlace, 'from'>, beside?: Landing['beside']): Promise<void> {
    const c = this.controls;
    const s = this.slots[this.selected];
    const seen = this.planetView.visited;
    const fromGround = this.mode === 'surface' && !!(place || from);
    if (this.busy || (this.mode !== 'planet' && !fromGround) || !c || !s || !seen || !this.model) return;
    if (isBarred(s.p)) return this.throwOut(c);
    this.busy = true;
    try {
      const { p } = s;
      const city = place ? await this.city(place) : undefined;
      if (place && !city) return;
      const moon = MOONS.find((m) => m.name === this.selectedMoon);
      if (!canLand(p, moon, this.model.solar ? p.name : undefined)) return;
      const { toStar } = this.arrival(s);
      const up = this.camera.position.clone().normalize();
      const { earth, globe, sky } = await this.ground(s, this.selectedMoon, seen, up, toStar, { from, place, city, byShip });
      this.host.loadSky(this.site);
      await this.host.skyReady(this.site);
      c.enabled = false;
      if (!fromGround) {
        const down = c.flyTo(new Vector3(), this.planetView.minDistance, 1100, up.clone().negate());
        await sleep(250);
        this.host.loadSky(this.site);
        await down;
      }
      this.fade.hold(() => this.draw(0), 1.35);
      this.paused = true;
      this.host.loadSky(this.site);
      await nextFrame();
      const au = p.small ? Math.hypot(...smallBodyAt(p.small, this.simDays)) : p.orbitKnown ? p.drawA : null;
      if (globe && this.selectedMoon) {
        // the moon goes to where its sun stands as it does here, or the other worlds would shift when you leave
        const noon = toStar.clone().applyQuaternion(seen.body.getWorldQuaternion(new Quaternion()).invert());
        this.moonTo(s, this.selectedMoon, this.clocks.get(`${this.selected}/${this.selectedMoon}`) ?? Math.atan2(-noon.z, noon.x));
      }
      this.surface.open({ model: this.model, planet: p, moon, toStar, up, light: this.lightCol, body: seen.body, sky, au, hung: this.hung(s, this.selectedMoon, globe ? this.groundTurn(s, this.selectedMoon, seen.body, toStar) : undefined), clock: this.clocks.get(`${this.selected}/${this.selectedMoon}`), station: fromGround ? this.surface.stationSpot?.clone() : undefined, stars: this.host.skyFrom(this.site), guide: this.host.guide(this.site), byShip, city, earth, globe, toward, high: toward?.from?.up, beside });
      await this.surface.compile();
      this.spaceReady = null;
      this.spaceOpen = false;
      this.spaceAsked = 0;
      this.setMode('surface');
      this.surface.start();
      this.paused = false;
      this.draw(0);
      await nextFrame();
      this.fade.release(1.35);
    } catch (err) {
      this.paused = false;
      this.voyage.stop();
      this.surface.close();
      if (this.controls) this.controls.enabled = true;
      this.setMode('planet');
      this.planetView.showPanel();
      this.fade.release();
      throw err;
    } finally {
      this.paused = false;
      this.busy = false;
    }
  }

  /** Other land on the same world, made while you fly on. */
  private async prepareLand(at: Geo, city?: City): Promise<SurfaceView | null> {
    const now = this.surface;
    const l = now.landed;
    if (!l) return null;
    const next = (this.otherLand ??= new SurfaceView(this.host.renderer, this.host.canvas, () => this.back()));
    // counted from the land you left, not from the planet, which has turned on since you came down
    const was = (l.earth ?? l.globe)?.patch.at;
    const up = siteAt(at).transformDirection(l.body.matrixWorld);
    if (was) {
      const pole = new Vector3(0, 1, 0).transformDirection(l.body.matrixWorld);
      const [low, lat] = [(was.lat * Math.PI) / 180, (at.lat * Math.PI) / 180];
      up.copy(l.up).normalize().addScaledVector(pole, -Math.sin(low)).normalize().applyAxisAngle(pole, ((at.lon - was.lon) * Math.PI) / 180).multiplyScalar(Math.cos(lat)).addScaledVector(pole, Math.sin(lat)).normalize();
    }
    next.open({ ...l, up, byShip: true, city, earth: l.earth && { map: l.earth.map, patch: new Patch(at) }, globe: l.globe && { map: l.globe.map, patch: new Patch(at, l.globe.map.radius) } });
    await next.compile();
    await next.warm();
    return next;
  }

  private pass(old: SurfaceView, next: SurfaceView): void {
    Object.assign(next, { onHint: old.onHint, onStep: old.onStep, onLightning: old.onLightning, onSpace: old.onSpace });
  }

  private swapLand(next: SurfaceView): void {
    const old = this.surface;
    this.fade.hold(() => this.draw(0));
    this.pass(old, next);
    next.join(old);
    this.surface = next;
    this.otherLand = old;
    old.close();
    next.start();
    this.draw(0);
    this.fade.release(1, 500);
  }

  /** Fetch a real place and put it together. */
  private async city(id: string, quiet = false): Promise<City | undefined> {
    const name = earthPlace(id)?.name;
    if (!name) return undefined;
    if (!quiet) this.onHint?.(`Loading ${name}…`);
    try {
      const { data, photo } = await loadPlace(id);
      return await City.make(id, data, photo, cityTerrain(data.areas[0].length > 0));
    } catch (err) {
      console.error('could not load a place', err);
      if (!quiet) this.onHint?.(`Couldn’t load ${name}. Check your connection and try again.`);
      return undefined;
    }
  }

  /** From the ground back up to the planet view. */
  private async takeOff(): Promise<void> {
    this.busy = true;
    try {
      const s = this.slots[this.selected];
      if (this.waiting && s) {
        await this.swap(0.8, () => {
          this.voyage.stop();
          this.surface.close();
          this.planetView.close();
          this.setMode('system');
          this.systemSaved = null;
          const at = s.obj.group.position;
          this.helm(at.clone().addScaledVector(this.back_.clone().normalize(), Math.max(this.back_.length(), s.size * 3)), at);
        });
        return;
      }
      await this.swap(0.8, () => {
        this.voyage.stop();
      this.surface.close();
        this.setMode('planet');
        this.planetView.showPanel();
      });
      const c = this.controls;
      if (c) {
        c.enabled = true;
        void c.flyTo(new Vector3(), this.planetView.viewDistance, 1500);
      }
    } finally {
      this.busy = false;
    }
  }

  /** Called by the App each frame while `active`. */
  frame(dt: number): void {
    if (this.paused) return;
    const go = this.queued;
    this.queued = null;
    if (go && !this.busy) {
      go();
      this.queued = null; // the still of the old view was drawn on the way
    }
    if (this.active) {
      this.draw(dt);
      if (dt > 0 && !this.busy && !this.skyComing && (this.mode === 'system' || this.mode === 'planet')) {
        // while you look round, one picture of the sky serves for all of it
        this.skyComing = true;
        void this.host.skyReady(this.site).finally(() => (this.skyComing = false));
      }
      if (dt > 0 && !this.busy && this.mode === 'surface') {
        this.voyage.update(this.size2.x, this.size2.y);
        // long before you get there: on a phone it takes some seconds
        this.lookUp = this.surface.flying ? this.lookUp + dt : 0;
        if (this.surface.rising > 0.25 || this.lookUp > 5) void this.readySpace();
      }
    }
    else this.host.drawGalaxy();
  }

  private skyComing = false;
  /** a change of view that a zoom has led to; it is made between two pictures */
  private queued: (() => void) | null = null;

  /** Keep the subject in the middle of what the panels leave free. */
  private place(w: number, h: number, dt: number): void {
    const mode = this.heading ?? this.mode;
    const phone = w <= PHONE_WIDTH;
    const clear = (this.flying && !this.ship.on) || document.body.dataset.menus === 'off' || document.body.hasAttribute('data-tour');
    // the sidebar covers the left side: centre things in what is left
    const x = !clear && !phone && mode !== 'galaxy' ? -SIDEBAR / 2 : 0;
    const y = document.body.hasAttribute('data-tour') ? h * TOUR_LIFT : !clear && phone ? h * 0.2 : 0;
    const s = this.shift;
    if (s.w < 0) Object.assign(s, { x: 0, y: 0 });
    const jump = s.w === 0;
    const k = jump ? 1 : 1 - Math.exp(-dt * 5);
    const [nx, ny] = [s.x + (x - s.x) * k, s.y + (y - s.y) * k];
    // far out the lens is the galaxy's, so that the stars stay where they are on the way in and out
    const far = this.mode === 'system' && !this.heading && this.controls ? between(this.controls.distance, this.overview, FAR_OUT) : 0;
    const fov = this.ship.on ? this.ship.lensFor(w, h) : (LENS_FOV + (GALAXY_FOV - LENS_FOV) * far) / this.lens;
    if (!jump && s.w === w && s.h === h && Math.abs(nx - s.x) < 0.01 && Math.abs(ny - s.y) < 0.01 && Math.abs(fov - this.camera.fov) < 1e-4) return;
    Object.assign(s, { x: nx, y: ny, w, h });
    this.camera.fov = fov;
    this.camera.aspect = w / Math.max(1, h);
    this.camera.setViewOffset(w, h, nx, ny, w, h);
    this.camera.updateProjectionMatrix();
  }

  private draw(dt: number): void {
    this.host.post.view(this.mode === 'surface' ? (this.surface.onEarth ? 'earth' : 'ground') : 'space', () => {
      this.drawView(dt);
      this.finish();
    }, this.mode === 'surface' ? this.surface.nearSpace : 0);
  }

  /** Tell the finishing touches where the sun is and what moves. */
  private finish(): void {
    const { post } = this.host;
    if (this.mode === 'surface') {
      this.surface.finish(post);
      return;
    }
    const at = this.mode === 'system' ? this.tmp.set(0, 0, 0) : this.mode === 'planet' ? this.planetView.starAt(this.tmp) : null;
    if (!at) return;
    at.project(this.camera);
    if (at.z < 1) post.sun = { x: at.x * 0.5 + 0.5, y: at.y * 0.5 + 0.5, strength: this.mode === 'planet' ? 0.5 : 0.35, fade: 7 };
  }

  private drawView(dt: number): void {
    const r = this.host.renderer;
    const size = r.getSize(this.size2);
    this.place(size.x, size.y, dt);
    this.time += dt;
    // moons hardly go round while you fly among them, or their ground would run away below you
    if (this.ship.on || this.mode === 'surface') for (const s of this.slots) for (const o of s.moons) o.phase += dt * o.rate * (this.ship.on ? 0.985 : 1);
    if (this.mode === 'surface') {
      this.onRumble?.(0, 0);
      this.surface.frame(dt, this.time, size.x, size.y);
      const key = `${this.selected}/${this.selectedMoon}`;
      if (this.surface.exit) this.left.set(key, this.surface.exit);
      const { sunLon } = this.surface;
      if (sunLon !== null) this.clocks.set(key, sunLon);
      return;
    }
    if (this.ship.on) this.onRumble?.(this.ship.power, this.ship.nearness);
    else if (this.cruise.on) this.onRumble?.(this.cruise.power, this.cruise.nearness);
    else if (this.battle.on) this.onRumble?.(this.battle.power, 0);
    else this.onRumble?.(0, this.mode === 'planet' && this.controls ? 1 - between(this.controls.distance, 1.2, 5) : 0);
    const c = this.controls;
    if (this.flying) Object.assign(this.ship.on ? this.ship.pad : this.cruise.on ? this.cruise.pad : this.battle.pad, { x: c!.pad.x, y: c!.pad.y, lookX: c!.pad.lookX, lookY: c!.pad.lookY, fire: c!.pad.zoom > 0.3, boost: c!.pad.zoom < -0.3 });
    else c?.update(dt);
    if (this.mode === 'object') {
      if (c) {
        c.focus.set(0, 0, 0);
        c.distance = this.closeUp.steer(dt, c.distance);
        c.update(0);
      }
      const stars = this.closeUp === this.showView ? this.showView.current?.realSky : undefined;
      if (stars) {
        this.skyEye.copy(this.camera, false);
        this.skyEye.quaternion.premultiply(this.skyTurn.setFromAxisAngle(this.skyEye.up, -stars.turn));
        this.onSky(0.8, () => this.closeUp.frame(this.time, dt), ORIGIN, this.skyEye);
      }
      else this.closeUp.frame(this.time, dt);
      return;
    }
    if (this.mode === 'planet') {
      if (c) {
        this.followMoon(dt, c);
        c.update(0);
        this.lookAhead(c);
      }
      this.onSky(HAZE, () => this.planetView.frame(dt, this.time), ORIGIN, this.camera, STARLIGHT);
      return;
    }
    if (c && !this.flying) {
      this.simDays += dt * this.speed * this.follow(dt, c);
      c.update(0);
    }
    const far = c && !this.flying ? between(c.distance, this.overview * 1.6, FAR_OUT) : 0;
    this.seen = c && !this.flying ? clarity(c.distance, this.overview) : 1;
    this.star?.update(this.time);
    this.sizeStar();
    if (this.cruise.on) this.cruiseOn(dt);
    if (this.battle.on) this.battle.move(dt, this.camera, this.host.share());
    this.placePlanets(dt);
    if (this.ship.on) this.shipOn(dt); // after the worlds have moved on, or it would end up inside one
    if (this.cruise.on || this.cruise.smash.any) {
      if (!this.cruise.on) this.look();
      this.cruise.smash.update(dt, this.targets, this.camera, this.pxScale(), this.lightCol);
    }
    this.fadeOrbits();
    const off = c ? c.offset(this.tmp).multiplyScalar(toGalaxy(1) * far) : this.tmp.set(0, 0, 0);
    this.onSky(HAZE + (1 - HAZE) * far, () => this.render(), off, this.camera, this.ship.on ? this.ship.starlight : this.flying ? 0.55 : c ? starlight(c.distance, this.overview) : 1);
    this.updateLabels(size.x, size.y);
  }

  /** Close to a planet the camera looks along the ground to the curved horizon, not straight down. */
  private lookAhead(c: Controls): void {
    const s = this.slots[this.selected];
    if (this.moonAim || (s?.p.small && !this.selectedMoon && !(s.obj instanceof PlanetObject))) return;
    const near = 1 - between(c.distance, 1.25, this.planetView.planesUp ? 1.7 : 2.6); // a plane that was looked for stays in the middle
    if (near <= 0) return;
    this.camera.rotateX(near * Math.max(0, Math.asin(Math.min(1, 1 / c.distance)) - ((this.camera.fov * Math.PI) / 180) * (this.host.canvas.clientWidth <= PHONE_WIDTH ? 0.12 : 0.27)));
    this.camera.updateMatrixWorld();
  }

  /** Draws the system with the camera in the middle of everything: graphics cards count too coarsely for a telescope next to the Earth. */
  private render(): void {
    const { camera, root } = this;
    const eye = this.eye.copy(camera.position);
    camera.near = Math.min(0.005, Math.max(1e-10, (this.ship.on ? 4 * this.ship.gap * (this.ship.near?.size ?? 0.1) : this.flying ? 0.01 : this.controls!.distance) * 0.02));
    camera.updateProjectionMatrix();
    root.position.copy(eye).negate();
    camera.position.set(0, 0, 0);
    try {
      this.host.renderer.render(this.scene, camera);
    } finally {
      root.position.set(0, 0, 0);
      camera.position.copy(eye);
      camera.near = 0.005;
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
    }
    if (this.cruise.on) this.cruise.render(this.host.renderer, camera);
    if (this.battle.on) {
      this.battle.fit(this.pxScale());
      this.battle.render(this.host.renderer, camera);
    }
    if (this.ship.on) this.ship.render(this.host.renderer, camera, this.pxScale());
  }
  private readonly eye = new Vector3();

  private readonly skyEye = new PerspectiveCamera();
  private readonly skyTurn = new Quaternion();
  /** Draw the stars, then what is near on top of them. */
  private onSky(haze: number, draw: () => void, off = ORIGIN, eye = this.camera, gain = 1): void {
    const r = this.host.renderer;
    r.clear();
    this.host.paintSky(eye, this.site, off, haze, gain, this.flying);
    const auto = r.autoClear;
    r.autoClear = false;
    try {
      draw();
    } finally {
      r.autoClear = auto;
    }
  }

  /** 0..1: how clearly orbits, belts and names show; far out there is only the star */
  private seen = 1;
  private fadeOrbits(): void {
    for (const s of this.slots) {
      const m = s.orbit.material as LineBasicMaterial;
      const strong = s.p.name === this.slots[this.selected]?.p.name && !!s.p.small?.craft?.away;
      m.opacity = (s.orbit.userData.opacity as number) * (this.ship.on ? 0 : strong ? 1 : this.seen);
      s.orbit.visible = m.opacity > 0.004;
    }
    // names go first: once the planets draw together they would lie on top of each other
    this.labels.style.setProperty('--near', String(Math.max(0, this.seen * 2 - 1)));
  }

  /** However far away, the star stays at least a point of light: that is what it is in the galaxy. */
  private sizeStar(): void {
    const px = this.host.renderer.getPixelRatio() / this.pxScale();
    // from your ship it is small in the sky, as from the ground, and grows as you come near
    const small = this.ship.on ? 0.24 + 0.76 * (1 - between(this.camera.position.length() / this.starR, 3, 12)) : 1;
    const r = Math.max(this.starR * small, STAR_PX * px * this.camera.position.length());
    if (!this.star || Math.abs(r / this.starDrawn - 1) < 0.01) return;
    this.starDrawn = r;
    this.star.set(teffColor(this.model!.star.teff), r, r * 4.5);
  }
  private starDrawn = 0;
  private starR = 0.4;
  /** the planet that zooming in is heading for, or -1 */
  private aimed = -1;
  private aimedAt = 0;
  private aimedFrom = { x: 0, y: 0 };
  /** the moon that zooming in is heading for, or '' */
  private moonAim = '';
  /** the distance at which that began */
  private moonFar = 1;
  /** what is left of an old middle of the view; it fades away */
  private readonly lag = new Vector3();
  private readonly way = new Vector3();
  /** 0..1: how fast the planets move */
  private pace = 1;
  /** distance from which the whole system is in view */
  private overview = 40;
  /** how far the zoom has pushed on past the end of a view, and what for */
  private push = { what: '', by: 0, at: 0 };

  /** Keep pushing the same way for a moment to go on to the next view. */
  private pushed(what: string, by: number, enough: number): boolean {
    const now = performance.now();
    if (this.push.what !== what || now - this.push.at > 1500) this.push = { what, by: 0, at: now };
    this.push.at = now;
    this.push.by += Math.abs(by);
    if (this.push.by < enough) return false;
    this.push = { what: '', by: 0, at: 0 };
    return true;
  }

  /** Zooming goes on from one view to the next: star, planets, moons and ground, and back out. Called for each frame in
   *  which the zoom has moved the camera. */
  private readonly onZoom = (factor: number, x: number, y: number): void => {
    const c = this.controls;
    if (!c || this.busy || document.body.hasAttribute('data-tour')) return;
    const by = Math.log(factor);
    if (this.mode === 'system') {
      if (by > 0) this.zoomOut(c);
      else this.zoomIn(c, by, x, y);
    } else if (this.mode === 'planet') {
      if (by > 0) this.zoomOff(c);
      else this.zoomDown(c, by, x, y);
    } else if (this.mode === 'object' && by > 0 && this.closeUp === this.objectView) {
      if (this.objectView.atEdge(c.distance) && this.pushed('galaxy', by, 0.4)) this.queued = () => void this.close();
    }
  };

  private zoomOut(c: Controls): void {
    this.next = null;
    c.floor = 0;
    if (c.distance > this.overview * 1.3) this.letGo();
    if (c.distance > FAR_OUT) this.queued = () => this.slipOut();
  }

  private zoomIn(c: Controls, by: number, x: number, y: number): void {
    const before = c.distance / Math.exp(by);
    const untouched = c.turnedAt < this.aimedAt;
    if (c.distance > this.overview * 1.4) {
      this.aimedFrom = { x, y };
      // tilt until the orbits lie open
      this.aimedAt = performance.now();
      const open = Math.max(0.42, Math.min(1.1, c.pitch));
      c.pitch += (open - c.pitch) * turnShare(before, c.distance, this.overview);
      return;
    }
    const s0 = this.slots[this.aimed];
    const moved = Math.hypot(x - this.aimedFrom.x, y - this.aimedFrom.y) > 60;
    if (!s0 || (moved && c.distance > s0.size * 5 * this.arrivalAt(s0))) {
      const i = this.nearestPlanet(x, y);
      this.aimedFrom = { x, y };
      if (i >= 0 && i !== this.aimed) this.aim(i, c);
    }
    const s = this.slots[this.aimed];
    if (!s) return;
    const end = s.size * this.arrivalAt(s);
    c.floor = end;
    if (untouched) this.turnToward(c, this.arrival(s).viewDir, turnShare(before, Math.max(end, c.distance), end));
  }

  /** Where the camera stops when it comes to this planet, in its radii. */
  private arrivalAt(s: PlanetSlot): number {
    return this.planetView.distanceFor(this.model!, s.p);
  }

  /** Turn part of the way to looking along `dir`. */
  private turnToward(c: Controls, dir: Vector3, share: number): void {
    const d = dir.clone().normalize();
    const yaw = Math.atan2(-d.x, -d.z) - c.yaw;
    c.yaw += Math.atan2(Math.sin(yaw), Math.cos(yaw)) * share;
    c.pitch += (Math.asin(-d.y) - c.pitch) * share;
  }

  private aim(i: number, c: Controls): void {
    this.aimed = i;
    this.aimedAt = performance.now();
    this.next = null;
    const goal = this.goal(this.slots[i], c.distance);
    this.lag.copy(c.focus).sub(goal);
    this.lagAt = c.distance;
  }
  /** how far the camera was when `lag` was last brought up to date */
  private lagAt = 1;

  /** What the camera circles while it is on its way to a planet: from the star over to the planet. */
  private goal(s: PlanetSlot, d: number): Vector3 {
    const end = s.size * this.arrivalAt(s);
    return this.way.copy(s.obj.group.position).multiplyScalar(1 - sideways(d, end * LEAVE_AT, this.overview));
  }

  /** Stop heading for anything. */
  private letGo(): void {
    this.aimed = -1;
    this.moonAim = '';
    this.next = null;
    this.lag.set(0, 0, 0);
    if (this.controls) this.controls.floor = 0;
  }

  /** Get a planet or moon ready in the spare view. */
  private async prepareBody(i: number, moon: string): Promise<void> {
    const key = `${i}/${moon}`;
    if (this.next?.key === key) return;
    const n = { key, ready: false };
    this.next = n;
    const view = this.spare;
    try {
      await this.loadMaps(this.mapNames(i, moon));
      if (this.next !== n || this.busy) return;
      await this.warm(view.open(...this.planetArgs(i, moon)));
    } catch (err) {
      console.error('could not get the next view ready', err);
      return;
    }
    if (this.next === n) n.ready = true;
  }
  /** what the spare view is showing or getting ready to show */
  private next: { key: string; ready: boolean } | null = null;

  /** The spare view takes over, with the camera `scale` times as far from `at`, which becomes the middle. */
  private take(c: Controls, change: () => void): void {
    this.fade.hold(() => this.draw(0));
    const old = this.planetView;
    [this.planetView, this.spare] = [this.spare, old];
    this.next = null;
    c.floor = 0;
    change();
    old.close();
    this.planetView.showPanel();
    this.hovered = -1;
    this.setMode('planet');
    this.fade.release(1, 380);
  }

  /** From the system to the planet that is right ahead. */
  private slipToPlanet(c: Controls, s: PlanetSlot): void {
    this.systemSaved = { focus: new Vector3(), distance: this.overview, yaw: c.yaw, pitch: Math.max(0.42, c.pitch) };
    this.take(c, () => {
      c.focus.sub(s.obj.group.position).divideScalar(s.size);
      c.distance /= s.size;
      this.lag.copy(c.focus);
      if (s.obj instanceof PlanetObject || s.obj instanceof CraftObject) this.planetView.matchTurn(s.obj.spin);
      if (this.nearMoons.planet === s.p.name) this.planetView.matchMoons(this.time, s.moons);
      this.select(this.aimed);
      this.told(this.aimed);
      this.moonAim = '';
    });
  }

  private zoomDown(c: Controls, by: number, x: number, y: number): void {
    const v = this.planetView;
    if (!this.selectedMoon && !this.moonAim && !v.satellitesUp && c.distance > v.minDistance * 1.6) {
      const r = this.host.canvas.getBoundingClientRect();
      const moon = v.moonAt(x - r.left, y - r.top);
      if (moon) {
        this.moonAim = moon;
        this.moonFar = c.distance;
        this.aimedAt = performance.now();
        this.next = null;
      }
    }
    if (this.moonAim) {
      const size = v.moonPlace(this.moonAim, this.tmp);
      c.floor = size * MOON_AT;
      if (c.turnedAt < this.aimedAt) this.turnToward(c, this.arrival(this.slots[this.selected]).viewDir, turnShare(c.distance / Math.exp(by), Math.max(c.floor, c.distance), c.floor));
      return;
    }
    c.floor = v.minDistance;
    // come down over the day side, with the sun low enough for shadows
    const before = c.distance / Math.exp(by);
    if (c.turnedAt < this.aimedAt && before < 3.2 && !v.satellitesUp) {
      const { toStar, viewDir } = this.arrival(this.slots[this.selected]);
      const day = viewDir.normalize().negate().lerp(toStar, 0.42).negate();
      day.y = -0.12;
      this.turnToward(c, day, turnShare(before, Math.max(c.floor, c.distance), 1.3));
    }
    if (c.distance <= v.minDistance * 1.02 && v.landable) {
      if (this.push.what !== 'ground') this.onHint?.('Keep zooming in to fly down');
      if (this.pushed('ground', by, 0.9)) void this.land(true);
    }
  }

  private zoomOff(c: Controls): void {
    const v = this.planetView;
    c.floor = 0;
    const s = this.slots[this.selected];
    if (!s) return;
    if (this.selectedMoon) {
      void this.prepareBody(this.selected, '');
      if (c.distance < v.viewDistance * LEAVE_AT || !this.next?.ready) return;
      const moon = this.selectedMoon;
      this.queued = () => this.take(c, () => {
        const size = this.planetView.moonPlace(moon, this.tmp);
        c.focus.multiplyScalar(size).add(this.tmp);
        c.distance *= size;
        this.moonAim = moon;
        this.moonFar = this.planetView.viewDistance;
        this.lag.set(0, 0, 0);
        this.planetView.moonsHeld = true;
        this.select(this.selected);
      });
      return;
    }
    if (this.moonAim) {
      this.next = null;
      if (c.distance >= this.moonFar) this.moonAim = '';
    }
    if (c.distance < Math.min(v.maxDistance * 0.97, this.arrivalAt(s) * LEAVE_AT)) return;
    this.queued = () => this.slipOff(c, s);
  }

  /** From a planet back to the system around it. */
  private slipOff(c: Controls, s: PlanetSlot): void {
    const v = this.planetView;
    this.fade.hold(() => this.draw(0));
    if (s.obj instanceof PlanetObject) s.obj.spin = v.turn;
    v.handMoons(this.time, s.moons);
    c.focus.multiplyScalar(s.size).add(s.obj.group.position);
    c.distance *= s.size;
    this.aimed = this.selected;
    this.aimedAt = performance.now();
    this.pace = 0;
    this.lag.copy(c.focus).sub(this.goal(s, c.distance));
    this.lagAt = c.distance;
    this.moonAim = '';
    this.next = null;
    this.systemSaved = null;
    this.setMode('system');
    v.close();
    this.fade.release(1, 380);
  }

  /** The planet to head for: see `zoomGoal`. With nothing near, back to the one seen last, or else the Earth, or the first. */
  private nearestPlanet(x: number, y: number): number {
    const rect = this.host.canvas.getBoundingClientRect();
    [x, y] = [x - rect.left, y - rect.top];
    const earth = this.model?.solar ? this.slots.findIndex((s) => s.p.name === 'Earth') : 0;
    const star = this.tmp.set(0, 0, 0).project(this.camera);
    return zoomGoal(this.slots.map((s) => ({ ...s.screen, front: s.screen.front && !lowOrbit(s.p.small?.craft), small: !!s.p.small })), x, y, {
      aimed: this.aimed,
      fixed: this.fixed,
      fallback: this.selected >= 0 ? this.selected : earth < this.slots.length ? earth : -1,
      // the zoom that led here was meant for the star
      atStar: Math.hypot(this.aimedFrom.x - rect.left - x, this.aimedFrom.y - rect.top - y) < 24 || Math.hypot((star.x * 0.5 + 0.5) * rect.width - x, (0.5 - star.y * 0.5) * rect.height - y) < 40,
    });
  }

  /** Slide the view over to the planet being zoomed in on. Returns how fast time may run meanwhile. */
  private follow(dt: number, c: Controls): number {
    if (c.travelling || this.busy) return 1;
    c.distance = Math.min(FAR_OUT * 1.1, c.distance);
    if (c.heading) this.letGo(); // flying about by hand
    const s = this.slots[this.aimed];
    // everything stands still while a planet is being headed for
    this.pace += ((s ? 0 : 1) - this.pace) * (1 - Math.exp(-dt * 7));
    if (!s) {
      if (c.focus.lengthSq() < this.starR ** 2) c.distance = Math.max(c.distance, this.starR * 1.9); // not into the star
      if (!c.heading) c.focus.multiplyScalar(Math.exp(-dt * 3));
      return this.pace;
    }
    // what is still to catch up shrinks with the distance as well, or a quick zoom to something small would lose sight of it
    this.lag.multiplyScalar(Math.exp(-dt * 4) * Math.min(1, c.distance / this.lagAt));
    this.lagAt = c.distance;
    c.focus.copy(this.goal(s, c.distance)).add(this.lag);
    if (this.pace < 0.02) {
      this.pace = 0;
      if (c.floor > 0) void this.prepareBody(this.aimed, '');
      if (c.floor > 0 && this.next?.ready && c.distance <= c.floor * 1.03) this.queued = () => this.slipToPlanet(c, s);
    }
    return this.pace;
  }

  /** The same around a planet, toward one of its moons. */
  private followMoon(dt: number, c: Controls): void {
    const v = this.planetView;
    v.moonsHeld = !!this.moonAim;
    this.lag.multiplyScalar(Math.exp(-dt * 4));
    if (!this.moonAim) {
      if (!c.travelling) c.focus.copy(this.lag);
      c.distance = Math.min(v.maxDistance, Math.max(v.minDistance, c.distance));
      return;
    }
    const size = v.moonPlace(this.moonAim, this.tmp);
    const end = size * MOON_AT;
    c.focus.copy(this.tmp).multiplyScalar(1 - sideways(c.distance, end * LEAVE_AT, this.moonFar)).add(this.lag);
    // around the planet, not through it
    c.update(0);
    const eye = this.tmp.copy(this.camera.position);
    const clear = Math.min(v.viewDistance, 1.35);
    const in_ = eye.length();
    if (in_ < clear) c.focus.add(eye.multiplyScalar(clear / Math.max(in_, 1e-6) - 1));
    if (this.busy || c.floor !== end) return;
    void this.prepareBody(this.selected, this.moonAim);
    if (!this.next?.ready || c.distance > end * 1.03) return;
    const moon = this.moonAim;
    this.queued = () => this.take(c, () => {
      v.moonPlace(moon, this.tmp);
      c.focus.sub(this.tmp).divideScalar(size);
      c.distance /= size;
      this.lag.copy(c.focus);
      this.moonAim = '';
      this.select(this.selected, moon);
    });
  }

  // --- internals ---------------------------------------------------------------------------------

  private build(model: SystemModel): void {
    this.model = model;
    this.scene.background = null;
    this.root = new Group();
    this.scene.add(this.root);
    this.lightCol = lightColor(model.star.teff);
    const starR = starDisplayRadius(model.star.radiusSun);
    this.star = new StarGlow(teffColor(model.star.teff), starR, starR * 4.5);
    this.starR = this.starDrawn = starR;
    this.root.add(this.star.group);
    const sizes = planetDisplayRadii(model.planets);
    const ways_ = roomy(model.planets.map((p) => orbitDisplayRadius(p.drawA)), sizes, starR, model.planets.map((p) => p.ecc ?? 0));
    let outer = 3;
    this.labels.hidden = true;
    const small = model.solar ? LITTLE_ONES.map(smallToSys) : [];
    this.slots = [...model.planets, ...small].map((p, i) => {
      if (p.small) return this.smallSlot(p, p.small, i);
      const A = ways_[i];
      outer = Math.max(outer, A * (1 + (p.ecc ?? 0)));
      const obj = new PlanetObject(p.cls, p.seed, { solarName: model.solar ? p.name : undefined, segments: 48, detail: 0 });
      obj.group.scale.setScalar(sizes[i]);
      this.root.add(obj.group);
      const orbit = this.orbitLine(A, p.ecc ?? 0, p.orbitKnown);
      this.root.add(orbit);
      const label = nameEl('div', model.generated ? 'sys-label gen' : 'sys-label', p.name);
      this.labels.append(label);
      const li = this.planetListItem(p, i);
      const moons = model.solar ? moonOrbits(p.name, 6371 * (p.radiusE ?? 1)) : [];
      return { p, obj, orbit, tail: null, A, size: sizes[i], label, li, moons, room: 1, screen: { x: 0, y: 0, r: 0, real: 0, front: false } };
    });
    this.outer = outer;
    const ways = this.slots.filter((s) => s.A > 0);
    for (const s of ways) s.room = Math.min(...ways.map((q) => (q === s ? s.A : Math.abs(q.A - s.A))));
    const dots = this.slots.reduce((n, s) => n + s.moons.length, 0);
    this.moonDots = dots ? new InstancedMesh(this.moonGeo, this.moonMat, dots) : null;
    if (this.moonDots) {
      this.moonDots.frustumCulled = false; // they are spread all over
      this.root.add(this.moonDots, this.nearMoons.group);
    }
    // tall screens need more distance to fit the orbits' width
    this.overview = Math.min(FAR_OUT / 3, (outer * 1.75 + 1) * Math.max(1, (0.85 * window.innerHeight) / Math.max(1, window.innerWidth)));
    const jupiter = model.solar ? model.planets.find((p) => p.name === 'Jupiter') : undefined;
    if (jupiter) {
      this.belts = new Belts(jupiter.phase, (2 * Math.PI) / jupiter.drawP, this.host.renderer.getPixelRatio());
      this.root.add(this.belts.points);
    }
    const starLabel = nameEl('div', 'sys-label star', model.mark);
    starLabel.dataset.star = '1';
    this.labels.append(starLabel);
    // time: the innermost planet goes round in ~10 s at the default speed
    const minP = Math.min(...model.planets.map((p) => p.drawP), Infinity);
    this.baseSpeed = Number.isFinite(minP) ? minP / 10 : 1;
    this.simDays = 0;
    this.slider.value = '50';
    this.setSpeedFromSlider();
    this.buildUi(model);
    this.systemSaved = null;
    this.hovered = this.aimed = -1;
    this.select(-1);
    this.fixed = -1;
    this.placePlanets(0);
  }

  /** All the planets in view. */
  private frameSystem(along?: Vector3): void {
    this.controls?.setView(new Vector3(), this.overview, along ? along.clone().setY(Math.min(-0.3, along.y)) : new Vector3(0.15, -0.5, -1));
    this.aimed = -1;
  }

  private smallSlot(p: SysPlanet, b: SmallBody, i: number): PlanetSlot {
    const size = b.craft ? smallKm(b) * KM : EARTH_R * worldSize(smallKm(b) / 6371);
    const obj = b.craft
      ? new CraftObject(b, false)
      : b.round
      ? new PlanetObject(p.cls, p.seed, { solarName: b.name, segments: 32, detail: 0, moon: true })
      : new RockObject(b, 32);
    if (b.round && b.shape) obj.body.scale.set(...b.shape);
    obj.group.scale.setScalar(size);
    const pts: number[] = [];
    const v = new Vector3();
    for (const q of smallBodyPath(b)) pts.push(...squeeze(q, v).toArray());
    const g = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(pts, 3));
    const orbit = new Line(g, new LineBasicMaterial({ color: ORBIT_COLOR, transparent: true, opacity: orbitOpacity(p), depthWrite: false }));
    orbit.visible = orbitOpacity(p) > 0;
    const tail = hasTail(b) ? new CometTail(b.name === 'Hale–Bopp' ? 3.4 : 2.2, 0.16, 0.1, 420, 0.004) : null;
    if (tail) this.root.add(tail.points);
    this.root.add(obj.group, orbit);
    const label = el('div', 'sys-label small', b.name);
    this.labels.append(label);
    return { p, obj, orbit, tail, A: 0, size, label, li: this.planetListItem(p, i), moons: [], room: 1, screen: { x: 0, y: 0, r: 0, real: 0, front: false } };
  }

  private orbitLine(A: number, e: number, known: boolean): LineLoop {
    const n = 256;
    const pts: number[] = [];
    const ecc = Number.isFinite(e) ? Math.min(Math.max(e, 0), 0.97) : 0;
    const B = A * Math.sqrt(1 - ecc * ecc);
    for (let k = 0; k < n; k++) {
      const E = (k / n) * Math.PI * 2;
      pts.push(A * (Math.cos(E) - ecc), 0, B * Math.sin(E));
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pts, 3));
    const m = new LineBasicMaterial({
      color: ORBIT_COLOR,
      transparent: true,
      opacity: known ? 0.3 : 0.14,
      depthWrite: false,
    });
    return new LineLoop(g, m);
  }

  /** Pixels on the canvas per unit of tan(angle) from the middle of the view. */
  private pxScale(): number {
    return this.host.canvas.height / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
  }

  private readonly dotAt = new Matrix4();
  private readonly turnNow = new Quaternion();
  private placePlanets(dt: number): void {
    // the grains never get smaller than a pixel, so they dim as they draw together
    // seen from low down the whole belt lies in one narrow band, so each rock is fainter there
    const away = this.camera.position.length();
    const steep = between(Math.abs(this.camera.position.y) / away, 0.04, 0.45);
    // beside a world the sky has to be the one you saw from its air: no rocks in front of the stars
    const open = this.ship.on ? between(this.ship.gap, 1, 9) : 1;
    this.belts?.update(this.simDays, open * this.seen * Math.min(1, this.overview / away) ** 1.5 * (0.35 + 0.65 * steep));
    let moon = 0;
    const home = this.slots.find((s) => s.p.name === 'Earth');
    const earth = home?.obj.group.position;
    const perPx = this.host.renderer.getPixelRatio() / this.pxScale(); // how wide a pixel is, one unit away
    for (const s of this.slots) {
      const at = s.obj.group.position;
      const near = s.p.small?.craft?.nearEarthKm;
      if (near && earth) {
        // the planets come first, so the Earth is where it belongs already
        const low = lowOrbit(s.p.small?.craft);
        const invented = !!s.p.small?.craft?.invented;
        const hangs = invented && this.ship.on ? this.stationSpot : null; // where you saw it from the ground
        if (hangs) at.copy(hangs).applyQuaternion(home!.obj.body.getWorldQuaternion(this.turnNow)).multiplyScalar(EARTH_R).add(earth);
        else if (invented) stationPlace(this.arrival(home!).viewDir, at).multiplyScalar(EARTH_R).add(earth);
        else at.copy(earth).addScaledVector(this.tmp.copy(earth).normalize(), tuck(EARTH_R + near * KM, home!.room));
        s.obj.group.visible = !low && !(invented && (this.cruise.on || this.battle.on || this.waiting || home!.screen.real < 12));
      } else if (s.p.small) {
        const au = smallBodyAt(s.p.small, this.simDays);
        squeeze(au, at);
        if (s.tail) {
          const before = squeeze(smallBodyAt(s.p.small, this.simDays - 2), this.tmp).sub(at).normalize();
          s.tail.points.position.copy(at);
          s.tail.update(at.clone().normalize(), before, Math.hypot(...au), this.time, this.pxScale());
        }
      } else {
        const M = s.p.phase + (2 * Math.PI * this.simDays) / s.p.drawP;
        const [x, y] = orbitPoint(s.A, s.p.ecc ?? 0, M);
        at.set(x, 0, -y); // anticlockwise seen from the north, as they really go
      }
      this.tmp.copy(at).negate();
      const away = this.camera.position.distanceTo(at);
      s.obj.group.scale.setScalar(dotRadius(s.size, leastPx(s.p) * perPx, away, this.overview, this.seen));
      // a mere dot is lit from your side too: its night side would be a hole in the stars
      const dot = between(s.obj.group.scale.x / s.size, 1.2, 4);
      if (dot > 0) this.tmp.normalize().lerp(this.way.copy(this.camera.position).sub(at).normalize(), 0.62 * dot);
      s.obj.setLight(this.tmp, this.lightCol);
      s.obj.update(dt, this.time, this.ship.on ? 0 : this.flying ? 0.04 : 0.4);
      if (s.obj instanceof CraftObject && s.obj.group.visible) {
        const px = s.size / (perPx * away);
        if (this.ship.on && this.stationSpot && s.p.small?.craft?.invented) s.obj.stand(this.stationTurn);
        else if (px > 5) s.obj.face(this.arrival(s).viewDir);
        s.obj.fit(px, () => mirrorSpace(this.host.renderer, () => this.host.skyFrom(this.site)), (o) => this.warm(o));
      }
      const near2 = s.moons.length > 0 && this.nearMoons.planet === s.p.name;
      const plane = s.p.name === 'Earth' ? MOON_PLANE : s.obj.group.quaternion;
      for (const [k, o] of s.moons.entries()) {
        const a = o.phase - this.time * o.rate;
        const dot = this.tmp.set(Math.cos(a) * o.orbit, 0, Math.sin(a) * o.orbit).applyQuaternion(plane).multiplyScalar(s.size).add(s.obj.group.position);
        // at least a pixel or so wide, however far away
        const size = near2 ? 0 : Math.max(o.size * s.size, dotRadius(0, perPx * 1.4, this.camera.position.distanceTo(dot), this.overview, this.seen));
        if (near2) this.nearMoons.place(k, dot, Math.max(o.size * s.size, this.camera.position.distanceTo(dot) * perPx * 1.5), o.size * s.size, plane, a, dt, this.time);
        this.moonDots!.setMatrixAt(moon++, this.dotAt.makeScale(size, size, size).setPosition(dot));
      }
    }
    if (this.moonDots) this.moonDots.instanceMatrix.needsUpdate = true;
  }

  /** Swap a planet's dots for its real moons when it comes close. */
  private watchMoons(): void {
    if (!this.model?.solar) return;
    let big: PlanetSlot | null = null;
    // whose moons fill most of the view: among them the planet itself may be behind you, or smaller than another one far away
    let most = 0;
    for (const s of this.slots) {
      if (!s.moons.length || s.screen.real < MOONS_FROM_PX) continue;
      const wide = (s.moons[s.moons.length - 1].orbit * s.size) / this.camera.position.distanceTo(s.obj.group.position);
      const fills = Math.min(1, wide) * s.screen.real * (s === this.slots[this.aimed] ? 8 : 1); // the one you are heading for first
      if ((s.screen.front || wide > 0.7) && fills > most) [most, big] = [fills, s];
    }
    if (big) void this.nearMoons.show(big.p.name, big.moons, this.lightCol, (n) => this.loadMaps(n), (o) => this.warm(o));
    else if (this.nearMoons.planet && (this.slots.find((s) => s.p.name === this.nearMoons.planet)?.screen.real ?? 0) < MOONS_FROM_PX * 0.7) this.nearMoons.clear();
  }

  private updateLabels(w: number, h: number): void {
    const cam = this.camera;
    cam.updateMatrixWorld();
    const pxPerUnit = h / 2 / Math.tan((cam.fov * Math.PI) / 360);
    const edge = this.flying ? 0 : sidebarEdge();
    const placed: Box[] = edge ? [[-1e5, -1e5, edge, 1e5]] : []; // no name goes under the sidebar
    const rank = (i: number): number => (i === this.hovered ? -2 : i === this.selected ? -1 : i);
    const near = this.controls ? this.controls.distance < this.outer * 1.2 : false;
    const order = this.slots.map((_, i) => i).sort((a, b) => rank(a) - rank(b));
    for (const s of this.slots) {
      const v = this.tmp.copy(s.obj.group.position).project(cam);
      const dist = cam.position.distanceTo(s.obj.group.position);
      const front = v.z < 1 && !this.ship.hides(s.obj.group.position);
      const x = (v.x * 0.5 + 0.5) * w;
      const y = (-v.y * 0.5 + 0.5) * h;
      const real = (s.size * pxPerUnit) / dist;
      s.screen = { x, y, r: (s.obj.group.scale.x * pxPerUnit) / dist, real, front };
    }
    let sun: { x: number; y: number; r: number } | null = null;
    const starLabel = this.labels.querySelector<HTMLElement>('[data-star]');
    if (starLabel) {
      const v = this.tmp.set(0, 0, 0).project(cam);
      const r = (this.starDrawn * pxPerUnit) / cam.position.length();
      const [sx, sy] = [(v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h];
      // where the mark of a picked star has its name, out in the galaxy
      const [x, y] = [sx + Math.max(26, r * 1.5 + 10), sy - 10];
      sun = { x: sx, y: sy, r: Math.max(8, r * 1.3) };
      starLabel.style.display = v.z < 1 && x > edge ? '' : 'none';
      starLabel.style.transform = `translate(${x}px, ${y}px)`;
      if (v.z < 1) placed.push([x, y, x + starLabel.textContent!.length * 8, y + 20]);
    }
    // a name never lies on a planet or on another name: it goes to the other side of its own body, or away
    const discs = this.slots.filter((s) => s.screen.front && (!s.p.small || s.screen.r > 14)).map((s): { x: number; y: number; r: number } => s.screen);
    if (sun) discs.push(sun);
    const own = discs.length;
    discs.push(...this.nearMoons.discs);
    const spot = (q: { x: number; y: number; r: number }, text: string, around = false): Box | null => {
      const wide = text.length * 7.2;
      // right, left and, for planets in a crowd, below, above and slanting to the right
      const places = [[q.x + q.r + 6, q.y - 8], [q.x - q.r - 6 - wide, q.y - 8], ...(around ? [[q.x - wide / 2, q.y + q.r + 3], [q.x - wide / 2, q.y - q.r - 19], [q.x + 3, q.y + q.r + 1], [q.x + 3, q.y - q.r - 17]] : [])];
      for (const [x, y] of places) {
        const b: Box = [x, y, x + wide, y + 16];
        if (!discs.some((d) => d !== q && onDisc(b, d)) && !placed.some((o) => meets(b, o))) return b;
      }
      return null;
    };
    for (const i of order) {
      const s = this.slots[i];
      const { x, y, r, front } = s.screen;
      const box = front ? spot(s.screen, s.p.name, !s.p.small) : null;
      // from far out only the planets, comets and visitors are named
      const low = !s.obj.group.visible; // hidden by the Earth's own dot
      const minor = low || (s.p.small && this.ship.on) || (s.p.small && !near && !s.p.small.craft?.away && s.p.small.kind !== 'visitor' && s.p.small.kind !== 'comet');
      const show = front && !this.battle.on && !this.cruise.smash.gone(s.p.name) && (rank(i) < 0 || (!!box && !minor));
      s.label.style.display = show ? '' : 'none';
      if (show) {
        const at = box ?? [x + r + 6, y - 8, x + r + 6 + s.p.name.length * 7.2, y + 8];
        placed.push(at);
        const middle = at[1] !== y - 8 && at[0] < x;
        const left = !middle && at[0] < x; // then it ends beside the body, however wide the letters are
        s.label.style.transform = `translate(${middle ? x : left ? x - r - 6 : at[0]}px, ${at[1]}px)${middle ? ' translateX(-50%)' : left ? ' translateX(-100%)' : ''}`;
        s.label.classList.toggle('hover', i === this.hovered);
        s.label.classList.toggle('selected', i === this.selected);
        s.label.classList.toggle('far', i === this.selected && !!s.p.small?.craft?.away);
      }
    }
    discs.length = own;
    this.watchMoons();
    const home = this.slots.find((s) => s.p.name === this.nearMoons.planet);
    if (home) {
      const far = cam.position.distanceTo(home.obj.group.position);
      let behind = false;
      this.nearMoons.name((at, size) => {
        const d = cam.position.distanceTo(at);
        behind = d > far;
        const v = this.tmp.copy(at).project(cam);
        return { x: (v.x * 0.5 + 0.5) * w, y: (0.5 - v.y * 0.5) * h, r: (size * pxPerUnit) / d, front: v.z < 1 && !this.ship.hides(at) };
      }, (q) => behind && Math.hypot(q.x - home.screen.x, q.y - home.screen.y) < home.screen.r, this.hoveredMoon, (q, name) => {
        const b = spot(q, name);
        if (b) placed.push(b);
        return b && (b[0] < q.x ? 'left' : 'right');
      });
    }
    this.placeRing(this.hoverRing, this.hovered === this.selected ? undefined : this.slots[this.hovered], 5);
    this.placeRing(this.selectRing, this.slots[this.selected], 7);
  }

  private placeRing(ring: HTMLElement, s: PlanetSlot | undefined, gap: number): void {
    ring.hidden = !s?.screen.front;
    if (!s || ring.hidden) return;
    const r = Math.max(4 + gap, s.screen.r + gap);
    ring.style.width = ring.style.height = `${2 * r}px`;
    ring.style.transform = `translate(${s.screen.x - r}px, ${s.screen.y - r}px)`;
  }

  /** Mark planet `i` (-1: none) in the list and on its orbit. */
  private select(i: number, moon = ''): void {
    this.selected = i;
    this.selectedMoon = moon;
    this.slots.forEach((s, k) => {
      const on = k === i;
      const m = s.orbit.material as LineBasicMaterial;
      m.color.setHex(on ? SELECTED_COLOR : ORBIT_COLOR);
      m.opacity = s.orbit.userData.opacity = on ? 0.8 : orbitOpacity(s.p);
      s.orbit.visible = m.opacity > 0;
      s.li.classList.toggle('open', on);
      s.li.querySelectorAll('button').forEach((b) => {
        if (on && (b.dataset.moon ?? '') === moon) b.setAttribute('aria-current', 'true');
        else b.removeAttribute('aria-current');
      });
    });
    const fold = this.slots[i]?.li.closest('details');
    if (fold) fold.open = true;
    if (i >= 0) this.slots[i].li.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }

  private pickPlanet(clientX: number, clientY: number): number {
    const rect = this.host.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best = -1;
    let bestD = Infinity;
    this.slots.forEach((s, i) => {
      if (!s.screen.front || lowOrbit(s.p.small?.craft)) return;
      const d = Math.hypot(s.screen.x - x, s.screen.y - y);
      // a planet wins over a small body next to it
      if (d < Math.max(14, s.screen.r + 6) && d < bestD - (s.p.small ? 3 : 0)) {
        best = i;
        bestD = d;
      }
    });
    return best;
  }

  /** The names of the stars have come: call this one by its own. */
  rename(named: (name: string) => string): void {
    const m = this.model;
    if (m) Object.assign(m, { title: named(m.title), mark: named(m.mark), star: { ...m.star, name: named(m.star.name) } });
  }

  /** A moon in the system view, or ''. */
  private pickNearMoon(e: PointerEvent): string {
    const rect = this.host.canvas.getBoundingClientRect();
    return this.nearMoons.at(e.clientX - rect.left, e.clientY - rect.top);
  }

  private pickMoon(e: PointerEvent): string | null {
    const rect = this.host.canvas.getBoundingClientRect();
    return this.planetView.pick(e.clientX - rect.left, e.clientY - rect.top);
  }

  private buildUi(model: SystemModel): void {
    const st = model.star;
    const bits: string[] = [];
    if (st.spect) bits.push(`type ${st.spect}`);
    else if (st.teff !== null) bits.push(`probably type ${spectralClassFromTeff(st.teff)}`);
    if (st.teff !== null) bits.push(`${st.teffEst && !model.generated ? 'about ' : ''}${Math.round(st.teff)} K`);
    const nodes: HTMLElement[] = [this.backBtn, nameEl('h2', '', model.title)];
    if (bits.length) nodes.push(el('p', 'lead', `Star: ${bits.join(', ')}`));
    if (model.generated) nodes.push(el('p', 'invented', 'This star and its planets are invented.'));
    if (this.slots.length) {
      const fly = el('button', 'primary', 'Fly the Death Star');
      fly.addEventListener('click', () => {
        fly.blur();
        void this.flyStation();
      });
      const box = el('div', 'actions system-only');
      const fight = el('button', '', 'Space battle');
      fight.addEventListener('click', () => {
        fight.blur();
        void this.startBattle();
      });
      const own = el('button', '', 'Fly your ship');
      own.addEventListener('click', () => {
        own.blur();
        void this.flyShip();
      });
      box.append(own, fly, fight);
      nodes.push(box);
    }
    nodes.push(el('h3', '', model.planetsText.replace(' (generated)', '')));
    if (this.slots.length) {
      const list = el('ul', 'sys-planets');
      for (const s of this.slots) if (!s.p.small) list.append(s.li);
      const time = el('label', 'time system-only');
      time.append(el('span', '', 'Speed'), this.slider, this.speedOut);
      const more = SMALL_GROUPS.map(([title, kinds]) => {
        const d = el('details', 'more small-list');
        const ul = el('ul', 'sys-planets');
        for (const s of this.slots) if (s.p.small && kinds.includes(s.p.small.kind)) ul.append(s.li);
        d.append(el('summary', '', title), ul);
        return ul.childElementCount ? d : null;
      }).filter((d) => d !== null);
      nodes.push(list, ...more, time);
    }
    nodes.push(el('p', 'hint system-only', model.solar ? `${SCALE_NOTE} Paths are real, but nothing is where it is today. The dots in the belts are invented.` : STAR_NOTE));
    this.ui.replaceChildren(...nodes);
    this.ui.scrollTop = 0;
  }

  private planetListItem(p: SysPlanet, i: number): HTMLElement {
    const li = el('li');
    const b = el('button');
    b.append(nameEl('span', '', p.name));
    const solarType = this.model?.solar ? solarTypeLabel(p.name) : null;
    const moons = this.model?.solar ? moonsOf(p.name) : [];
    const more = moons.length ? `, ${moons.length} moon${moons.length > 1 ? 's' : ''}` : '';
    b.append(el('span', 'type', p.small ? p.small.size.replace(/^(about|probably) /, '') : (solarType ?? PLANET_CLASS_LABELS[p.cls].replace(' (little known)', '')).replace(more ? / planet$/ : '', '') + more));
    b.addEventListener('click', () => void this.openPlanet(i));
    b.addEventListener('pointerenter', () => (this.hovered = i));
    b.addEventListener('pointerleave', () => (this.hovered = -1));
    li.append(b);
    if (moons.length) {
      const ul = el('ul', 'moons');
      for (const m of moons) {
        const mb = el('button', '', m.name);
        mb.dataset.moon = m.name;
        mb.addEventListener('click', () => void this.openPlanet(i, m.name));
        const mli = el('li');
        mli.append(mb);
        ul.append(mli);
      }
      li.append(ul);
    }
    return li;
  }

  /** Moons whose maps the planet view needs, or the moon itself. */
  private mapNames(i: number, moon: string): string[] {
    return moon ? [moon] : this.model?.solar ? moonsOf(this.slots[i].p.name).map((m) => m.name) : [];
  }

  /** Direction to the star, and the direction the camera looks in on arrival: day side at about 3/4 phase, from a little above. */
  private arrival(s: PlanetSlot): { toStar: Vector3; viewDir: Vector3 } {
    const pos = s.obj.group.position;
    const toStar = pos.lengthSq() > 0 ? pos.clone().negate().normalize() : new Vector3(-1, 0.1, 0.3).normalize();
    // dishes look back at the Earth and the Sun, so spacecraft are best seen from there
    const viewDir = toStar.clone().applyAxisAngle(new Vector3(0, 1, 0), s.p.small?.craft?.away || s.p.name === 'Tesla Roadster' ? 0.6 : 1.2);
    viewDir.y += 0.25;
    return { toStar, viewDir: viewDir.negate() };
  }

  private planetArgs(i: number, moonName: string): Parameters<PlanetView['open']> {
    const s = this.slots[i];
    const { toStar, viewDir } = this.arrival(s);
    const at = s.obj.group.position;
    const moon = MOONS.find((m) => m.name === moonName);
    // the other planets stand where they stood in the system, measured by the one being visited
    const unit = 1 / (s.size * (s.moons.find((o) => o.moon === moon)?.size ?? 1));
    const others = lowOrbit(s.p.small?.craft) || s.p.small?.craft?.nearEarthKm ? [] : this.slots
      .filter((q) => q !== s && !q.p.small && !this.cruise.smash.gone(q.p.name))
      .map((q) => ({ p: q.p, at: q.obj.group.position.clone().sub(at).multiplyScalar(unit), size: q.size * unit, toStar: q.obj.group.position.clone().negate() }));
    return [this.model!, s.p, toStar, this.lightCol, viewDir, moon, { others, sun: this.starR / Math.max(this.starR * 1.4, at.length()) }];
  }

  private setSpeedFromSlider(): void {
    this.speed = sliderSpeed(Number(this.slider.value), this.baseSpeed);
    this.speedOut.textContent = speedText(this.speed);
  }

  /** Show the planet view. `ready`: its scene has been built already. */
  private async enterPlanet(i: number, moonName = '', ready = false): Promise<void> {
    this.select(i, moonName);
    this.told(i);
    if (!ready) {
      await this.loadMaps(this.mapNames(i, moonName));
      this.planetView.open(...this.planetArgs(i, moonName));
    }
    if (this.controls) {
      if (!this.systemSaved) this.saveSystemCamera();
      this.controls.setView(new Vector3(), this.planetView.viewDistance, this.arrival(this.slots[i]).viewDir);
    }
    this.aimedAt = performance.now();
    this.planetView.showPanel();
    this.hovered = -1;
    this.setMode('planet');
  }

  /** Back out from the planet: the system view takes over close to it, then the camera returns to where it was. */
  private async leavePlanet(): Promise<void> {
    this.busy = true;
    const c = this.controls;
    const saved = this.systemSaved;
    const slot = this.slots[this.selected];
    try {
      this.speed = 0;
      await this.swap(this.selectedMoon ? 0.85 : 1, () => {
        this.planetView.close();
        if (c && slot) {
          c.cancelFlight();
          c.focus.copy(slot.obj.group.position);
          c.distance *= slot.size;
        }
        this.setMode('system');
      });
      this.systemSaved = null;
      if (c && saved) {
        const cp = Math.cos(saved.pitch);
        const dir = new Vector3(cp * Math.sin(saved.yaw), Math.sin(saved.pitch), cp * Math.cos(saved.yaw)).negate();
        // free to click and turn again while the camera settles
        void c.flyTo(saved.focus, saved.distance, 1200, dir).then(() => {
          if (!this.busy) this.setSpeedFromSlider();
        });
      } else this.setSpeedFromSlider();
    } finally {
      this.busy = false;
    }
  }

  private saveSystemCamera(): void {
    const c = this.controls!;
    this.systemSaved = { focus: c.focus.clone(), distance: c.distance, yaw: c.yaw, pitch: c.pitch };
  }

  private setMode(mode: LocalMode): void {
    this.mode = mode;
    document.body.dataset.view = mode === 'galaxy' ? '' : mode;
    this.ui.hidden = mode === 'galaxy';
    this.ui.hidden ||= mode === 'object' || mode === 'surface';
    this.backBtn.textContent = mode === 'planet' ? 'Back to system' : 'Back to the galaxy';
    this.labels.hidden = mode !== 'system';
    sidebar().scrollTop = 0;
    this.onModeChange?.(mode);
  }

  /** Put away everything but the system itself, which can be entered again. */
  private leave(): void {
    this.ship.stop();
    this.dropGround();
    this.spaceReady = null;
    this.spaceOpen = false;
    this.spaceAsked = 0;
    this.cruise.stop();
    this.battle.stop();
    this.waiting = false;
    this.look();
    this.cruise.smash.mend(this.targets);
    this.voyage.stop();
      this.surface.close();
    this.planetView.close();
    this.spare.close();
    this.objectView.close();
    this.deathView.close();
    this.showView.close();
    this.controls?.dispose();
    this.controls = null;
    this.next = null;
    this.systemSaved = null;
    this.hovered = -1;
    this.select(-1);
    this.fixed = -1;
  }

  /** Take the system apart. */
  private clear(): void {
    if (!this.model) return;
    // these are used again in the next system
    this.root.remove(this.cruise.group, this.cruise.smash.group);
    this.swarm?.dispose();
    this.swarm = null;
    this.targets = [];
    this.scene.remove(this.root);
    this.nearMoons.clear();
    for (const s of this.slots) {
      s.obj.dispose();
      s.tail?.dispose();
    }
    this.belts = null; // its geometry and shader go with the rest of the tree
    this.star?.dispose();
    disposeTree(this.root);
    this.star = null;
    this.slots = [];
    this.labels.replaceChildren(this.hoverRing, this.selectRing);
    this.hoverRing.hidden = this.selectRing.hidden = true;
    this.selected = -1;
    this.model = null;
    this.built = '';
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || (e.target instanceof HTMLInputElement && e.target.type !== 'range')) return;
    this.back();
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (this.flying || e.buttons !== 0 || this.mode === 'object' || this.mode === 'surface') return;
    if (this.mode === 'planet') {
      this.host.canvas.style.cursor = this.pickMoon(e) !== null ? 'pointer' : '';
      return;
    }
    this.hoveredMoon = this.pickNearMoon(e);
    const i = this.hoveredMoon ? -1 : this.pickPlanet(e.clientX, e.clientY);
    this.hovered = i;
    this.host.canvas.style.cursor = i >= 0 || this.hoveredMoon ? 'pointer' : '';
  };

  private readonly onPointerLeave = (): void => {
    this.hovered = -1;
    this.planetView.clearHover();
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.downX = e.clientX;
    this.downY = e.clientY;
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (this.mode === 'galaxy' || this.mode === 'object' || this.mode === 'surface' || e.button !== 0) return;
    if (this.flying) return;
    if (!(Math.hypot(e.clientX - this.downX, e.clientY - this.downY) <= 4)) return;
    if (this.mode === 'planet') {
      const rect = this.host.canvas.getBoundingClientRect();
      if (this.planetView.clickSatellite(e.clientX - rect.left, e.clientY - rect.top)) return;
      const moon = this.pickMoon(e);
      if (moon !== null) {
        this.host.canvas.style.cursor = '';
        if (moon === 'Death Star') {
          void this.goToBody(moon);
          return;
        }
        // seen from a spacecraft, the Earth and the Moon are somewhere else to go
        const earth = this.slots[this.selected]?.p.small?.craft ? this.slots.findIndex((s) => s.p.name === 'Earth') : -1;
        void this.openPlanet(earth >= 0 ? earth : this.selected, moon);
      }
      return;
    }
    const moon = this.pickNearMoon(e);
    const i = moon ? this.slots.findIndex((s) => s.p.name === this.nearMoons.planet) : this.pickPlanet(e.clientX, e.clientY);
    if (i >= 0) {
      this.host.canvas.style.cursor = '';
      void this.openPlanet(i, moon);
    } else if (!this.busy) {
      // a click on nothing lets go of what was picked
      this.letGo();
      this.select(-1);
      this.told(-1);
    }
  };
}
