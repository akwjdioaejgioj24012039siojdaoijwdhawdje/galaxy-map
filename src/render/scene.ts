import { BufferAttribute, CubeCamera, DynamicDrawUsage, DataUtils, PerspectiveCamera, Quaternion, Scene, type Object3D, Vector2, Vector3, WebGLCubeRenderTarget, WebGLRenderer, type CubeTexture, type Points, type ShaderMaterial } from 'three';
import { loadSheet } from '../data/shapes';
import { fromLight, toLight } from '../data/tiff';
import './depth';
import { GALACTIC_CENTER_SCENE } from '../core/coords';
import { Controls } from './controls';
import { SkyPicture } from './skyPicture';
import { createStarPoints, FALLBACK_ABS_MAG, HIDE, realStarFade, setMotion } from './starMaterial';
import { LabelLayer, type LabelCandidate } from './labels';
import { PROPER_NAMES } from '../data/properNames';
import { HYG_FLAG_PROPER_NAME, loadHygMotion, loadHygNames, loadHygStars, type HygNameEntry } from '../data/hyg';
import { loadSystems, type SystemRecord } from '../data/systems';
import { SystemLayer } from './systemLayer';
import { buildIndex, refKey, searchEntries, type Result, type SearchIndex, type StarRef } from '../ui/search';
import { starName, type StarContext } from '../ui/infoPanel';
import { OctreeLayer } from './octreeLayer';
import { absMagFromQ, type DecodedStars } from '../data/decode';
import { GalaxyGlow } from './galaxyGlow';
import { Nova } from './nova';
import type { DyingStar } from './deathView';
import type { MakeShow } from './showView';
import { Post } from './post';
import { pickBrightest } from '../core/brightest';
import { breath } from './readiness';
import { GRAIN } from './planetMaterial';
import { AdaptiveQuality, BRIGHT_SHARE, pixelRatio, starCeiling } from './quality';
import { StarField } from './starField';
import { driftOf, setYears, starAt, storeSpeed } from '../core/time';
import { genVelocity } from '../gen/sectors';
import { GalaxyLayer, OUTSIDE_PC } from './galaxyLayer';
import { loadCosmos, loadGalaxies, type Galaxy } from '../data/galaxies';
import { nightSky } from '../data/nightSky';
import { Constellations } from './constellations';
import { Andromeda, MARKED_PC, MARKS } from './andromeda';
import { HIDDEN_MARKS, hiddenPoints } from './hiddenStars';
import { MIDDLE } from '../gen/andromeda';
import { Warp } from './warp';
import { SectorLayer } from './sectorLayer';
import { SystemView, systemModelFor, TOUR_LIFT, type SystemOpts } from './systemView';
import type { StarCounts } from '../ui/hud';
import { ObjectLayer } from './objectLayer';
import { hasCloseUp, objectById, OBJECTS } from '../data/objects';

/** Tries again when a slow or broken connection cuts a download short. */
async function patiently<T>(load: () => Promise<T>): Promise<T> {
  for (let wait = 2000; ; wait *= 3) {
    try {
      return await load();
    } catch (err) {
      if (wait > 60_000) throw err;
      await new Promise((done) => setTimeout(done, wait));
    }
  }
}

export interface AppElements {
  canvas: HTMLCanvasElement;
  labels: HTMLElement;
  status: HTMLElement;
}

const FOV = 60;
const FAR = 4e10;

/** Owns renderer, scene, camera, controls and the real-star layer. */
const placeOf = (at: Vector3): string => at.toArray().map((v) => v.toPrecision(7)).join();

export class App {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  readonly controls: Controls;
  readonly labels: LabelLayer;
  hyg: DecodedStars | null = null;
  hygPoints: Points | null = null;
  readonly gaia = new OctreeLayer(1);
  /** Generated stars in sectors far from the Sun. */
  readonly generated = new SectorLayer(1);
  /** Far view of the whole (generated) galaxy; built after the star fetches start. */
  glow: GalaxyGlow | null = null;
  /** HYG index -> names (after the first render) */
  hygNames: Map<number, HygNameEntry> | null = null;
  /** systems.json (loaded after the first render) */
  systems: SystemRecord[] | null = null;
  /** HYG index -> systems.json index */
  hygSystem: Map<number, number> | null = null;
  /** ring markers for exoplanet hosts that are not HYG stars */
  systemLayer: SystemLayer | null = null;
  /** name index, built once names and systems are loaded */
  searchIndex: SearchIndex | null = null;
  /** Called when the search index is ready. */
  onSearchReady: (() => void) | null = null;
  /** Called when systems.json is loaded. */
  onSystemsLoaded: (() => void) | null = null;
  /** Called whenever the number of real (loaded) or generated (shown) stars changes. */
  onCounts: ((c: StarCounts) => void) | null = null;
  /** Called after each galaxy frame (screen markers). */
  onFrame: ((camera: PerspectiveCamera, width: number, height: number) => void) | null = null;
  /** System / planet view (created on first use); while it is active the galaxy is not drawn. */
  local: SystemView | null = null;
  private readonly quality = new AdaptiveQuality(starCeiling(), 'stars');
  private hygCount = 0;
  private field: StarField | null = null;
  private readonly post: Post;
  /** the other galaxies (after the first stars) */
  galaxies: GalaxyLayer | null = null;
  readonly galaxyLabels: LabelLayer;
  private galaxiesPromise: Promise<GalaxyLayer> | null = null;
  private cosmosAsked = false;
  private cosmosEarly = false;
  /** once, when so much is in view that its empty wedges show */
  onWedges: (() => void) | null = null;
  /** Andromeda from within, made when you come near */
  andromeda: Andromeda | null = null;
  private andromedaAsked = false;
  /** the marks of the stars there that can be visited */
  readonly worldMarks: LabelLayer;
  /** the stars that are there to be found, and their names from close by */
  readonly hiddenMarks: LabelLayer;
  private readonly hidden: Points;
  /** far enough out that galaxies, not stars, are what there is to see */
  outside = false;
  /** inside Andromeda */
  private abroad = false;
  private readonly warp = new Warp();
  /** nebulae, clusters and the marks of black holes and the like */
  objects: ObjectLayer | null = null;
  /** current far-view opacity of the real-star layers */
  private realFade = 1;
  private hygFade = 1;
  private systemsPromise: Promise<SystemRecord[]> | null = null;
  private namesPromise: Promise<Map<number, HygNameEntry>> | null = null;
  /** Resolves once the HYG stars are on screen. */
  readonly ready: Promise<void>;

