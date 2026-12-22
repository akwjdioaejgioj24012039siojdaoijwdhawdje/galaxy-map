import { Color, Scene, type PerspectiveCamera, Vector3, type WebGLRenderer, type Group } from 'three';
import { PLANET_CLASS_LABELS, planetSeed, solarTypeLabel } from '../core/planetClass';
import { UNKNOWN, type InfoRow } from '../ui/infoPanel';
import { el, factNodes } from '../ui/plain';
import type { Moon } from '../data/moons';
import { createLocalSky, StarGlow, teffColor } from './localSky';
import { PlanetObject } from './planetMaterial';
import type { SysPlanet, SystemModel } from './systemView';

export const GENERATED_NOTE = 'Surface is generated from the data above; no real image of this planet exists';
export const SOLAR_NOTE = 'Real planet; look is a generated approximation';
export const MAP_NOTE = 'Real surface map by Solar System Scope, based on NASA imagery';
export const PLUTO_NOTE =
  'Real surface map by the US Geological Survey, from New Horizons images. They are black and white here, with colour added, and the unseen far south is filled in.';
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
    note: mapped ? `Real surface map by ${credit}.${m.note ? ` ${m.note}` : ''}` : SOLAR_NOTE,
  };
}

const EARTH_KM = 6371;
/** Distance at which a moon's planet is drawn behind it, at its true apparent size. */
const PARENT_DIST = 300;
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
  private parent: PlanetObject | null = null;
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

  /** `viewDir`: where the camera will look, so that a moon's planet can hang in view behind it. */
  open(model: SystemModel, p: SysPlanet, toStar: Vector3, light: Color, viewDir: Vector3, moon?: Moon): void {
    this.close();
    const planet = moon
      ? new PlanetObject('unknown-rocky', planetSeed(moon.name), { solarName: moon.name, segments: 128, detail: 1 })
      : new PlanetObject(p.cls, p.seed, { solarName: model.solar ? p.name : undefined, segments: 128, detail: 1 });
    if (moon) {
      if (moon.shape) planet.body.scale.set(...moon.shape);
      const parent = new PlanetObject(p.cls, p.seed, { solarName: p.name, segments: 96, detail: 1 });
      parent.group.scale.setScalar((PARENT_DIST * (p.radiusE ?? 1) * EARTH_KM) / moon.orbitKm);
      parent.group.position.copy(viewDir).applyAxisAngle(new Vector3(0, 1, 0), 0.3).add(new Vector3(0, 0.22, 0)).normalize().multiplyScalar(PARENT_DIST);
      parent.setLight(toStar, light);
      this.parent = parent;
      this.scene.add(parent.group);
    }
    planet.setLight(toStar, light);
    if (planet.mapped) planet.showMapCentre(viewDir);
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
    this.renderPanel(moon ? describeMoon(moon, planet.mapped) : describePlanet(p, model, planet.mapped));
  }

  close(): void {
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
    this.parent?.update(dt, time, 0.01);
    this.star?.update(time);
    this.renderer.render(this.scene, this.camera);
  }

  private renderPanel(info: PlanetInfo): void {
    const back = el('button', 'back phone-only', 'Back to system');
    back.addEventListener('click', () => this.handlers.onBack());
    this.panel.replaceChildren(
      back,
      el('h2', '', info.title),
      el('p', 'lead', info.source),
      ...factNodes(info.rows),
      el('p', 'note', `${info.note}.`.replace('..', '.')),
    );
    this.panel.scrollTop = 0;
    this.panel.hidden = false;
  }
}
