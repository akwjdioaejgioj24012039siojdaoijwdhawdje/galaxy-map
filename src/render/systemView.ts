import {
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineLoop,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
  Vector2,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { classifyPlanet, PLANET_CLASS_LABELS, planetSeed, radiusFromMass, solarTypeLabel, type PlanetClass } from '../core/planetClass';
import { estimateTeff, spectralClassFromTeff } from '../core/starPhysics';
import { MOONS, moonOrbits, moonsOf, type MoonOrbit } from '../data/moons';
import { bpRpFromQ } from '../data/decode';
import type { SystemPlanet, SystemRecord } from '../data/systems';
import { generatePlanets } from '../gen/planets';
import { describeStar, matchSystemByPosition, type StarContext } from '../ui/infoPanel';
import { el } from '../ui/plain';
import type { StarRef } from '../ui/search';
import { Controls } from './controls';
import { createLocalSky, disposeTree, lightColor, StarGlow, teffColor } from './localSky';
import { PlanetObject } from './planetMaterial';
import { PlanetView } from './planetView';
import { loadSolarMaps } from './solarMaps';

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
}

export interface SystemModel {
  title: string;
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
    return { title: info.title, source: info.source, generated: true, solar: false, star: { name: info.title, teff, teffEst, spect, massSun, radiusSun }, planets, planetsText };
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
  } else {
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
    if (planets.length) planetsText = `${planets.length} known planet${planets.length === 1 ? '' : 's'}`;
  }
  if (teff === null) {
    teff = estimateTeff(bpRp);
    teffEst = teff !== null;
  }
  const solar = record !== null && systemIndex === 0;
  // the catalogue's system name ("Solar System", "51 Peg") reads better than a bare HYG id
  const title = record ? record.name : info.title;
  if (solar && planets.some((p) => p.name === 'Pluto')) planetsText = `${planets.length - 1} planets and dwarf planet Pluto`;
  return { title, source: info.source, generated: false, solar, star: { name: title, teff, teffEst, spect, massSun, radiusSun }, planets, planetsText };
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

/** Display radii (scene units) of the planets: ∝ size^0.45, scaled down so neighbouring orbits don't overlap. */
export function planetDisplayRadii(planets: readonly SysPlanet[]): number[] {
  const f = planets.map((p) => Math.min(4, drawSizeE(p) ** 0.45));
  const byOrbit = planets.map((p, i) => ({ r: orbitDisplayRadius(p.drawA), f: f[i] })).sort((a, b) => a.r - b.r);
  // neighbours (and the innermost planet and the star, radius < 1) must not touch
  let unit = byOrbit.length ? (0.8 * (byOrbit[0].r - 1)) / byOrbit[0].f : 0.25;
  for (let i = 1; i < byOrbit.length; i++) {
    const gap = byOrbit[i].r - byOrbit[i - 1].r;
    if (gap > 1e-6) unit = Math.min(unit, (0.8 * gap) / (byOrbit[i].f + byOrbit[i - 1].f));
  }
  unit = Math.min(0.25, unit);
  return f.map((x) => Math.max(0.025, unit * x));
}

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

/** orbit radius = 2 + 6·log10(1 + 10·a/AU), planets enlarged */
export const SCALE_NOTE = 'Not to scale. Planets are enlarged and wide orbits pulled in so everything fits.';

/** Phones: width (px) up to which panels are bottom sheets and the view is centred above them. */
const PHONE_WIDTH = 720;

// --- view ---------------------------------------------------------------------------------------

export type LocalMode = 'galaxy' | 'system' | 'planet';

export interface LocalViewHost {
  renderer: WebGLRenderer;
  canvas: HTMLCanvasElement;
  /** galaxy camera controls: saved on open, restored on close */
  galaxyControls: Controls;
}

interface PlanetSlot {
  p: SysPlanet;
  obj: PlanetObject;
  orbit: LineLoop;
  A: number;
  size: number;
  label: HTMLElement;
  li: HTMLElement;
  /** its moons as dots beside it */
  moons: { o: MoonOrbit; dot: Mesh }[];
  screen: { x: number; y: number; r: number; front: boolean };
}

