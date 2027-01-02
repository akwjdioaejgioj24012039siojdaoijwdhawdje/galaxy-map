import { isBarred } from '../gen/hidden';
import type { PadState } from '../ui/gamepad';
import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  AdditiveBlending,
  Color,
  ConeGeometry,
  CustomBlending,
  DepthTexture,
  DoubleSide,
  Euler,
  Group,
  IcosahedronGeometry,
  Matrix3,
  Matrix4,
  Mesh,
  NearestFilter,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  PerspectiveCamera,
  Quaternion,
  RingGeometry,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  UnsignedIntType,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type CubeTexture,
  type IUniform,
  type Object3D,
  Texture,
  type WebGLRenderer,
} from 'three';
import { airOf, AIR_TEXT, gravityOf, massFromSize, terrainOf, type Air, type RGB, type Terrain } from '../data/ground';
import { actual, climateOf, earthClimate, isDesert, type Climate, type WeatherMode } from '../data/weather';
import { Newsroom, sunHour, wordFor, type Now } from '../live/now';
import type { Moon } from '../data/moons';
import { EARTH_PLACES, earthPlace } from '../data/places';
import { type WorldPlace, WORLD_PLACES, worldPlace, type World } from '../data/worldPlaces';
import type { GlobeMap } from '../data/globe';
import type { City } from './city';
import { mulberry32 } from '../gen/rng';
import type { InfoRow } from '../ui/infoPanel';
import { el, factNodes, sidebar } from '../ui/plain';
import { nameEl, siteKey } from '../ui/names';
import { Flight, STANCE, type FlightState } from './flight';
import { HeightMap } from './heightMap';
import { noiseVolumeSmooth } from './noiseTexture';
import { planetLook, PlanetObject } from './planetMaterial';
import { Motes, motesFor } from './motes';
import { Plants } from './plants';
import type { Post } from './post';
import { ShipModel } from './ship';
import { Cockpit, Gaze, keepSeat, savedSeat } from './cockpit';
import { keepShip, savedShip, SHIPS, type ShipDesign } from './ships';
import { BEAM_AIR_F, BEAM_AIR_V } from './shipShaders';
import { Trails } from './trails';
import { solarMap } from './solarMaps';
import { leafSheet } from './leaves';
import { AIR_F, DECK_F, DECK_V, DEPTH_F, DEPTH_V, GROUND_F, GROUND_V, LIQUID_F, LIQUID_V, ROCKS_F, ROCKS_V, SKY_V, STARS_F } from './surfaceShaders';
import type { SysPlanet, SystemModel } from './systemView';
import { compact, Herd, type Member } from './herd';
import { styleOf } from './cityStyle';
import { CITY_F, CITY_V } from './cityShaders';
import { hangStation, STATION_F, STATION_V, stationFrom, stationInSky, stationOver } from './stationSky';
import { Skyline, SKYLINE_SHADERS } from './skyline';
import { SUBURB, TownHouses, type Land, type Quarter } from './townHouses';
import { Sight } from './sight';
import { Landers } from './landers';
import { HeightField, LEVELS, TileField } from './terrain';
import { EarthField, earthTerrain } from './earthField';
import { GlobeField, globeTerrain } from './globeField';
import { FAR_TOWNS, live, onlyLive, type LiveMap } from '../live/liveMap';
import { breath, compileAhead, drawAhead, holdPrograms } from './readiness';
import { LiveTowns } from '../live/liveTowns';
import { lookOf } from '../live/lands';
import { bearing, distance, type EarthMap, type Geo, placesNear, type Patch } from '../data/earth';
import { far, type Seen } from '../ui/flightHud';
import { aimOf, starsSeen } from '../core/spaceFlight';
import { covered, ECLIPSE_S, ECLIPSE_STAGES, MOON_SIZE, moonPath } from '../core/eclipse';
import type { SkyGuide } from '../data/nightSky';
import { SkyLabels } from '../ui/skyLabels';
import { loadFlights, type Flights } from '../data/planes';
import { Traffic } from './traffic';
import { Weather } from './weather';

const EYE = 1.75; // m
const SUN_FROM_EARTH = 0.00465; // angular radius, rad
const AU_PER_RSUN = 0.00465047;
const FOV = 62;
const SHADOW_HALF = 88; // m
const ROCK_CELL = 15;
const ROCK_REACH = 9; // cells
const MAX_ROCKS = 5200;

/** Everything about a body that its ground needs. */
const news = new Newsroom();
const NOW_KEY = 'galaxy-map.now';
const wantsNow = (): boolean => {
  try {
    return localStorage.getItem(NOW_KEY) === 'on';
  } catch {
    return false;
  }
};
const keepNow = (on: boolean): void => {
  try {
    localStorage.setItem(NOW_KEY, on ? 'on' : 'off');
  } catch {
    // private windows forget it
  }
};

/** What hangs round a world, by name: where (from its middle, in its radii), how big, and which way its sun is. */
export type Hung = ReadonlyMap<string, { at: Vector3; size: number; toStar?: Vector3 }>;

export interface Landing {
  model: SystemModel;
  planet: SysPlanet;
  moon?: Moon;
  /** scene directions: to the star, and out of the ground at the place to land */
  toStar: Vector3;
  up: Vector3;
  light: Color;
  /** the body as it hangs in the planet view (gives its axis and which side faces you) */
  body: Object3D;
  /** other bodies in the sky: direction (scene) and true angular radius */
  sky: { name: string; dir: Vector3; angle: number; object: PlanetObject; moon?: boolean; /** not a ball */ odd?: boolean; /** from there to its sun, for what is far from here */ toStar?: Vector3; /** how far off, in any measure */ far?: number }[];
  /** the same as they stand in space now */
  hung?: Hung;
  /** distance to the star now (AU), or null when unknown */
  au: number | null;
  /** the real stars around this place */
  stars: CubeTexture | Texture;
  /** what to point out among them */
  guide: SkyGuide | null;
  /** come in from space at the controls of the ship, instead of standing there */
  byShip?: boolean;
  /** a real place, made ready to walk about in */
  city?: City;
  /** fly in toward this place on the Earth */
  toward?: Geo;
  /** the real Earth around the landing place */
  earth?: { map: EarthMap; patch: Patch };
  /** the same for the real Moon or Mars */
  globe?: { map: GlobeMap; patch: Patch };
  /** with `toward`: how high over the ground the ship comes in, m */
  high?: number;
  /** the sun stands over this meridian of the globe (rad, east): the time of day goes on from where you were before */
  clock?: number;
  /** where the Death Star hangs, in radii of the Earth, in the directions of its globe */
  station?: Vector3;
  /** fly beside this flight, at this time */
  beside?: { flights: Flights; i: number; ms: number };
  /** straight in from space over this very spot: the way the ship flies (scene), and its speed as a share of the fastest */
  enter?: { way: Vector3; go: number };
}

/** the flights, once they are there */
let flights_: Flights | null = null;
let loading: Promise<Flights> | null = null;

/** The land of a real place: its own shape, nothing invented. */
export const cityTerrain = (water: boolean): Terrain => ({ hills: 0, mountains: 0, rough: 0, craters: 0, dunes: 0, terraces: 0, cracks: 0, sea: water ? 0 : null, rocks: 0 });
/** How much farther shadows reach among buildings. */
const CITY_SPAN = 2.6;
/** the picture of near shadows covers more from higher up, in steps, m: span × SHADOW_HALF */
const MOST_SPAN = 11;
/** how high the sky goes over the real Moon and Mars, m, and how fast you get up there, m/s: smaller worlds, so about as many minutes round each */
/** the ground gives way to space at this many times the height of its sky, and takes over there on the way down */
const SPACE_AT = 1.5;
const GLOBE_FLIGHT = { Moon: { ceiling: 30000, fast: 4200 }, Mars: { ceiling: 30000, fast: 6500 } };
const OUTSKIRTS: Quarter = { x: 0, z: 0, radius: 16000, own: SUBURB, people: 3000, town: null };
/** How much of the air's haze lies between someone `y` metres up and the ground, as a share of what it is down there. */
const thinned = (y: number): number => (y > 1 ? (3200 / y) * (1 - Math.exp(-y / 3200)) : 1);
const FAR_HALF = 1700; // m: the coarse picture of all shadows of a city

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Size, gravity and the like of the body being visited. */
export function bodyFacts(p: SysPlanet, moon?: Moon): { name: string; radiusKm: number; gravity: number; guess: boolean } {
  if (moon) return { name: moon.name, radiusKm: moon.radiusKm, gravity: gravityOf(moon.massMoons * 0.0123, moon.radiusKm), guess: false };
  if (p.small) {
    const [n, unit] = /([\d,.]+) (k?m)/.exec(p.small.size)!.slice(1);
    const radiusKm = (Number(n.replace(/,/g, '')) / 2) * (unit === 'm' ? 0.001 : 1);
    const density = p.small.kind === 'comet' ? 0.53 : p.small.kind === 'visitor' ? 0.6 : radiusKm < 1 ? 1.4 : p.small.kind === 'dwarf' && p.small.q > 30 ? 2.2 : 2.6;
    return { name: p.name, radiusKm, gravity: gravityOf(massFromSize(radiusKm, density), radiusKm), guess: true };
  }
  const known = (v: number | null): v is number => v !== null && Number.isFinite(v) && v > 0;
  const radiusE = known(p.radiusE) ? p.radiusE : known(p.massE) ? p.massE ** 0.279 : 1;
  const massE = known(p.massE) ? p.massE : radiusE ** 3.58;
  return { name: p.name, radiusKm: radiusE * 6371, gravity: gravityOf(massE, radiusE * 6371), guess: !(known(p.radiusE) && known(p.massE)) || p.est.includes('massE') || p.est.includes('radiusE') };
}

/** Does this body have ground to stand on? */
export const canLand = (p: SysPlanet, moon?: Moon, solarName?: string): boolean => !isBarred(p) && (!!moon || (!!p.small && !p.small.craft) || (!p.small && planetLook(p.cls, p.seed, solarName).mode === 0));

/** Average colour of a real map around a spot on the body (unit vector in its own frame), 0..1. */
function mapColour(map: Texture, water: Texture | undefined, at: Vector3): { colour: RGB; wet: number } {
  const c = document.createElement('canvas');
  const g = c.getContext('2d', { willReadFrequently: true });
  const img = map.image as HTMLImageElement;
  if (!g || !img?.width) return { colour: [0.5, 0.5, 0.5], wet: 0 };
  c.width = c.height = 16;
  const u = (Math.atan2(at.z, -at.x) / (2 * Math.PI) + 1) % 1;
  const v = Math.acos(Math.min(1, Math.max(-1, at.y))) / Math.PI;
  const read = (t: Texture): number[] => {
    const im = t.image as HTMLImageElement;
    const s = im.width / 160;
    g.drawImage(im, Math.min(im.width - s, u * im.width), Math.min(im.height - s, v * im.height), s, s, 0, 0, 16, 16);
    const d = g.getImageData(0, 0, 16, 16).data;
    const sum = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += d[i + k];
    return sum.map((x) => x / (255 * 256));
  };
  return { colour: read(map) as RGB, wet: water ? read(water)[1] : 0 };
}

const mul = (c: RGB, k: number | RGB): Color => new Color(...(c.map((v, i) => Math.min(1, v * (typeof k === 'number' ? k : k[i]))) as RGB));
const luma = (c: RGB): number => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];

interface Rock extends Member {
  y: number;
  r: number;
}

const SHIP_PICTURES = import.meta.glob<string>('../assets/ships/*.webp', { eager: true, query: '?inline', import: 'default' });
const PULL_KEY = 'mouse-inverted';
const stored = (key: string): boolean => {
  try {
    return localStorage.getItem(key) === 'on';
  } catch {
    return false; // storage is not allowed here
  }
};

/** Does dragging with the mouse pull the view along, instead of pointing where to look? */
export const mousePulls = (): boolean => stored(PULL_KEY);

let panels = 0;

const SHADES = ['uLow', 'uMid', 'uHigh', 'uPeak'] as const;

/** Standing on a planet, moon or asteroid. The ground is invented to fit what is known; the sky is worked out. */
const ceilingOf = (name: string | null, km: number): number => (name === 'Earth' ? 30000 : name === 'Moon' || name === 'Mars' ? GLOBE_FLIGHT[name].ceiling : Math.min(16000, Math.max(900, km * 150)));
/** How high above a world the ground takes over from space, in radii. */
export const brimOf = (name: string | null, km: number): number => (SPACE_AT * ceilingOf(name, km)) / (1000 * (name === 'Earth' || name === 'Moon' || name === 'Mars' ? km : Math.max(3000, km)));

export class SurfaceView {
  readonly camera = new PerspectiveCamera(FOV, 1, 0.08, 600000);
  private readonly skyCamera = new PerspectiveCamera(FOV, 1, 0.1, 2000);
  private readonly sunCamera = new OrthographicCamera(-SHADOW_HALF, SHADOW_HALF, SHADOW_HALF, -SHADOW_HALF, 1, 700);
  private readonly scene = new Scene();
  private readonly casters = new Scene();
  private readonly sky = new Scene();
  private readonly shadow: WebGLRenderTarget;
  /** the whole city's, coarse; drawn again only when the sun or you have moved on */
  private readonly shadowFar: WebGLRenderTarget;
  private readonly farCamera = new OrthographicCamera(-FAR_HALF, FAR_HALF, FAR_HALF, -FAR_HALF, 1, 6000);
  private farKey = '';
  private readonly depthMaterial: ShaderMaterial;
  /** what the water mirrors */
  private readonly mirror = new WebGLRenderTarget(8, 8);
  private readonly mirrorCamera = new PerspectiveCamera(FOV, 1, 0.08, 600000);
  private shoreAt = '';
  private shore = false;
  private beams: Group | null = null;
  private readonly u: Record<string, IUniform>;
  private field: HeightField | null = null;
  private tiles: TileField | null = null;
  private readonly sight = new Sight();
  private rocks: Herd[] = [];
  private readonly rockCells = new Map<string, Rock[]>();
  private landers: Landers | null = null;
  private hues: Color[] | null = null;
  /** how much stronger the sun is where no air takes any of it away */
  private glare = 1;
  private near: Rock[] = [];
  private rockAt = '';
  private liquid: Mesh | null = null;
  private heights: HeightMap | null = null;
  private plants: Plants | null = null;
  private city: City | null = null;
  private closeAt = -1;
  /** the rest of the Earth, when this is the Earth */
  private earth: EarthField | null = null;
  /** the rest of the Moon or Mars, when this is one of them */
  private globe: GlobeField | null = null;
  /** the real world you can fly round here, whichever it is */
  private get round(): EarthField | GlobeField | null {
    return this.earth ?? this.globe;
  }
  /** its map that loads while you fly */
  private get map(): LiveMap | null {
    return this.globe ? this.globe.live : this.earth ? live : null;
  }
  get world(): World | null {
    return this.earth ? 'Earth' : (this.globe?.map.name ?? null);
  }
  /** height of the water here above the sea, m; heights count from the water */
  private level = 0;
  private townsAt: { x: number; z: number } | null = null;
  private weather: Weather | null = null;
  private motes: Motes | null = null;
  private share = 1;
  private turns = 0;
  private landing: Landing | null = null;
  private terrain: Terrain | null = null;
  private materials: ShaderMaterial[] = [];
  private frameOf = new Matrix4();
  private pole = new Vector3();
  private bodies: { object: PlanetObject; dir: Vector3; angle: number; fixed: boolean; moon: boolean; odd: boolean; toStar?: Vector3; dist: number; /** where it is, seen from the middle of this world, and how big; in its radii */ at?: Vector3; size: number }[] = [];
  private shadowKey = '';
  private shadowAt = 0;
  private readonly shadowFrom = new Vector2();
  /** lightning struck; the thunder comes this many seconds later */
  onLightning: ((seconds: number) => void) | null = null;
  /** a foot came down */
  onStep: (() => void) | null = null;
  readonly panel: HTMLElement;
  private readonly stick: HTMLElement;

  // the ship
  private flight: Flight | null = null;
  private ship: ShipModel | null = null;
  private trails: Trails | null = null;
  private readonly spray = new Color(0.9, 0.95, 1);
  private aboard = false;
  private gear = 1;
  /** you look out from the pilot's seat */
  private seat = savedSeat();
  private cockpit: Cockpit | null = null;
  private readonly gaze = new Gaze();
  private seatButton: HTMLButtonElement | null = null;
  private nearAt = { t: 0, text: '' };
  private throttle = 0;
  private air: Air | null = null;
  private deck: { mesh: Mesh; height: number; cover: IUniform<number>; show: IUniform<number> } | null = null;
  /** camera on its way from one place to another: 1 just left .. 0 there */
  private glide = 0;
  private readonly fromEye = new Vector3();
  private readonly fromTurn = new Quaternion();
  private readonly turn = new Quaternion();
  private leaving = false;
  private lead: HTMLElement | null = null;
  /** the mouse pulls the view along, as a finger does, instead of pointing where to look */
  private pull = stored(PULL_KEY);
  private shipButton: HTMLButtonElement | null = null;
  private shipLine: HTMLElement | null = null;
  private where: Text | null = null;
  private saidUntil = 0;

