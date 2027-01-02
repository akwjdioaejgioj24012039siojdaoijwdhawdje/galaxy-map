import { Vector2, Vector3, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';
import { airborne, findFlights, flightName, flightWay, heightAt, SIZE_NAMES, speedAt, type Flights } from '../data/planes';
import { el, factNodes } from '../ui/plain';
import { markAt, type EarthClock } from './earthClock';
import { siteAt } from './landingSites';
import { PlaneLayer } from './planeLayer';
import type { PlanetObject } from './planetMaterial';

export const lasting = (minutes: number): string => {
  const m = Math.max(1, Math.round(minutes));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};

/** Planes over the whole Earth: the marks, the search and the panel. */
export class EarthPlanes {
  readonly layer: PlaneLayer;
  private readonly tag = el('div', 'sys-label selected');
  private readonly ring = el('div', 'sys-hover-ring selected');
  private readonly tip = el('div', 'sys-label hover');
  private readonly ends = [el('div', 'sys-label small'), el('div', 'sys-label small')];
  private readonly lead = el('p', 'lead');
  private readonly chosen = el('div', 'orbit-chosen');
  private hovered = -1;
  private shownFor = -2;
  private facts = 0;
  private readonly v = new Vector3();
  private readonly size = new Vector2();

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly camera: PerspectiveCamera,
    private readonly scene: Scene,
    private readonly earth: PlanetObject,
    private readonly toStar: Vector3,
    private readonly clock: EarthClock,
    labels: HTMLElement,
    data: Flights,
    private readonly handlers: { onHide(): void; onFace(dir: Vector3): void; onBeside(flight: number, ms: number): void },
  ) {
    this.layer = new PlaneLayer(data, renderer.getPixelRatio());
    scene.add(this.layer.group);
    for (const e of [this.ring, this.tag, this.tip, ...this.ends]) e.hidden = true;
    labels.append(this.ring, ...this.ends, this.tag, this.tip);
    clock.setSpeed(44);
    this.follow();
  }

  private follow(): void {
    const { group } = this.layer;
    this.earth.body.updateWorldMatrix(true, false);
    this.earth.body.matrixWorld.decompose(group.position, group.quaternion, group.scale);
    group.updateMatrixWorld();
    this.layer.update(this.clock.ms, this.clock.speed, this.toStar, this.renderer.getSize(this.size));
  }

  frame(dt: number): void {
    this.follow();
    const { layer } = this;
    const { data, selected } = layer;
    const size = this.renderer.getSize(this.size);
    const on = (v: Vector3 | null): Vector3 | null => v && v.applyMatrix4(layer.group.matrixWorld);
    markAt(selected < 0 ? null : on(layer.at(selected, this.v)), this.camera, size, selected < 0 ? '' : flightName(data, selected), this.tag, this.ring);
    const h = this.hovered === selected ? -1 : this.hovered;
    markAt(h < 0 ? null : on(layer.at(h, this.v)), this.camera, size, h < 0 ? '' : `${flightName(data, h)}, ${flightWay(data, h)}`, this.tip, null);
    this.ends.forEach((e, k) => markAt(selected < 0 ? null : on(layer.end(selected, !!k, this.v)), this.camera, size, selected < 0 ? '' : data.airports[(k ? data.to : data.from)[selected]].city, e, null));
    // a city whose name would lie on another one goes without
    const taken = [this.tag];
    for (const e of this.ends) {
      if (e.hidden) continue;
      const [x, y] = [Number(e.dataset.x), Number(e.dataset.y)];
      if (taken.some((t) => !t.hidden && Math.abs(Number(t.dataset.y) - y) < 17 && x - Number(t.dataset.x) < 12 + 8 * (t.textContent?.length ?? 0) && Number(t.dataset.x) - x < 12 + 8 * (e.textContent?.length ?? 0))) e.hidden = true;
      else taken.push(e);
    }
    this.facts -= dt;
    if (this.facts < 0) this.fillFacts();
  }

  hover(x: number, y: number): boolean {
    const s = this.renderer.getSize(this.size);
    this.hovered = this.layer.pick(x, y, s.x, s.y, this.camera, 9);
    return this.hovered >= 0;
  }
  clearHover(): void {
    this.hovered = -1;
  }
  click(x: number, y: number): void {
    const s = this.renderer.getSize(this.size);
    this.select(this.layer.pick(x, y, s.x, s.y, this.camera, matchMedia('(pointer: coarse)').matches ? 20 : 12));
  }

  select(i: number): void {
    this.layer.select(i);
    this.fillFacts();
    if (i >= 0) this.chosen.scrollIntoView({ block: 'nearest' });
  }

  private fillFacts(): void {
    this.facts = 0.5;
    const { layer, clock } = this;
    const { data, selected: i, minute } = layer;
    const many = `${(Math.round(layer.flying / 10) * 10).toLocaleString('en-US')} planes in the air, on real routes.`;
    if (this.lead.textContent !== many) this.lead.textContent = many;
    if (i < 0) {
      if (this.shownFor !== i) this.chosen.replaceChildren(el('p', 'note', 'Click a plane to see where it’s going.'));
      this.shownFor = i;
      return;
    }
    layer.shade();
    const since = airborne(data, i, minute);
    const flying = since >= 0;
    const live: [string, string][] = flying
      ? [['Lands in', lasting(data.lasts[i] - since)], ['Height', `${(Math.round(heightAt(data, i, since) / 100) * 100).toLocaleString('en-US')} m`], ['Speed', `${(Math.round(speedAt(data, i, since) / 10) * 10).toLocaleString('en-US')} km/h`]]
      : [['Takes off in', lasting((data.leaves[i] - minute + 1440) % 1440)]];
    const key = i * 2 + Number(flying);
    if (this.shownFor === key) {
      const dd = this.chosen.querySelectorAll('dd');
      live.forEach(([, v], k) => (dd[k].textContent = v));
      return;
    }
    this.shownFor = key;
    const [a, b] = [data.airports[data.from[i]], data.airports[data.to[i]]];
    const rows = [...live, ['From', `${a.city} (${a.code})`], ['To', `${b.city} (${b.code})`], ['Distance', `${Math.round(data.km[i]).toLocaleString('en-US')} km`], ['Time in the air', lasting(data.lasts[i])], ['Plane, a guess', SIZE_NAMES[data.size[i]]]];
    const go = el('button', 'primary', 'Fly beside it');
    go.addEventListener('click', () => this.handlers.onBeside(i, clock.ms));
    const actions = el('div', 'actions');
    actions.append(go);
    const name = flightName(data, i);
    const line = data.airlines[data.airline[i]].name;
    this.chosen.replaceChildren(el('h3', '', name), ...(line === name ? [] : [el('p', 'lead', line)]), ...(flying ? [actions] : []), ...factNodes(rows.map(([label, value]) => ({ label, value, gen: false }))));
  }

  /** Over the busy part of the world where it's day, in the axes of the view. */
  busiest(): Vector3 {
    const [best] = [{ lat: 46, lon: 8 }, { lat: 38, lon: -88 }, { lat: 28, lon: 108 }, { lat: 22, lon: 78 }]
      .map((g) => siteAt(g).applyQuaternion(this.layer.group.quaternion))
      .sort((a, b) => b.dot(this.toStar) - a.dot(this.toStar));
    return best;
  }

  panel(): HTMLElement[] {
    const { data } = this.layer;
    const hide = el('button', 'back', 'Back to the Earth');
    hide.addEventListener('click', () => this.handlers.onHide());
    const find = document.createElement('input');
    find.type = 'search';
    find.className = 'orbit-find';
    find.placeholder = 'Flight, city or airline';
    find.setAttribute('aria-label', 'Find a flight by its number, a city or an airline');
    const found = el('ul', 'sys-planets');
    const look = (): number[] => findFlights(data, find.value, this.layer.minute);
    const go = (i: number): void => {
      find.value = '';
      found.replaceChildren();
      find.blur();
      this.select(i);
      // it may be on the other side of the globe
      const at = this.layer.at(i, this.v) ?? this.layer.end(i, false, this.v);
      this.handlers.onFace(at.applyMatrix4(this.layer.group.matrixWorld).normalize().clone());
    };
    find.addEventListener('input', () => {
      const hits = look();
      found.replaceChildren(
        ...hits.map((i) => {
          const b = el('button');
          const rest = airborne(data, i, this.layer.minute) < 0 ? ' (not in the air)' : '';
          b.append(el('span', '', flightName(data, i)), el('span', 'type', flightWay(data, i) + rest));
          b.addEventListener('click', () => go(i));
          const li = el('li');
          li.append(b);
          return li;
        }),
        ...(!hits.length && find.value.trim().length > 1 ? [el('li', 'type', 'No flight like that on the list')] : []),
      );
    });
    find.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && look().length) go(look()[0]);
      if (e.key === 'Escape') find.blur();
    });
    this.shownFor = -2;
    this.fillFacts();
    return [
      hide, el('h2', '', 'Planes in the sky'), this.lead, find, found, this.chosen, ...this.clock.controls(),
      el('p', 'note', 'Not live: no free source tells a website where planes are right now. Airlines, flight numbers and routes are real, from a public list made by plane spotters, so some are a few years old. When each one takes off, and so where it is, is worked out.'),
    ];
  }

  dispose(): void {
    this.scene.remove(this.layer.group);
    this.layer.dispose();
    for (const e of [this.ring, this.tag, this.tip, ...this.ends]) e.remove();
  }
}
