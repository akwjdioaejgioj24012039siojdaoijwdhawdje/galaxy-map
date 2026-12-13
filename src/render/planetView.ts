import { Color, Scene, type PerspectiveCamera, type Vector3, type WebGLRenderer, type Group } from 'three';
import { PLANET_CLASS_LABELS, solarTypeLabel } from '../core/planetClass';
import { UNKNOWN, type InfoRow } from '../ui/infoPanel';
import { createLocalSky, StarGlow, teffColor } from './localSky';
import { PlanetObject } from './planetMaterial';
import type { SysPlanet, SystemModel } from './systemView';

export const GENERATED_NOTE = 'Surface is generated from the data above; no real image of this planet exists';
export const SOLAR_NOTE = 'Real planet; look is a generated approximation';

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
export function describePlanet(p: SysPlanet, model: Pick<SystemModel, 'title' | 'generated' | 'solar'>): PlanetInfo {
  const rows: InfoRow[] = [];
  const row = (field: string, label: string, v: number | null, text: (v: number) => string): void => {
    const gen = model.generated || p.est.includes(field);
    const suffix = model.generated ? ' (generated)' : p.est.includes(field) ? ' est.' : '';
    rows.push({ label: label + suffix, value: known(v) ? text(v) : UNKNOWN, gen });
  };
  const solarType = model.solar ? solarTypeLabel(p.name) : null;
  if (solarType) {
    rows.push({ label: 'Type', value: solarType, gen: false });
    rows.push({ label: 'Look (generated)', value: PLANET_CLASS_LABELS[p.cls], gen: true });
  } else {
    rows.push({ label: model.generated ? 'Type (generated)' : 'Type est.', value: PLANET_CLASS_LABELS[p.cls], gen: true });
  }
  row('radiusE', 'Radius', p.radiusE, (v) => `${sig(v)} R⊕${v >= 4 ? ` (${sig(v / 11.209)} R♃)` : ''}`);
  row('massE', 'Mass', p.massE, (v) => `${sig(v)} M⊕${v >= 30 ? ` (${sig(v / 317.83)} M♃)` : ''}`);
  row('aAU', 'Semi-major axis', p.aAU, (v) => `${sig(v)} AU`);
  row('periodD', 'Orbital period', p.periodD, (v) => (v > 730 ? `${sig(v / 365.25)} years` : `${sig(v)} days`));
  row('ecc', 'Eccentricity', p.ecc, (v) => sig(v));
  row('teqK', 'Equilibrium temp.', p.teqK, (v) => `${Math.round(v)} K (${Math.round(v - 273.15)} °C)`);
  if (!model.generated && (p.method || p.year)) {
    rows.push({ label: 'Discovered', value: [p.method, p.year].filter((x) => x !== null && x !== '').join(' · '), gen: false });
  }
  return {
    title: p.name,
    source: `${model.solar ? 'Solar System planet' : model.generated ? 'Generated planet' : 'Real planet'} · ${model.title}`,
    generated: model.generated,
    rows,
    note: model.solar ? SOLAR_NOTE : GENERATED_NOTE,
  };
}

const STAR_DIST = 600;
const AU_PER_RSUN = 0.00465047;

/** Close orbit around one planet: 128-segment sphere with the generated surface, its star in the sky. */
export class PlanetView {
  /** camera distance on arrival (planet radius 1) */
  viewDistance = 3.2;
  /** closest the camera may come */
  minDistance = 1.15;
  private readonly scene = new Scene();
  private readonly sky: Group;
  private planet: PlanetObject | null = null;
  private star: StarGlow | null = null;
  private readonly panel: HTMLElement;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly camera: PerspectiveCamera,
    private readonly handlers: { onBack(): void },
  ) {
    this.sky = createLocalSky(1500, renderer.getPixelRatio());
    this.scene.add(this.sky);
    this.panel = document.createElement('aside');
    this.panel.className = 'hud planet-panel';
    this.panel.hidden = true;
    document.body.append(this.panel);
  }

  open(model: SystemModel, p: SysPlanet, toStar: Vector3, light: Color): void {
    this.close();
    const planet = new PlanetObject(p.cls, p.seed, { solarName: model.solar ? p.name : undefined, segments: 128, detail: 1 });
    planet.setLight(toStar, light);
    this.planet = planet;
    this.scene.add(planet.group);
    this.viewDistance = planet.look.rings ? 5.4 : 3.2;
    // the star at its (clamped) apparent size as seen from this planet
    const rStarAU = (model.star.radiusSun ?? 1) * AU_PER_RSUN;
    const ang = rStarAU / Math.max(p.drawA, 1e-4);
    const core = Math.min(140, Math.max(2.5, STAR_DIST * ang));
    this.star = new StarGlow(teffColor(model.star.teff), core, core * 5 + 30);
    this.star.group.position.copy(toStar).normalize().multiplyScalar(STAR_DIST);
    this.scene.add(this.star.group);
    this.renderPanel(describePlanet(p, model));
  }

  close(): void {
    if (this.planet) {
      this.scene.remove(this.planet.group);
      this.planet.dispose();
      this.planet = null;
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
    this.planet?.update(dt, time, 0.035);
    this.star?.update(time);
    this.renderer.render(this.scene, this.camera);
  }

  private renderPanel(info: PlanetInfo): void {
    const h = (tag: string, cls = '', text = ''): HTMLElement => {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text) e.textContent = text;
      return e;
    };
    const back = h('button', 'back', '← Back to system');
    back.addEventListener('click', () => this.handlers.onBack());
    const dl = h('dl');
    for (const r of info.rows) dl.append(h('dt', r.gen ? 'gen' : '', r.label), h('dd', r.gen ? 'gen' : '', r.value));
    this.panel.replaceChildren(
      back,
      h('h2', '', info.title),
      h('div', info.generated ? 'source gen' : 'source', info.source),
      dl,
      h('p', 'note gen', info.note),
      h('div', 'hint', 'Drag to orbit · scroll to zoom · Esc to go back'),
    );
    this.panel.hidden = false;
  }
}