  // the walker
  private readonly pos = new Vector3();
  private readonly vel = new Vector3();
  private yaw = 0;
  private pitch = 0;
  private fov = FOV;
  private fovGoal = FOV;
  private gravity = 9.8;
  private onGround = true;
  private stride = 0;
  private drop = 0;
  private calmWave = 0;
  private hour = 0;
  private readonly keys = new Set<string>();
  private readonly touches = new Map<number, { x: number; y: number }>();
  private readonly push = new Vector2();
  private listening = false;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly canvas: HTMLCanvasElement,
    private readonly onBack: () => void,
  ) {
    this.shadow = new WebGLRenderTarget(2048, 2048, { minFilter: NearestFilter, magFilter: NearestFilter, depthTexture: new DepthTexture(2048, 2048, UnsignedIntType) });
    this.shadowFar = new WebGLRenderTarget(2048, 2048, { minFilter: NearestFilter, magFilter: NearestFilter, depthTexture: new DepthTexture(2048, 2048, UnsignedIntType) });
    this.u = {
      uEye: { value: new Vector3() },
      uBend: { value: 0 },
      uGround: { value: 0 },
      uNoise: { value: noiseVolumeSmooth() },
      uTime: { value: 0 },
      uSun: { value: new Vector3(0, 1, 0) },
      uSunColor: { value: new Color() },
      uSunSize: { value: SUN_FROM_EARTH },
      uDensity: { value: 0 },
      uVeil: { value: 0 },
      uZenith: { value: new Color() },
      uHorizon: { value: new Color() },
      uSunset: { value: new Color() },
      uClouds: { value: 0 },
      uCloudColor: { value: new Color() },
      uFog: { value: 0 },
      uGlow: { value: new Color(0, 0, 0) },
      uGlowDir: { value: new Vector3(0, 1, 0) },
      uShadow: { value: this.shadow.depthTexture },
      uLeaf: { value: leafSheet() },
      uFine: { value: 1 },
      uShadowMatrix: { value: new Matrix4() },
      uSpan: { value: 1 },
      uGap: { value: 700 },
      uShadowFar: { value: this.shadowFar.depthTexture },
      uFarMatrix: { value: new Matrix4() },
      uFarOn: { value: 0 },
      uLoose: { value: 0 },
      uBare: { value: new Vector3() },
      uDrift: { value: new Vector3() },
      uDeck: { value: new Vector4() },
      uTall: { value: null },
      uTallOn: { value: 0 },
      uSky: { value: null },
      uToScene: { value: new Matrix3() },
      uLow: { value: new Color() },
      uMid: { value: new Color() },
      uHigh: { value: new Color() },
      uPeak: { value: new Color() },
      uSnow: { value: 1e6 },
      uLife: { value: 0 },
      uGreen: { value: new Color() },
      uIcy: { value: 0 },
      uSea: { value: -1e5 },
      uLava: { value: 0 },
      uBlock: { value: 0 },
      uDunes: { value: 0 },
      uDuneDir: { value: new Vector2(1, 0) },
      uDeep: { value: new Color() },
      uShallow: { value: new Color() },
      uHeights: { value: null },
      uWave: { value: 0 },
      uWind: { value: 0 },
      uSway: { value: 0 },
      uStorm: { value: 0 },
      uWet: { value: 0 },
      uWhite: { value: 0 },
      uUrban: { value: 0 },
      uBlow: { value: 0 },
      uHaze: { value: new Color() },
      uFlash: { value: 0 },
      uBolt: { value: new Vector3(1, 0, 0) },
      uDim: { value: 1 },
      uMoonAt: { value: new Vector4() },
      uBefore: { value: new Vector4() },
      uBigMoon: { value: new Vector4(0, 1, 0, 0) },
      uStarlight: { value: new Color() },
      uUmbra: { value: new Vector4() },
      uMirror: { value: -1e6 },
      uReflection: { value: this.mirror.texture },
      uReflect: { value: new Matrix4() },
      uReflects: { value: 0 },
      uLampAt: { value: new Vector4() },
      uLampDir: { value: new Vector3(0, 0, -1) },
      uParked: { value: new Vector4() },
      uBeam: { value: 0 },
      uEarth: { value: null },
      uLights: { value: null },
      uGeo: { value: new Vector4() },
      uTowns: { value: Array.from({ length: 16 }, () => new Vector4()) },
      uDip: { value: 0 },
      uStarsUp: { value: new Vector2() },
      uLive: { value: null },
      uLiveAt: { value: Array.from({ length: 4 }, () => new Vector4()) },
    };
    this.depthMaterial = new ShaderMaterial({ vertexShader: DEPTH_V, fragmentShader: DEPTH_F, uniforms: this.u });
    this.panel = el('aside', 'planet-panel surface-panel');
    this.panel.hidden = true;
    this.stick = el('div', 'hud stick');
    this.stick.append(el('i'));
    this.stick.hidden = true;
    document.body.append(this.stick);
    sidebar().append(this.panel);
    this.camera.layers.enable(1); // grass and rain: seen, but without a shadow
  }

  /** Build the ground for this place. The scene is drawn by frame(). */
  open(l: Landing): void {
    this.close();
    this.landing = l;
    const { planet: p, moon } = l;
    const solarName = moon?.name ?? (l.model.solar || p.small ? p.name : null);
    const facts = bodyFacts(p, moon);
    const seed = p.seed ^ (moon ? moon.radiusKm * 977 : 0);
    const city = (this.city = l.city ?? null);
    const { earth } = l;
    this.globe = l.globe ? new GlobeField(l.globe.map, l.globe.patch) : null;
    const { globe: body } = this;
    const t = city ? city.field.t : body ? body.t : earth ? earthTerrain() : terrainOf(p.cls, solarName, facts.radiusKm);
    if (p.small && !p.small.round) Object.assign(t, { rough: 2.4, craters: p.small.kind === 'asteroid' ? 0.7 : 0.35, rocks: 1 });
    this.terrain = t;
    const look = moon || p.small ? null : planetLook(p.cls, p.seed, l.model.solar ? p.name : undefined);
    const air = airOf(look, solarName);
    this.level = city?.data.level ?? body?.level ?? 0;
    this.earth = earth ? new EarthField(earth.map, earth.patch) : null;
    if (city && this.earth) {
      const [e, down] = [this.earth, this.level];
      city.field.around = (x, z) => e.height(x, z) - down;
    }
    this.field = city?.field ?? this.earth ?? body ?? new HeightField(t, seed);
    this.townsAt = null;
    this.colours(l, t, solarName, facts.name);
    this.setAir(air);
    const u = this.u;
    (u.uSunColor.value as Color).copy(l.light);
    this.glare = this.globe?.map.name === 'Moon' ? 1.4 : 1;
    (u.uSunColor.value as Color).multiplyScalar(this.glare);
    (u.uStarlight.value as Color).copy(l.light);
    const { au } = l;
    u.uSunSize.value = au === null ? SUN_FROM_EARTH : Math.min(0.6, ((l.model.star.radiusSun ?? 1) * AU_PER_RSUN) / Math.max(au, 1e-4));
    u.uBend.value = 1 / (2 * Math.max(3000, facts.radiusKm * 1000));
    u.uSky.value = l.stars;
    this.gravity = Math.max(0.45, facts.gravity * 9.81);

    const mat = (vertexShader: string, fragmentShader: string, extra: object = {}): ShaderMaterial => {
      const m = new ShaderMaterial({ vertexShader, fragmentShader, uniforms: u, ...extra });
      this.materials.push(m);
      return m;
    };
    if (city) {
      u.uLife.value = 1;
      u.uSnow.value = 1e6;
      u.uIcy.value = 0;
      (u.uMid.value as Color).setRGB(0.5, 0.48, 0.44);
      const open = Math.abs(city.data.level) < 3; // the sea is bluer than a river
      (u.uDeep.value as Color).setRGB(...(open ? [0.03, 0.13, 0.19] : [0.07, 0.11, 0.09]) as RGB);
      (u.uShallow.value as Color).setRGB(...(open ? [0.12, 0.34, 0.36] : [0.2, 0.24, 0.17]) as RGB);
      this.scene.add(city.group);
    }
    if (earth && !city) {
      (u.uDeep.value as Color).setRGB(0.045, 0.165, 0.26);
      (u.uShallow.value as Color).setRGB(0.13, 0.36, 0.4);
    }
    u.uTall.value = city?.uniforms.uTall.value ?? null;
    u.uTallOn.value = city ? 1 : 0;
    u.uFarOn.value = 0;
    this.farKey = '';
    this.widen(0);
    const globe: Record<string, string> = earth ? { EARTH: '' } : body ? { WORLD: '', ...(body.map.name === 'Moon' ? { AIRLESS: '' } : {}) } : {};
    this.camera.far = this.mirrorCamera.far = earth || body ? 1.8e6 : 600000;
    onlyLive(this.map);
    if (this.map) this.heard = this.map.news.length;
    if (body) {
      const { patch } = body;
      const by = 1 / (patch.k * patch.r);
      u.uEarth.value = solarMap(body.map.name)?.surface ?? null;
      (u.uGeo.value as Vector4).set((patch.at.lon + 180) / 360, -patch.z0 / patch.r, by / (2 * Math.PI), by);
    }
    if (earth) {
      const { patch } = earth;
      const by = 1 / (patch.k * 6371000);
      u.uEarth.value = earth.map.picture;
      u.uLights.value = solarMap('Earth')?.cloudsWater ?? null;
      (u.uGeo.value as Vector4).set((patch.at.lon + 180) / 360, -patch.z0 / 6371000, by / (2 * Math.PI), by);
      this.follow(0, 0);
    }
    if (earth) {
      // the houses of towns look like those of the nearest real place
      const style = styleOf(l.city?.id ?? placesNear(earth.patch.at)[0].place.id);
      const uniforms = { ...u, uReach: { value: 1000 }, uWindow: { value: new Vector4(...style.window) }, uShutters: { value: new Vector4(...style.shutters) }, uFrame: { value: new Color(...style.frame) }, uStone: { value: 0 } };
      const walls = mat(CITY_V, CITY_F, { uniforms, defines: { TOWN: '' } });
      this.houses = new TownHouses({ height: (x, z) => this.field!.height(x, z), sea: t.sea ?? -Infinity, seen: null }, style, walls, mat(CITY_V, CITY_F, { uniforms, defines: { TOWN: '', FAR: '' } }));
      this.outer = city ? { height: (x, z) => this.field!.height(x, z), sea: t.sea ?? -Infinity, seen: city.outskirts() } : null;
      if (this.outer) this.suburbs = new TownHouses(this.outer, style, walls, this.houses.farWalls);
      if (this.suburbs) {
        this.suburbs.forest(city!.allTrees(), mat(CITY_V, CITY_F, { uniforms: { ...uniforms, uReach: { value: 230 } }, defines: { TOWN: '', FAR: '', BEYOND: '' } }));
        this.scene.add(this.suburbs.group);
      }
      this.scene.add(this.houses.group);
      const boxes = (): ShaderMaterial => mat(...SKYLINE_SHADERS, { uniforms: { ...u, uRing: { value: new Vector2(0, 1) } } });
      this.skyline = new Skyline({ height: (x, z) => this.field!.height(x, z), sea: t.sea ?? -Infinity, seen: null }, live ? { ...lookOf(earth.map.landAt(earth.patch.at)).style, modest: true } : style, [boxes(), boxes()]);
      this.scene.add(this.skyline.group);
      if (live) {
        this.land = earth.map.landAt(earth.patch.at);
        const s = lookOf(this.land).style;
        const own = (reach: number): Record<string, IUniform> => ({ ...u, uReach: { value: reach }, uWindow: { value: new Vector4(...s.window) }, uShutters: { value: new Vector4(...s.shutters) }, uFrame: { value: new Color(...s.frame) }, uStone: { value: 0 }, uBalcony: { value: new Vector4(s.balconies, s.long ? 1 : 0, s.long && s.panels > 0.3 ? 1 : 0, s.window[2]) }, uTrim: { value: new Vector3(...(s.trim ?? [200, 192, 176])).multiplyScalar(0.92 / 255) }, uTaxi: { value: new Vector4() } });
        const [near, wide] = [own(1e6), own(FAR_TOWNS)];
        const city_ = city;
        this.liveTowns = new LiveTowns(live, earth.patch, this.land, (x, z) => this.field!.height(x, z), {
          near: mat(CITY_V, CITY_F, { uniforms: near, defines: { TOWN: '' } }), far: mat(CITY_V, CITY_F, { uniforms: near, defines: { TOWN: '', FAR: '' } }), wide: mat(CITY_V, CITY_F, { uniforms: wide, defines: { TOWN: '', FAR: '' } }),
          shape: mat(CITY_V, CITY_F, { uniforms: near }), shapeFar: mat(CITY_V, CITY_F, { uniforms: near, defines: { FAR: '' } }),
          trees: mat(CITY_V, CITY_F, { uniforms: { ...near, uReach: { value: 230 } }, defines: { TOWN: '', FAR: '', BEYOND: '' } }),
        }, (x, z) => !!city_ && Math.hypot(x, z) < 2600 && (Math.hypot(x, z) < 1450 || city_.blocks.top(x, z) > -1e6));
        this.scene.add(this.liveTowns.group);
        this.heard = live.news.length;
      }
      this.townsAt = null;
      this.follow(0, 0);
    }
    this.tiles = new TileField(this.field, city ? city.show(mat, u) : { near: mat(GROUND_V, GROUND_F, { defines: globe }), far: mat(GROUND_V, GROUND_F, { defines: { FAR: '', ...globe } }) }, u.uBend.value, earth || body ? LEVELS + 3 : LEVELS);
    this.scene.add(this.tiles.group);
    this.makeRocks(seed, mat(ROCKS_V, ROCKS_F));
    if (this.globe) this.landers = new Landers(this.globe, this.scene, u, mat);
    this.heights = new HeightMap(this.field);
    u.uHeights.value = this.heights.texture;
    const life = earth ? 1 : (u.uLife.value as number);
    if (life > 0.05) {
      const wild = (u.uGreen.value as Color).toArray() as RGB;
      // from space, woods look brighter than their leaves are
      const green = earth ? (wild.map((v, i) => 0.2 * v + 0.8 * [0.125, 0.19, 0.075][i]) as unknown as RGB) : wild;
      this.plants = new Plants({ seed, field: this.field, sea: t.sea, snow: u.uSnow.value as number, life, green, homely: solarName === 'Earth', grow: earth && !city ? (x, z) => this.earth!.map.green(this.earth!.geo(x, z)) * (this.houses?.built(x, z) ? 0 : 1) : undefined, free: live && earth && !city ? (x, z) => !live!.cover(...this.spotAt(x, z))?.taken : undefined, trees: city?.trees ?? this.liveTowns?.trees, wild: !city && !!this.liveTowns, bush: live && earth && !city ? (x, z) => !live!.ready || !!live!.cover(...this.spotAt(x, z))?.wood : undefined, kinds: city?.treeKinds ?? (this.liveTowns ? lookOf(this.land).style.trees : undefined), plan: city?.uniforms.uPlan.value }, this.scene, this.renderer, u, mat);
    }
    for (const k of ['uStorm', 'uWet', 'uBlow', 'uFlash', 'uWhite']) u[k].value = 0;
    if (!earth) u.uUrban.value = 0;
    u.uWind.value = 2 * air.density;
    const climate = earth ? this.climateAt(0, 0) : climateOf(p.cls, air, solarName);
    if (climate) {
      (u.uHaze.value as Color).setRGB(...climate.sky);
      this.weather = new Weather(climate, air, u, seed, this.scene, mat);
      this.weather.onLightning = (s) => this.onLightning?.(s);
    }
    const drifting = motesFor({ air: air.density, lava: !!u.uLava.value, life, icy: u.uIcy.value as number });
    if (drifting && !city) {
      this.motes = new Motes(drifting, seed, u, mat);
      this.scene.add(this.motes.points);
    }
    this.calmWave = u.uLava.value ? 0 : p.cls === 'ocean' ? 0.75 : 0.32;
    if (t.sea !== null) {
      // rings that widen with distance
      const g = new RingGeometry(0.5, 1, 160, 300).rotateX(-Math.PI / 2);
      const at = g.getAttribute('position') as BufferAttribute;
      for (let i = 0; i < at.count; i++) {
        const [x, z] = [at.getX(i), at.getZ(i)];
        const r = Math.hypot(x, z);
        const k = (((r - 0.5) * 2) ** 6 * 300000 + (r - 0.5) * 160) / r * (earth ? 1 + 4 * smooth(0.8, 1, r) : 1);
        at.setXYZ(i, x * k, 0, z * k);
      }
      let near = 0;
      while (Math.hypot(at.getX(near * 161), at.getZ(near * 161)) < 130) near++;
      g.addGroup(0, near * 160 * 6, 0);
      g.addGroup(near * 160 * 6, Infinity, 1);
      this.liquid = new Mesh(g, [mat(LIQUID_V, LIQUID_F), mat(LIQUID_V, LIQUID_F, { defines: { FAR: '' } })]);
      this.liquid.frustumCulled = false;
      this.liquid.position.y = t.sea;
      this.scene.add(this.liquid);
    }

    if (air.density > 0.15 && (air.clouds > 0 || climate)) {
      const g = new RingGeometry(0.5, 1, 64, 40).rotateX(-Math.PI / 2);
      const at = g.getAttribute('position') as BufferAttribute;
      for (let i = 0; i < at.count; i++) {
        const [x, z] = [at.getX(i), at.getZ(i)];
        const q = Math.hypot(x, z);
        const k = (((q - 0.5) * 2) ** 3 * 280000) / q;
        at.setXYZ(i, x * k, 0, z * k);
      }
      const [cover, show] = [{ value: 0 }, { value: 0 }];
      const mesh = new Mesh(g, mat(DECK_V, DECK_F, { side: DoubleSide, transparent: true, depthWrite: false, uniforms: { ...u, uCover: cover, uShow: show } }));
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      mesh.layers.set(1);
      this.scene.add(mesh);
      this.deck = { mesh, height: 0, cover, show };
    }
    this.air = air;
    if (earth) this.fillSky(l, mat);
    this.ship = new ShipModel(u, mat, savedShip());
    this.trails = new Trails(u, mat, this.spray);
    this.scene.add(this.ship.group, this.trails.group);
    // two headlights; their beams show where there is air to light up
    this.beams = new Group();
    const cone = new ConeGeometry(1, 1, 40, 1, true).translate(0, -0.5, 0).rotateX(Math.PI / 2);
    const beam = mat(BEAM_AIR_V, BEAM_AIR_F, { transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending });
    for (const side of [-1, 1]) {
      const m = new Mesh(cone, beam);
      m.position.set(side * 0.55, -0.1, -5.2);
      m.scale.set(9, 9, 62);
      m.rotation.x = -0.1;
      m.layers.set(1); // throws no shadow
      m.frustumCulled = false;
      this.beams.add(m);
    }
    this.ship.group.add(this.beams);

    // sky: stars, then moons and planets, then the air over them
    const dome = new SphereGeometry(900, 48, 32);
    const stars = new Mesh(dome, mat(SKY_V, STARS_F, { side: BackSide, depthWrite: false, depthTest: false }));
    stars.renderOrder = -2;
    const airMesh = new Mesh(dome, mat(SKY_V, AIR_F, { side: BackSide, depthWrite: false, depthTest: false, transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor }));
    airMesh.renderOrder = 10;
    stars.frustumCulled = airMesh.frustumCulled = false;
    this.sky.add(stars, airMesh);
    this.station = null;
    if (earth) {
      // far round the globe it comes along, or you would never see it
      const { lat, lon } = earth.patch.at;
      const old = l.station && stationFrom(l.station, lat, lon, 0);
      this.stationSpot = old && old.dir.y > 0.03 ? l.station!.clone() : stationOver(lat, lon);
    } else this.stationSpot = null;
    if (earth) this.sky.add(this.station = stationInSky(mat(STATION_V, STATION_F, { uniforms: { uSun: u.uSun, uHigh: this.stationHigh, uRight: { value: new Vector3() }, uBack: { value: new Vector3() } }, transparent: true, depthWrite: false, depthTest: false })));

    this.flight = null; // the one over other land
    this.exit = null;
    this.exitAt = 0;
    this.tilt = 0;
    this.pole.set(0, 1, 0).applyQuaternion(l.body.getWorldQuaternion(new Quaternion())).normalize();
    if (l.guide?.sight) {
      // an invented world turns so that, when it's night, the galaxy stands over this place
      const night = new Vector3(...l.guide.sight).multiplyScalar(0.8).addScaledVector(l.toStar.clone().normalize(), -0.6).normalize();
      const axis = l.up.clone().normalize().cross(night);
      if (axis.lengthSq() > 0.01) this.pole.copy(axis.normalize());
    }
    this.hour = 0;
    this.frameOf = this.frameAt(0);
    // the land that you are over still shows them: they come along when this one takes over
    this.borrowed = l.sky.some((b) => b.object.group.parent && b.object.group.parent !== this.sky);
    const order = l.sky.map((b) => b.far ?? Infinity).sort((a, b) => a - b);
    for (const [i, b] of l.sky.entries()) {
      // what is farther off stands behind what is nearer
      const dist = 500 + 60 * Math.min(12, order.indexOf(b.far ?? Infinity));
      if (!this.borrowed) {
        b.object.group.scale.setScalar(dist * Math.tan(Math.max(b.angle, 0.0004)));
        this.sky.add(b.object.group);
      }
      this.bodies.push({ object: b.object, dir: b.dir.clone().normalize(), angle: b.angle, dist, fixed: !!moon && !i, moon: !!b.moon, odd: !!b.odd, toStar: b.toStar, size: 0 });
    }
    if (l.hung) this.hang(l.hung);
    this.turnSky();

    const [x, z] = this.field.landingSpot();
    this.pos.set(x, this.field.height(x, z), z);
    this.vel.set(0, 0, 0);
    // face the planet overhead if there is one, else with the sun to one side
    const lead = moon && l.sky[0] ? this.toLocal(l.sky[0].dir) : (u.uSun.value as Vector3).clone();
    this.yaw = Math.atan2(-lead.x, -lead.z) + (moon ? -0.14 : -0.36);
    this.pitch = 0.02;
    const big = this.leading();
    const hangs = big && this.toLocal(big.dir);
    if (hangs && !moon && big.angle > 0.04 && hangs.y > 0.05) this.yaw = Math.atan2(-hangs.x, -hangs.z) - 0.3; // a moon worth seeing
    this.fov = this.fovGoal = FOV;
    this.drop = 1;
    const sea = t.sea;
    const field = this.field;
    const ceiling = ceilingOf(solarName, facts.radiusKm);
    const [fast, rise] = earth ? [9000, 1.25] : body ? [GLOBE_FLIGHT[body.map.name].fast, 1.25] : [undefined, undefined];
    this.night = false;
    this.eclipse = -1;
    this.turning = null;
    u.uDim.value = 1;
    (u.uMoonAt.value as Vector4).w = 0;
    (u.uUmbra.value as Vector4).set(0, 0, 0, 0);
    this.names.guide = l.guide;
    const land = (a: number, b: number): number => Math.max(sea ?? -Infinity, field.height(a, b));
    this.flight = city
      ? new Flight((a, b, y) => Math.max(land(a, b), this.roofAt(a, b), y === undefined ? city.blocks.top(a, b) : city.blocks.under(a, b, y)), ceiling, (a, b, y) => city.blocks.blocks(a, b, y - 1, 3), fast, rise)
      : new Flight(earth ? (a, b) => Math.max(land(a, b), this.roofAt(a, b)) : land, ceiling, null, fast, rise);
    if (this.deck) this.deck.height = (sea ?? 0) + Math.min(3000, ceiling * 0.2);
    this.aboard = !!l.byShip;
    this.leaving = false;
    this.glide = 0;
    if (l.byShip) {
      if (l.enter) {
        const { yaw, pitch } = aimOf(this.toLocal(l.enter.way));
        this.yaw = yaw;
        this.flight.arrive(0, 0, yaw, Math.max(body ? -1e5 : 0, this.floor(0, 0)) + ceiling * 0.9, Math.min(-0.1, Math.max(-0.6, pitch)));
        this.flight.x = this.flight.z = 0;
        this.flight.speed = this.flight.topSpeed() * Math.min(1, Math.max(0.3, l.enter.go));
      } else if (l.toward && this.round) {
        // low over the country, with the place on the horizon
        const to = bearing(this.round.patch.at, l.toward);
        this.yaw = -to;
        this.hour = this.bestHour(l.toStar, (sun) => -Math.abs(sun.y - (body?.map.name === 'Moon' ? 0.52 : 0.36)) + 0.3 * (sun.x * -Math.sin(to) + sun.z * Math.cos(to))).hour;
        this.turnSky();
        this.flight.arrive(0, 0, this.yaw, Math.max(body ? -1e5 : 0, this.floor(0, 0)) + (l.high ?? 1900), l.high ? -0.8 * Math.atan2(l.high, distance(this.round.patch.at, l.toward, this.round.patch.r)) : -0.03);
        this.flight.x = this.flight.z = 0;
        if (this.weather) this.weather.mode = 'calm';
      } else this.flight.arrive(x, z, this.yaw);
      if (l.beside && this.traffic) {
        this.traffic.join(l.beside.i, new Vector3(this.flight.x, this.flight.y, this.flight.z));
        // day or night, as it was there on the globe
        this.hour = this.realHour(new Date(l.beside.ms));
        this.turnSky();
      }
      this.drop = 0;
      this.gear = 0;
      this.pos.set(this.flight.x, field.height(this.flight.x, this.flight.z), this.flight.z);
    } else if (city) this.faceView(city);
    else {
      if (l.toward) this.pos.set(0, this.field.height(0, 0), 0);
      this.parkNear(-0.5);
      if (l.toward && this.round) {
        // beside a machine, with the light on it
        const to = bearing(this.round.patch.at, l.toward);
        this.hour = this.bestHour(l.toStar, (sun) => -Math.abs(sun.y - 0.45) + 0.3 * (sun.x * -Math.sin(to) + sun.z * Math.cos(to))).hour;
        this.yaw = -to;
      }
    }
    if (l.clock !== undefined && !l.beside) {
      // the time of day goes on; only where that means night you come by day, and then it is that time in space too
      const fine = this.hour;
      this.hour = this.hourOf(l.clock);
      this.turnSky();
      if ((u.uSun.value as Vector3).y < 0.06) this.hour = city || l.toward ? fine : this.bestHour(l.toStar, (sun) => -Math.abs(sun.y - 0.4)).hour;
    }
    this.turnSky();
    // enough ground to stand on before anything is shown
    this.read();
    while (!this.tiles.update(this.pos.x, this.pos.z, 1000, this.aboard ? this.flight.height : 0)) {/* builds a level at a time */}
    this.heights.update(this.pos.x, this.pos.z);
    this.plants?.update(this.pos.x, this.pos.z);
    this.scatter(true);
    this.renderPanel(l, facts, air, solarName, au);
    this.rightNow = false;
    if (this.earth && wantsNow() && !l.beside) this.goLive(true, true);
    else this.tellNow();
    this.shadowKey = '';
  }

  /** the planes in the sky of the real Earth */
  private traffic: Traffic | null = null;
  /** The table of flights may come late; then the planes do too. */
  private fillSky(l: Landing, mat: (v: string, f: string, extra?: object) => ShaderMaterial): void {
    const put = (flights: Flights): void => {
      if (this.landing !== l || this.traffic) return;
      const t = (this.traffic = new Traffic(flights, { patch: this.round!.patch, level: this.level, floor: (x, z) => this.floor(x, z) }, this.u, mat, document.body, l.beside?.ms ?? Date.now(), (i) => this.flyBeside(i)));
      if (this.joined) t.resume(this.joined);
      this.joined = null;
      this.scene.add(t.group);
    };
    if (l.beside) put(l.beside.flights);
    else if (flights_) put(flights_);
    else
      void (loading ??= loadFlights()).then(
        (f) => put((flights_ = f)),
        (err) => {
          loading = null; // next time
          console.error('planes did not load', err);
        },
      );
  }
  private joined: Traffic | null = null;

  /** Go to this plane and keep beside it until you steer away. */
  private flyBeside(i: number): void {
    const f = this.flight;
    if (!this.traffic || !f || this.still) return;
    if (!this.aboard) this.useShip();
    if (f.state !== 'flying') return;
    this.course = '';
    this.traffic.join(i, new Vector3(f.x, f.y, f.z));
    this.showControls();
  }

  /** Fly on by yourself. */
  private part(): void {
    this.traffic!.beside = -1;
    this.showControls();
  }

  /** Time goes on for the planes; the ship goes along with the one it flies beside. False when it flies by itself. */
  private along(dt: number): boolean {
    const t = this.traffic;
    const f = this.flight!;
    if (!t) return false;
    const steers = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyJ', 'KeyK', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].some((k) => this.keys.has(k)) || this.push.length() > 0.25;
    const was = t.beside;
    if (was >= 0 && (steers || this.course || f.state !== 'flying')) this.part();
    const go = t.step(dt, f);
    if (!go) return false;
    if (t.landing(was)) {
      this.part();
      this.onHint?.(`${t.nameOf(was)} is about to land in ${t.goal(was)}.`);
      return false;
    }
    const look = { yaw: f.lookYaw - f.yaw, pitch: f.lookPitch };
    if (go.closing) {
      // on the way there the view turns to the plane
      const k = 1 - Math.exp(-dt * 1.4);
      look.yaw += (0.62 - look.yaw) * k;
      look.pitch += (-0.06 - look.pitch) * k;
    }
    if (go.there) this.onHint?.(`Flying beside ${t.nameOf(was)}. Drag to look round, steer to fly away.`);
    f.yaw += Math.atan2(Math.sin(go.yaw - f.yaw), Math.cos(go.yaw - f.yaw)) * (1 - Math.exp(-dt * 3));
    Object.assign(f, { x: go.at.x, y: Math.max(go.at.y, this.floor(go.at.x, go.at.z) + 12), z: go.at.z, speed: go.speed, pitch: f.pitch * Math.exp(-dt * 2), roll: f.roll * Math.exp(-dt * 2), lookYaw: f.yaw + look.yaw, lookPitch: look.pitch });
    return true;
  }

  /** By day, in fair weather, looking at what the place is known for. */
  private faceView(city: City): void {
    const [x, z] = city.data.look;
    const d = Math.max(1, Math.hypot(x - this.pos.x, z - this.pos.z));
    const to = new Vector3(x - this.pos.x, 0, z - this.pos.z).divideScalar(d);
    // the sun behind you and to one side, so that what you look at is lit
    this.hour = this.bestHour(this.landing!.toStar, (sun) => -Math.abs(sun.y - 0.36) - 0.6 * (sun.x * to.x + sun.z * to.z) - (sun.y > 0.1 && city.sunny(this.pos.x, this.pos.z, sun) ? 0 : 2)).hour;
    this.turnSky();
    this.yaw = Math.atan2(-to.x, -to.z);
    this.pitch = Math.min(0.42, Math.atan2(Math.max(10, city.blocks.top(x, z) - this.pos.y) * 0.42, d));
    if (this.weather) this.weather.mode = 'calm';
    this.parkNear(-1.1);
  }

  /** Get shaders ready without stalling the picture on screen. */
  async compile(): Promise<void> {
    await Promise.all([compileAhead(this.renderer, this.scene, this.camera), compileAhead(this.renderer, this.sky, this.skyCamera)]).catch(() => {});
  }

  /** Send all of it to the graphics card before it is needed, a little in each frame: all at once, that is a standstill. */
  async warm(tell?: (share: number) => void): Promise<void> {
    const r = this.renderer;
    const land = this.landing;
    const pictures = new Set<Texture>();
    for (const { value: v } of Object.values({ ...this.u, ...this.city?.uniforms })) if (v instanceof Texture && !v.isRenderTargetTexture && !(v instanceof DepthTexture) && v.image) pictures.add(v);
    for (const t of pictures) {
      r.initTexture(t);
      if (((t.image as { width?: number }).width ?? 0) < 900) continue;
      await breath();
      if (this.landing !== land) return;
    }
    await drawAhead(r, this.scene, this.camera, () => this.landing === land, tell);
    if (this.landing !== land) return;
    await drawAhead(r, this.sky, this.skyCamera, () => this.landing === land);
    if (this.landing !== land) return;
    this.castShadows();
    await breath();
  }

  /** Fly low over this land for a moment, out of sight: what only comes up there is then ready too. `go`: false to stop. */
  async rehearse(go: () => boolean, draw: (dt: number, whole: boolean) => void): Promise<void> {
    const f = this.flight;
    if (!f || !this.field) return;
    const low = (): void => void (f.y = this.field!.height(f.x, f.z) + 180);
    low();
    const until = performance.now() + 6000;
    for (let i = 0; go() && this.landing && performance.now() < until; i++) {
      draw(0.02, i === 0);
      low();
      await breath();
      // real streets come in one after the other: a few pictures after the last one, all kinds of houses have been drawn
      if (i > 12 && (!live || !this.liveTowns || (live.ready && this.liveTowns.settled))) break;
    }
    if (!go() || !this.landing) return;
    // and once from the seat
    const d = savedShip();
    await (this.cockpit ??= new Cockpit()).prepare(d);
    const was = this.seat;
    this.seat = true;
    this.seated = true;
    this.glide = 0;
    draw(0.02, true);
    this.seat = was;
    this.seated = false;
    document.body.toggleAttribute('data-seated', false);
    holdPrograms(this.renderer, this.scene);
    holdPrograms(this.renderer, this.sky);
  }

  /** How far round you things throw sharp shadows: farther from higher up, or they would only come on shortly before you land. */
  private widen(up: number): void {
    const { u, sunCamera: c } = this;
    const base = this.city ? CITY_SPAN : 1;
    const step = Math.ceil(Math.log(Math.max(1, (20 + up * 3.6) / 85 / base)) / Math.log(1.45) - 0.15);
    const span = Math.min(this.share > 0.4 ? MOST_SPAN : MOST_SPAN / 2, base * 1.45 ** step);
    const deep = 2 * (100 * span + (this.city ? 850 : 250));
    if (u.uSpan.value === span && c.far === deep) return;
    u.uSpan.value = span;
    u.uGap.value = deep / span;
    const half = SHADOW_HALF * span;
    Object.assign(c, { left: -half, right: half, top: half, bottom: -half, far: deep });
    this.shadowKey = '';
  }

  /** Take over keys and pointer. */
  start(): void {
    if (this.listening) return;
    this.listening = true;
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
    this.canvas.addEventListener('pointerdown', this.onDown);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.stick.addEventListener('pointerdown', this.onStick);
    this.stick.hidden = !matchMedia('(pointer: coarse)').matches;
    this.panel.hidden = false;
    this.panel.scrollTop = 0;
  }

  close(): void {
    this.hush();
    this.clear();
  }
  private hush(): void {
    document.body.toggleAttribute('data-seated', false);
    if (this.listening) {
      this.listening = false;
      window.removeEventListener('keydown', this.onKey);
      window.removeEventListener('keyup', this.onKeyUp);
      window.removeEventListener('blur', this.onBlur);
      window.removeEventListener('pointermove', this.onMove);
      window.removeEventListener('pointerup', this.onUp);
      window.removeEventListener('pointercancel', this.onUp);
      this.canvas.removeEventListener('pointerdown', this.onDown);
      this.canvas.removeEventListener('wheel', this.onWheel);
      this.stick.removeEventListener('pointerdown', this.onStick);
    }
    this.onBlur();
    this.names.hide();
    this.panel.hidden = this.stick.hidden = true;
  }
  private clear(): void {
    this.tiles?.dispose();
    this.tiles = null;
    for (const r of this.rocks) r.dispose();
    this.rocks = [];
    this.rockCells.clear();
    this.hues = null;
    this.landers?.dispose();
    this.landers = null;
    this.near = [];
    this.rockAt = '';
    this.liquid?.geometry.dispose();
    this.liquid = null;
    this.heights?.dispose();
    this.plants?.dispose();
    this.weather?.dispose();
    this.motes?.dispose();
    this.ship?.dispose();
    this.traffic?.dispose();
    this.traffic = this.joined = null;
    this.trails?.dispose();
    this.deck?.mesh.geometry.dispose();
    this.beams?.children.forEach((m) => (m as Mesh).geometry.dispose());
    this.beams = null;
    this.shoreAt = '';
    this.heights = this.plants = this.weather = this.motes = this.ship = this.trails = this.deck = this.flight = this.air = null;
    this.aboard = this.frozen = false;
    this.lead = this.shipButton = this.shipLine = this.placeList = null;
    this.course_ = '';
    this.liveTowns?.dispose();
    this.liveTowns = null;
    this.houses?.dispose();
    this.skyline?.dispose();
    this.skyline = null;
    this.suburbs?.dispose();
    this.houses = this.suburbs = null;
    this.townHeights.clear();
    if (!this.borrowed) for (const b of this.bodies) b.object.dispose();
    this.bodies = [];
    for (const m of this.materials) m.dispose();
    this.materials = [];
    this.city?.dispose();
    this.city = null;
    this.sky.traverse((o) => (o as Mesh).geometry?.dispose());
    this.sky.clear();
    this.scene.clear();
    this.casters.clear();
    this.landing = null;
  }

  frame(dt: number, time: number, w: number, h: number): void {
    if (!this.tiles || !this.field || !this.landing) return;
    dt = Math.min(dt, 0.1);
    const u = this.u;
    if (!this.frozen) u.uTime.value = time;
    const eye = u.uEye.value as Vector3;
    const flight = this.flight!;
    let zoom = 1;
    // for photos everything holds still, and the camera leaves you or the ship and flies where you like
    const free = this.still;
    const clock = free ? 0 : dt;
    this.skyTime(clock);
    if (this.headFor !== null) this.turnRound(dt);
    if (free) this.hover(dt);
    else if (this.aboard) {
      const [x, y, z] = [flight.x, flight.y, flight.z];
      zoom = this.fly(dt);
      // the view comes along with the ship while it moves from one place to another
      if (this.glide > 0) this.fromEye.add(new Vector3(flight.x - x, flight.y - y, flight.z - z));
    }
    if (!free) this.settle();
    if (free) {
      eye.copy(this.freeEye);
      this.turn.setFromEuler(new Euler(this.pitch, this.yaw, 0, 'YXZ'));
    } else if (this.aboard && this.seated) {
      this.turn.setFromEuler(new Euler(flight.lookPitch, flight.lookYaw, flight.roll + this.tilt, 'YXZ'));
      eye.set(0, 1.1, -2.6).applyQuaternion(new Quaternion().setFromEuler(new Euler(flight.pitch, flight.yaw, flight.roll + this.tilt, 'YXZ')));
      eye.add(new Vector3(flight.x, flight.y, flight.z));
      this.gaze.update(dt, this.looking, ['KeyA', 'KeyD', 'KeyJ', 'KeyK', 'KeyQ', 'KeyE', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].some((k) => this.keys.has(k)) || Math.abs(this.push.x) > 0.3);
      this.turn.multiply(this.gaze.q);
    } else if (this.aboard) {
      this.turn.setFromEuler(new Euler(flight.lookPitch, flight.lookYaw, Math.sin(flight.roll) * 0.3 + this.tilt, 'YXZ'));
      const back = (21 + 9 * Math.min(1, flight.speed / 500)) * this.ship!.design.back;
      const ship = new Vector3(flight.x, flight.y + 3.6, flight.z);
      const behind = new Vector3(0, 0, 1).applyQuaternion(this.turn);
      let room = back;
      // no walls between you and the ship
      if (this.city) for (let d = 3; d <= back; d += 1.5) if (this.city.blocks.blocks(ship.x + behind.x * d, ship.z + behind.z * d, ship.y + behind.y * d - 1, 2)) {
        room = Math.max(4, d - 2);
        break;
      }
      this.backOff += (room - this.backOff) * (1 - Math.exp(-dt * (room < this.backOff ? 14 : 2.5)));
      eye.copy(ship).addScaledVector(behind, this.city ? this.backOff : back);
      eye.y = Math.max(eye.y, this.floor(eye.x, eye.z, eye.y) + 1.2);
    } else {
      this.walk(dt);
      const bob = this.onGround ? Math.sin(this.stride * 2) * 0.035 : 0;
      const fall = this.drop > 0 ? 55 * this.drop ** 3 : 0;
      eye.set(this.pos.x, this.pos.y + EYE + bob + fall, this.pos.z);
      this.turn.setFromEuler(new Euler(this.pitch - (this.drop > 0 ? 0.35 * this.drop ** 2 : 0), this.yaw, 0, 'YXZ'));
    }
    if (this.glide > 0) {
      this.glide = Math.max(0, this.glide - dt / 1.1);
      const k = smooth(0, 1, 1 - this.glide);
      eye.lerpVectors(this.fromEye, eye, k);
      this.turn.slerpQuaternions(this.fromTurn, this.turn, k);
    }
    this.fov += (this.fovGoal * zoom - this.fov) * (1 - Math.exp(-dt * (this.aboard ? 3 : 10)));
    for (const c of [this.camera, this.skyCamera]) {
      c.fov = w < h ? Math.min(100, this.fov * 1.25) : this.fov;
      c.aspect = w / Math.max(1, h);
      // the sidebar covers the left side: the ship stays in the middle of what is free, as in space
      const side = this.aboard && w > 720 && document.body.dataset.menus !== 'off' ? -134 : 0;
      if (c === this.camera) this.aside += (side - this.aside) * (1 - Math.exp(-dt * 5));
      c.setViewOffset(w, h, this.aside, 0, w, h);
      c.quaternion.copy(this.turn);
      c.updateProjectionMatrix();
    }
    this.camera.position.copy(eye);
    u.uGround.value = Math.min(eye.y, this.terrain!.sea ?? this.pos.y);
    const up = Math.max(0, eye.y - this.floor(eye.x, eye.z, -Infinity));
    if (this.city) {
      this.city.look(eye, up);
      if (this.city.closeup.version !== this.closeAt) {
        this.closeAt = this.city.closeup.version;
        this.shadowKey = '';
      }
    }
    this.follow(eye.x, eye.z);
    const fall = Math.sqrt(4 * up * (u.uBend.value as number));
    u.uDip.value = ((0.85 + 0.14 * smooth(1500, 16000, up)) * fall) / Math.hypot(1, fall);
    // without air the sky is the same from the ground on
    const bare = (u.uVeil.value as number) < 0.05;
    (u.uStarsUp.value as Vector2).set(starsSeen(bare ? 0 : smooth(-0.12, 0.25, (u.uSun.value as Vector3).y)), bare ? 1 : this.aboard ? smooth(0.2, 1, flight.height / flight.ceiling) : 0);
    this.ask(eye, up);
    for (const h of [this.houses, this.suburbs]) h?.update(eye.x, eye.z, up, this.share);
    this.skyline?.update(eye.x, eye.z, up, this.share, live?.ready && up < 2600 ? FAR_TOWNS : this.houses!.reach, -(this.aboard ? flight.lookYaw : this.yaw));
    this.liquid?.position.set(eye.x, this.terrain!.sea!, eye.z);
    this.tiles.update(this.pos.x, this.pos.z, performance.now() < this.fresh ? 9 : this.aboard ? 5 : 3, up);
    this.hues?.forEach((c, i) => (u[SHADES[i]].value as Color).lerp(c, 1 - Math.exp(-dt * 0.3)));
    if (this.landers) {
      if (this.landers.update(eye.x, eye.z)) this.shadowKey = '';
      const word = up < 30 ? this.landers.word(eye.x, eye.z) : null;
      if (word) this.onHint?.(word);
    }
    // what is small is left out from high up
    const low = up < 350;
    for (const m of this.rocks) m.visible = low;
    if (this.plants) this.plants.visible = low;
    if (low) {
      this.scatter(false);
      this.heights!.update(this.pos.x, this.pos.z);
      if (this.plants?.update(this.pos.x, this.pos.z)) this.shadowKey = '';
    }
    // the ship's own shadow moves with it; slower machines draw it every third time
    if (this.aboard && up < 70 && ++this.turns % (this.share > 0.8 ? 2 : 4) === 0 && performance.now() - this.shadowAt > (this.share > 0.3 ? 60 : 160)) this.shadowKey = '';
    this.breathe(clock, eye.y);
    u.uWave.value = this.calmWave * (1 + 1.1 * (this.weather?.strength ?? 0));
    const inside = this.aboard && this.seated && !free && this.glide < 0.45;
    const s = this.ship!;
    s.group.visible = true;
    s.group.position.set(flight.x, flight.y, flight.z);
    s.group.rotation.set(flight.pitch, flight.yaw, flight.roll + this.tilt);
    this.gear += ((flight.state === 'flying' && flight.height > 14 ? 0 : 1) - this.gear) * (1 - Math.exp(-dt * 3));
    const H = flight.ceiling;
    const rush = this.aboard ? smooth(0.25, 0.7, flight.speed / (H / 18) / s.design.speed) : 0;
    s.update(this.throttle, rush * this.air!.density * smooth(0.16 * H, 0.4 * H, flight.y) * (1 - smooth(0.7 * H, 0.95 * H, flight.y)), this.gear);
    const under = this.floor(flight.x, flight.z, flight.y);
    const pixels = (this.renderer.domElement.height / 2) / Math.tan((this.camera.fov * Math.PI) / 360);
    if (this.motes) {
      // insects and dust are for a walk: seen from a ship they look like specks on the picture
      this.motes.points.visible = up < 60 && !(this.aboard && flight.state === 'flying');
      this.motes.update(pixels, this.share);
    }
    const thin = 1 - smooth(0.1 * H, 0.6 * H, flight.y);
    this.trails!.update(clock, s.group, s.design, {
      thrust: this.aboard ? this.throttle : 0,
      strain: this.aboard && flight.speed > 60 ? smooth(0.25, 0.8, Math.abs(Math.sin(flight.roll)) + 1.4 * Math.abs(flight.lookPitch - flight.pitch)) : 0,
      air: Math.min(1, this.air!.density * 1.4) * thin,
      low: this.aboard ? (1 - smooth(3, 26, flight.y - under)) * Math.min(1, 0.35 + this.throttle) : 0,
      ground: under,
      pixels,
      dust: this.isWater(flight.x, flight.z) ? this.spray : (u.uMid.value as Color),
    });
    if (this.traffic) {
      if (!this.aboard && !free) this.traffic.step(clock, this.pos);
      // from the street their names would only be in the way
      const named = !free && this.glide <= 0 && !inside && up > 250 && document.body.dataset.menus !== 'off';
      this.traffic.draw(this.camera, u.uBend.value as number, w, h, pixels, named, w > 720 ? 268 : 0);
    }
    if (!this.borrowed) for (const b of this.bodies) b.object.update(clock, time, 0);
    this.stationHigh.value = smooth(0.2 * H, 0.95 * H, flight.y);
    const s_ = this.station && this.stationSeen();
    this.standBefore(s_?.up ? s_ : null);
    if (s_) {
      this.station!.visible = s_.up;
      hangStation(this.station!, s_.dir, s_.wide);
    }
    const dark = 1 - Math.min(1, (u.uDensity.value as number) * 2.4) * smooth(-0.32, -0.02, (u.uSun.value as Vector3).y);
    this.skyCamera.updateMatrixWorld();
    this.names.update(this.skyCamera, this.frameOf, this.night && !free ? smooth(0.5, 0.95, dark) : 0, w, h);
    const r = this.renderer;
    this.lamps();
    // from high up nothing much is behind a hill
    const hills = up < 150;
    const anew = hills && this.tiles.survey(eye);
    this.sight.look(this.camera, eye, u.uBend.value as number);
    if (low) {
      const hidden = hills ? this.tiles.hidden : null;
      for (const h of this.rocks) h.sort(this.sight, eye, hidden, anew);
      this.plants?.sort(this.sight, eye, hidden, anew);
      this.city?.closeup.sort(this.sight, eye, hidden, anew);
    }
    this.widen(up);
    this.castShadows(up);
    s.group.visible = !inside; // its shadow stays on the ground
    this.drawMirror(up);
    this.tiles.look(this.sight.look(this.camera, eye, u.uBend.value as number), hills);
    r.render(this.sky, this.skyCamera);
    r.autoClear = false;
    r.clearDepth();
    r.render(this.scene, this.camera);
    r.autoClear = true;
    if (inside) {
      this.pilot(clock);
      this.cockpit!.render(r, this.camera, this.gaze);
    }
  }

  /** What the cockpit shows, and the light that falls into it. */
  private pilot(dt: number): void {
    const { u } = this;
    const f = this.flight!;
    const colour = (k: string): Vector3 => new Vector3(...(u[k].value as Color).toArray());
    const sun = u.uSun.value as Vector3;
    const [veil, density, dim, thick] = [u.uVeil.value as number, u.uDensity.value as number, u.uDim.value as number, (u.uClouds.value as number) > 0.99 ? 1 : 0];
    const day = smooth(-0.2, 0.12, sun.y) * dim;
    const red = Math.exp(-((sun.y / 0.17) ** 2)) * smooth(-0.3, -0.02, sun.y);
    const high = colour('uZenith').multiplyScalar(day * (0.35 * veil + 0.65 * density)).addScalar(0.006);
    const low = colour('uHorizon').lerp(colour('uSunset'), 0.4 * red).multiplyScalar(day * veil * 0.8).addScalar(0.007);
    const up = smooth(-0.012, 0.05, sun.y) * (1 - 0.88 * thick) * dim;
    const warm = density * Math.exp(-Math.max(sun.y, 0) * 3) * (1 - thick);
    const light = colour('uSunColor').multiply(new Vector3(1, 1 - 0.32 * warm, 1 - 0.58 * warm)).multiplyScalar(up);
    const ground = colour('uMid').lerp(colour('uGreen'), 0.8 * (u.uLife.value as number)).multiply(light.clone().multiplyScalar(0.25 + 0.4 * Math.max(0, sun.y)).add(low.clone().multiplyScalar(0.3)));
    const on = (...c: string[]): number => (c.some((x) => this.keys.has(x)) ? 1 : 0);
    const swing = Math.atan2(Math.sin(f.lookYaw - f.yaw), Math.cos(f.lookYaw - f.yaw));
    const under = this.floor(f.x, f.z, f.y);
    if (performance.now() - this.nearAt.t > 900) this.nearAt = { t: performance.now(), text: this.whereabouts().replace(/^, /, '') };
    const near = this.nearAt.text;
    this.cockpit!.update(dt, this.ship!.design, {
      ship: this.ship!.group.quaternion, head: this.camera.quaternion.clone().multiply(this.gaze.q.clone().invert()), sun, light, high, low, ground,
      x: Math.max(-1, Math.min(1, -2.5 * swing + on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + this.push.x)), y: Math.max(-1, Math.min(1, 3 * (f.lookPitch - f.pitch) + on('KeyJ', 'ArrowUp', 'Space') - on('KeyK', 'ArrowDown'))),
      rain: this.rain, shake: 0, fine: this.share > 0.6, away: this.glide / 0.45,
    }, {
      speed: f.speed, share: f.speed / Math.max(1, f.topSpeed()), throttle: this.throttle, boost: !!on('ShiftLeft', 'ShiftRight'),
      height: Math.max(0, f.y - under), heading: -f.lookYaw, rise: f.pitch, roll: f.roll, gear: this.gear > 0.5, ceiling: f.ceiling, place: near ? near[0].toUpperCase() + near.slice(1) : undefined,
    });
  }

  /** You sit inside now: wanted, and the cockpit of this ship is built. */
  private seated = false;
  private settle(): void {
    if (!this.aboard || !this.seat) {
      if (this.seated && this.aboard) this.startGlide();
      this.seated = false;
      document.body.toggleAttribute('data-seated', false);
      return;
    }
    const d = this.ship!.design;
    const has = !!this.cockpit?.has(d);
    if (!has && this.cockpit !== null) void this.cockpit.prepare(d);
    if (!this.cockpit) void (this.cockpit = new Cockpit()).prepare(d);
    if (has === this.seated || !has || this.glide > 0.3) return; // another ship: the old cockpit stays until the new one is built
    this.startGlide();
    this.seated = has;
    document.body.toggleAttribute('data-seated', has);
  }

  /** Into the pilot's seat, or out behind the ship. */
  private sit(on: boolean): void {
    if (this.glide > 0.3 || this.frozen) return;
    this.seat = on;
    this.gaze.front();
    keepSeat(on);
    this.showControls();
  }

  /** The ship's headlights come on when it gets dark; under it the ground is in shade. */
  private lamps(): void {
    const { u } = this;
    const f = this.flight!;
    const sun = (u.uSun.value as Vector3).y;
    const on = this.aboard ? 1 - smooth(-0.04, 0.1, sun) : 0;
    const g = this.ship!.group;
    g.updateMatrixWorld();
    (u.uLampDir.value as Vector3).set(0, -0.1, -1).normalize().transformDirection(g.matrixWorld);
    const at = new Vector3(0, -0.1, -5.2).applyMatrix4(g.matrixWorld);
    (u.uLampAt.value as Vector4).set(at.x, at.y, at.z, on * 2.6);
    const air = Math.min(1, (u.uVeil.value as number) * 1.6 + (u.uFog.value as number) * 300);
    u.uBeam.value = on * air * 0.22;
    this.beams!.visible = on * air > 0.02;
    (u.uParked.value as Vector4).set(f.x, this.floor(f.x, f.z, f.y), f.z, 0.75 * (1 - smooth(3, 16, f.height)));
  }

  /** The land upside down, for the water. Only near a shore, on machines that have the time for it. */
  private drawMirror(up: number): void {
    const { u, liquid } = this;
    u.uReflects.value = 0;
    if (!liquid || u.uLava.value || !u.uFine.value || up > 500) return;
    const sea = this.terrain!.sea!;
    const key = `${Math.round(this.pos.x / 60)},${Math.round(this.pos.z / 60)}`;
    if (key !== this.shoreAt) {
      this.shoreAt = key;
      this.shore = false;
      for (let i = 0; i < 40 && !this.shore; i++) {
        const [a, d] = [i * 2.39996, 30 * i ** 0.9];
        this.shore = this.field!.height(this.pos.x + Math.cos(a) * d, this.pos.z + Math.sin(a) * d) < sea - 0.3;
      }
    }
    if (!this.shore) return;
    const r = this.renderer;
    const size = r.getDrawingBufferSize(new Vector2());
    const [w, h] = [size.x >> 1, size.y >> 1];
    if (this.mirror.width !== w || this.mirror.height !== h) this.mirror.setSize(w, h);
    // the same eye, as far under the water as it is above it, looking up as much as it looks down
    const c = this.mirrorCamera;
    const from = this.camera;
    c.fov = from.fov;
    c.aspect = from.aspect;
    c.updateProjectionMatrix();
    c.position.set(from.position.x, 2 * sea - from.position.y, from.position.z);
    const look = new Vector3(0, 0, -1).applyQuaternion(from.quaternion);
    const top = new Vector3(0, 1, 0).applyQuaternion(from.quaternion);
    look.y *= -1;
    top.y *= -1;
    c.up.copy(top.negate());
    c.lookAt(look.add(c.position));
    c.updateMatrixWorld();
    c.layers.set(0);
    if (this.plants?.visible) c.layers.enable(1);
    (u.uReflect.value as Matrix4).multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    const into = r.getRenderTarget();
    const alpha = r.getClearAlpha();
    const deck = this.deck?.mesh;
    const above = deck?.visible;
    liquid.visible = false;
    if (deck) deck.visible = false;
    u.uMirror.value = sea;
    r.setClearAlpha(0);
    this.tiles!.look(this.sight.look(c, c.position, u.uBend.value as number), false);
    r.setRenderTarget(this.mirror);
    r.clear();
    r.render(this.scene, c);
    r.setRenderTarget(into);
    r.setClearAlpha(alpha);
    u.uMirror.value = -1e6;
    liquid.visible = true;
    if (deck) deck.visible = !!above;
    u.uReflects.value = 1 - smooth(300, 500, up);
  }

  /** 0 in the air, 1 where space begins: there it has to look as it does out there. */
  get nearSpace(): number {
    return this.landing ? (this.u.uStarsUp.value as Vector2).y : 0;
  }

  /** For the finishing touches: where the sun is, what smears, and the mood of the light. */
  finish(post: Post): void {
    if (!this.landing) return;
    const { u, camera } = this;
    const sun = u.uSun.value as Vector3;
    const ahead = sun.clone().applyQuaternion(camera.quaternion.clone().invert());
    if (ahead.z < -0.05 && sun.y > -0.06) {
      const e = camera.projectionMatrix.elements;
      const air = Math.min(1, 0.25 + 1.2 * (u.uVeil.value as number));
      post.sun = {
        x: 0.5 + (0.5 * ahead.x * e[0]) / -ahead.z - 0.5 * e[8], y: 0.5 + (0.5 * ahead.y * e[5]) / -ahead.z,
        strength: (u.uDim.value as number) * air * (0.45 + 0.55 * (1 - smooth(0.1, 0.5, sun.y))) * ((u.uClouds.value as number) > 0.98 ? 0.2 : 1),
      };
    }
    const f = this.flight!;
    const fast = this.aboard ? smooth(0.3, 1, f.speed / Math.max(1, f.topSpeed())) : 0;
    if (this.aboard && this.seated && !this.still) post.motion = null; // it would smear the cockpit too
    else post.motion = { camera, turn: 0.4, rush: this.still ? 0 : 0.4 * fast * (1 - 0.85 * smooth(900, 5000, f.height)), keep: this.aboard ? 0.55 : 0 };
    // shade takes a little of the sky's colour, sunlit parts a little of a low sun's
    const hue = (c: Color, k: number): RGB => {
      const l = Math.max(0.05, luma(c.toArray() as RGB));
      return c.toArray().map((v) => 1 + k * (Math.min(1.8, v / l) - 1)) as RGB;
    };
    const day = (u.uVeil.value as number) * smooth(-0.2, 0.1, sun.y);
    post.mood = { shade: hue(u.uZenith.value as Color, 0.1 * day), light: hue(u.uSunset.value as Color, 0.14 * day * Math.exp(-((sun.y / 0.2) ** 2))) };
  }

  // --- the place ---------------------------------------------------------------------------------

  // --- night sky and eclipses ----
  private readonly names = new SkyLabels();
  private night = false;
  private slider: HTMLInputElement | null = null;
  private nightButton: HTMLButtonElement | null = null;
  private eclipseButton: HTMLButtonElement | null = null;
  private skyLine: HTMLElement | null = null;
  /** the hour is on its way from .. to, and the eyes turn along */
  private turning: { from: number; to: number; k: number; yaw: number; pitch: number; goal: { yaw: number; pitch: number } } | null = null;
  /** seconds into the eclipse; -1: none */
  private eclipse = -1;

  /** Can you see the stars from here at night? */
  private get canStargaze(): boolean {
    return !!this.landing && (this.air?.clouds ?? 0) < 0.99;
  }
  private get canEclipse(): boolean {
    return this.landing?.planet.name === 'Earth' && !this.landing.moon && this.landing.model.solar;
  }

  // --- the Earth as it is right now ----

  private rightNow = false;
  private nowButton: HTMLButtonElement | null = null;
  private nowLine: HTMLElement | null = null;
  private readonly weathers: HTMLInputElement[] = [];
  private stormWord: HTMLElement | null = null;
  private told = 0;
  private heardSky: Now | null = null;
  private deafSky = false;

  /** How far east (rad) of the middle of this land the sun's meridian is at hour 0. */
  private sunEast(): number {
    const l = this.landing!;
    const [up, sun, pole] = [l.up.clone().normalize(), l.toStar.clone().normalize(), this.pole];
    return Math.atan2(pole.dot(new Vector3().crossVectors(up, sun)), sun.dot(up) - sun.dot(pole) * up.dot(pole));
  }
  /** The meridian of this globe (rad, east) that the sun stands over: the one clock for the ground and for space. */
  get sunLon(): number | null {
    return this.landing && this.round ? (this.round.patch.at.lon * Math.PI) / 180 + this.sunEast() - this.hour : null;
  }
  private hourOf(sunLon: number): number {
    if (!this.round) return this.hour;
    const h = (this.round.patch.at.lon * Math.PI) / 180 + this.sunEast() - sunLon;
    return Math.atan2(Math.sin(h), Math.cos(h));
  }

  /** What the slider shows: 0 with the sun at its highest, midnight at both ends. */
  private clock(): string {
    const h = this.hour - (this.landing ? this.sunEast() : 0);
    return String((Math.atan2(Math.sin(h), Math.cos(h)) * 180) / Math.PI);
  }

  /** The hour at which this place has the sun where it stands there now. */
  private realHour(at = new Date()): number {
    const first = -this.sunEast();
    const full = Math.PI * 2;
    return (((((sunHour(this.earth!.patch.at.lon, at) - first) % full) + full * 1.5) % full) - Math.PI);
  }

  /** Real time of day and, with a connection, the real weather. */
  goLive(on = !this.rightNow, atOnce = false): void {
    if (!this.earth || !this.landing) return;
    this.rightNow = on;
    keepNow(on);
    this.stopEclipse();
    this.night = false;
    this.ownWeather(on && live ? 'real' : on ? 'calm' : 'changing');
    const to = on ? this.realHour() : this.bestHour(this.landing.toStar, (sun) => -Math.abs(sun.y - 0.5)).hour;
    if (atOnce) {
      this.hour = to;
      this.turning = null;
      this.turnSky();
    } else {
      const full = Math.PI * 2;
      const by = ((((to - this.hour) % full) + full * 1.5) % full) - Math.PI;
      const { yaw, pitch } = this;
      this.turning = { from: this.hour, to: this.hour + by, k: 0, yaw, pitch, goal: { yaw, pitch } };
    }
    this.told = 0;
    this.tellSky();
    this.tellNow();
  }
  /** Back from the real weather to the kind this place has at this time of the year. */
  private ownWeather(mode: WeatherMode): void {
    const w = this.weather;
    if (!w) return;
    const e = this.camera.position;
    if (w.mode === 'real' && this.earth) w.become(this.climateAt(e.x, e.z));
    w.mode = mode;
  }

  /** Something was set by hand: no longer live. */
  private byHand(): void {
    if (!this.rightNow) return;
    this.rightNow = false;
    keepNow(false);
    if (this.weather?.mode === 'real') this.ownWeather('changing');
    this.tellNow();
  }

  private tellNow(): void {
    this.nowButton?.setAttribute('aria-pressed', String(this.rightNow));
    for (const r of this.weathers) r.checked = r.value === this.weather?.mode;
    if (this.stormWord && this.weather) this.stormWord.textContent = this.weather.climate.storm;
    if (!this.nowLine || !this.earth) return;
    this.nowLine.hidden = !this.rightNow;
    if (!this.rightNow) return;
    const e = this.camera.position;
    const n = news.here(this.earth.geo(e.x, e.z));
    const shift = n ? n.offset : (this.earth.patch.at.lon / 15) * 3600;
    const clock = new Date(Date.now() + shift * 1000).toISOString().slice(11, 16);
    const text = n ? `${clock} there, ${Math.round(n.warm)} °C, ${wordFor(n.code)}, wind ${Math.round(n.wind * 3.6)} km/h. Weather: Open-Meteo.` : `About ${clock} there by the sun.${!live ? '' : news.failed ? ' The weather can’t be loaded right now.' : ' Asking for the weather …'}`;
    if (this.nowLine.textContent !== text) this.nowLine.textContent = text;
  }

  /** Keep up with the real day; once a frame. */
  private follow_(dt: number): void {
    const white = this.u.uWhite;
    const w = this.weather;
    white.value += ((w?.mode === 'real' ? (w.real?.white ?? 0) : w && w.climate.kind === 'snow' ? Math.min(1, 2 * w.strength) : 0) - white.value) * (1 - Math.exp(-dt * 0.5));
    if (!this.rightNow || !this.earth) return;
    if (live) {
      const e = this.camera.position;
      const at = this.earth.geo(e.x, e.z);
      news.follow(at, performance.now() / 1000);
      const now = news.here(at);
      if (w) w.real = now && actual(now);
      if (now !== this.heardSky || news.failed !== this.deafSky) this.told = 0; // say it at once, also where frames are slow
      this.heardSky = now;
      this.deafSky = news.failed;
    }
    const t = performance.now() / 1000;
    if (t < this.told) return;
    this.told = t + 1;
    this.tellNow();
    if (this.turning) return;
    const hour = this.realHour();
    if (Math.abs(hour - this.hour) < 0.0012) return;
    this.hour = hour;
    this.turnSky();
    if (this.slider) this.slider.value = this.clock();
  }

  private turnTo(hour: number, towards: Vector3, pitch?: number): void {
    const full = Math.PI * 2;
    const by = ((((hour - this.hour) % full) + full * 1.5) % full) - Math.PI;
    const yaw = Math.atan2(-towards.x, -towards.z);
    const round = ((((yaw - this.yaw) % full) + full * 1.5) % full) - Math.PI;
    this.turning = { from: this.hour, to: this.hour + by, k: 0, yaw: this.yaw, pitch: this.pitch, goal: { yaw: this.yaw + round, pitch: pitch ?? Math.min(0.75, Math.asin(Math.min(1, Math.max(0, towards.y))) - 0.12) } };
  }

  /** The largest moon, which may stand wherever it looks best: nothing in the map says where it is today. */
  private leading(): (typeof this.bodies)[number] | null {
    const m = this.bodies.reduce<(typeof this.bodies)[number] | null>((a, b) => (b.angle > (a?.angle ?? 0.02) ? b : a), null);
    return m?.fixed ? null : m;
  }
  /** The hour that suits `score` best (its arguments: the sun, and a direction in the sky). */
  private bestHour(dir: Vector3, score: (sun: Vector3, at: Vector3) => number): { hour: number; at: Vector3 } {
    let best = -Infinity;
    let out = { hour: this.hour, at: dir };
    for (let i = 0; i < 180; i++) {
      const hour = (i / 180) * Math.PI * 2 - Math.PI;
      const f = this.frameAt(hour);
      const at = dir.clone().transformDirection(f);
      const s = score(this.landing!.toStar.clone().transformDirection(f), at);
      if (s > best) [best, out] = [s, { hour, at }];
    }
    return out;
  }

  /** Wait for the dark and look up; or go back to the day. */
  stargaze(on = !this.night): void {
    if (!this.landing || !this.canStargaze) return;
    this.byHand();
    this.stopEclipse();
    this.night = on;
    if (this.aboard && on && this.flight?.state === 'parked') this.useShip();
    if (this.weather) this.weather.mode = on ? 'calm' : 'changing';
    const g = this.landing.guide;
    const orion = g?.shapes.find((s) => s.name === 'Orion')?.lines ?? [];
    const what = new Vector3();
    if (g?.sight) what.set(...g.sight);
    else if (g?.sun) what.set(...g.sun.dir);
    else for (const [a, b] of orion) what.add(new Vector3(a[0] + b[0], a[1] + b[1], a[2] + b[2]));
    if (!what.lengthSq()) what.set(1, 0, 0);
    what.normalize();
    const { hour, at } = on
      ? this.bestHour(what, (sun, p) => Math.min(0, -0.36 - sun.y) * 4 - Math.abs(p.y - 0.5))
      : this.bestHour(this.landing.toStar, (sun) => -Math.abs(sun.y - 0.5));
    this.turnTo(hour, on && innerWidth > 760 ? at.clone().applyAxisAngle(new Vector3(0, 1, 0), -0.24) : at, on ? undefined : 0.05);
    this.tellSky();
  }

  /** Stand in the Moon's shadow. */
  startEclipse(): void {
    if (!this.landing || !this.canEclipse) return;
    this.byHand();
    this.night = false;
    if (this.weather) this.weather.mode = 'calm';
    const { hour, at } = this.bestHour(this.landing.toStar, (sun) => -Math.abs(sun.y - 0.36));
    // left of the panel, over land without trees in front
    const wide = innerWidth > 760;
    this.turnTo(hour, at.clone().applyAxisAngle(new Vector3(0, 1, 0), wide ? -0.2 : 0), 0.2);
    const flat = Math.hypot(at.x, at.z);
    this.plants?.clearView({ x: this.pos.x, z: this.pos.z, dx: at.x / flat, dz: at.z / flat });
    this.fovGoal = 42;
    this.eclipse = 0;
    this.tellSky();
  }

  private stopEclipse(): void {
    if (this.eclipse < 0) return;
    this.eclipse = -1;
    this.fovGoal = FOV;
    this.plants?.clearView(null);
    const { u } = this;
    u.uDim.value = 1;
    (u.uMoonAt.value as Vector4).w = 0;
    (u.uUmbra.value as Vector4).set(0, 0, 0, 0);
    (u.uSunColor.value as Color).copy(this.landing!.light).multiplyScalar(this.glare);
    u.uSunSize.value = SUN_FROM_EARTH;
    for (const b of this.bodies) b.object.group.visible = true;
    this.turnSky();
    this.tellSky();
  }

  private tellSky(): void {
    if (this.nightButton) this.nightButton.textContent = this.night ? 'Back to day' : 'Night sky';
    if (this.eclipseButton) this.eclipseButton.textContent = this.eclipse >= 0 ? 'Stop the eclipse' : 'Watch an eclipse';
    if (!this.skyLine) return;
    const sun = this.landing?.guide?.sun;
    let text = '';
    if (this.eclipse >= 0) text = [...ECLIPSE_STAGES].reverse().find((s) => s.at <= this.eclipse)!.text;
    else if (this.night && sun) {
      const far = sun.ly < 100 ? sun.ly.toFixed(sun.ly < 20 ? 1 : 0) : Number(sun.ly.toPrecision(2)).toLocaleString('en-US');
      text = sun.ly > 1e6 ? 'The ring marks the Milky Way, our home galaxy. Its light left 2.5 million years ago.' : `The ring marks our Sun, ${far} light-years away. ${sun.mag < 2 ? 'From here it’s one of the brighter stars.' : sun.mag < 4.5 ? 'From here it’s just another star.' : sun.mag < 6.5 ? 'You could only just see it without a telescope.' : 'You’d need a telescope to see it.'}`;
    } else if (this.night) text = 'These are the real stars and their names.';
    if (this.skyLine.textContent !== text) this.skyLine.textContent = text;
    this.skyLine.hidden = !text;
  }

  /** Move the sky along; once a frame. */
  private skyTime(dt: number): void {
    this.follow_(dt);
    const { u, turning: go } = this;
    if (go) {
      go.k = Math.min(1, go.k + dt / 3.2);
      const s = smooth(0, 1, go.k);
      this.hour = go.from + (go.to - go.from) * s;
      this.yaw = go.yaw + (go.goal.yaw - go.yaw) * s;
      this.pitch = go.pitch + (go.goal.pitch - go.pitch) * s;
      if (go.k >= 1) this.turning = null;
      if (this.slider) this.slider.value = this.clock();
      this.turnSky();
    }
    if (this.eclipse < 0) return;
    if (!go) this.eclipse += dt;
    if (this.eclipse >= ECLIPSE_S) {
      this.stopEclipse();
      return;
    }
    const m = moonPath(this.eclipse);
    const open = Math.max(0, 1 - covered(Math.hypot(m.x, m.y), 1, MOON_SIZE));
    // eyes get used to the dark, so half a Sun still looks like day
    const dim = 0.006 + 0.994 * open ** 0.42;
    u.uDim.value = dim;
    (u.uSunColor.value as Color).copy(this.landing!.light).multiplyScalar(this.glare * open ** 0.42);
    const sun = u.uSun.value as Vector3;
    const size = (u.uSunSize.value = SUN_FROM_EARTH * 2.6);
    const side = new Vector3(0, 1, 0).cross(sun).normalize().addScaledVector(new Vector3(0, 1, 0), -0.35).normalize();
    const over = new Vector3().crossVectors(sun, side).normalize();
    const at = sun.clone().addScaledVector(side, m.x * size).addScaledVector(over, m.y * size).normalize();
    (u.uBefore.value as Vector4).w = 0;
    (u.uMoonAt.value as Vector4).set(at.x, at.y, at.z, size * MOON_SIZE);
    // the shadow comes over the hills from one side and leaves to the other
    const edge = (32 - this.eclipse) * 5200;
    const back = (50 - this.eclipse) * 5200;
    const flat = Math.hypot(side.x, side.z);
    (u.uUmbra.value as Vector4).set(-side.x / flat, -side.z / flat, edge, edge + 1e6);
    if (this.eclipse > 41) (u.uUmbra.value as Vector4).set(-side.x / flat, -side.z / flat, -1e6, back);
    for (const b of this.bodies) b.object.group.visible = false;
    (u.uBigMoon.value as Vector4).w = 0;
    this.tellSky();
  }

  /** Matrix from scene directions to the walker's (x east, y up, -z north), at `hour` (radians of turning). */
  private frameAt(hour: number): Matrix4 {
    const up = this.upHere().applyAxisAngle(this.pole, hour);
    const east = new Vector3().crossVectors(this.pole, up);
    if (east.lengthSq() < 1e-4) east.set(1, 0, 0).cross(up);
    east.normalize();
    const south = new Vector3().crossVectors(east, up);
    return new Matrix4().makeBasis(east, up, south).transpose();
  }

  /** Which way is up where you are: on a round world it turns as you fly on, and the sun with it. */
  private upHere(): Vector3 {
    const up = this.landing!.up.clone().normalize();
    const [f, patch] = [this.flight, this.round?.patch];
    if (!f || !patch) return up;
    const g = patch.geo(f.x, f.z);
    const [a, b] = [(patch.at.lat * Math.PI) / 180, (g.lat * Math.PI) / 180];
    return up.addScaledVector(this.pole, -Math.sin(a)).normalize().applyAxisAngle(this.pole, ((g.lon - patch.at.lon) * Math.PI) / 180).multiplyScalar(Math.cos(b)).addScaledVector(this.pole, Math.sin(b)).normalize();
  }
  /** The sky goes along with the way you have flown. */
  private goAlong(): void {
    const { flight: f, round } = this;
    if (!f || !round || this.turning) return;
    if (Math.hypot(f.x - this.skyAt.x, f.z - this.skyAt.y) > round.patch.r * 0.0012) this.turnSky();
  }
  private readonly skyAt = new Vector2();

  private toLocal(d: Vector3): Vector3 {
    return d.clone().transformDirection(this.frameOf);
  }

  /** Place sun, stars and moons for the hour. */
  private turnSky(): void {
    const l = this.landing!;
    this.frameOf = this.frameAt(this.hour);
    if (this.flight) this.skyAt.set(this.flight.x, this.flight.z);
    const sun = (this.u.uSun.value as Vector3).copy(this.toLocal(l.toStar));
    const high = this.flight && this.aboard ? Math.max(0, this.flight.height) / this.r : 0;
    (this.u.uToScene.value as Matrix3).setFromMatrix4(this.frameOf.clone().transpose());
    const first = this.frameAt(0);
    let glow = 0;
    const big = this.bodies.reduce<(typeof this.bodies)[number] | null>((a, b) => (b.angle > (a?.angle ?? 0) ? b : a), null);
    const veil = this.u.uBigMoon.value as Vector4;
    veil.w = 0;
    for (const b of this.borrowed ? [] : this.bodies) {
      // a moon keeps one face to its planet, which therefore hangs still while the stars go round
      const f = b.fixed ? first : this.frameOf;
      const at = b.dir.clone().transformDirection(f);
      if (b.at) {
        // as far off and as wide as it is out there, seen from where you are
        at.multiplyScalar(b.at.length()).y -= 1 + high;
        b.angle = Math.asin(Math.min(0.95, b.size / at.length()));
        at.normalize();
        b.object.group.scale.setScalar(b.dist * Math.sin(Math.max(b.angle, 0.0004)));
      }
      b.object.group.position.copy(at).multiplyScalar(b.dist);
      if (b === big && b.object.group.visible && !b.object.look.rings && !b.odd) veil.set(at.x, at.y, at.z, b.angle);
      const tilt = new Quaternion().setFromEuler(new Euler(0, 0, b.object.look.tilt));
      b.object.group.quaternion.setFromRotationMatrix(f).multiply(tilt);
      if (b.moon && !l.moon) {
        // moons turn the same face to their planet all the time: the middle of their maps
        const face = at.clone().negate();
        const north = this.pole.clone().transformDirection(f);
        const side = face.clone().cross(north).normalize();
        b.object.group.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(face, side.clone().cross(face), side));
      }
      b.object.setLight(b.toStar ? this.toLocal(b.toStar) : sun, l.light);
      const lit = 0.5 - 0.5 * at.dot(sun);
      const g = Math.min(0.13, b.angle ** 2 * 3) * lit * Math.max(0, at.y + 0.1);
      if (g > glow) {
        glow = g;
        (this.u.uGlowDir.value as Vector3).copy(at);
      }
    }
    (this.u.uGlow.value as Color).setRGB(glow, glow, glow * 1.05);
    this.shadowKey = '';
  }

  /** No sunlight comes through a planet, a moon or the Death Star that stands before the sun. */
  private standBefore(station: { dir: Vector3; wide: number } | null): void {
    if (this.eclipse >= 0 || !this.landing) return;
    const { u } = this;
    const sun = u.uSun.value as Vector3;
    const size = Math.max(u.uSunSize.value as number, 0.0011);
    const block = (u.uBefore.value as Vector4).set(0, 0, 0, 0);
    let open = 1;
    const look = (dir: Vector3, wide: number): void => {
      if (wide < size * 0.5) return;
      const free = smooth(-size, size, Math.acos(Math.max(-1, Math.min(1, dir.dot(sun)))) - wide);
      if (free >= open) return;
      open = free;
      block.set(dir.x, dir.y, dir.z, wide);
    };
    for (const b of this.bodies) if (b.object.group.visible) look(b.object.group.position.clone().normalize(), b.angle);
    if (station) look(station.dir, station.wide);
    const dim = open ** 0.42;
    u.uDim.value = 0.006 + 0.994 * dim;
    (u.uSunColor.value as Color).copy(this.landing.light).multiplyScalar(this.glare * dim);
  }

  /** What hangs round this world out in space hangs here too: places from its middle, in its radii, in the directions of the scene. */
  hang(what: Hung): void {
    for (const [i, b] of this.bodies.entries()) {
      const h = what.get(this.landing!.sky[i].name);
      if (!h) continue;
      const far = h.at.length();
      // a planet hangs still over its moon, where that one's map has it
      if (!b.fixed) b.dir.copy(h.at).normalize();
      b.at = b.dir.clone().multiplyScalar(far);
      b.size = h.size;
      if (h.toStar) b.toStar = h.toStar.clone();
    }
  }
  /** what hangs in this sky belongs to another land for now */
  private borrowed = false;
  /** the Death Star: its picture in the sky, and where it hangs (radii, directions of the globe) */
  private station: Mesh | null = null;
  stationSpot: Vector3 | null = null;
  private stationSeen(): ReturnType<typeof stationFrom> | null {
    const { flight: f, round, stationSpot: at } = this;
    if (!f || !round || !at) return null;
    const g = this.aboard ? round.geo(f.x, f.z) : round.geo(this.pos.x, this.pos.z);
    return stationFrom(at, g.lat, g.lon, this.aboard ? f.height / this.r : 0);
  }
  /** Turn to the Death Star; from too far away it comes over. */
  private findStation(): void {
    const { flight: f, round } = this;
    if (!f || !round || !this.stationSpot) return;
    const g = this.aboard ? round.geo(f.x, f.z) : round.geo(this.pos.x, this.pos.z);
    if (!this.stationSeen()!.up) this.stationSpot = stationOver(g.lat, g.lon);
    const { dir } = this.stationSeen()!;
    this.headFor = Math.atan2(-dir.x, -dir.z);
  }

  /** What bad weather is like here at this time of the year. */
  private climateAt(x: number, z: number): Climate {
    const { map } = this.earth!;
    const at = this.earth!.geo(x, z);
    const c = map.colour(at);
    return earthClimate(at.lat, this.field?.height(x, z) ?? 0, isDesert(c, map.green(at)), new Date().getMonth() + 1);
  }

  /** Colours, snow line and towns for where you are now; they change on the way round the Earth. */
  private follow(x: number, z: number): void {
    // (townHouses.ts builds on the same streets as the ground shows)
    const { earth, u } = this;
    if (!earth || (this.townsAt && Math.hypot(x - this.townsAt.x, z - this.townsAt.z) < 2500)) return;
    this.townsAt = { x, z };
    const at = earth.geo(x, z);
    const c = earth.map.colour(at);
    if (this.weather && this.weather.mode !== 'real') {
      const kind = this.climateAt(x, z);
      if (kind.kind !== this.weather.climate.kind) this.weather.become(kind), this.tellNow();
    }
    const k = Math.max(0.3, Math.min(0.62, luma(c) * 1.4)) / Math.max(0.02, luma(c));
    if (!this.city) {
      ['uLow', 'uMid', 'uHigh', 'uPeak'].forEach((n, i) => (u[n].value as Color).copy(mul(c, k * [0.7, 0.98, 1.2, 1.38][i])));
      u.uLife.value = earth.map.green(at);
      u.uIcy.value = luma(c) > 0.66 ? 0.5 : 0;
      u.uDunes.value = luma(c) > 0.36 && (u.uLife.value as number) < 0.1 && c[0] > c[2] * 1.4 ? 0.7 : 0;
      u.uSnow.value = Math.max(300, 5200 * Math.cos((Math.min(80, Math.abs(at.lat)) * Math.PI) / 180) ** 1.4 - 300);
    }
    // the biggest and the nearest ones
    const list = earth.map.towns(at, 420000).map((t) => ({ ...t, seen: t.town.radius / (t.far + 9000) })).sort((a, b) => b.seen - a.seen);
    (u.uTowns.value as Vector4[]).forEach((v, i) => {
      const t = list[i]?.town;
      if (t) v.set(...earth.patch.local(t), t.radius, ((t.lat * 37.7 + t.lon * 91.3) % 1 + 1) % 1);
      else v.set(0, 0, 0, 0);
    });
    u.uUrban.value = list.reduce((a, t) => Math.max(a, (Math.min(1, t.town.radius / 9000) * t.town.radius) / (t.town.radius + 2 * Math.max(0, t.far - t.town.radius))), 0.25);
    const quarters: Quarter[] = list.slice(0, 16).map(({ town }, i) => {
      const v = (u.uTowns.value as Vector4[])[i];
      return { x: v.x, z: v.y, radius: v.z, own: v.w, people: town.people, town };
    });
    // round a real place the ground shows a picture from space instead of drawn streets
    if (this.city && this.houses) {
      this.houses.clear = 11000;
      this.suburbs!.towns = live?.ready ? [] : [OUTSKIRTS];
    }
    if (this.houses) this.houses.towns = live?.ready ? [] : quarters;
    if (this.skyline) {
      this.skyline.clear = this.city && live?.ready ? 1600 : this.houses!.clear; // the real map goes on beyond the place
      this.skyline.towns(quarters, this.outer && { q: OUTSKIRTS, land: this.outer });
    }
  }

  private liveTowns: LiveTowns | null = null;
  /** the country round here */
  private land = '';
  /** how much of the news of the map this view has read */
  private heard = 0;
  /** new heights have come: the land may take a little longer until then */
  private fresh = 0;
  private known_ = false;
  private coverAt = -1;
  private spotAt(x: number, z: number): [number, number] {
    const p = this.round!.patch;
    const round = 2 * Math.PI * p.r;
    const u = (p.x0 + x / p.k) / round + 0.5;
    return [u - Math.floor(u), (p.z0 + z / p.k) / round + 0.5];
  }
  /** The real map: ask for what is near, and show what has come. */
  private ask(eye: Vector3, up: number): void {
    const { round: earth, map: live, u } = this;
    if (!live || !earth) return;
    const at = earth.geo(eye.x, eye.z);
    if (this.earth) {
      const next = EARTH_PLACES.find((q) => Math.abs(q.lat - at.lat) < 0.4 && Math.abs(q.lon - at.lon) < 0.6 && q.id !== this.city?.id);
      (u.uBare.value as Vector3).set(...(next ? earth.patch.local(next) : ([0, 0] as [number, number])), next ? (next.id === 'giza' ? 1100 : 130) : 0);
    }
    const o = this.over;
    live.slices = this.share > 0.45 ? 4 : 8;
    live.update({ ...at, up, speed: o?.speed ?? 0, heading: o?.heading ?? 0 }, this.land, this.share > 0.45 ? 2048 : 1024);
    this.read();
    u.uLive.value = live.picture(this.renderer);
    (u.uLiveAt.value as Vector4[]).forEach((v, i) => {
      const s = live.squares[i];
      if (!s) return void v.set(0, 0, 0, 0);
      const [x, z] = earth.patch.local({ lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * s.v))) * 180) / Math.PI, lon: s.u * 360 - 180 });
      v.set(x, z, s.side * live.round * earth.patch.k, s.layer);
    });
    const cover = live.version + 1000 * (this.liveTowns?.woods ?? 0);
    if (cover !== this.coverAt) {
      this.coverAt = cover;
      this.plants?.again();
    }
    if (live.ready !== this.known_) {
      this.known_ = live.ready;
      this.townsAt = null;
      this.follow(eye.x, eye.z);
    }
    this.liveTowns?.update(eye.x, eye.z, up, this.share);
  }
  /** Heights that have just become known. */
  private read(): void {
    const p = this.round?.patch;
    const { map: live } = this;
    if (!live || !p || this.heard === live.news.length) return;
    for (; this.heard < live.news.length; this.heard++) {
      const s = live.news[this.heard];
      const side = s.side * live.round * p.k;
      let [x, z] = [((s.u - 0.5) * live.round - p.x0) * p.k, ((s.v - 0.5) * live.round - p.z0) * p.k];
      const round = live.round * p.k;
      if (side < round / 2) x -= round * Math.round((x + side / 2) / round);
      this.tiles?.stale(x, z, x + side, z + side, (a, b) => live.relief.better(s.level, ...this.spotAt(a, b)));
      this.fresh = performance.now() + 2500;
      this.liveTowns?.again(x, z, x + side, z + side);
    }
    this.heights?.again();
    this.plants?.again();
    this.rockAt = '';
    this.townHeights.clear();
    this.shadowKey = '';
  }

  /** Where you are on the real Earth, or null elsewhere. `up`: m above the ground; `heading`: from north, clockwise; `out`: m from the middle of this land. */
  get over(): (Geo & { up: number; heading: number; speed: number; out: number; /** which way the Death Star is, when it can be seen */ station: number | null }) | null {
    const { round: earth, flight: f } = this;
    if (!earth || !f || !this.landing) return null;
    const [x, z] = this.aboard ? [f.x, f.z] : [this.pos.x, this.pos.z];
    const s = this.stationSeen();
    return { ...earth.geo(x, z), station: s?.up ? Math.atan2(s.dir.x, -s.dir.z) : null, up: this.aboard ? f.height : 0, heading: -(this.aboard ? f.lookYaw : this.yaw), speed: this.aboard ? f.speed : 0, out: Math.hypot(x, z) };
  }
  /** How the ship goes on once the ground is gone: where it is (straight up from the middle of the world) and how it points, in the
   *  directions of the scene, which side is up for it, and where that is on a real globe. */
  get outbound(): { up: Vector3; toStar: Vector3; /** in radii of this world a second */ speed: number; way: Vector3; top: Vector3; north: Vector3; go: number; rolled: number; at: Geo | null; high: number; keys: readonly string[] } | null {
    const f = this.flight;
    const l = this.landing;
    if (!f || !l) return null;
    const back = this.frameOf.clone().transpose();
    this.turnSky(); // north and up here, not in the middle of this land
    back.copy(this.frameOf).transpose();
    const { r } = this;
    const turn = new Quaternion().setFromEuler(new Euler(f.lookPitch, f.lookYaw, this.tilt, 'YXZ'));
    const out = (v: Vector3): Vector3 => v.transformDirection(back);
    return { up: out(new Vector3(0, 1, 0)), toStar: l.toStar.clone().normalize(), speed: f.speed / r, way: out(new Vector3(0, 0, -1).applyQuaternion(turn)), top: out(new Vector3(0, 1, 0).applyQuaternion(turn)), north: out(new Vector3(0, 0, -1)), go: f.speed / f.topSpeed(f.ceiling), rolled: f.rolled, at: this.round?.geo(f.x, f.z) ?? null, high: f.height / r, keys: [...this.keys] };
  }
  /** This world has turned and moved on since its ground was made: sun, stars and moons stand as they do out there now. `body`: how its globe lies; `up`: for
   *  ground that isn't round; `hung`: its moons and neighbours; `station`: the Death Star. */
  face(body: Quaternion, toStar: Vector3, up: Vector3, hung: Hung, station: Vector3 | null): void {
    const l = this.landing;
    if (!l) return;
    const turn = body.clone().multiply(l.body.getWorldQuaternion(new Quaternion()).invert());
    const globe = new Group();
    globe.quaternion.copy(body);
    globe.updateMatrixWorld();
    const at = this.round?.patch.at;
    const [a, o] = at ? [(at.lat * Math.PI) / 180, (at.lon * Math.PI) / 180] : [0, 0];
    this.landing = { ...l, body: globe, toStar: toStar.clone(), up: at ? new Vector3(Math.cos(a) * Math.cos(o), Math.sin(a), -Math.cos(a) * Math.sin(o)).applyQuaternion(body) : up.clone() };
    if (at) this.pole.set(0, 1, 0).applyQuaternion(body).normalize();
    for (const b of this.bodies) if (b.fixed) b.dir.applyQuaternion(turn);
    this.hang(hung);
    if (station) this.stationSpot = station.clone();
    this.hour = 0;
    this.turning = null;
    this.turnSky();
  }
  /** how far the middle of the picture is moved for the sidebar, px */
  private aside = 0;
  /** what is left of how the view leaned out there; it goes away little by little */
  private tilt = 0;
  /** In from space this moment: the ship points as it did out there, and goes on as fast. */
  arrive(way: Vector3, speed: number, rolled: number, keys: Iterable<string>, tilt = 0): void {
    this.tilt = tilt;
    const f = this.flight!;
    const { yaw, pitch } = aimOf(this.toLocal(way));
    Object.assign(f, { yaw, lookYaw: yaw, pitch: Math.min(0, Math.max(-1.3, pitch)), rolled });
    f.lookPitch = f.pitch;
    f.speed = Math.min((0.9 * f.height) / Math.max(0.45, -Math.sin(f.pitch)), Math.max(f.topSpeed() * 0.3, speed)); // it slows down little by little
    for (const k of keys) this.keys.add(k);
  }
  /** m from the middle of this world to its ground */
  private get r(): number {
    return this.round?.patch.r ?? 0.5 / (this.u.uBend.value as number);
  }

  /** While you are still coming down from space: the ground that is ready moves along below the ship. False when that place is too far off. */
  below(at: Geo | null, high: number): boolean {
    const { flight: f, round } = this;
    if (!f || !this.tiles) return false;
    const [x, z] = round && at ? round.patch.local(at) : [f.x, f.z];
    if (Math.hypot(x, z) > 0.6 * this.r) return false;
    Object.assign(f, { x, z, y: this.floor(x, z) + high * this.r });
    this.pos.set(x, this.floor(x, z), z);
    this.follow(x, z);
    if (round && this.map) {
      this.map.update({ ...round.geo(x, z), up: high * this.r, speed: 0, heading: 0 }, this.land, this.share > 0.45 ? 2048 : 1024);
      this.read();
    }
    this.tiles.update(x, z, 8, high * this.r);
    return true;
  }
  /** Out into space: the ground stays as it is, out of sight, in case you turn round. */
  rest(): void {
    this.hush();
  }
  /** 0 at night, 1 by day */
  get daylight(): number {
    return smooth(-0.12, 0.25, (this.u.uSun.value as Vector3).y);
  }
  /** how far up the ship is, as a share of the air */
  get rising(): number {
    const f = this.flight;
    return this.aboard && f?.state === 'flying' ? f.height / f.ceiling : 0;
  }
  /** What this land was made from. */
  get landed(): Landing | null {
    return this.landing;
  }
  get flying(): boolean {
    return this.aboard && this.flight?.state === 'flying' && !this.leaving;
  }

  /** Where the ship of `o` is on this land. */
  private here(o: SurfaceView): [number, number, number] {
    const f = o.flight!;
    const [x, z] = this.round!.patch.local(o.round!.geo(f.x, f.z));
    return [x, f.y + o.level - this.level, z];
  }

  /** Make the ground ready for where the ship is over the other land; a little at a time. True when it is all there. */
  catchUp(o: SurfaceView): boolean {
    if (!this.tiles || !o.flight || !o.round) return true;
    const [x, y, z] = this.here(o);
    return this.tiles.update(x, z, 4, Math.max(0, y - this.floor(x, z)));
  }

  /** Take over from another view of the Earth in the middle of a flight. */
  join(o: SurfaceView): void {
    const [x, y, z] = this.here(o);
    const f = this.flight!;
    f.resume(o.flight!, x, y, z);
    this.pos.set(x, this.floor(x, z), z);
    // the sun stands where it stood: it has already come along on the way here
    this.hour = o.hour;
    this.tilt = o.tilt;
    this.exit = o.exit;
    this.aside = o.aside;
    // and the moons stay where they stood
    this.bodies.forEach((b, i) => o.bodies[i] && (b.dir.copy(o.bodies[i].dir), (b.at = o.bodies[i].at?.clone()), (b.size = o.bodies[i].size)));
    this.stationSpot = o.stationSpot?.clone() ?? null;
    if (this.borrowed) {
      this.borrowed = false;
      for (const b of this.bodies) this.sky.add(b.object.group);
      o.bodies = [];
    }
    if (this.weather && o.weather) this.weather.resume(o.weather);
    Object.assign(this, { throttle: o.throttle, gear: o.gear, fov: o.fov, fovGoal: o.fovGoal, backOff: o.backOff, pull: o.pull, night: o.night, rightNow: o.rightNow, aboard: true, drop: 0, glide: 0, course_: o.course_ });
    if (o.traffic) this.traffic ? this.traffic.resume(o.traffic) : (this.joined = o.traffic);
    this.listPlaces();
    if (this.globe) {
      // the ground keeps its colours at first and takes on those of this land as you fly on
      this.hues = SHADES.map((n) => (this.u[n].value as Color).clone());
      SHADES.forEach((n) => (this.u[n].value as Color).copy(o.u[n].value as Color));
    }
    for (const k of o.keys) this.keys.add(k);
    for (const [id, at] of o.touches) this.touches.set(id, at);
    this.push.copy(o.push);
    this.growth = o.share;
    this.townsAt = null;
    this.follow(x, z);
    this.turnSky();
    if (this.slider) this.slider.value = this.clock();
    this.tellSky();
    this.tellNow();
    this.showControls();
  }

  /** 0..1: how much grows here, less on slow machines. */
  set growth(k: number) {
    this.plants?.thin(k);
    this.city?.closeup.thin(k);
    this.share = k;
    this.u.uFine.value = k > 0.6 ? 1 : 0;
  }

  /** Air and clouds around someone `y` metres up: it thins out, and the weather stays below. */
  private breathe(dt: number, y: number): void {
    const { u, air, deck, weather } = this;
    const H = this.flight!.ceiling;
    const above = deck ? smooth(deck.height - 60, deck.height + 260, y) : smooth(0.1 * H, 0.25 * H, y);
    if (weather) weather.update(dt, above);
    else {
      u.uSway.value += dt;
      u.uDensity.value = air!.density;
      u.uClouds.value = air!.clouds;
      u.uFog.value = 1 / (air!.view * 1000 * 0.45);
    }
    if (deck) {
      const cover = weather ? weather.cover : air!.clouds;
      deck.mesh.position.set(this.camera.position.x, deck.height, this.camera.position.z);
      deck.cover.value = cover * (1 - 0.55 * this.nearSpace); // from up in space you don't see these
      deck.show.value = smooth(deck.height - 260, deck.height + 60, y);
      deck.mesh.visible = deck.show.value > 0 && cover > 0.05;
      u.uClouds.value *= 1 - above;
      // white all round while passing through
      const inside = Math.exp(-(((y - deck.height) / 150) ** 2)) * Math.min(1, cover * 1.4) ** 1.5;
      u.uFog.value = Math.max(u.uFog.value * Math.exp(-Math.max(0, y) / (0.9 * H)), inside / 80);
    } else u.uFog.value *= Math.exp(-Math.max(0, y) / (0.9 * H));
    if (this.round) u.uFog.value *= (this.globe ? 0.45 : 1) * thinned(y);
    if (this.eclipse >= 0) u.uClouds.value *= 0.3;
    (u.uDrift.value as Vector3).set(u.uSway.value * 9, u.uSway.value * 4, this.earth && this.eclipse < 0 ? (0.42 + 0.2 * above) * smooth(0.1, 0.4, air!.clouds) * (1 - smooth(0.7, 0.95, u.uClouds.value)) : 0);
    (u.uDeck.value as Vector4).set(((u.uTime.value as number) * 0.0006) % 1e4, ((u.uTime.value as number) * 0.0002) % 1e4, deck?.height ?? 2500, weather ? weather.cover : air!.clouds);
    u.uVeil.value = u.uDensity.value;
    u.uDensity.value *= 1 - 0.97 * smooth(0.22 * H, 0.95 * H, y);
  }

  private frozen = false;
  private readonly freeEye = new Vector3();
  private before = { yaw: 0, pitch: 0 };

  /** Hold the world still and let the camera go free (for photos). */
  set still(on: boolean) {
    if (on === this.frozen) return;
    this.frozen = on;
    if (on) {
      this.before = { yaw: this.yaw, pitch: this.pitch };
      this.freeEye.copy(this.camera.position);
      const e = new Euler().setFromQuaternion(this.camera.quaternion, 'YXZ');
      [this.yaw, this.pitch] = [e.y, e.x];
      this.glide = 0;
    } else Object.assign(this, this.before);
  }
  get still(): boolean {
    return this.frozen && !!this.landing;
  }

  setLens(k: number): void {
    this.fovGoal = FOV / k;
  }

  /** where you are turning to by yourself */
  private headFor: number | null = null;
  private readonly stationHigh = { value: 0 };
  private turnRound(dt: number): void {
    const f = this.flight!;
    const now = this.aboard ? f.lookYaw : this.yaw;
    const off = Math.atan2(Math.sin(this.headFor! - now), Math.cos(this.headFor! - now));
    const by = off * (1 - Math.exp(-dt * 2.2));
    if (this.aboard) {
      f.lookYaw += by;
      f.lookPitch += (0.03 - f.lookPitch) * (1 - Math.exp(-dt * 2.2));
    } else {
      this.yaw += by;
      this.pitch += (0.1 - this.pitch) * (1 - Math.exp(-dt * 2.2));
    }
    if (Math.abs(off) < 0.015 || this.touches.size) this.headFor = null;
  }

  /** Move the free camera, up to 400 m from where it started out. */
  private hover(dt: number): void {
    const k = this.keys;
    const on = (...c: string[]): number => (c.some((x) => k.has(x)) ? 1 : 0);
    const v = new Vector3(on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + this.push.x, 0, on('KeyS', 'ArrowDown') - on('KeyW', 'ArrowUp') + this.push.y);
    v.applyEuler(new Euler(this.pitch, this.yaw, 0, 'YXZ'));
    v.y += on('Space', 'KeyJ') - on('KeyK');
    const e = this.freeEye.addScaledVector(v, dt * (on('ShiftLeft', 'ShiftRight') ? 40 : 10));
    const home = this.aboard ? new Vector3(this.flight!.x, this.flight!.y, this.flight!.z) : this.pos;
    if (e.distanceTo(home) > 400) e.sub(home).setLength(400).add(home);
    e.y = Math.max(e.y, this.floor(e.x, e.z, e.y) + 0.4);
  }

  // --- the ship ----------------------------------------------------------------------------------

  /** Height of land, water or a roof; with `y`, only roofs that someone at that height is above. */
  private floor(x: number, z: number, y = Infinity): number {
    let h = this.field!.height(x, z);
    if (this.city) h = Math.max(h, this.city.blocks.under(x, z, y));
    if (this.houses) {
      const roof = this.roofAt(x, z);
      if (roof < y + 0.6) h = Math.max(h, roof);
    }
    return this.terrain!.sea === null ? h : Math.max(h, this.terrain!.sea);
  }
  /** Steepness for the ship's feet; the edge of a roof is very steep. */
  private slope(x: number, z: number): number {
    if (!this.city && !this.houses) return this.field!.slope(x, z, 3);
    const h = this.floor(x, z);
    let most = 0;
    for (const [a, b] of [[4, 0], [-4, 0], [0, 4], [0, -4], [3, 3], [-3, -3], [3, -3], [-3, 3]]) most = Math.max(most, Math.abs(this.floor(x + a, z + b) - h) / 4);
    return most;
  }
  private treesAt(x: number, z: number): boolean {
    if (!this.city) return false;
    const [i, j] = [Math.floor(x / 22), Math.floor(z / 22)];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (this.city.trees(i + a, j + b).some(([p, q]) => Math.hypot(p - x, q - z) < 6)) return true;
    return false;
  }

  private isWater(x: number, z: number): boolean {
    return this.terrain!.sea !== null && this.field!.height(x, z) < this.terrain!.sea + 0.6;
  }

  /** Put the ship on the flattest place near you, `side` radians off to where you look. */
  private parkNear(side: number): void {
    let best = [this.pos.x, this.pos.z];
    let score = Infinity;
    for (let i = 0; i < (this.city ? 200 : 40); i++) {
      const a = this.yaw + side + (i % 2 ? 1 : -1) * i * 0.05;
      const d = 15 + (i % 5) * 3 + (i >> 6) * 9;
      const [x, z] = [this.pos.x - Math.sin(a) * d, this.pos.z - Math.cos(a) * d];
      const s = this.slope(x, z) + i * 0.004 + (this.isWater(x, z) ? 9 : 0) + (this.city ? (this.treesAt(x, z) ? 0.5 : 0) + (Math.abs(this.floor(x, z) - this.pos.y) > 6 ? 5 : 0) : 0);
      if (s < score) [best, score] = [[x, z], s];
    }
    this.flight!.park(best[0], best[1], this.yaw + 0.9);
    this.gear = 1;
  }

  /** One step of flying; gives how much wider the view should be. */
  private fly(dt: number): number {
    const k = this.keys;
    const f = this.flight!;
    const on = (...c: string[]): number => (c.some((x) => k.has(x)) ? 1 : 0);
    const boost = !!on('ShiftLeft', 'ShiftRight');
    const turn = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + this.push.x;
    let go = on('KeyW') - on('KeyS') - this.push.y;
    if (turn || on('ArrowUp', 'ArrowDown', 'KeyJ', 'KeyK', 'Space') || Math.abs(this.push.y) > 0.3) this.course = '';
    if (this.course) go = this.hold(dt) || go;
    const led = this.along(dt);
    const down = !led && f.step(dt, { throttle: go, turn, nose: on('ArrowUp') - on('ArrowDown'), lift: !!on('Space'), climb: on('KeyJ') - on('KeyK'), roll: on('KeyQ') - on('KeyE'), boost });
    const share = Math.min(1, f.speed / f.topSpeed());
    const push = f.state === 'landing' ? 0.25 : Math.min(1, 0.12 + 0.45 * share + 0.25 * Math.max(0, go) + (boost ? 0.3 : 0) + 0.2 * on('Space', 'KeyJ'));
    this.throttle += (push - this.throttle) * (1 - Math.exp(-dt * 4));
    this.pos.set(f.x, this.floor(f.x, f.z), f.z);
    this.goAlong();
    this.tilt -= Math.max(-0.6 * dt, Math.min(0.6 * dt, this.tilt * (1 - Math.exp(-dt))));
    if (down) {
      this.climbOut();
      const by = this.landers?.near.find((l) => Math.hypot(l.x - f.x, l.z - f.z) < 90);
      if (by) {
        // out on the side of the machine, looking at it
        const [dx, dz] = [by.x - f.x, by.z - f.z];
        const d = Math.hypot(dx, dz) || 1;
        const out = Math.min(8, d * 0.45);
        [this.pos.x, this.pos.z] = [f.x + (dx / d) * out, f.z + (dz / d) * out];
        this.pos.y = this.field!.height(this.pos.x, this.pos.z);
        this.yaw = Math.atan2(-dx, -dz);
      }
    }
    else if (f.height > f.ceiling * SPACE_AT && !this.leaving) {
      if (f.pitch > 0) this.onSpace?.();
      // this ground is made for heights below the edge of the air: until space is ready the ship glides along it
      f.y -= Math.max(0, f.height - f.ceiling * SPACE_AT * 1.02);
    }
    if (this.aboard) this.tellFlight();
    return 1 + 0.2 * Math.min(1, f.speed / 600) + (boost ? 0.08 : 0);
  }

  /** the place the ship flies to by itself, until you steer */
  private course_ = '';
  /** it is on its way to land next to a machine */
  private setDown = false;
  get course(): string {
    return this.course_;
  }
  set course(id: string) {
    if (id === this.course_) return;
    this.course_ = id;
    this.setDown = false;
    if (id && !this.aboard) this.useShip();
    this.listPlaces();
  }

  /** Keep to the course: turn, climb or go down, and slow down at the end. Gives how much to speed up. */
  private hold(dt: number): number {
    const f = this.flight!;
    const to = worldPlace(this.course_);
    const at = this.over;
    if (!to || !at || f.state !== 'flying') return 0;
    const d = distance(at, to, this.round!.patch.r);
    // a machine is small: go up close
    const near = this.setDown ? 48 : to.id.includes('-at-') ? 500 : 2600;
    if (d < near) {
      const down = this.setDown;
      this.course = '';
      if (down) {
        f.speed = Math.min(f.speed, 20);
        this.useShip();
        return -1;
      }
      f.speed = Math.min(f.speed, 90);
      return -1;
    }
    const off = Math.atan2(Math.sin(-bearing(at, to) - f.lookYaw), Math.cos(-bearing(at, to) - f.lookYaw));
    f.lookYaw += Math.min(0.9, Math.max(-0.9, off * 1.6)) * dt;
    // high in the middle of a long way, and low toward the end
    const goal = Math.min(23000, Math.max(Math.max(40, near / 4), (d - near * 1.5) * 0.16));
    const steep = Math.min(0.5, Math.max(-0.5, (goal - f.height) / Math.max(900, f.speed * 5)));
    f.lookPitch += (steep - f.lookPitch) * (1 - Math.exp(-dt * 1.4));
    return Math.abs(off) > 0.8 ? 0 : f.speed > Math.max(90, d / 9) ? -1 : 1;
  }

  /** Where a place on Earth shows on screen; null when it is behind you or below the horizon. */
  spotOf(g: Geo): Seen | null {
    const { round: earth, camera: c } = this;
    if (!earth) return null;
    const [x, z] = earth.patch.local(g);
    const eye = c.position;
    const d2 = (x - eye.x) ** 2 + (z - eye.z) ** 2;
    const bend = this.u.uBend.value as number;
    if (d2 * bend > Math.max(900, eye.y) * 1.3) return null;
    let y = this.townHeights.get(g);
    if (y === undefined) this.townHeights.set(g, (y = Math.max(this.globe ? -1e5 : 0, this.floor(x, z))));
    const v = new Vector3(x, y - d2 * bend, z).project(c);
    if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) return null;
    if (this.aboard && this.seated && v.y < -0.24 / Math.tan((c.fov * Math.PI) / 360)) return null; // behind the dash
    return { x: (v.x * 0.5 + 0.5) * this.canvas.clientWidth, y: (0.5 - v.y * 0.5) * this.canvas.clientHeight };
  }
  private townHeights = new Map<Geo, number>();
  /** made-up houses in the towns, and between a real place and the country round it */
  private houses: TownHouses | null = null;
  private suburbs: TownHouses | null = null;
  /** the towns beyond them, to the horizon */
  private skyline: Skyline | null = null;
  private outer: Land | null = null;
  private roofAt(x: number, z: number): number {
    return Math.max(this.houses?.top(x, z) ?? -Infinity, this.suburbs?.top(x, z) ?? -Infinity, this.liveTowns?.top(x, z) ?? -Infinity);
  }

  private placeList: HTMLElement | null = null;
  private listedAt = 0;
  /** which places have been found; set from outside */
  found: ReadonlySet<string> = new Set();
  /** The real places, nearest first; a click sets the ship on course. */
  private listPlaces(): void {
    const at = this.over;
    const ul = this.placeList;
    if (!ul || !at) return;
    this.listedAt = performance.now();
    const order = WORLD_PLACES[this.world!].map((p) => ({ p, d: distance(at, p, this.round!.patch.r) })).sort((a, b) => a.d - b.d);
    const rows = [...ul.querySelectorAll('button')];
    // don't pull a button away from someone who is about to press it
    if (rows.length && (ul.contains(document.activeElement) || order.every(({ p }, i) => rows[i]?.dataset.id === p.id))) {
      for (const b of rows) {
        const p = worldPlace(b.dataset.id!)!;
        b.firstElementChild!.textContent = `${this.found.has(p.id) ? '✓ ' : ''}${p.name}`;
        b.title = this.found.has(p.id) ? 'Found' : 'Not found yet';
        b.lastElementChild!.textContent = far(distance(at, p, this.round!.patch.r));
        if (p.id === this.course_) b.setAttribute('aria-current', 'true');
        else b.removeAttribute('aria-current');
      }
      return;
    }
    ul.replaceChildren(...order.map(({ p, d }) => {
      const b = el('button') as HTMLButtonElement;
      b.dataset.id = p.id;
      b.append(el('span', '', `${this.found.has(p.id) ? '✓ ' : ''}${p.name}`), el('span', 'type', far(d)));
      b.title = this.found.has(p.id) ? 'Found' : 'Not found yet';
      if (p.id === this.course_) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', () => {
        this.course = this.course_ === p.id ? '' : p.id;
        b.blur();
      });
      const li = el('li');
      li.append(b);
      return li;
    }));
  }

  private padded = false;
  /** A game controller. Its buttons work like the keys. */
  usePad(p: PadState, dt: number): void {
    if (!this.landing) return;
    const flying = this.aboard && !this.frozen;
    const push = flying ? p.lt - p.rt : 0;
    const [x, y] = [p.move[0], Math.max(-1, Math.min(1, p.move[1] + push))];
    if (x || y || this.padded) this.push.set(x, y);
    this.padded = !!(x || y);
    const key = (code: string, on: boolean, was: boolean): void => void (on ? this.keys.add(code) : was && this.keys.delete(code));
    const now = { Space: p.down(0), ShiftLeft: p.down(10) || (!flying && p.rt > 0.4), KeyQ: p.down(4), KeyE: p.down(5) };
    for (const [code, on] of Object.entries(now)) {
      key(code, on, this.padKeys.has(code));
      if (on) this.padKeys.add(code);
      else this.padKeys.delete(code);
    }
    if (p.look[0] || p.look[1]) {
      const [lx, ly] = [p.look[0] * dt * (flying ? 1.3 : 2.2), p.look[1] * dt * (flying ? 1 : 1.6)];
      if (flying) this.course = '';
      if (flying) this.flight!.steer(-lx, -ly * (this.pull ? -1 : 1));
      else {
        this.yaw -= lx;
        this.pitch = Math.min(1.45, Math.max(-1.45, this.pitch - ly));
      }
    }
    if (p.hit(3)) this.useShip();
  }
  private readonly padKeys = new Set<string>();

  private startGlide(): void {
    this.glide = 1;
    this.fromEye.copy(this.camera.position);
    this.fromTurn.copy(this.camera.quaternion);
  }

  private climbOut(): void {
    const f = this.flight!;
    this.startGlide();
    this.aboard = false;
    this.throttle = 0;
    // out on the left, looking past the nose
    const [s, c] = [Math.sin(f.yaw), Math.cos(f.yaw)];
    let [x, z] = [f.x - c * 8.5 + s * 4, f.z + s * 8.5 + c * 4];
    // on a roof or beside a wall there may be room on another side only
    if (this.city || this.earth)
      for (const [a, b] of [[-8.5, 4], [8.5, 4], [0, 11], [0, -11], [-5, 2], [5, 2]]) {
        const at = [f.x + c * a + s * b, f.z - s * a + c * b];
        if (Math.abs(this.floor(at[0], at[1]) - f.y + STANCE) > 1.5) continue;
        [x, z] = at;
        break;
      }
    this.pos.set(x, this.floor(x, z), z);
    this.vel.set(0, 0, 0);
    this.onGround = true;
    this.yaw = f.yaw - 0.35;
    this.pitch = 0;
    this.showControls();
  }

  /** Open ground: a street, a square or a field, with nothing standing within ten metres. */
  private roomy(x: number, z: number): boolean {
    const h = this.field!.height(x, z);
    for (const r of [0, 5, 10]) for (let a = 0; a < 6.2; a += r ? 0.785 : 9) if (this.floor(x + r * Math.cos(a), z + r * Math.sin(a)) > h + 3) return false;
    return !this.treesAt(x, z);
  }

  /** The button and the F key: get in, or land. */
  useShip(): void {
    const f = this.flight;
    if (!f || this.frozen || this.leaving || this.glide > 0.3) return;
    if (!this.aboard) {
      // it comes to you if you walked away from it
      if (Math.hypot(this.pos.x - f.x, this.pos.z - f.z) > 25) this.parkNear(0);
      this.startGlide();
      this.aboard = true;
      this.drop = 0;
      this.fovGoal = FOV;
      f.takeOff();
    } else if (f.state === 'flying') {
      // next to a machine on the Moon or Mars the ship flies there by itself and sets down beside it; pressed again, it lands right here
      const at = this.over;
      const site = this.globe && at && !this.setDown ? WORLD_PLACES[this.world!].find((p) => p.id.includes('-at-') && distance(at, p, this.round!.patch.r) < 7000 && distance(at, p, this.round!.patch.r) > 200) : undefined;
      if (site) {
        this.course = site.id;
        this.setDown = true;
        this.say(`Landing next to ${site.name}. Press again to land here.`);
        return;
      }
      this.course = '';
      const near = this.landers?.near ?? [];
      // beside a machine, not on it
      const said = f.land((x, z) => (near.some((m) => Math.hypot(x - m.x, z - m.z) < 13) ? 1 : this.slope(x, z)), (x, z) => this.isWater(x, z) || !!(this.earth && live?.cover(...this.spotAt(x, z))?.water), this.earth ? (x, z) => this.roomy(x, z) : undefined);
      if (said !== 'ok') this.say(said === 'high' ? 'Too high to land. Go lower first.' : 'No flat, dry ground here. Fly on a little.');
    }
    this.showControls();
  }

  private say(text: string): void {
    if (!this.shipLine) return;
    this.shipLine.textContent = text;
    this.saidUntil = performance.now() + 4000;
  }

  /** Where you were last near the ground, for when you leave: that is the place you come from. */
  exit: { at: Geo; name: string; low: boolean } | null = null;
  private exitAt = 0;
  private noteExit(f: Flight): void {
    const { round, world } = this;
    if (!round || !world || performance.now() - this.exitAt < 700) return;
    this.exitAt = performance.now();
    const at = round.geo(f.x, f.z);
    const low = f.height < 12000;
    if (this.exit?.low && !low && distance(at, this.exit.at, round.patch.r) < 250_000) return;
    // a big town a little way off says more than the village below
    const weight = (t: { town: { radius: number }; far: number }): number => t.town.radius / (1 + t.far / 15000);
    const town = this.earth?.map.towns(at, 80_000).sort((a, b) => weight(b) - weight(a))[0]?.town.name;
    const site = town ? undefined : WORLD_PLACES[world].map((q) => ({ q, d: distance(at, q, round.patch.r) })).sort((a, b) => a.d - b.d)[0];
    this.exit = { at, low, name: town ?? (site && site.d < 150_000 ? site.q.name : 'You left here') };
  }

  private tellFlight(): void {
    const f = this.flight!;
    this.noteExit(f);
    if (!this.shipLine || performance.now() < this.saidUntil) return;
    const h = Math.max(0, f.height);
    if (this.placeList && performance.now() - this.listedAt > 2000) this.listPlaces();
    this.headline();
    const text = f.state === 'landing' ? 'Landing…' : `${h < 1000 ? `${Math.round(h / 10) * 10} m` : `${(h / 1000).toFixed(1)} km`} up, ${(Math.round((f.speed * 3.6) / 10) * 10).toLocaleString('en-US')} km/h${this.whereabouts()}`;
    if (this.shipLine.textContent !== text) this.shipLine.textContent = text;
  }

  /** Whoever has flown far away from the place they came for reads the name of the world instead. */
  private headline(): void {
    const at = this.over;
    const place = this.city && earthPlace(this.city.id);
    const name = this.where?.nextSibling as HTMLElement | null | undefined;
    if (!at || !place || !name) return;
    const gone = distance(at, place, this.round!.patch.r) > 60_000;
    const text = gone ? 'Over Earth' : '';
    if (name.hidden !== gone) name.hidden = gone;
    if (this.where!.data !== text) this.where!.data = text;
  }

  /** Which town or place is near, in words. */
  private whereabouts(): string {
    const at = this.over;
    if (!at) return '';
    if (!this.earth) {
      const p = WORLD_PLACES[this.world!].map((q) => ({ q, d: distance(at, q, this.round!.patch.r) })).sort((a, b) => a.d - b.d)[0];
      return p.d < 150000 ? `, ${p.d < (p.q.wide ?? 9000) ? 'over' : 'near'} ${p.q.name}` : '';
    }
    const [near] = this.earth!.map.towns(at, 120000);
    const land = this.earth!.map.isLand(at);
    if (!near) return land ? '' : ', over the sea';
    const { town, far: d } = near;
    return `, ${land || d < 9000 ? '' : 'over the sea '}${d < town.radius ? 'over' : 'near'} ${town.name}, ${town.land}`;
  }

  /** Say what the keys do now. */
  private showControls(): void {
    const touch = matchMedia('(pointer: coarse)').matches;
    const state: FlightState = this.aboard ? this.flight!.state : 'parked';
    if (this.lead)
      this.lead.textContent = this.aboard && this.traffic && this.traffic.beside >= 0
        ? `You fly beside ${this.traffic.nameOf(this.traffic.beside)}. Drag to look round. ${touch ? 'Push the round stick' : 'Steer with W, A, S, D'} to fly away.`
        : this.aboard
        ? touch
          ? `Drag to steer${this.seat ? ', with two fingers to look round' : ''}. Push the round stick up to go faster, down to slow down.`
          : `${this.seat ? 'Drag to look round. Arrows up and down move the nose.' : 'Drag to steer.'} W faster, S slower, A and D to turn, Q and E to roll, J to climb, K to dive, Space to rise, Shift to boost. Fly up out of the sky to get back to space.`
        : touch
          ? 'Drag to look and pinch to zoom. Push the round stick to walk.'
          : 'Drag to look and scroll to zoom. WASD to walk, Shift to run, Space to jump.';
    if (this.where) this.where.data = this.city ? '' : this.aboard ? 'Over ' : 'On ';
    if (this.shipButton) {
      this.shipButton.textContent = state === 'parked' ? 'Fly the ship' : 'Land';
      this.shipButton.title = 'F';
      this.shipButton.disabled = state === 'landing';
    }
    if (this.seatButton) {
      this.seatButton.hidden = !this.aboard;
      this.seatButton.textContent = this.seat ? 'Outside view' : 'Cockpit view';
    }
    if (this.shipLine && !this.aboard) this.shipLine.textContent = '';
  }

  /** Walking about, not flying. */
  get onFoot(): boolean {
    return !this.aboard;
  }

  /** 0..1: how hard the engines work. */
  get drive(): number {
    return this.throttle;
  }

  /** 0..1: how much air there is to blow about here. */
  get wind(): number {
    if (this.aboard) return Math.min(1, (this.u.uDensity.value as number) * (0.3 + this.flight!.speed / 260));
    return this.weather?.wind ?? (this.landing ? Math.min(1, this.u.uDensity.value as number) : 0);
  }

  /** 0..1: how hard it rains. */
  get rain(): number {
    return this.weather?.rain ?? 0;
  }

  private setAir(a: Air): void {
    const u = this.u;
    u.uDensity.value = u.uVeil.value = a.density;
    (u.uZenith.value as Color).setRGB(...a.zenith);
    (u.uHorizon.value as Color).setRGB(...a.horizon);
    (u.uSunset.value as Color).setRGB(...a.sunset);
    (u.uCloudColor.value as Color).setRGB(...a.cloudColour);
    u.uClouds.value = a.clouds;
    u.uFog.value = 1 / (a.view * 1000 * 0.45);
  }

  private colours(l: Landing, t: Terrain, solarName: string | null, name: string): void {
    const u = this.u;
    const p = l.planet;
    const look = planetLook(p.cls, p.seed, l.model.solar && !l.moon ? p.name : undefined);
    const map = solarName ? solarMap(solarName) : undefined;
    let pal: [Color, Color, Color, Color];
    let life = map || l.moon || p.small ? 0 : look.biome;
    let snow = life > 0 ? 620 : 1e6;
    let green: RGB = look.palette[0].map((v, i) => v * [1.05, 1.15, 0.8][i]) as RGB;
    let icy = p.cls === 'ice' && !l.moon && !p.small ? 1 : 0;
    if (map || p.small || l.moon) {
      let c: RGB = p.small ? p.small.colour : [0.5, 0.49, 0.47];
      if (map) {
        const inv = l.body.getWorldQuaternion(new Quaternion()).invert();
        const at = l.up.clone().applyQuaternion(inv);
        let hit = mapColour(map.surface, map.cloudsWater, at);
        // came down in the sea: the nearest land instead
        for (let i = 1; hit.wet > 0.25 && i < 600; i++) {
          const a = i * 2.39996;
          const r = 0.045 * Math.sqrt(i);
          const side = new Vector3(0, 1, 0).cross(at).normalize();
          const v = at.clone().addScaledVector(side, Math.cos(a) * r).addScaledVector(side.clone().cross(at), Math.sin(a) * r).normalize();
          const h = mapColour(map.surface, map.cloudsWater, v);
          if (h.wet < 0.1 && luma(h.colour) < 0.6) hit = h;
        }
        c = hit.colour;
      }
      if (name === 'Earth') {
        const [r, g, b] = c;
        life = b > r && luma(c) > 0.55 ? 0 : g >= r * 0.93 ? 1 : 0.12;
        if (luma(c) > 0.62) snow = -50;
        green = [0.2, 0.33, 0.1];
        c = life > 0.5 ? [0.45, 0.38, 0.29] : c;
      }
      if (name === 'Mars') c = [c[0] * 0.92, c[1] * 1.22, c[2] * 1.2]; // the map is redder than the ground looks to rovers
      // maps differ in brightness; the ground should be readable everywhere
      const k = Math.max(0.24, Math.min(0.62, luma(c))) / Math.max(0.02, luma(c));
      const b = c.map((v) => v * k) as RGB;
      pal = [mul(b, 0.7), mul(b, 0.98), mul(b, 1.2), mul(b, 1.38)];
      const icyNames = ['Europa', 'Enceladus', 'Tethys', 'Dione', 'Rhea', 'Mimas', 'Miranda', 'Ariel', 'Triton', 'Charon', 'Pluto', 'Haumea', 'Eris', 'Ganymede'];
      icy = icyNames.includes(name) ? 0.6 : 0;
    } else {
      const q = look.palette;
      pal = life > 0 ? [mul(q[1], 0.75), mul(q[1], 1.05), mul(q[2], 1.05), mul(q[2], 1.3)] : [mul(q[0], 1), mul(q[1], 1), mul(q[2], 1), mul(q[3], 1)];
      if (p.cls === 'lava') pal = [mul(q[0], 1.3), mul(q[1], 1.4), mul(q[2], 1.4), mul(q[3], 1.4)];
    }
    ['uLow', 'uMid', 'uHigh', 'uPeak'].forEach((n, i) => (u[n].value as Color).copy(pal[i]));
    u.uSnow.value = snow === -50 ? 0.001 : snow;
    if (snow === -50) {
      u.uSnow.value = 1e6;
      pal.forEach((c, i) => (u[['uLow', 'uMid', 'uHigh', 'uPeak'][i]].value as Color).setRGB(0.8 + i * 0.05, 0.85 + i * 0.04, 0.92 + i * 0.02));
      icy = 0.6;
    }
    u.uLife.value = life;
    (u.uGreen.value as Color).setRGB(...green);
    u.uIcy.value = icy;
    u.uSea.value = t.sea ?? -1e5;
    u.uLava.value = look.lavaSea && !l.moon && !p.small ? 1 : 0;
    u.uBlock.value = name === 'Venus' || name === 'Europa' || p.cls === 'lava' ? 1 : t.rocks > 0.7 ? 0.35 : 0;
    u.uDunes.value = Math.min(1, t.dunes / 8);
    (u.uDuneDir.value as Vector2).set(0.8, 0.6);
    (u.uDeep.value as Color).setRGB(...look.deep);
    (u.uShallow.value as Color).setRGB(...look.shallow);
  }

  // --- rocks -------------------------------------------------------------------------------------

  private makeRocks(seed: number, material: ShaderMaterial): void {
    const r = mulberry32(seed ^ 0x1f35c0de);
    for (let v = 0; v < 3; v++) {
      // cut flat faces into a ball: broken stone rather than a pebble
      const cuts = Array.from({ length: 11 }, () => ({ d: new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), k: 0.55 + 0.35 * r() }));
      const a = new Vector3();
      const stone = (detail: number): BufferGeometry => {
        const g = new IcosahedronGeometry(1, detail);
        const p = g.getAttribute('position') as BufferAttribute;
        for (let i = 0; i < p.count; i++) {
          a.fromBufferAttribute(p, i).normalize();
          for (const c of cuts) {
            const over = a.dot(c.d) - c.k;
            if (over > 0) a.addScaledVector(c.d, -over * 0.93);
          }
          p.setXYZ(i, a.x, a.y, a.z);
        }
        g.computeVertexNormals();
        return compact(g);
      };
      // far ones get by with a quarter of the triangles
      this.rocks.push(new Herd(stone(3), material, MAX_ROCKS / 3, { shape: stone(1), material, from: 45 }, this.scene));
    }
  }

  private cell(cx: number, cz: number): Rock[] {
    const key = `${cx},${cz}`;
    let list = this.rockCells.get(key);
    if (list) return list;
    list = [];
    const f = this.field!;
    const t = this.terrain!;
    const r = mulberry32((Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663) ^ this.landing!.planet.seed) >>> 0);
    const patch = Math.max(0, 0.5 + 1.1 * f.noise(cx / 6.3 + 40, cz / 6.3));
    const n = Math.floor(15 * t.rocks * patch + r());
    for (let i = 0; i < n; i++) {
      const x = (cx + r()) * ROCK_CELL;
      const z = (cz + r()) * ROCK_CELL;
      const size = Math.min(3.4, 0.09 * (r() || 1e-6) ** -0.62);
      const y = f.height(x, z);
      if (t.sea !== null && y < t.sea - 0.2) continue;
      if (f.slope(x, z, 1.5) > 0.9) continue;
      if (size > 0.2 && this.landers && !this.landers.free(x, z, size)) continue;
      const q = new Quaternion().setFromEuler(new Euler(r() * 6.3, r() * 6.3, r() * 6.3));
      const s = new Vector3(size * (0.75 + 0.5 * r()), size * (0.6 + 0.35 * r()), size * (0.75 + 0.5 * r()));
      const m = new Matrix4().compose(new Vector3(x, y + size * 0.12, z), q, s);
      list.push({ x, y, z, r: size, m, top: y + size * 1.4, wide: size * 1.3, tint: 0 });
    }
    this.rockCells.set(key, list);
    return list;
  }

  private scatter(force: boolean): void {
    const [cx, cz] = [Math.floor(this.pos.x / ROCK_CELL), Math.floor(this.pos.z / ROCK_CELL)];
    const key = `${cx},${cz}`;
    if (!force && key === this.rockAt) return;
    this.rockAt = key;
    for (const h of this.rocks) h.clear();
    this.near = [];
    for (let i = -ROCK_REACH; i <= ROCK_REACH; i++)
      for (let j = -ROCK_REACH; j <= ROCK_REACH; j++) {
        const ring = Math.max(Math.abs(i), Math.abs(j));
        for (const r of this.cell(cx + i, cz + j)) {
          if (ring > 4 && r.r < ring * 0.035) continue; // too small to see from there
          const v = Math.floor((r.x * 13.7 + r.z * 5.3) % 3 + 3) % 3;
          if (!this.rocks[v].add(r)) continue;
          if (ring < 2 && r.r > 0.45) this.near.push(r);
        }
      }
    if (this.rockCells.size > 2500)
      for (const k of this.rockCells.keys()) {
        const [x, z] = k.split(',').map(Number);
        if (Math.max(Math.abs(x - cx), Math.abs(z - cz)) > ROCK_REACH + 3) this.rockCells.delete(k);
      }
    this.shadowKey = '';
  }

  /** Shadows of everything in a city, out to where haze takes over. */
  private castFar(sun: Vector3): void {
    const { city, farCamera: c } = this;
    if (!city) return;
    const near = Math.hypot(this.pos.x, this.pos.z) < 6000; // the ground there has all its detail by then
    const [x, z] = [this.pos.x, this.pos.z].map((v) => Math.max(-800, Math.min(800, Math.round(v / 400) * 400)));
    const key = `${near},${x},${z},${sun.toArray().map((v) => Math.round(v * 120)).join()}`;
    if (key === this.farKey) return;
    this.farKey = key;
    this.farSize(FAR_HALF, 6000);
    c.position.set(x, 0, z).addScaledVector(sun, 3000);
    this.drawFar(x, z, FAR_HALF);
  }
  private drawFar(x: number, z: number, half: number): void {
    const { city, renderer: r, farCamera: c } = this;
    c.up.set(0, 1, 0);
    if (Math.abs((this.u.uSun.value as Vector3).y) > 0.99) c.up.set(1, 0, 0);
    c.lookAt(x, 0, z);
    c.updateMatrixWorld();
    c.updateProjectionMatrix();
    (this.u.uFarMatrix.value as Matrix4).multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    this.u.uFarOn.value = half;
    this.tiles!.lookAround(x, z, half * 1.3);
    const all = this.scene.children.filter((o) => o.visible && o !== city?.group && o !== this.tiles!.group);
    for (const o of all) o.visible = false;
    this.scene.overrideMaterial = this.depthMaterial;
    const into = r.getRenderTarget();
    r.setRenderTarget(this.shadowFar);
    r.clear();
    r.render(this.scene, c);
    r.setRenderTarget(into);
    this.scene.overrideMaterial = null;
    for (const o of all) o.visible = true;
  }

  private reliefAt = 0;
  /** Shadows of hills and mountains from high up: one coarse picture of all the land you look down on. */
  private castRelief(sun: Vector3, up: number): void {
    const { renderer: r, farCamera: c, tiles } = this;
    const half = Math.min(48000, 3000 * 1.5 ** Math.ceil(Math.log(Math.max(1, (up * 6) / 3000)) / Math.log(1.5)));
    const step = half / 8;
    const [x, z] = [Math.round(this.pos.x / step) * step, Math.round(this.pos.z / step) * step];
    const key = `hills,${half},${x},${z},${tiles!.version},${sun.toArray().map((v) => Math.round(v * 60)).join()}`;
    const now = performance.now();
    // land that has just become finer no longer fits the picture, and would be covered in shards of shadow
    const loose = this.u.uLoose;
    if (up > 2500 && tiles!.missing > 10) loose.value = 1500;
    else if (key === this.farKey || up <= 2500) loose.value = loose.value < 5 ? 0 : loose.value * 0.9;
    // new land comes in all the time: a picture twice a second is enough
    if (key === this.farKey || (now - this.reliefAt < 500 && (this.u.uFarOn.value as number) > FAR_HALF)) return;
    this.farKey = key;
    this.reliefAt = now;
    this.farSize(half, half * 3);
    c.position.set(x, 0, z).addScaledVector(sun, half * 1.5);
    this.drawFar(x, z, half);
  }
  private farSize(half: number, far: number): void {
    Object.assign(this.farCamera, { left: -half, right: half, top: half, bottom: -half, far });
  }

  private castShadows(up = 0): void {
    const sun = this.u.uSun.value as Vector3;
    if (sun.y < -0.03) return;
    if (up > (this.city ? 1400 : 300)) this.castRelief(sun, up);
    else if (this.city) this.castFar(sun);
    else this.u.uFarOn.value = 0;
    if (up > 1200) return; // all of it lies beyond the fine picture
    const span = this.u.uSpan.value as number;
    const fast = this.aboard ? this.flight!.speed : 0;
    const step = Math.max((this.share > 0.8 ? 6 : 12) * span, Math.min(30 * span, fast * 0.15));
    const [x, z] = [Math.round(this.pos.x / step) * step, Math.round(this.pos.z / step) * step];
    const key = `${x},${z},${this.tiles!.version},${this.houses?.version},${this.suburbs?.version},${this.liveTowns?.version}`;
    if (key === this.shadowKey) return;
    // in flight new land comes in with nearly every picture: a few times a second is enough for its shadows
    const now = performance.now();
    if (this.shadowKey && fast > 15 && now - this.shadowAt < 250 && Math.hypot(x - this.shadowFrom.x, z - this.shadowFrom.y) < 30 * span) return;
    this.shadowAt = now;
    this.shadowFrom.set(x, z);
    this.shadowKey = key;
    const c = this.sunCamera;
    c.position.set(x, this.pos.y, z).addScaledVector(sun, c.far / 2);
    c.up.set(0, 1, 0);
    if (Math.abs(sun.y) > 0.99) c.up.set(1, 0, 0);
    c.lookAt(x, this.pos.y, z);
    c.updateMatrixWorld();
    c.updateProjectionMatrix();
    (this.u.uShadowMatrix.value as Matrix4).multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    const r = this.renderer;
    const log = this.liquid?.visible;
    if (this.liquid) this.liquid.visible = false;
    const boxes = this.skyline?.group.visible;
    if (boxes) this.skyline!.group.visible = false;
    this.tiles!.lookAround(x, z, 360 * span);
    const everyone = (on: boolean): void => {
      for (const h of this.rocks) h.shadows = on;
      if (this.plants) this.plants.shadows = on;
      if (this.city) this.city.closeup.shadows = on;
    };
    everyone(true);
    this.scene.overrideMaterial = this.depthMaterial;
    const into = r.getRenderTarget();
    r.setRenderTarget(this.shadow);
    r.clear();
    const back = this.liveTowns?.bare();
    r.render(this.scene, c);
    back?.();
    r.setRenderTarget(into);
    this.scene.overrideMaterial = null;
    everyone(false);
    if (boxes) this.skyline!.group.visible = true;
    if (this.liquid) this.liquid.visible = !!log;
  }

  // --- walking -----------------------------------------------------------------------------------

  /** A step, along walls instead of through them. */
  private go(dx: number, dz: number): void {
    const { pos, city } = this;
    const wall = (x: number, z: number): boolean => !!city?.blocks.blocks(x, z, pos.y) || (!!this.houses && this.roofAt(x, z) > pos.y + 0.6);
    // the step itself and an arm's length ahead of it, so that no corner is cut
    const shut = (x: number, z: number): boolean => wall(pos.x + x, pos.z + z) || wall(pos.x + x + Math.sign(x) * 0.4, pos.z + z + Math.sign(z) * 0.4);
    if ((city || this.earth) && !wall(pos.x, pos.z) && shut(dx, dz)) {
      if (!shut(dx, 0)) dz = this.vel.z = 0;
      else if (!shut(0, dz)) dx = this.vel.x = 0;
      else dx = dz = this.vel.x = this.vel.z = 0;
    }
    pos.x += dx;
    pos.z += dz;
  }

  private stood = { y: NaN, x: 0, z: 0, hold: 0, version: -1 };
  /** Finer heights can arrive while you stand there. The ground then changes under your feet: you stay up until it is drawn anew too,
   *  and are put down on it instead of falling through the old one. */
  private firm(ground: number, dt: number): number {
    const s = this.stood;
    const near = Math.hypot(this.pos.x - s.x, this.pos.z - s.z) < 0.6;
    if (this.onGround && near && s.y - ground > 1.5) {
      if (!s.hold) [s.hold, s.version] = [4, this.tiles!.version];
      else if (s.version !== this.tiles!.version) [s.hold, s.version] = [0.5, this.tiles!.version];
      s.hold -= dt;
      if (s.hold > 0) return s.y;
      this.pos.y = ground;
    }
    Object.assign(s, { y: ground, x: this.pos.x, z: this.pos.z, hold: 0 });
    return ground;
  }

  private walk(dt: number): void {
    if (this.drop > 0) this.drop = Math.max(0, this.drop - dt / 2.2);
    const k = this.keys;
    const f = this.field!;
    let fwd = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - this.push.y;
    let side = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) + this.push.x;
    const len = Math.hypot(fwd, side);
    if (len > 1) [fwd, side] = [fwd / len, side / len];
    const speed = k.has('ShiftLeft') || k.has('ShiftRight') || Math.hypot(this.push.x, this.push.y) > 0.92 ? 15 : 5;
    const [s, c] = [Math.sin(this.yaw), Math.cos(this.yaw)];
    const gx = (-s * fwd + c * side) * speed;
    const gz = (-c * fwd - s * side) * speed;
    const grip = 1 - Math.exp(-dt * (this.onGround ? 9 : 1.2));
    this.vel.x += (gx - this.vel.x) * grip;
    this.vel.z += (gz - this.vel.z) * grip;
    // steep slopes slow you down going up
    const ahead = Math.hypot(this.vel.x, this.vel.z);
    if (ahead > 0.05 && this.onGround) {
      const rise = (f.height(this.pos.x + this.vel.x / ahead, this.pos.z + this.vel.z / ahead) - f.height(this.pos.x, this.pos.z));
      const slow = 1 / (1 + Math.max(0, rise - 0.35) * 2.2);
      this.go(this.vel.x * dt * slow, this.vel.z * dt * slow);
      const before = Math.floor(this.stride / Math.PI);
      this.stride += (ahead * dt * slow) / 1.5;
      if (Math.floor(this.stride / Math.PI) !== before) this.onStep?.();
    } else {
      this.go(this.vel.x * dt, this.vel.z * dt);
    }
    const f2 = this.flight!;
    for (const r of [...this.near, ...(this.landers?.near ?? []), ...(this.plants?.near ?? []), ...(this.city?.closeup.near ?? []), { x: f2.x, y: f2.y - STANCE, z: f2.z, r: 2.6 }]) {
      const [dx, dz] = [this.pos.x - r.x, this.pos.z - r.z];
      const d = Math.hypot(dx, dz);
      const reach = r.r * 0.85 + 0.3;
      if (d < reach && d > 1e-3 && this.pos.y < r.y + r.r * 0.7 && !this.city?.blocks.blocks(r.x + (dx / d) * reach, r.z + (dz / d) * reach, this.pos.y)) {
        this.pos.x = r.x + (dx / d) * reach;
        this.pos.z = r.z + (dz / d) * reach;
      }
    }
    let ground = f.height(this.pos.x, this.pos.z);
    if (this.city) ground = Math.max(ground, this.city.blocks.under(this.pos.x, this.pos.z, this.pos.y));
    if (this.terrain!.sea !== null) ground = Math.max(ground, this.terrain!.sea - (this.u.uLava.value ? -0.05 : 0.9)); // wade, or stay on top of lava
    ground = this.firm(ground, dt);
    if (this.onGround) {
      if (k.has('Space')) {
        this.vel.y = 3.2;
        this.onGround = false;
      } else if (this.pos.y - ground > 0.5 && (this.gravity < 3 || this.city)) this.onGround = false;
      else this.pos.y = this.pos.y + (ground - this.pos.y) * (1 - Math.exp(-dt * 18));
    }
    if (!this.onGround) {
      this.vel.y -= this.gravity * dt;
      this.pos.y += this.vel.y * dt;
      if (this.pos.y <= ground) {
        this.pos.y = ground;
        this.vel.y = 0;
        this.onGround = true;
      }
    }
    if (this.pos.y < ground - 0.3) this.pos.y = ground;
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;
    if (e.code === 'KeyF' && !e.repeat) this.useShip();
    if (e.code === 'KeyV' && !e.repeat && this.aboard) this.sit(!this.seat);
    if (/^(Key[WASDQEJK]|Arrow|Space|Shift)/.test(e.code)) {
      if (e.code !== 'ShiftLeft' && e.code !== 'ShiftRight') e.preventDefault();
      this.keys.add(e.code);
    }
  };
  private readonly onKeyUp = (e: KeyboardEvent): void => void this.keys.delete(e.code);
  private readonly onBlur = (): void => {
    this.keys.clear();
    this.touches.clear();
    this.push.set(0, 0);
    this.stickId = -1;
  };
  private readonly onDown = (e: PointerEvent): void => {
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.looking = e.pointerType === 'mouse' || this.touches.size > 1;
  };
  /** this drag turns your head when you sit in the cockpit */
  private looking = false;
  private stickId = -1;
  private readonly onStick = (e: PointerEvent): void => {
    this.stickId = e.pointerId;
    this.stick.setPointerCapture(e.pointerId);
    this.onMove(e);
  };
  private readonly onMove = (e: PointerEvent): void => {
    if (e.pointerId === this.stickId) {
      const b = this.stick.getBoundingClientRect();
      const v = this.push.set((e.clientX - b.left) / b.width - 0.5, (e.clientY - b.top) / b.height - 0.5).multiplyScalar(2.4);
      if (v.length() > 1) v.normalize();
      (this.stick.firstChild as HTMLElement).style.transform = `translate(${v.x * 30}px, ${v.y * 30}px)`;
      return;
    }
    const t = this.touches.get(e.pointerId);
    if (!t) return;
    const seated = this.aboard && this.seated && !this.frozen;
    if (this.touches.size === 2 && !seated) {
      const other = [...this.touches].find(([id]) => id !== e.pointerId)![1];
      const before = Math.hypot(t.x - other.x, t.y - other.y);
      const now = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      this.zoom(before / Math.max(1, now));
    } else {
      let k = (((this.fov * Math.PI) / 180) / this.canvas.clientHeight) * 1.15;
      // a finger pulls the view along; a mouse points where to look
      if (e.pointerType === 'mouse' && !this.pull) k = -k;
      // in the seat the mouse (or a second finger) turns your head, and the ship flies on
      if (seated && this.looking) this.gaze.turn((e.clientX - t.x) * k * (this.touches.size > 1 ? 1 : 1.4), (e.clientY - t.y) * k);
      else if (this.aboard && !this.frozen) {
        const f = this.flight!;
        this.course = ''; // beside a plane it only looks round
        f.steer((e.clientX - t.x) * k, (e.clientY - t.y) * k);
      } else {
        this.yaw += (e.clientX - t.x) * k;
        this.pitch = Math.min(1.5, Math.max(-1.5, this.pitch + (e.clientY - t.y) * k));
      }
    }
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  private readonly onUp = (e: PointerEvent): void => {
    this.touches.delete(e.pointerId);
    this.looking &&= this.touches.size > 0 && e.pointerType !== 'mouse';
    if (e.pointerId !== this.stickId) return;
    this.stickId = -1;
    this.push.set(0, 0);
    (this.stick.firstChild as HTMLElement).style.transform = '';
  };
  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.zoom(Math.exp(Math.max(-120, Math.min(120, e.deltaY)) * 0.0016));
  };
  private zoom(k: number): void {
    if (k > 1 && this.fovGoal >= FOV - 0.01) {
      // keep zooming out to leave
      const now = performance.now();
      if (now - this.outAt > 1500) this.outBy = 0;
      this.outAt = now;
      if (!this.outBy) this.onHint?.('Keep zooming out to go back to space');
      this.outBy += Math.log(k);
      if (this.outBy > 0.8) {
        this.outBy = 0;
        queueMicrotask(this.onBack);
      }
      return;
    }
    this.outBy = 0;
    this.fovGoal = Math.min(FOV, Math.max(3, this.fovGoal * k));
  }
  private outBy = 0;
  private outAt = 0;
  onHint: ((text: string) => void) | null = null;
  /** the ship has flown out of the air; called until it is taken over */
  onSpace: (() => void) | null = null;
  /** another real place was chosen */
  private backOff = 14.5;

  /** The real place you are in, if any. */
  get onEarth(): boolean { return !!this.earth || !!this.placeId; }
  get placeId(): string | undefined {
    return this.city?.id;
  }
  /** The real place you are at or over, for links and the log. */
  get nearPlace(): string | undefined {
    const at = this.over;
    if (this.placeId || !at || !this.round) return this.placeId;
    const r = this.round.patch.r;
    const here = WORLD_PLACES[this.world!].map((p) => ({ p, d: distance(at, p, r) / (p.wide ?? 9000) })).filter((q) => q.d < 1).sort((a, b) => a.d - b.d)[0];
    if (here) return here.p.id;
    // on the way in to one of them it is that one already
    const to = this.landing?.toward as Partial<WorldPlace> | undefined;
    return to?.id && distance(at, to as Geo, r) < (to.from?.km ?? 22) * 1300 ? to.id : undefined;
  }

  // --- panel -------------------------------------------------------------------------------------

  private renderPanel(l: Landing, facts: ReturnType<typeof bodyFacts>, air: Air, solarName: string | null, au: number | null): void {
    const about = (v: string): string => (facts.guess ? `about ${v}` : v);
    const g = facts.gravity;
    const row = (label: string, value: string): InfoRow => ({ label, value, gen: false });
    const wide = (this.u.uSunSize.value as number) / SUN_FROM_EARTH;
    const size = wide > 1.15 ? `${Number(wide.toPrecision(2))} times as wide as from Earth` : wide < 0.87 ? (wide < 0.1 ? 'just a very bright star' : `${Number(wide.toPrecision(2))} times as wide as from Earth`) : 'about as wide as from Earth';
    const place = this.city && earthPlace(this.city.id);
    const name = place ? place.name : l.moon?.name === 'Moon' ? 'the Moon' : facts.name;
    const sunName = l.model.solar ? 'Sun' : 'Its star looks';
    const rows = [
      row('Gravity', g < 0.0005 ? 'almost none' : about(`${Number((g * 100).toPrecision(g < 0.1 ? 1 : 2))}% of Earth’s`)),
      row(sunName, au === null ? 'size unknown' : size),
      row('Air', solarName ? (AIR_TEXT[solarName] ?? 'none') : air.density > 0 ? 'unknown, drawn as a guess' : 'probably none'),
      ...(this.bodies.length ? [row('In the sky', l.sky.map((b) => b.name).join(', ') + (air.clouds >= 1 ? ', behind the haze' : ''))] : []),
    ];
    const time = el('label', 'time');
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '-180';
    slider.max = '180';
    slider.value = this.clock();
    slider.addEventListener('input', () => {
      this.byHand();
      this.turning = null;
      this.stopEclipse();
      const h = (Number(slider.value) * Math.PI) / 180 + this.sunEast();
      this.hour = Math.atan2(Math.sin(h), Math.cos(h));
      this.turnSky();
    });
    time.append(el('span', '', 'Time of day'), slider);
    this.slider = slider;
    const sky = this.weather && this.weatherChoice(this.weather);
    const title = el('h2');
    this.where = document.createTextNode('');
    title.append(this.where, nameEl('span', '', name, place ? siteKey(place.id) : name));
    const back = el('button', 'back', 'Back to space');
    back.addEventListener('click', () => this.onBack());
    const real = solarName && solarMap(solarName);
    this.lead = el('p', 'lead');
    this.shipLine = el('p', 'flight');
    this.shipButton = el('button', 'primary') as HTMLButtonElement;
    this.shipButton.addEventListener('click', () => {
      this.useShip();
      this.shipButton?.blur();
    });
    const actions = el('div', 'actions');
    actions.append(this.shipButton);
    if (this.flight) this.flight.ship = this.ship!.design;
    const act = (label: string, does: () => void): HTMLButtonElement => {
      const b = el('button', '', label) as HTMLButtonElement;
      b.addEventListener('click', () => {
        does();
        b.blur();
      });
      actions.append(b);
      return b;
    };
    this.seatButton = act('Cockpit view', () => this.sit(!this.seat));
    this.seatButton.title = 'V';
    if (this.earth) act('Death Star', () => this.findStation());
    this.nowButton = this.earth ? act('Real time and weather', () => this.goLive()) : null;
    this.nowLine = el('p', 'sky-line');
    this.nightButton = this.canStargaze ? act('Night sky', () => this.stargaze()) : null;
    this.eclipseButton = this.canEclipse ? act('Watch an eclipse', () => (this.eclipse >= 0 ? this.stopEclipse() : this.startEclipse())) : null;
    this.skyLine = el('p', 'sky-line');
    this.skyLine.hidden = true;
    this.skyLine.setAttribute('aria-live', 'polite');
    this.showControls();
    this.panel.replaceChildren(
      back,
      title,
      ...(place ? [el('p', 'lead', place.about)] : []),
      this.lead,
      actions,
      this.shipLine,
      this.nowLine,
      this.skyLine,
      this.hangar(),
      ...(this.round ? [this.places()] : place ? [] : factNodes(rows)),
      time,
      ...(matchMedia('(any-pointer: fine)').matches ? [this.mouseChoice()] : []),
      ...(sky ? [sky] : []),
      place ? el('p', 'note', this.sources()) : this.earth && live ? el('p', 'note', 'Streets, buildings, water, woods, fields and the shape of the land are the real ones, loaded as you fly. Made up: windows, doors, most wall and roof colours, single trees, and the height of houses the map doesn’t know it for, guessed from the country and their neighbours. Houses further than about 5 km are made up too, and so is all of it while there is no connection. “Real time and weather” puts the sun where it stands there now and asks Open-Meteo for the weather, telling it roughly where you are on the map; single clouds and drops are made up. Planes fly real routes, at times that are worked out, not live. © OpenStreetMap contributors, Overture Maps Foundation. Heights: Terrain Tiles. Also Natural Earth and NASA Blue Marble.') : this.earth ? el('p', 'note', 'Coasts, mountains, colours and towns are where they really are, to about 10 km. The hills, fields, woods, streets and houses in between are made up. Planes fly real routes, at times that are worked out, not live. Fly low over one of the 14 real places and its own streets and buildings appear. Map data: Natural Earth, Terrain Tiles, NASA Blue Marble.') : this.globe ? el('p', 'note', this.globeNote()) : el('p', 'note', `${this.weather?.climate.known ?? ''} ${this.plants ? (solarName ? 'The plants are made up, but look like Earth’s.' : 'The plants are invented: nobody knows if anything lives here.') : ''} ${real ? 'The colour of the ground comes from the real map; its shape is invented.' : 'The ground is invented to fit what is known.'} ${air.clouds >= 1 ? 'Cloud and haze hide the stars.' : this.landing!.guide?.sight ? 'Andromeda has its real shape and size in this sky; its single stars are invented.' : 'Nearby stars are where they really are, seen from here.'}${g < 0.045 ? ' Jumps are toned down: for real, you could leap off into space or hang for minutes.' : ''}`),
    );
  }

  /** The real places, with how far they are. */
  private places(): HTMLElement {
    const d = el('details', 'more small-list') as HTMLDetailsElement;
    this.placeList = el('ul', 'sys-planets');
    d.append(el('summary', '', 'Real places to find'), el('p', 'note', 'Look for them on the compass, or press one and the ship flies there by itself.'), this.placeList);
    this.listPlaces();
    return d;
  }

  /** What is real on the Moon and Mars. */
  private globeNote(): string {
    const moon = this.globe!.map.name === 'Moon';
    const what = moon
      ? 'The shape of the land is real: NASA’s Lunar Reconnaissance Orbiter measured it with a laser, here with a height about every 80 m. The light and dark of the ground come from its photos, 100 m to a point, and the colour from the map of the whole Moon.'
      : 'The shape of the land is real, with a height every 18 m, worked out by a computer from photos and laser measurements. The light and dark of the ground come from photos by NASA’s Mars Reconnaissance Orbiter, 6 m to a point, and the colour from the map of all of Mars.';
    const fine = `${moon ? 'Craters under about 200 m, bumps and stones are made up.' : 'Stones, ripples, small bumps and craters under about 60 m are made up.'}`;
    const where = live ? 'It loads as you fly; until it is there, and without a connection, only the large shapes are right.' : 'This page knows only the large shapes, to about 10 km; what lies between is made up.';
    return `${live ? `${what} ${where}` : where} ${fine} Nearby stars are where they really are, seen from here. ${moon ? 'The Earth hangs where it really does, but is drawn much larger and closer, as on the map of the planets. ' : ''}${moon ? 'Sources: NASA, GSFC, Arizona State University (LRO), US Geological Survey.' : 'Sources: MESA (Mitchell and others, 2026, CC BY 4.0), NASA, JPL, MSSS (CTX).'}`;
  }

  /** What is real here and what is not. */
  private sources(): string {
    const { height = 0, floors = 0, none = 0 } = this.city!.data.known;
    const share = (n: number): number => Math.round((100 * n) / Math.max(1, height + floors + none));
    return `Streets, buildings and trees stand where the OpenStreetMap map has them. ${share(height)}% of the buildings have a known height, ${share(floors)}% one worked out from their floors, and ${share(none)}% one guessed from their neighbours. The ground has its real height and its colour from satellite pictures. Windows, doors and most wall colours are made up, and so are ${live ? 'the houses more than 5 km away' : 'the houses more than 1.5 km from the middle'}. © OpenStreetMap contributors, Overture Maps Foundation. Contains modified Copernicus Sentinel data.`;
  }

  /** Pick the ship to fly. Each has its own speed. */
  private hangar(): HTMLElement {
    const box = el('div', 'choice hangar');
    box.setAttribute('role', 'radiogroup');
    box.setAttribute('aria-label', 'Your ship');
    box.append(el('p', 'name', 'Your ship'));
    const say = el('p', 'note');
    const tell = (d: ShipDesign): void => void (say.textContent = `${d.about} Speed: ${d.speed === 1 ? 'the usual' : `${d.speed} times the usual`}.`);
    for (const d of SHIPS) {
      const label = el('label');
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'ship';
      input.checked = d === this.ship!.design;
      if (input.checked) tell(d);
      input.addEventListener('change', () => {
        this.ship!.fly(d);
        this.flight!.ship = d;
        this.shadowKey = '';
        tell(d);
        keepShip(d);
        input.blur();
      });
      const text = el('span');
      const picture = document.createElement('img');
      picture.src = SHIP_PICTURES[`../assets/ships/${d.id}.webp`];
      picture.alt = '';
      text.append(picture, el('b', '', d.name));
      const bar = el('i');
      bar.style.setProperty('--speed', String(Math.min(1, d.speed / 2.2)));
      text.append(bar);
      label.append(input, text);
      box.append(label);
    }
    box.append(say);
    return box;
  }

  private mouseChoice(): HTMLElement {
    const label = el('label', 'tick');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = this.pull;
    input.addEventListener('change', () => {
      this.pull = input.checked;
      try {
        localStorage.setItem(PULL_KEY, this.pull ? 'on' : 'off');
      } catch { /* storage is not allowed here */ }
      input.blur();
    });
    label.append(input, 'Invert mouse');
    return label;
  }

  /** Leave the weather to itself, or hold it calm or stormy. */
  private weatherChoice(w: Weather): HTMLElement {
    const box = el('fieldset', 'choice');
    this.weathers.length = 0;
    const name = `weather-${++panels}`;
    box.append(el('legend', '', 'Weather'));
    const all: [WeatherMode, string][] = [['changing', 'Changing'], ['calm', 'Calm'], ['storm', w.climate.storm]];
    for (const [mode, text] of all) {
      const label = el('label');
      const input = document.createElement('input');
      input.type = 'radio';
      // (the panel of the place you come from is still around, and radios with one name switch each other off)
      input.name = name;
      input.value = mode;
      input.checked = w.mode === mode;
      input.addEventListener('change', () => {
        this.byHand();
        this.ownWeather(mode);
        this.tellNow();
        input.blur();
      });
      const word = el('span', '', text);
      if (mode === 'storm') this.stormWord = word;
      this.weathers.push(input);
      label.append(input, word);
      box.append(label);
    }
    return box;
  }
}

/** Where to land on a moon so that its planet and the sun both stand nicely in the sky (unit vectors, scene frame). */
export function moonSite(planet: Vector3, sun: Vector3): Vector3 {
  const best = new Vector3(0, 1, 0);
  let bestE = Infinity;
  const v = new Vector3();
  for (let i = 0; i < 3000; i++) {
    const y = 1 - (2 * (i + 0.5)) / 3000;
    const a = i * 2.39996;
    const r = Math.sqrt(1 - y * y);
    v.set(r * Math.cos(a), y, r * Math.sin(a));
    const e = (v.dot(planet) - 0.34) ** 2 + (v.dot(sun) - 0.42) ** 2 + 0.05 * y * y;
    if (e < bestE) {
      bestE = e;
      best.copy(v);
    }
  }
  return best;
}