  private last = performance.now();
  private width = 1;
  private height = 1;

  constructor(private readonly el: AppElements) {
    this.renderer = new WebGLRenderer({ canvas: el.canvas, antialias: false, powerPreference: 'high-performance', logarithmicDepthBuffer: true });
    // asking after mistakes makes the page wait for each shader in turn
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    this.renderer.setClearColor(0x000000, 1);
    this.post = new Post(this.renderer);
    // from 20 AU to the farthest quasars; log depth keeps precision across the range
    this.camera = new PerspectiveCamera(FOV, 1, 1e-7, FAR);
    this.controls = new Controls(this.camera, el.canvas);
    this.controls.minSpeed = 6; // pc/s: nearby stars visibly slide past
    this.labels = new LabelLayer(el.labels);
    window.addEventListener('resize', this.resize);
    this.resize();
    this.renderer.setAnimationLoop(this.frame);
    this.scene.add(this.gaia.group, this.warp.lines, this.nova.mesh);
    this.gaia.onChange = () => this.updateStatus();
    this.ready = this.loadStars();
    this.ready.catch((err) => {
      // shown in the HUD, not only in the console
      el.status.textContent = "Couldn't load star data";
      el.status.classList.add('error');
      console.error('star data failed to load', err);
    });
    // after the first stars are drawing: planet systems, then the search index
    this.ready.then(() => this.prepareSearch()).catch(() => {});
    this.gaia.init().catch((err) => console.error('octree manifest failed to load', err));
    this.scene.add(this.generated.group);
    this.generated.onChange = () => this.updateStatus();
    this.glow = new GalaxyGlow();
    this.glow.setSize(this.width, this.height, this.renderer.getPixelRatio());
    this.scene.add(this.glow.group);
    this.field = new StarField(this.renderer.getPixelRatio(), this.glow.lightThrough);
    this.field.setDensity(this.quality.current.density);
    this.scene.add(this.field.group);
    this.objects = new ObjectLayer(this.renderer.getPixelRatio());
    this.scene.add(this.objects.group);
    this.labels.objects = OBJECTS;
    this.galaxyLabels = new LabelLayer(el.labels, 'galaxy-label');
    this.worldMarks = new LabelLayer(el.labels);
    this.worldMarks.objects = MARKS;
    this.hiddenMarks = new LabelLayer(el.labels);
    this.hiddenMarks.objects = HIDDEN_MARKS;
    this.hidden = hiddenPoints(this.renderer.getPixelRatio());
    this.scene.add(this.hidden);
  }

  private async loadStars(): Promise<void> {
    this.el.status.textContent = 'Loading stars…';
    const hyg = await loadHygStars();
    this.hyg = hyg;
    this.hygPoints = createStarPoints(hyg, { pixelRatio: this.renderer.getPixelRatio() });
    (this.hygPoints.material as ShaderMaterial).uniforms.uFade.value = this.realFade;
    this.hygPoints.visible = this.realFade > 0.001;
    this.scene.add(this.hygPoints);
    this.hygCount = hyg.bpRpQ.length;
    this.el.status.textContent = '';
    this.updateStatus();
    const nameThem = (nameOf: (i: number) => string | undefined): void => {
      const cands: LabelCandidate[] = [];
      const { pos, flags, absMagQ } = hyg;
      for (let i = 0; i < absMagQ.length; i++) {
        if (!flags || !(flags[i] & HYG_FLAG_PROPER_NAME)) continue;
        const name = nameOf(i);
        if (!name) continue;
        cands.push({
          index: i,
          name,
          x: pos[i * 3],
          y: pos[i * 3 + 1],
          z: pos[i * 3 + 2],
          absMag: absMagFromQ(absMagQ[i]) ?? FALLBACK_ABS_MAG,
          always: i === 0, // the Sun: home is always labelled
        });
      }
      this.labels.setCandidates(cands);
    };
    nameThem((i) => PROPER_NAMES.get(i));
    // all names are a large table: fetch it after the stars are drawing
    this.namesPromise = patiently(loadHygNames);
    this.namesPromise
      .then((names) => {
        this.hygNames = names;
        nameThem((i) => names.get(i)?.name);
        this.onNamesLoaded?.();
      })
      .catch((err) => console.error('star names failed to load', err));
  }

  /** the names of all stars are here, minutes after the stars themselves on a slow connection */
  onNamesLoaded: (() => void) | null = null;

  /** Star names, once they have loaded. */
  async loadNames(): Promise<void> {
    await this.ready;
    await this.namesPromise;
  }

  /** systems.json, fetched once; also builds the exoplanet-host markers. */
  loadSystems(): Promise<SystemRecord[]> {
    this.systemsPromise ??= patiently(loadSystems).then((systems) => {
      this.systems = systems;
      const map = new Map<number, number>();
      systems.forEach((s, i) => {
        if (s.hyg !== null) map.set(s.hyg, i);
      });
      this.hygSystem = map;
      this.systemLayer = new SystemLayer(systems, this.renderer.getPixelRatio());
      this.scene.add(this.systemLayer.points);
      this.onSystemsLoaded?.();
      return systems;
    }).catch((err) => {
      this.systemsPromise = null; // whoever asks next starts again
      throw err;
    });
    return this.systemsPromise;
  }