const FADE_MS = 350;
const ORBIT_COLOR = 0xb9c0cc;
const SELECTED_COLOR = 0xffc65c;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** The system view (a local scene in its own frame, star at the origin) and, through PlanetView, the
 *  planet view. The galaxy is faded out while it is open and comes back at the same place. */
export class SystemView {
  /** a system (or planet) view is open or opening */
  isOpen = false;
  /** the local scene is being rendered instead of the galaxy */
  active = false;
  mode: LocalMode = 'galaxy';
  model: SystemModel | null = null;
  onModeChange: ((mode: LocalMode) => void) | null = null;

  readonly camera = new PerspectiveCamera(50, 1, 0.005, 5000);
  private scene = new Scene();
  private root = new Group();
  private sky: Group;
  private star: StarGlow | null = null;
  private slots: PlanetSlot[] = [];
  private controls: Controls | null = null;
  private readonly planetView: PlanetView;
  private galaxySaved: { focus: Vector3; distance: number; yaw: number; pitch: number } | null = null;
  private systemSaved: { focus: Vector3; distance: number; yaw: number; pitch: number } | null = null;
  private lightCol = new Color(1, 1, 1);
  private readonly moonGeo = new SphereGeometry(1, 12, 8);
  private readonly moonMat = new MeshBasicMaterial({ color: 0xc9c6bf });
  private simDays = 0;
  private speed = 1;
  private baseSpeed = 1;
  private time = 0;
  private hovered = -1;
  /** the planet being visited, or last visited: ringed in the view and marked in the list */
  private selected = -1;
  /** name of the moon being visited, or '' */
  private selectedMoon = '';
  private viewKey = '';
  private busy = false;
  private downX = NaN;
  private downY = NaN;
  private readonly tmp = new Vector3();
  private readonly size2 = new Vector2();

  // DOM
  private readonly ui: HTMLElement;
  private readonly labels: HTMLElement;
  private readonly fadeEl: HTMLElement;
  private readonly hoverRing: HTMLElement;
  private readonly selectRing: HTMLElement;
  private readonly backBtn: HTMLElement;
  private readonly slider: HTMLInputElement;
  private readonly speedOut: HTMLElement;

  constructor(private readonly host: LocalViewHost) {
    this.sky = createLocalSky(1500, host.renderer.getPixelRatio());
    this.fadeEl = el('div', 'local-fade');
    this.labels = el('div', 'sys-labels');
    this.hoverRing = el('div', 'sys-hover-ring');
    this.hoverRing.hidden = true;
    this.selectRing = el('div', 'sys-hover-ring selected');
    this.selectRing.hidden = true;
    this.backBtn = el('button', 'back');
    this.backBtn.addEventListener('click', () => this.back());
    this.ui = el('section', 'hud sys-ui');
    this.ui.hidden = true;
    this.slider = document.createElement('input');
    this.slider.type = 'range';
    this.slider.min = '0';
    this.slider.max = '100';
    this.slider.value = '50';
    this.slider.addEventListener('input', () => this.setSpeedFromSlider());
    this.speedOut = el('span', 'speed');
    this.labels.append(this.hoverRing, this.selectRing);
    document.body.append(this.labels, this.ui, this.fadeEl);
    this.planetView = new PlanetView(host.renderer, this.camera, {
      onBack: () => this.back(),
    });
    this.scene.add(this.sky);
  }

