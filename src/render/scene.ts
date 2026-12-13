import { PerspectiveCamera, Scene, Vector3, WebGLRenderer, type Points, type ShaderMaterial } from 'three';
import { Controls } from './controls';
import { createStarPoints, FALLBACK_ABS_MAG } from './starMaterial';
import { LabelLayer, type LabelCandidate } from './labels';
import { HYG_FLAG_PROPER_NAME, loadHygNames, loadHygStars } from '../data/hyg';
import { OctreeLayer } from './octreeLayer';
import { absMagFromQ, type DecodedStars } from '../data/decode';
import { GalaxyGlow } from './galaxyGlow';
import { SectorLayer } from './sectorLayer';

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
  private hygStatus = '';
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
    loadHygNames()
      .then((names) => {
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
    this.glow?.setSize(this.width, this.height, pr);
    if (this.hygPoints) (this.hygPoints.material as ShaderMaterial).uniforms.uPixelRatio.value = pr;
  };
}