  /** The other galaxies, fetched once. */
  loadGalaxies(): Promise<GalaxyLayer> {
    this.galaxiesPromise ??= patiently(loadGalaxies).then((all) => {
      const layer = new GalaxyLayer(all, this.renderer.getPixelRatio());
      layer.setDensity(this.quality.current.density);
      this.galaxies = layer;
      loadSheet().then(({ shapes, sheet }) => layer.setShapes(shapes, sheet)).catch((err) => console.error('galaxy pictures failed to load', err));
      this.scene.add(layer.group);
      // 6 MB, in a quiet moment, unless someone counts their data
      if (!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData) setTimeout(() => (this.cosmosEarly = true), 9000);
      // those with a name of their own, not only a number
      this.galaxyLabels.setCandidates(all.flatMap((g, index) => (/^(NGC|IC|PGC|UGC|ESO|HCG)/.test(g.name) ? [] : [{ index, name: g.name, x: g.pos[0], y: g.pos[1], z: g.pos[2], absMag: g.absMag, radius: g.radiusPc }])));
      return layer;
    }).catch((err) => {
      this.galaxiesPromise = null;
      throw err;
    });
    return this.galaxiesPromise;
  }

  /** The marker names the selected galaxy, so its label isn't needed. */
  nameGalaxy(selected: string): void {
    this.galaxyLabels.skip = this.galaxies?.all.findIndex((g) => g.id === selected) ?? -1;
  }

  /** Andromeda has a view from within of its own. */
  private enterAndromeda(at: Vector3): void {
    if (this.andromedaAsked || Math.hypot(at.x - MIDDLE[0], at.y - MIDDLE[1], at.z - MIDDLE[2]) > 2 * MARKED_PC) return;
    this.andromedaAsked = true;
    Andromeda.load(this.renderer.getPixelRatio()).then((a) => {
      a.setSize(this.width, this.height, this.renderer.getPixelRatio());
      a.setDensity(this.quality.current.density);
      a.stars.onChange = () => this.updateStatus();
      this.andromeda = a;
      this.scene.add(a.group);
      this.skySeen = '';
    }).catch((err) => {
      this.andromedaAsked = false;
      console.error('Andromeda failed to load', err);
    });
  }

  /** The other galaxies, and Andromeda from within when the camera is there. */
  private updateGalaxies(camera: PerspectiveCamera, rows: number, haze = 1): void {
    this.enterAndromeda(camera.position);
    this.andromeda?.update(camera, haze);
    if (!this.galaxies) return;
    this.galaxies.inside = this.andromeda?.share ?? 0;
    this.galaxies.deep = this.andromeda?.deep ?? 0;
    this.galaxies.update(camera, rows);
  }

  /** Look out for having left the Milky Way. */
  private leaveOrEnter(): void {
    const p = this.camera.position;
    const [x, y, z] = GALACTIC_CENTER_SCENE;
    const d = Math.hypot(p.x - x, p.y - y, p.z - z);
    const outside = d > OUTSIDE_PC;
    // the far galaxies are on their way long before you can see them
    if ((Math.hypot(p.x, p.y, p.z) > 1500 || this.cosmosEarly) && !this.cosmosAsked && this.galaxies) {
      this.cosmosAsked = true;
      loadCosmos().then((c) => {
        this.galaxies!.addCosmos(c);
        this.updateStatus();
      }).catch((err) => {
        this.cosmosAsked = false;
        console.error('far galaxies failed to load', err);
      });
    }
    if (d > 2.5e8 && this.onWedges && !this.abroad) {
      this.onWedges();
      this.onWedges = null;
    }
    const abroad = (this.andromeda?.share ?? 0) > 0.5;
    if (outside !== this.outside || abroad !== this.abroad) {
      this.outside = outside;
      this.abroad = abroad;
      this.updateStatus();
    }
    // between galaxies there is nothing for a long way
    const gap = this.galaxies && d > 30_000 ? Math.max(0, this.galaxies.nearestPc - this.galaxies.nearest.radiusPc) : 0;
    this.controls.minSpeed = 6 + 0.04 * gap;
    this.controls.cloud = outside ? null : (this.objects?.cloud ?? null);
  }

  private async prepareSearch(): Promise<void> {
    try {
      const parts = [this.loadGalaxies(), this.namesPromise!, this.loadSystems()].map((p) => p.then(() => true, (err) => {
        console.error('part of what can be searched failed to load', err);
        return false;
      }));
      // one that takes very long on a bad connection doesn't hold up the others: it is added when it comes
      const late = await Promise.race([Promise.all(parts).then(() => false), new Promise<boolean>((done) => setTimeout(done, 15_000, true))]);
      const build = async (): Promise<void> => {
        // let frames render before the one-off index build (~250 ms for ~230k names)
        await new Promise((r) => setTimeout(r, 50));
        this.searchIndex = buildIndex(searchEntries(this.hygNames ?? new Map<number, HygNameEntry>(), this.systems ?? [], this.galaxies?.all ?? []));
        this.onSearchReady?.();
      };
      await build();
      if (late && (await Promise.all(parts)).some(Boolean)) await build();
    } catch (err) {
      console.error('search index failed to build', err);
    }
  }

  /** Data the info panel reads. */
  get starContext(): StarContext {
    return { hyg: this.hyg, hygNames: this.hygNames, systems: this.systems, hygSystem: this.hygSystem, galaxies: this.galaxies?.all };
  }

  /** Loaded Gaia star with this source_id as a search result, or null. */
  async findGaia(id: bigint): Promise<Result | null> {
    const hit = await this.gaia.findById(id);
    const node = hit && this.gaia.getNode(hit.nodeId);
    if (!hit || !node) return null;
    const i = hit.index;
    const ref: StarRef = {
      kind: 'gaia',
      id: id.toString(),
      node: hit.nodeId,
      index: i,
      pos: [node.pos[i * 3], node.pos[i * 3 + 1], node.pos[i * 3 + 2]],
      absMagQ: node.absMagQ[i],
      bpRpQ: node.bpRpQ[i],
    };
    const label = starName(ref, this.starContext);
    return { label, ref, match: label };
  }