  /** Fade the galaxy out and show this system. */
  async open(model: SystemModel, opts: { planet?: string } = {}): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      if (this.isOpen) {
        await this.fade(1);
        this.teardown();
      } else {
        this.isOpen = true;
        const g = this.host.galaxyControls;
        g.enabled = false;
        g.cancelFlight(); // a galaxy flyTo in progress would otherwise keep moving the camera we are about to save
        this.galaxySaved = { focus: g.focus.clone(), distance: g.distance, yaw: g.yaw, pitch: g.pitch };
        await this.fade(1);
      }
      // real maps for our own planets; if they are slow or fail, the generated looks are shown
      if (model.solar) await Promise.race([loadSolarMaps(model.planets.map((p) => p.name)), sleep(6000)]);
      this.build(model);
      this.active = true;
      window.addEventListener('keydown', this.onKey);
      const c = this.host.canvas;
      c.addEventListener('pointermove', this.onPointerMove);
      c.addEventListener('pointerdown', this.onPointerDown);
      c.addEventListener('pointerup', this.onPointerUp);
      c.addEventListener('pointerleave', this.onPointerLeave);
      const moon = model.solar ? MOONS.find((m) => m.name === opts.planet)?.name : undefined;
      const host = moon ? MOONS.find((m) => m.name === moon)!.planet : opts.planet;
      const pi = host ? model.planets.findIndex((p) => p.name === host) : -1;
      if (pi >= 0) await this.enterPlanet(pi, moon);
      else this.setMode('system');
      await this.fade(0);
    } catch (err) {
      await this.recover();
      throw err;
    } finally {
      this.busy = false;
    }
  }

  /** After a failure behind the black fade: bring the overlay back down and return to the galaxy
   *  (best effort; never throws, so the original error is the one reported). */
  private async recover(): Promise<void> {
    this.busy = false;
    try {
      await this.close();
    } catch (e) {
      console.error('could not close the local view cleanly', e);
    }
    this.fadeEl.style.opacity = '0';
  }

  /** Planet view → system view; system view → galaxy. */
  back(): void {
    if (this.busy || !this.isOpen) return;
    if (this.mode === 'planet') void this.leavePlanet();
    else void this.close();
  }

  /** Fade back to the galaxy, camera where it was. */
  async close(): Promise<void> {
    if (!this.isOpen || this.busy) return;
    this.busy = true;
    try {
      await this.fade(1);
      this.teardown();
      this.active = false;
      this.isOpen = false;
      const g = this.host.galaxyControls;
      const s = this.galaxySaved;
      if (s) {
        g.focus.copy(s.focus);
        g.distance = s.distance;
        g.yaw = s.yaw;
        g.pitch = s.pitch;
        g.update(0);
      }
      g.enabled = true;
      window.removeEventListener('keydown', this.onKey);
      const c = this.host.canvas;
      c.removeEventListener('pointermove', this.onPointerMove);
      c.removeEventListener('pointerdown', this.onPointerDown);
      c.removeEventListener('pointerup', this.onPointerUp);
      c.removeEventListener('pointerleave', this.onPointerLeave);
      this.setMode('galaxy');
      await this.fade(0);
    } finally {
      this.busy = false;
    }
  }

  /** Fly toward planet `i`, then show the planet view. */
  async openPlanet(i: number, moon = ''): Promise<void> {
    if (this.busy || this.mode === 'galaxy' || !this.slots[i] || !this.controls) return;
    if (this.mode === 'planet' && i === this.selected && moon === this.selectedMoon) return;
    this.busy = true;
    this.select(i, moon);
    try {
      if (this.mode === 'planet') {
        await this.fade(1);
        await this.enterPlanet(i, moon);
        await this.fade(0);
        return;
      }
      const s = this.slots[i];
      const speed = this.speed;
      this.speed = 0;
      this.saveSystemCamera();
      await this.controls.flyTo(s.obj.group.position.clone(), s.size * 5, 1100);
      await this.fade(1);
      this.speed = speed;
      await this.enterPlanet(i, moon);
      await this.fade(0);
    } catch (err) {
      await this.recover();
      throw err;
    } finally {
      this.busy = false;
    }
  }

  /** Called by the App each frame while `active`. */
  frame(dt: number): void {
    const r = this.host.renderer;
    const size = r.getSize(this.size2);
    const aspect = size.x / Math.max(1, size.y);
    const key = `${size.x}x${size.y}${this.mode}`;
    if (this.viewKey !== key) {
      this.viewKey = key;
      this.camera.aspect = aspect;
      if (size.x <= PHONE_WIDTH) this.camera.setViewOffset(size.x, size.y, 0, size.y * 0.2, size.x, size.y);
      // the system panel covers the left side: centre the orbits in what is left
      else if (this.mode === 'system') this.camera.setViewOffset(size.x, size.y, -155, 0, size.x, size.y);
      else this.camera.clearViewOffset();
      this.camera.updateProjectionMatrix();
    }
    this.time += dt;
    if (this.mode === 'planet') {
      this.controls?.update(dt);
      if (this.controls) {
        this.controls.focus.set(0, 0, 0);
        this.controls.distance = Math.min(40, Math.max(this.planetView.minDistance, this.controls.distance));
        this.controls.update(0);
      }
      this.planetView.frame(dt, this.time);
      return;
    }
    this.controls?.update(dt);
    if (this.controls) this.controls.distance = Math.min(400, this.controls.distance);
    this.simDays += dt * this.speed;
    this.star?.update(this.time);
    this.placePlanets(dt);
    r.render(this.scene, this.camera);
    this.updateLabels(size.x, size.y);
  }

  // --- internals ---------------------------------------------------------------------------------

  private build(model: SystemModel): void {
    this.model = model;
    this.root = new Group();
    this.scene.add(this.root);
    this.lightCol = lightColor(model.star.teff);
    const starR = 0.35 + 0.25 * Math.min(1, Math.log10(1 + (model.star.radiusSun ?? 1)));
    this.star = new StarGlow(teffColor(model.star.teff), starR, starR * 4.5);
    this.root.add(this.star.group);
    const sizes = planetDisplayRadii(model.planets);
    let outer = 3;
    this.slots = model.planets.map((p, i) => {
      const A = orbitDisplayRadius(p.drawA);
      outer = Math.max(outer, A * (1 + (p.ecc ?? 0)));
      const obj = new PlanetObject(p.cls, p.seed, { solarName: model.solar ? p.name : undefined, segments: 48, detail: 0 });
      obj.group.scale.setScalar(sizes[i]);
      this.root.add(obj.group);
      const orbit = this.orbitLine(A, p.ecc ?? 0, p.orbitKnown);
      this.root.add(orbit);
      const label = el('div', model.generated ? 'sys-label gen' : 'sys-label', p.name);
      this.labels.append(label);
      const li = this.planetListItem(p, i);
      const moons = (model.solar ? moonOrbits(p.name, 6371 * (p.radiusE ?? 1), (obj.look.rings?.outer ?? 1.3) + 0.4, 0.4) : []).map((o) => {
        const dot = new Mesh(this.moonGeo, this.moonMat);
        this.root.add(dot);
        return { o, dot };
      });
      return { p, obj, orbit, A, size: sizes[i], label, li, moons, screen: { x: 0, y: 0, r: 0, front: false } };
    });
    const starLabel = el('div', 'sys-label star', model.solar ? 'Sun' : model.title);
    starLabel.dataset.star = '1';
    this.labels.append(starLabel);
    // time: the innermost planet goes round in ~10 s at the default speed
    const minP = Math.min(...model.planets.map((p) => p.drawP), Infinity);
    this.baseSpeed = Number.isFinite(minP) ? minP / 10 : 1;
    this.simDays = 0;
    this.slider.value = '50';
    this.setSpeedFromSlider();
    this.buildUi(model);
    this.controls?.dispose();
    this.controls = new Controls(this.camera, this.host.canvas);
    // tall screens need more distance to fit the orbits' width
    const narrow = Math.max(1, (0.85 * window.innerHeight) / Math.max(1, window.innerWidth));
    this.controls.setView(new Vector3(), (outer * 1.75 + 1) * narrow, new Vector3(0.15, -0.5, -1));
    this.systemSaved = null;
    this.hovered = -1;
    this.select(-1);
    this.placePlanets(0);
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

  private placePlanets(dt: number): void {
    for (const s of this.slots) {
      const M = s.p.phase + (2 * Math.PI * this.simDays) / s.p.drawP;
      const [x, z] = orbitPoint(s.A, s.p.ecc ?? 0, M);
      s.obj.group.position.set(x, 0, z);
      this.tmp.set(-x, 0, -z);
      s.obj.setLight(this.tmp, this.lightCol);
      s.obj.update(dt, this.time, 0.4);
      for (const { o, dot } of s.moons) {
        const a = o.phase - this.time * o.rate;
        dot.position.set(Math.cos(a) * o.orbit, 0, Math.sin(a) * o.orbit).applyQuaternion(s.obj.group.quaternion).multiplyScalar(s.size).add(s.obj.group.position);
        // at least a pixel or so wide, however far away
        dot.scale.setScalar(Math.max(o.size * s.size * 0.6, this.camera.position.distanceTo(dot.position) * 0.0017));
      }
    }
  }

  private updateLabels(w: number, h: number): void {
    const cam = this.camera;
    cam.updateMatrixWorld();
    const pxPerUnit = h / 2 / Math.tan((cam.fov * Math.PI) / 360);
    const placed: [number, number][] = [];
    const rank = (i: number): number => (i === this.hovered ? -2 : i === this.selected ? -1 : i);
    const order = this.slots.map((_, i) => i).sort((a, b) => rank(a) - rank(b));
    for (const i of order) {
      const s = this.slots[i];
      const v = this.tmp.copy(s.obj.group.position).project(cam);
      const dist = cam.position.distanceTo(s.obj.group.position);
      const front = v.z < 1 && v.z > -1;
      const x = (v.x * 0.5 + 0.5) * w;
      const y = (-v.y * 0.5 + 0.5) * h;
      s.screen = { x, y, r: (s.size * pxPerUnit) / Math.max(dist, 1e-6), front };
      const clash = placed.some(([px, py]) => Math.abs(px - x) < 70 && Math.abs(py - y) < 16);
      const show = front && (rank(i) < 0 || !clash);
      s.label.style.display = show ? '' : 'none';
      if (show) {
        placed.push([x, y]);
        s.label.style.transform = `translate(${x + s.screen.r + 6}px, ${y - 8}px)`;
        s.label.classList.toggle('hover', i === this.hovered);
        s.label.classList.toggle('selected', i === this.selected);
      }
    }
    const starLabel = this.labels.querySelector<HTMLElement>('[data-star]');
    if (starLabel) {
      const v = this.tmp.set(0, 0, 0).project(cam);
      const show = v.z < 1 && v.z > -1;
      starLabel.style.display = show ? '' : 'none';
      starLabel.style.transform = `translate(${(v.x * 0.5 + 0.5) * w + 14}px, ${(-v.y * 0.5 + 0.5) * h + 12}px)`;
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
      m.opacity = on ? 0.8 : s.p.orbitKnown ? 0.3 : 0.14;
      s.li.classList.toggle('open', on);
      s.li.querySelectorAll('button').forEach((b) => {
        if (on && (b.dataset.moon ?? '') === moon) b.setAttribute('aria-current', 'true');
        else b.removeAttribute('aria-current');
      });
    });
    if (i >= 0) this.slots[i].li.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }

  private pickPlanet(clientX: number, clientY: number): number {
    const rect = this.host.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best = -1;
    let bestD = Infinity;
    this.slots.forEach((s, i) => {
      if (!s.screen.front) return;
      const d = Math.hypot(s.screen.x - x, s.screen.y - y);
      if (d < Math.max(14, s.screen.r + 6) && d < bestD) {
        best = i;
        bestD = d;
      }
    });
    return best;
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
    const nodes: HTMLElement[] = [this.backBtn, el('h2', '', model.title)];
    if (bits.length) nodes.push(el('p', 'lead', `Star: ${bits.join(', ')}`));
    if (model.generated) nodes.push(el('p', 'invented', 'This star and its planets are invented.'));
    nodes.push(el('h3', '', model.planetsText.replace(' (generated)', '')));
    if (this.slots.length) {
      const list = el('ul', 'sys-planets');
      for (const s of this.slots) list.append(s.li);
      const time = el('label', 'time system-only');
      time.append(el('span', '', 'Speed'), this.slider, this.speedOut);
      nodes.push(list, time);
    }
    nodes.push(el('p', 'hint system-only', SCALE_NOTE));
    this.ui.replaceChildren(...nodes);
    this.ui.scrollTop = 0;
  }

  private planetListItem(p: SysPlanet, i: number): HTMLElement {
    const li = el('li');
    const b = el('button', '', p.name);
    const solarType = this.model?.solar ? solarTypeLabel(p.name) : null;
    const moons = this.model?.solar ? moonsOf(p.name) : [];
    const more = moons.length ? `, ${moons.length} moon${moons.length > 1 ? 's' : ''}` : '';
    b.append(el('span', 'type', (solarType ?? PLANET_CLASS_LABELS[p.cls].replace(' (little known)', '')).replace(more ? / planet$/ : '', '') + more));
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

  private setSpeedFromSlider(): void {
    this.speed = sliderSpeed(Number(this.slider.value), this.baseSpeed);
    this.speedOut.textContent = speedText(this.speed);
  }

  private async enterPlanet(i: number, moonName = ''): Promise<void> {
    const s = this.slots[i];
    this.select(i, moonName);
    const model = this.model!;
    const moon = MOONS.find((m) => m.name === moonName);
    // the moon being visited, or all that circle the planet
    const maps = moon ? [moon.name] : model.solar ? moonsOf(s.p.name).map((m) => m.name) : [];
    if (maps.length) await Promise.race([loadSolarMaps(maps), sleep(6000)]);
    const pos = s.obj.group.position;
    // direction toward the star as seen from the planet (falls back to a fixed one before placement)
    const toStar = pos.lengthSq() > 0 ? pos.clone().negate().normalize() : new Vector3(-1, 0.1, 0.3).normalize();
    // see the day side at ~3/4 phase, a little from above
    const viewDir = toStar.clone().applyAxisAngle(new Vector3(0, 1, 0), 1.2);
    viewDir.y += 0.25;
    viewDir.negate();
    this.planetView.open(model, s.p, toStar, this.lightCol, viewDir, moon);
    if (this.controls) {
      if (!this.systemSaved) this.saveSystemCamera();
      this.controls.setView(new Vector3(), this.planetView.viewDistance, viewDir);
    }
    this.hovered = -1;
    this.setMode('planet');
  }

  private async leavePlanet(): Promise<void> {
    this.busy = true;
    try {
      await this.fade(1);
      this.planetView.close();
      const s = this.systemSaved;
      if (this.controls && s) {
        this.controls.focus.copy(s.focus);
        this.controls.distance = s.distance;
        this.controls.yaw = s.yaw;
        this.controls.pitch = s.pitch;
      }
      this.systemSaved = null;
      this.setMode('system');
      await this.fade(0);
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
    this.backBtn.textContent = mode === 'planet' ? 'Back to system' : 'Back to the galaxy';
    this.labels.hidden = mode !== 'system';
    this.onModeChange?.(mode);
  }

  private teardown(): void {
    if (this.mode === 'planet') this.planetView.close();
    this.controls?.dispose();
    this.controls = null;
    this.scene.remove(this.root);
    for (const s of this.slots) s.obj.dispose();
    this.star?.dispose();
    disposeTree(this.root);
    this.star = null;
    this.slots = [];
    this.labels.replaceChildren(this.hoverRing, this.selectRing);
    this.hoverRing.hidden = this.selectRing.hidden = true;
    this.selected = -1;
    this.model = null;
  }

  private async fade(to: 0 | 1): Promise<void> {
    this.fadeEl.style.opacity = String(to);
    await sleep(FADE_MS);
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || (e.target instanceof HTMLInputElement && e.target.type !== 'range')) return;
    this.back();
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (e.buttons !== 0) return;
    if (this.mode === 'planet') {
      this.host.canvas.style.cursor = this.pickMoon(e) !== null ? 'pointer' : '';
      return;
    }
    const i = this.pickPlanet(e.clientX, e.clientY);
    this.hovered = i;
    this.host.canvas.style.cursor = i >= 0 ? 'pointer' : '';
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
    if (this.mode === 'galaxy' || e.button !== 0) return;
    if (!(Math.hypot(e.clientX - this.downX, e.clientY - this.downY) <= 4)) return;
    if (this.mode === 'planet') {
      const moon = this.pickMoon(e);
      if (moon !== null) {
        this.host.canvas.style.cursor = '';
        void this.openPlanet(this.selected, moon);
      }
      return;
    }
    const i = this.pickPlanet(e.clientX, e.clientY);
    if (i >= 0) {
      this.host.canvas.style.cursor = '';
      void this.openPlanet(i);
    }
  };
}
