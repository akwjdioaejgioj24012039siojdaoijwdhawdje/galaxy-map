import { PerspectiveCamera, Scene, Vector3, WebGLRenderer, type Points, type ShaderMaterial } from 'three';
import { Controls } from './controls';
import { createStarPoints, FALLBACK_ABS_MAG } from './starMaterial';
import { LabelLayer, type LabelCandidate } from './labels';
import { HYG_FLAG_PROPER_NAME, loadHygNames, loadHygStars, type HygNameEntry } from '../data/hyg';
import { loadSystems, type SystemRecord } from '../data/systems';
import { SystemLayer } from './systemLayer';
import { buildIndex, searchEntries, type Result, type SearchIndex, type StarRef } from '../ui/search';
import { starName, type StarContext } from '../ui/infoPanel';
import { OctreeLayer } from './octreeLayer';
import { absMagFromQ, type DecodedStars } from '../data/decode';
import { GalaxyGlow } from './galaxyGlow';
import { SectorLayer } from './sectorLayer';
import { SystemView, systemModelFor } from './systemView';

export interface AppElements {
  canvas: HTMLCanvasElement;
  labels: HTMLElement;
  status: HTMLElement;
}

/** Owns renderer, scene, camera, controls and the real-star layer. */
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
  /** System / planet view (created on first use); while it is active the galaxy is not drawn. */
  local: SystemView | null = null;
  private hygStatus = '';
  private systemsPromise: Promise<SystemRecord[]> | null = null;
  private namesPromise: Promise<Map<number, HygNameEntry>> | null = null;
  /** Resolves once the HYG stars are on screen. */
  readonly ready: Promise<void>;

  private last = performance.now();
  private width = 1;
  private height = 1;

  constructor(private readonly el: AppElements) {
    this.renderer = new WebGLRenderer({ canvas: el.canvas, antialias: false, logarithmicDepthBuffer: true });
    this.renderer.setClearColor(0x000000, 1);
    // near/far span 0.0001 pc .. 200 kpc comfortably; log depth keeps precision across the range
    this.camera = new PerspectiveCamera(60, 1, 1e-7, 1e7);
    this.controls = new Controls(this.camera, el.canvas);
    this.labels = new LabelLayer(el.labels);
    window.addEventListener('resize', this.resize);
    this.resize();
    this.renderer.setAnimationLoop(this.frame);
    this.scene.add(this.gaia.group);
    this.gaia.onChange = () => this.updateStatus();
    this.ready = this.loadStars();
    // after the first stars are drawing: planet systems, then the search index
    this.ready.then(() => this.prepareSearch()).catch(() => {});
    this.gaia.init().catch((err) => console.error('octree manifest failed to load', err));
    this.scene.add(this.generated.group);
    this.generated.onChange = () => this.updateStatus();
    this.glow = new GalaxyGlow();
    this.glow.setSize(this.width, this.height, this.renderer.getPixelRatio());
    this.scene.add(this.glow.group);
  }

  private async loadStars(): Promise<void> {
    this.el.status.textContent = 'Loading stars…';
    let hyg: DecodedStars;
    try {
      hyg = await loadHygStars();
      this.hyg = hyg;
      this.hygPoints = createStarPoints(hyg, { pixelRatio: this.renderer.getPixelRatio() });
      this.scene.add(this.hygPoints);
      this.hygStatus = `${hyg.bpRpQ.length.toLocaleString('en-US')} real stars (HYG)`;
      this.updateStatus();
    } catch (err) {
      this.el.status.textContent = 'Could not load star data.';
      throw err;
    }
    // names are large: fetch after the stars are drawing
    this.namesPromise = loadHygNames();
    this.namesPromise
      .then((names) => {
        this.hygNames = names;
        const cands: LabelCandidate[] = [];
        const { pos, flags, absMagQ } = hyg;
        for (let i = 0; i < absMagQ.length; i++) {
          if (!flags || !(flags[i] & HYG_FLAG_PROPER_NAME)) continue;
          const n = names.get(i);
          if (!n) continue;
          cands.push({
            index: i,
            name: n.name,
            x: pos[i * 3],
            y: pos[i * 3 + 1],
            z: pos[i * 3 + 2],
            absMag: absMagFromQ(absMagQ[i]) ?? FALLBACK_ABS_MAG,
            always: i === 0, // the Sun: home is always labelled
          });
        }
        this.labels.setCandidates(cands);
      })
      .catch((err) => console.error('star names failed to load', err));
  }

  /** systems.json, fetched once; also builds the exoplanet-host markers. */
  loadSystems(): Promise<SystemRecord[]> {
    this.systemsPromise ??= loadSystems().then((systems) => {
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
    });
    return this.systemsPromise;
  }

  private async prepareSearch(): Promise<void> {
    try {
      const [names, systems] = await Promise.all([
        // without the names file the index still covers the exoplanet systems
        this.namesPromise!.catch(() => new Map<number, HygNameEntry>()),
        this.loadSystems().catch((err) => {
          console.error('systems.json failed to load', err);
          return [] as SystemRecord[];
        }),
      ]);
      // let frames render before the one-off index build (~250 ms for ~230k names)
      await new Promise((r) => setTimeout(r, 50));
      this.searchIndex = buildIndex(searchEntries(names, systems));
      this.onSearchReady?.();
    } catch (err) {
      console.error('search index failed to build', err);
    }
  }

  /** Data the info panel reads. */
  get starContext(): StarContext {
    return { hyg: this.hyg, hygNames: this.hygNames, systems: this.systems, hygSystem: this.hygSystem };
  }

  /** Loaded Gaia star with this source_id as a search result, or null. */
  findGaia(id: bigint): Result | null {
    const hit = this.gaia.findById(id);
    if (!hit) return null;
    const node = this.gaia.getNode(hit.nodeId)!;
    const i = hit.index;
    const ref: StarRef = {
      kind: 'gaia',
      id: id.toString(),
      pos: [node.pos[i * 3], node.pos[i * 3 + 1], node.pos[i * 3 + 2]],
      absMagQ: node.absMagQ[i],
      bpRpQ: node.bpRpQ[i],
    };
    const label = starName(ref, this.starContext);
    return { label, ref, match: label };
  }

  /** Scene position of any star reference (NaN if its data is not loaded). */
  refPosition(ref: StarRef, out = new Vector3()): Vector3 {
    switch (ref.kind) {
      case 'hyg':
        return this.hyg && ref.index < this.hyg.absMagQ.length ? this.starPosition(ref.index, out) : out.set(NaN, NaN, NaN);
      case 'system': {
        const s = this.systems?.[ref.index];
        return s ? out.set(...s.pos) : out.set(NaN, NaN, NaN);
      }
      case 'gaia':
        return out.set(...ref.pos);
      case 'gen':
        return out.set(...ref.star.pos);
    }
  }

  /** Fade to the system view of `ref` (optionally straight into one of its planets by name). */
  async openSystem(ref: StarRef, opts: { planet?: string } = {}): Promise<void> {
    // HYG stars learn their planets from systems.json
    await this.loadSystems().catch((err) => console.error('systems.json failed to load', err));
    this.local ??= new SystemView({ renderer: this.renderer, canvas: this.el.canvas, galaxyControls: this.controls });
    await this.local.open(systemModelFor(ref, this.starContext), opts);
  }

  private updateStatus(): void {
    if (!this.hygStatus) return;
    const g = this.gaia.loadedStarCount;
    const real = g > 0 ? `${this.hygStatus} · ${g.toLocaleString('en-US')} Gaia stars loaded` : this.hygStatus;
    const n = this.generated.shownStarCount;
    if (n === 0) {
      this.el.status.textContent = real;
      return;
    }
    const gen = document.createElement('span');
    gen.className = 'gen';
    gen.textContent = `${n.toLocaleString('en-US')} generated stars shown`;
    this.el.status.replaceChildren(`${real} · `, gen);
  }

  /** Scene position of HYG star `index`. */
  starPosition(index: number, out = new Vector3()): Vector3 {
    const p = this.hyg!.pos;
    return out.set(p[index * 3], p[index * 3 + 1], p[index * 3 + 2]);
  }

  private readonly frame = (): void => {
    const now = performance.now();
    const dt = (now - this.last) / 1000;
    this.last = now;
    if (this.local?.active) {
      this.local.frame(dt);
      return;
    }
    this.controls.update(dt);
    this.gaia.update(this.camera, this.height);
    this.generated.update(this.camera);
    this.glow?.update(this.camera, this.height);
    this.glow?.render(this.renderer, this.camera);
    this.renderer.render(this.scene, this.camera);
    this.labels.update(this.camera, this.width, this.height);
  };

  private readonly resize = (): void => {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    const pr = Math.min(window.devicePixelRatio, 2);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.gaia.setPixelRatio(pr);
    this.generated.setPixelRatio(pr);
    this.systemLayer?.setPixelRatio(pr);
    this.glow?.setSize(this.width, this.height, pr);
    if (this.hygPoints) (this.hygPoints.material as ShaderMaterial).uniforms.uPixelRatio.value = pr;
  };
}