  galaxy(id: string): Galaxy | undefined {
    return this.galaxies?.all.find((g) => g.id === id);
  }

  /** Scene position of any star reference (NaN if its data is not loaded). */
  refPosition(ref: StarRef, out = new Vector3()): Vector3 {
    switch (ref.kind) {
      case 'hyg':
        return this.hyg && ref.index < this.hyg.absMagQ.length ? this.starPosition(ref.index, out) : out.set(NaN, NaN, NaN);
      case 'system': {
        const s = this.systems?.[ref.index];
        return s ? starAt(s.pos, s.v && Float32Array.from(s.v, storeSpeed), 0, out) : out.set(NaN, NaN, NaN);
      }
      case 'gaia':
        out.set(...ref.pos);
        if (ref.node !== undefined && ref.index !== undefined) {
          const vel = this.gaia.motionOf(ref.node);
          const k = ref.index * 3;
          out.x += driftOf(vel, k);
          out.y += driftOf(vel, k + 1);
          out.z += driftOf(vel, k + 2);
        }
        return out;
      case 'gen':
        return starAt(ref.star.pos, Float32Array.from(genVelocity(ref.star), storeSpeed), 0, out);
      case 'object': {
        const o = objectById(ref.id);
        return o ? out.set(...o.pos) : out.set(NaN, NaN, NaN);
      }
      case 'galaxy': {
        const g = this.galaxy(ref.id);
        return g ? out.set(...g.pos) : out.set(NaN, NaN, NaN);
      }
    }
  }

  private openings = 0;
  /** something to tell about a download that takes long; '' when it is over */
  onSlow: ((text: string) => void) | null = null;
  /** the star or object whose close-up was opened last */
  openRef: StarRef | null = null;

  /** Fade to the system view of `ref` (optionally straight into one of its planets by name). */
  async openSystem(ref: StarRef, opts: SystemOpts = {}): Promise<void> {
    const object = ref.kind === 'object' ? objectById(ref.id) : undefined;
    if (ref.kind === 'galaxy' || (object && !hasCloseUp(object))) return;
    // HYG stars learn their planets from systems.json
    const mine = ++this.openings;
    if (!object && !this.systems) {
      const wait = window.setTimeout(() => this.onSlow?.('Loading the planets. The connection is slow…'), 1500);
      try {
        await this.loadSystems();
        this.onSlow?.('');
      } catch (err) {
        console.error('systems.json failed to load', err);
        this.onSlow?.('Couldn’t load the planets. Check your connection and try again.');
        return;
      } finally {
        clearTimeout(wait);
      }
      if (mine !== this.openings) return; // something else was opened meanwhile
    }
    const local = this.localView();
    if (!local.isOpen) this.openRef = ref;
    if (object) return local.openObject(object);
    this.refPosition(ref, local.site);
    await local.open(refKey(ref), () => systemModelFor(ref, this.starContext), opts);
  }

  /** Build the system of the star that is being zoomed in on, so that it is there on arrival. */
  async prepareSystem(ref: StarRef): Promise<void> {
    if (ref.kind === 'object' || ref.kind === 'galaxy') return;
    try {
      await this.loadSystems();
    } catch {
      return;
    }
    await this.localView().prepare(refKey(ref), () => systemModelFor(ref, this.starContext));
  }

  /** Before you start: everything a first flight shows is made ready behind the loading screen. */
  async rehearse(tell: (share: number, what: string) => void, go: () => boolean): Promise<void> {
    tell(0, 'The stars');
    await this.ready;
    tell(0.06, 'The stars');
    await this.loadSystems();
    if (!go()) return;
    const ref: StarRef = { kind: 'hyg', index: 0 };
    const local = this.localView();
    this.refPosition(ref, local.site);
    this.resting = true;
    try {
      await local.rehearse(refKey(ref), () => systemModelFor(ref, this.starContext), (k, what) => tell(0.1 + 0.9 * k, what), go);
    } finally {
      this.resting = false;
    }
  }
  /** behind the loading screen the sky needs no more than a picture now and then */
  private resting = false;
  private rested = 0;

  /** Watch how a star will end. */
  async openDeath(ref: StarRef, star: DyingStar): Promise<void> {
    const local = this.localView();
    if (!local.isOpen) this.openRef = ref;
    this.refPosition(ref, local.site);
    await local.openDeath(star);
  }

  /** Play a show, with the sky as it is at `at` behind it. */
  async openShow(make: MakeShow, at: readonly [number, number, number]): Promise<void> {
    const local = this.localView();
    this.openRef = null;
    local.site.set(...at);
    await local.openShow(make);
  }

  /** The Earth with everything that circles it, or flies over it. */
  async satellites(open: () => Promise<void>, planes = false): Promise<void> {
    await (planes ? this.localView().showPlanes() : this.localView().showSatellites());
    await open();
  }

  /** an exploding star, seen from far away */
  readonly nova = new Nova();

  /** the close-up views have been made */
  onLocal: ((v: SystemView) => void) | null = null;
  private localView(): SystemView {
    if (this.local) return this.local;
    const v = (this.local = new SystemView({ renderer: this.renderer, canvas: this.el.canvas, galaxyControls: this.controls, drawGalaxy: this.drawGalaxy, share: () => this.worlds.current.growth, post: this.post, skyFrom: this.skyFrom, guide: (at) => (this.hyg && this.hygNames ? nightSky([at.x, at.y, at.z], this.hyg, this.hygNames) : null), loadSky: this.loadSky, skyReady: this.skyReady, paintSky: this.paintSky }));
    this.onLocal?.(v);
    return v;
  }

  private updateStatus(): void {
    this.onCounts?.({ hyg: this.hygCount, gaia: this.gaia.shownStarCount, generated: this.outside ? (this.abroad ? this.andromeda!.near : 0) : this.generated.shownStarCount, galaxies: this.outside ? ((this.abroad ? this.galaxies?.all.length : this.galaxies?.shownCount) ?? 0) : 0 });
  }

  /** Fade the real-star layers out in far views (6..20 kpc from the Sun); the "Sol" label stays. */
  private updateRealFade(at = this.camera.position): void {
    const d = at.length();
    const f = realStarFade(d);
    // the bright-star catalogue is packed tightly round the Sun: from outside it would be one glaring dot
    const t = Math.min(1, Math.max(0, (d - 600) / 2400));
    const near = f * f * (1 - 0.88 * t * t * (3 - 2 * t));
    if (f > 0.001) this.cutBright(at);
    if (f === this.realFade && near === this.hygFade) return;
    if (f !== this.realFade) this.gaia.setFade(f);
    this.realFade = f;
    this.hygFade = near;
    if (this.hygPoints) {
      (this.hygPoints.material as ShaderMaterial).uniforms.uFade.value = near;
      this.hygPoints.visible = f > 0.001;
    }
  }

  /** Of the bright-star catalogue, only the stars that look brightest from here are drawn. */
  private cutBright(at: Vector3): void {
    if (!this.hygPoints || !this.hyg) return;
    const now = performance.now();
    if (at.distanceTo(this.cutFrom) < Math.max(1, 0.06 * at.length()) || now - this.cutAt < 300) return;
    this.cutFrom.copy(at);
    this.cutAt = now;
    const g = this.hygPoints.geometry;
    this.hygMags ??= Float32Array.from(this.hyg.absMagQ, (q) => absMagFromQ(q) ?? FALLBACK_ABS_MAG);
    if (!g.index) g.setIndex(new BufferAttribute(new Uint32Array(this.hygMags.length), 1).setUsage(DynamicDrawUsage));
    const index = g.index!;
    const { n } = pickBrightest(this.hyg.pos, this.hygMags, [at.x, at.y, at.z], Math.round(this.quality.current.maxStars * BRIGHT_SHARE), index.array as Uint32Array);
    index.clearUpdateRanges();
    index.addUpdateRange(0, n);
    index.needsUpdate = true;
    g.setDrawRange(0, n);
    this.hygCount = n;
    this.updateStatus();
  }
  private hygMags: Float32Array | null = null;
  private readonly cutFrom = new Vector3(NaN, NaN, NaN);
  private cutAt = -Infinity;

  /** Scene position of HYG star `index` at the chosen time. */
  starPosition(index: number, out = new Vector3()): Vector3 {
    return starAt(this.hyg!.pos, this.hyg!.vel, index, out);
  }

  private motion: Promise<void> | null = null;
  /** outlines of a few constellations, while time is being moved */
  constellations: Constellations | null = null;

  /** Load how the stars move. */
  loadMotion(): Promise<void> {
    this.motion ??= (async () => {
      await this.loadNames();
      const vel = await loadHygMotion();
      this.hyg!.vel = vel;
      setMotion(this.hygPoints!.geometry, vel);
      this.constellations = new Constellations(this.hygNames!, this.hyg!);
      this.scene.add(this.constellations.group);
      await this.gaia.setMoving();
    })();
    this.motion.catch(() => (this.motion = null));
    return this.motion;
  }

  /** Move every star to where it is `y` years from now. The camera goes along with `stay` when it is close to that star. */
  setTime(y: number, stay: StarRef | null = null): void {
    const before = stay && this.refPosition(stay);
    setYears(y);
    if (this.systems) this.systemLayer?.moveTo(this.systems);
    this.labels.move((i, out) => this.starPosition(i, out));
    this.constellations?.moveStars();
    if (!stay || !before) return;
    const step = this.refPosition(stay).sub(before);
    if (this.camera.position.distanceTo(before) < 3 && Number.isFinite(step.x)) this.controls.shift(step);
  }

  private walking = false;
  private readonly ground = new AdaptiveQuality(starCeiling(), 'ground');
  private readonly worlds = new AdaptiveQuality(starCeiling(), 'worlds');
  private near = false;
  /** what is being kept fast right now */
  private get speed(): AdaptiveQuality {
    return this.walking ? this.ground : this.near ? this.worlds : this.quality;
  }

  private readonly frame = (): void => {
    const now = performance.now();
    const dt = (now - this.last) / 1000;
    this.systemLayer?.update(dt);
    this.last = now;
    if (this.resting && !this.local?.active) {
      if (now - this.rested > 700) {
        this.rested = now;
        this.paint(0);
      }
      return;
    }
    // the ground, planets and the stars are different work, so each finds its own limit
    const walking = this.local?.viewing === 'surface';
    const near = !!this.local?.active;
    if (walking !== this.walking || near !== this.near) {
      this.walking = walking;
      this.near = near;
      this.resize();
    }
    const clouds = !this.local?.active && this.objects?.keepUp(dt);
    if (!clouds && this.speed.tick(dt)) {
      this.gaia.maxStars = Math.round(this.quality.current.maxStars * (1 - BRIGHT_SHARE));
      this.cutFrom.setScalar(NaN);
      this.resize();
    }
    if (walking) this.local!.surface.growth = this.speed.current.growth;
    const { info } = this.renderer;
    info.autoReset = false;
    info.reset();
    const t = performance.now();
    this.paint(dt);
    this.work += (performance.now() - t - this.work) * 0.1;
    this.load = `${this.work.toFixed(0)} ms, ${(info.render.triangles / 1e6).toFixed(1)}M triangles, ${info.render.calls} draws`;
  };
  /** What a picture takes: time on the processor, and what the graphics card gets. Shown beside the frames per second. */
  load = '';
  private work = 0;

  /** how many of the built shaders are held on to */
  private held = 0;
  /** A shader that was built once stays. three throws it away with the last thing that is painted with it, and then the next city has to build it
   *  again in mid-flight: on Windows that stops everything, each time. */
  private holdShaders(): void {
    const all = this.renderer.info.programs as unknown as { usedTimes: number }[] | null;
    if (all) for (; this.held < all.length; this.held++) all[this.held].usedTimes++;
  }

  private paint(dt: number): void {
    this.holdShaders();
    if (this.local?.active) {
      this.local.frame(dt);
      return;
    }
    this.controls.update(dt);
    this.warp.update(this.camera, FOV / this.lens, this.controls.warp, dt);
    this.liftView(dt);
    this.nova.update(this.camera, dt);
    this.drawGalaxy();
    this.leaveOrEnter();
    // stars and nebulae have no names out here
    this.labels.off = this.outside;
    this.labels.update(this.camera, this.width, this.height);
    this.worldMarks.off = !this.outside || this.camera.position.distanceTo(this.middleOfAndromeda) > MARKED_PC;
    this.worldMarks.update(this.camera, this.width, this.height);
    this.hiddenMarks.update(this.camera, this.width, this.height);
    this.galaxyLabels.limit = this.outside ? 11 - 3.5 * (this.andromeda?.share ?? 0) : 7.5;
    this.galaxyLabels.update(this.camera, this.width, this.height);
    if (this.objects) this.objects.shown = this.labels.shownObjects;
    this.onFrame?.(this.camera, this.width, this.height);
  }

  private readonly middleOfAndromeda = new Vector3(...MIDDLE);
  private lift = 0;
  /** Up a little while a tour has its words below. */
  private liftView(dt: number): void {
    const goal = document.body.hasAttribute('data-tour') ? TOUR_LIFT : 0;
    if (!this.lift && !goal) return;
    this.lift += (goal - this.lift) * (1 - Math.exp(-dt * 3));
    if (!goal && this.lift < 0.001) {
      this.lift = 0;
      this.camera.clearViewOffset();
    } else this.camera.setViewOffset(this.width, this.height, 0, this.lift * this.height, this.width, this.height);
  }

  private lens = 1;
  /** Zoom for photos: 2 brings everything twice as near. */
  setLens(k: number): void {
    this.lens = k;
    this.local?.setLens(k);
  }

  /** No marks on stars and no world going on by itself, for photos. */
  get onGround(): boolean {
    return !!this.local?.active && this.local.viewing === 'surface';
  }

  /** How blurred things are in front of and behind the sharp part, 0..1. */
  setBlur(k: number): void {
    const before = this.post.lens;
    this.post.lens = k > 0 ? { blur: k, x: before?.x ?? 0.5, y: before?.y ?? 0.5, far: this.local?.surface.camera.far ?? 1, fine: false } : null;
  }

  /** The place on screen that is sharp, 0..1 from the lower left. */
  focusAt(x: number, y: number): void {
    if (this.post.lens) Object.assign(this.post.lens, { x, y });
  }

  setPhoto(on: boolean): void {
    this.photo = on;
    if (this.systemLayer) this.systemLayer.points.visible = !on;
    if (this.local) this.local.surface.still = on;
  }
  private photo = false;
  /** pixels per CSS pixel while a photo is taken */
  private shotRatio = 0;

  /** The part `crop` (CSS pixels) of what is on screen, as large as this machine can draw it (up to 4K). */
  async takePhoto(crop: { x: number; y: number; w: number; h: number }): Promise<HTMLCanvasElement> {
    const r = this.renderer;
    const most = Math.min(r.capabilities.maxTextureSize, 8192);
    this.shotRatio = Math.max(r.getPixelRatio(), Math.min(3840 / Math.max(crop.w, crop.h), most / Math.max(this.width, this.height)));
    const out = document.createElement('canvas');
    try {
      if (this.post.lens) this.post.lens.fine = true;
      this.resize();
      this.paint(0);
      const k = this.renderer.domElement.width / this.width;
      out.width = Math.round(crop.w * k);
      out.height = Math.round(crop.h * k);
      // straight away: what is drawn is gone after this task
      out.getContext('2d')!.drawImage(r.domElement, crop.x * k, crop.y * k, crop.w * k, crop.h * k, 0, 0, out.width, out.height);
    } finally {
      this.shotRatio = 0;
      if (this.post.lens) this.post.lens.fine = false;
      this.resize();
      this.paint(0);
    }
    return out;
  }

  /** The same part before the glow and the colour changes, 16 bits per colour. What is brighter than the screen's
   *  white stays: then all of it is darker, by `stops`. */
  async takeRaw(crop: { x: number; y: number; w: number; h: number }): Promise<{ rgb: Uint16Array; width: number; height: number; stops: number }> {
    let got: { data: Uint16Array; w: number; h: number } | null = null;
    // the first is the photo; after it the screen is drawn again
    this.post.onRaw = (data, w, h) => (got ??= { data, w, h });
    try {
      await this.takePhoto(crop);
    } finally {
      this.post.onRaw = null;
      this.post.dispose();
    }
    if (!got) throw new Error('no picture came');
    const { data, w, h } = got as { data: Uint16Array; w: number; h: number };
    const k = w / this.width;
    const [x0, y0, width, height] = [crop.x, crop.y, crop.w, crop.h].map((v) => Math.floor(v * k));
    // each of the 65,536 half floats, once
    const light = Float32Array.from({ length: 65536 }, (_, i) => {
      const v = DataUtils.fromHalfFloat(i);
      return v > 0 && v < 64 ? toLight(v) : v >= 64 ? toLight(64) : 0;
    });
    let most = 1;
    const row = (y: number): number => (h - 1 - y0 - y) * w;
    for (let y = 0; y < height; y++)
      for (let i = (row(y) + x0) * 4, end = i + width * 4; i < end; i += 4) most = Math.max(most, light[data[i]], light[data[i + 1]], light[data[i + 2]]);
    const stops = Math.min(5, Math.ceil(Math.log2(most) - 1e-6));
    const table = Uint16Array.from(light, (v) => Math.min(65535, Math.round(fromLight(v / 2 ** stops) * 65535)));
    const rgb = new Uint16Array(width * height * 3);
    for (let y = 0, o = 0; y < height; y++)
      for (let i = (row(y) + x0) * 4, end = i + width * 4; i < end; i += 4) {
        rgb[o++] = table[data[i]];
        rgb[o++] = table[data[i + 1]];
        rgb[o++] = table[data[i + 2]];
      }
    return { rgb, width, height, stops };
  }

  private readonly drawGalaxy = (): void => {
    this.updateRealFade();
    this.gaia.update(this.camera, this.height);
    this.generated.group.visible = !this.outside;
    if (!this.outside) this.generated.update(this.camera);
    this.updateGalaxies(this.camera, this.height);
    this.glow?.update(this.camera);
    this.field?.update(this.camera, this.realFade);
    if (this.objects) this.objects.group.visible = !this.outside;
    if (!this.outside) this.objects?.update(this.camera, this.height);
    this.constellations?.update(this.camera.position);
    this.post.view('galaxy', () => {
      this.glow?.render(this.renderer, this.camera);
      this.andromeda?.render(this.renderer);
      this.objects?.render(this.renderer, this.camera);
      this.renderer.render(this.scene, this.camera);
      const c = this.controls;
      this.post.motion = { camera: this.camera, turn: 0.45, rush: Math.min(1, 0.6 * c.drive + c.warp), keep: 0.25 };
    });
  };

  /** Ask for the stars around a place, ahead of skyFrom(). */
  private readonly loadSky = (at: Vector3): void => {
    this.skyCamera.position.copy(at);
    this.skyCamera.updateMatrixWorld();
    this.gaia.update(this.skyCamera, 1024);
  };

  /** The stars from inside a system, as points of light on what is being drawn. They only move when the view turns, so
   *  until then the picture of last time is used again. */
  private readonly paintSky = (camera: PerspectiveCamera, at: Vector3, off: Vector3, haze: number, gain = 1, flying = false): void => {
    const turning = !this.skyTurned.equals(camera.quaternion);
    this.skyTurned.copy(camera.quaternion);
    if (flying || (turning && !this.shotRatio && off.lengthSq() === 0 && this.skyKnown(at))) {
      // the view turns all the time: one picture of the whole sky serves for all of it
      const cube = this.skyFrom(at);
      this.keepSky();
      if (this.skyTodo.length) this.skyFace(this.skyTarget!, this.skyTodo.shift()!);
      (this.skyPicture ??= new SkyPicture()).round(this.renderer, cube, camera, gain);
      return;
    }
    const eye = this.eye;
    eye.position.copy(at).add(off);
    eye.quaternion.copy(camera.quaternion);
    Object.assign(eye, { fov: camera.fov, aspect: camera.aspect, zoom: camera.zoom, view: camera.view && { ...camera.view } });
    eye.updateProjectionMatrix();
    eye.updateMatrixWorld();
    this.updateRealFade(eye.position);
    this.gaia.update(eye, this.height);
    this.generated.update(eye);
    const r = this.renderer;
    const { x: w, y: h } = r.getDrawingBufferSize(this.sizeNow);
    const view = [...eye.position.toArray(), ...eye.quaternion.toArray(), ...eye.projectionMatrix.elements, haze].map((v) => v.toPrecision(6)).join() + [w, h, this.gaia.shownStarCount, this.generated.shownStarCount, this.andromeda?.stars.shownStarCount ?? 0, this.andromeda?.stars.pendingSectorCount ?? 0, this.gaia.group.children.length].join();
    const pic = (this.skyPicture ??= new SkyPicture());
    if (view !== this.skySeen || pic.width !== w || pic.height !== h) {
      this.skySeen = view;
      const shown = [this.systemLayer?.points, this.warp.lines, this.nova.mesh, this.constellations?.group, this.craftPaths].filter((o) => o?.visible);
      for (const o of shown) o!.visible = false;
      const outer = r.getRenderTarget();
      HIDE.value = 0.05;
      try {
        this.updateGalaxies(eye, this.height, haze);
        this.glow?.update(eye, haze);
        this.field?.update(eye, this.realFade);
        this.objects?.update(eye, this.height, true);
        this.glow?.render(r, eye);
        this.andromeda?.render(r);
        r.setRenderTarget(pic.sized(w, h));
        r.clear();
        r.render(this.scene, eye);
      } finally {
        HIDE.value = 0;
        r.setRenderTarget(outer);
        for (const o of shown) o!.visible = true;
      }
    }
    pic.draw(r, gain);
  };
  private readonly eye = new PerspectiveCamera(FOV, 1, 1e-7, FAR);
  private readonly sizeNow = new Vector2();
  private skyPicture: SkyPicture | null = null;
  private skySeen = '';
  /** the ways of the far spacecraft, drawn by the marks */
  craftPaths: Object3D | null = null;

  /** A picture of the whole sky as seen from a place in the galaxy. Made once for each place: it takes as long as six pictures of the galaxy. */
  private readonly skyFrom = (at: Vector3): CubeTexture => {
    const [t, todo] = this.skyPlan(at);
    for (const i of todo.splice(0)) this.skyFace(t, i);
    return t.texture;
  };
  /** The same, one side in each picture, so that nothing stops. */
  private readonly skyReady = async (at: Vector3): Promise<void> => {
    const [t, todo] = this.skyPlan(at);
    while (todo.length && t === this.skyTarget) {
      this.skyFace(t, todo.shift()!);
      await breath();
    }
  };
  private readonly skyTurned = new Quaternion();
  private skyKnown(at: Vector3): boolean {
    return !!this.skyTarget && !this.skyTodo.length && this.skyOf === placeOf(at);
  }
  private skyOf = '';
  private readonly skyAt = new Vector3();
  /** stars that were on it */
  private skyStars = 0;
  /** sides that are still to be drawn */
  private skyTodo: number[] = [];
  private skyPlan(at: Vector3): [WebGLCubeRenderTarget, number[]] {
    // as fine as the screen shows it, or the stars turn into soft blobs
    const dots = this.renderer.getDrawingBufferSize(this.sizeNow);
    const most = Math.max(dots.x, dots.y);
    const fine = this.shotRatio && this.skyTarget ? this.skyTarget.width : most > 1900 ? 2048 : most > 1100 ? 1536 : 1024;
    const of = placeOf(at);
    // a coarser one than could be is no reason to draw it again
    if (!this.skyTarget || this.skyOf !== of || this.skyTarget.width < fine * 0.7) {
      const old = this.skyTarget;
      if (old?.width !== fine) {
        this.skyTarget = new WebGLCubeRenderTarget(fine);
        old?.dispose();
      }
      this.skyOf = of;
      this.skyAt.copy(at);
      this.skyTodo = [0, 1, 2, 3, 4, 5];
      this.skyStars = -1;
    }
    return [this.skyTarget!, this.skyTodo];
  }
  /** More stars have come since the sky was drawn: side by side it is brought up to date. */
  private keepSky(): void {
    if (!this.skyTarget || this.skyTodo.length || this.skyStars < 0) return;
    if (this.gaia.shownStarCount > this.skyStars * 1.02 + 200) this.skyTodo = [0, 1, 2, 3, 4, 5];
  }
  private readonly faces = new CubeCamera(1e-7, FAR, new WebGLCubeRenderTarget(1));
  private skyFace(target: WebGLCubeRenderTarget, i: number): void {
    const { faces } = this;
    const r = this.renderer;
    if (faces.coordinateSystem !== r.coordinateSystem) {
      faces.coordinateSystem = r.coordinateSystem;
      faces.updateCoordinateSystem();
      faces.updateMatrixWorld(true);
    }
    const size = target.width;
    const cam = this.skyCamera;
    const at = this.skyAt;
    this.updateRealFade(at);
    const hide = [this.systemLayer?.points, this.craftPaths, this.warp.lines, this.nova.mesh].filter((o) => o?.visible);
    for (const o of hide) o!.visible = false;
    this.constellations?.update(null);
    // the glow is drawn at the size of a face, or its points would come out too big and too bright
    this.glow?.setSize(size, size, 1);
    this.andromeda?.setSize(size, size, 1);
    // a star is to cover as much of the sky here as it does in a picture the size of the screen
    const tall = Math.tan((FOV * (this.width < this.height ? 1.25 : 1) * Math.PI) / 360);
    const grain = Math.max(0.9, Math.min(r.getPixelRatio(), (size * tall) / this.height));
    const points = (pr: number): void => {
      for (const o of [this.gaia, this.generated, this.field, this.objects, this.galaxies]) o?.setPixelRatio(pr);
      for (const o of [this.hygPoints, this.hidden]) if (o) (o.material as ShaderMaterial).uniforms.uPixelRatio.value = pr;
    };
    points(grain);
    const outer = r.getRenderTarget();
    try {
      const f = faces.children[i] as PerspectiveCamera;
      cam.position.copy(at);
      cam.quaternion.copy(f.getWorldQuaternion(new Quaternion()));
      cam.projectionMatrix.copy(f.projectionMatrix);
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
      cam.updateMatrixWorld();
      if (i === 0 || this.skyStars < 0) {
        this.generated.update(cam);
        this.gaia.update(cam, size);
        this.skyStars = this.gaia.shownStarCount;
      }
      this.field?.update(cam, this.realFade);
      this.objects?.update(cam, size, true);
      this.updateGalaxies(cam, size);
      this.glow?.update(cam);
      this.glow?.render(r, cam);
      this.andromeda?.render(r);
      r.setRenderTarget(target, i);
      r.clear();
      r.render(this.scene, cam);
    } finally {
      r.setRenderTarget(outer);
      points(r.getPixelRatio());
      this.glow?.setSize(this.width, this.height, r.getPixelRatio());
      this.andromeda?.setSize(this.width, this.height, r.getPixelRatio());
      for (const o of hide) o!.visible = true;
    }
  }
  private skyTarget: WebGLCubeRenderTarget | null = null;
  private readonly skyCamera = new PerspectiveCamera(90, 1, 1e-7, FAR);

  private readonly resize = (): void => {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    const pr = this.shotRatio || pixelRatio(this.speed.current, this.width, this.height, window.devicePixelRatio);
    this.post.level = this.shotRatio ? 2 : this.speed.current.finish;
    GRAIN.value = this.shotRatio ? 6 : this.speed.current.grain;
    if (!this.post.level) this.post.dispose();
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.gaia.setPixelRatio(pr);
    this.generated.setPixelRatio(pr);
    this.field?.setPixelRatio(pr);
    this.objects?.setPixelRatio(pr);
    this.galaxies?.setPixelRatio(pr);
    this.galaxies?.setDensity(this.shotRatio ? 1 : this.quality.current.density);
    this.systemLayer?.setPixelRatio(pr);
    this.field?.setDensity(this.shotRatio ? 1 : this.quality.current.density);
    this.glow?.setSize(this.width, this.height, pr);
    this.andromeda?.setSize(this.width, this.height, pr);
    this.andromeda?.setDensity(this.shotRatio ? 1 : this.quality.current.density);
    for (const o of [this.hygPoints, this.hidden]) if (o) (o.material as ShaderMaterial).uniforms.uPixelRatio.value = pr;
  };
}
