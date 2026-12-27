import { Matrix4, Quaternion, Vector2, Vector3, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';
import { earthTurn, GROUPS, ownerName, sunAt, type Satellites } from '../data/satellites';
import { SPACECRAFT } from '../data/spacecraft';
import { el, factNodes } from '../ui/plain';
import type { PlanetObject } from './planetMaterial';
import { SatelliteLayer } from './satelliteLayer';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const dayText = (yyyymmdd: number): string => {
  const [y, m, d] = [Math.floor(yyyymmdd / 10000), Math.floor(yyyymmdd / 100) % 100, yyyymmdd % 100];
  return m ? `${d} ${MONTHS[m - 1]} ${y}` : 'unknown';
};
export const goesRound = (days: number): string => (days < 0.125 ? `${Math.round(days * 1440)} minutes` : days < 0.98 || days > 1.02 ? `${Number((days * 24).toPrecision(3))} hours` : 'a day, like the Earth itself');
/** Slider 0 to 100 → times faster than life. */
export const orbitSpeed = (v: number): number => 10 ** (v / 25);
export const orbitSpeedText = (x: number): string => (x < 1.05 ? 'Real time' : x < 60 ? `${Math.round(x)} times faster` : x < 3600 ? `${Math.round(x / 60)} min / s` : `${Number((x / 3600).toPrecision(2))} hours / s`);

/** Every satellite round the Earth, where it is now: the dots, the clock and the panel. */
export class EarthOrbit {
  readonly layer: SatelliteLayer;
  /** its own panel is showing */
  get open(): boolean {
    return this.opened;
  }
  set open(on: boolean) {
    this.opened = on;
    this.layer.quiet = !on;
  }
  private opened = false;
  private ms = Date.now();
  private speed = orbitSpeed(44);
  private readonly frameQ = new Quaternion();
  private readonly sun = new Vector3();
  private readonly tag = el('div', 'sys-label selected');
  private readonly ring = el('div', 'sys-hover-ring selected');
  private readonly tip = el('div', 'sys-label hover');
  private hovered = -1;
  private readonly clock = el('p', 'orbit-clock');
  private readonly slider = document.createElement('input');
  private readonly speedOut = el('span', 'speed');
  private readonly chosen = el('div', 'orbit-chosen');
  private shownFor = -1;
  private facts = 0;
  private readonly v = new Vector3();
  private readonly size = new Vector2();
  private readonly counts: number[];

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly camera: PerspectiveCamera,
    private readonly scene: Scene,
    private readonly earth: PlanetObject,
    private readonly toStar: Vector3,
    labels: HTMLElement,
    data: Satellites,
    private readonly handlers: { onVisit(name: string): void; onHide(): void; onFace(dir: Vector3): void },
  ) {
    this.layer = new SatelliteLayer(data, renderer.getPixelRatio());
    this.layer.quiet = true;
    this.counts = GROUPS.map((_, g) => data.group.reduce((n, x) => n + (x === g ? 1 : 0), 0));
    scene.add(this.layer.group);
    this.ring.hidden = this.tag.hidden = this.tip.hidden = true;
    labels.append(this.ring, this.tag, this.tip);
    this.slider.type = 'range';
    this.slider.min = '0';
    this.slider.max = '100';
    this.slider.addEventListener('input', () => this.setSpeed(Number(this.slider.value)));
    this.setSpeed(44);
    this.turn();
  }

  private setSpeed(v: number): void {
    this.slider.value = String(v);
    this.speed = orbitSpeed(v);
    this.speedOut.textContent = orbitSpeedText(this.speed);
  }

  /** Hold the Earth as it stands at this moment, turned as a whole so that the Sun stays where the view has it. */
  private turn(): void {
    const sun = new Vector3(...sunAt(this.ms));
    const basis = (d: Vector3): Matrix4 => {
      const side = new Vector3().crossVectors(new Vector3(0, 1, 0), d).normalize();
      return new Matrix4().makeBasis(d.clone().normalize(), side, new Vector3().crossVectors(d, side).normalize());
    };
    this.frameQ.setFromRotationMatrix(basis(this.toStar).multiply(basis(sun).transpose()));
    this.layer.group.quaternion.copy(this.frameQ);
    this.layer.group.updateMatrixWorld();
    this.earth.hold(this.frameQ, earthTurn(this.ms));
    this.layer.update(this.ms, this.sun.copy(sun));
  }

  frame(dt: number): void {
    this.ms += dt * 1000 * this.speed;
    this.turn();
    this.clock.textContent = new Date(this.ms).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    this.mark(this.layer.selected, this.tag, this.ring);
    this.mark(this.hovered === this.layer.selected ? -1 : this.hovered, this.tip, null);
    this.facts -= dt;
    if (this.facts < 0) this.fillFacts();
  }

  private mark(i: number, label: HTMLElement, ring: HTMLElement | null): void {
    const { v } = this;
    let seen = i >= 0;
    if (seen) {
      this.layer.at(i, v).applyMatrix4(this.layer.group.matrixWorld);
      const eye = this.camera.position;
      const d = v.clone().sub(eye);
      const t = -eye.dot(d) / d.lengthSq();
      seen = !(t > 0 && t < 1 && d.multiplyScalar(t).add(eye).lengthSq() < 1);
      v.project(this.camera);
      seen &&= v.z < 1;
    }
    label.hidden = !seen;
    if (ring) ring.hidden = !seen;
    if (!seen) return;
    const { x: w, y: h } = this.renderer.getSize(this.size);
    const [x, y] = [(v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h];
    label.textContent = this.layer.data.names[i];
    label.style.transform = `translate(${x + 13}px, ${y - 10}px)`;
    if (!ring) return;
    ring.style.width = ring.style.height = '18px';
    ring.style.transform = `translate(${x - 9}px, ${y - 9}px)`;
  }

  /** Is there a satellite at these canvas coordinates? */
  hover(x: number, y: number): boolean {
    const s = this.renderer.getSize(this.size);
    this.hovered = this.layer.pick(x, y, s.x, s.y, this.camera, 7);
    return this.hovered >= 0;
  }
  clearHover(): void {
    this.hovered = -1;
  }

  /** Pick the satellite at these canvas coordinates; a click on nothing lets go of the one that was picked. */
  click(x: number, y: number): void {
    const s = this.renderer.getSize(this.size);
    this.select(this.layer.pick(x, y, s.x, s.y, this.camera, matchMedia('(pointer: coarse)').matches ? 18 : 10));
  }

  select(i: number): void {
    this.layer.select(i);
    this.fillFacts();
    if (i >= 0) this.chosen.scrollIntoView({ block: 'nearest' });
  }

  private fillFacts(): void {
    this.facts = 0.5;
    const i = this.layer.selected;
    if (i < 0) {
      if (this.shownFor !== i) this.chosen.replaceChildren(el('p', 'note', 'Click a dot to see what it is.'));
      this.shownFor = i;
      return;
    }
    const { data } = this.layer;
    const { km, kmS } = this.layer.now(i);
    const live: [string, string][] = [['Height', `${Math.round(km).toLocaleString('en-US')} km`], ['Speed', `${kmS.toFixed(1)} km/s`]];
    if (this.shownFor === i) {
      const dd = this.chosen.querySelectorAll('dd');
      live.forEach(([, v], k) => (dd[k].textContent = v));
      return;
    }
    this.shownFor = i;
    const owner = ownerName(data.owner[i]);
    const rows = [...live, ['Goes round in', goesRound((Math.PI * 2) / data.el[i * 6 + 5])], ['Launched', dayText(data.launch[i])], ...(owner ? [['Belongs to', owner]] : [])];
    const model = SPACECRAFT.find((c) => c.craft.norad === data.id[i]) ?? (data.group[i] === 0 ? SPACECRAFT.find((c) => c.craft.model === 'starlink') : undefined);
    const nodes: HTMLElement[] = [el('h3', '', data.names[i]), el('p', 'lead', GROUPS[data.group[i]].name), ...factNodes(rows.map(([label, value]) => ({ label, value, gen: false })))];
    if (data.names[i].startsWith('Vanguard')) nodes.push(el('p', 'note', 'Its path is real, but where it is along the path is a guess: that isn’t published.'));
    if (model) {
      const b = el('button', 'primary', 'See it up close');
      b.addEventListener('click', () => this.handlers.onVisit(model.name));
      const a = el('div', 'actions');
      a.append(b);
      nodes.push(a);
    }
    this.chosen.replaceChildren(...nodes);
  }

  /** What the panel shows. */
  panel(): HTMLElement[] {
    const { data } = this.layer;
    const hide = el('button', 'back', 'Back to the Earth');
    hide.addEventListener('click', () => this.handlers.onHide());
    const find = document.createElement('input');
    find.type = 'search';
    find.className = 'orbit-find';
    find.placeholder = 'Find a satellite';
    find.setAttribute('aria-label', 'Find a satellite');
    const found = el('ul', 'sys-planets');
    const look = (): number[] => {
      const q = find.value.trim().toLowerCase();
      const hits: number[] = [];
      if (q.length > 1) for (let i = 0; i < data.count; i++) if (data.names[i].toLowerCase().includes(q)) hits.push(i);
      const famous = (i: number): number => (SPACECRAFT.some((c) => c.craft.norad === data.id[i]) ? 0 : data.names[i].length);
      return hits.sort((a, b) => famous(a) - famous(b)).slice(0, 6);
    };
    const go = (i: number): void => {
      find.value = '';
      found.replaceChildren();
      find.blur();
      const g = data.group[i];
      if (!this.layer.shown[g]) boxes[g].click();
      this.select(i);
      // it may be behind the Earth
      this.handlers.onFace(this.layer.at(i, this.v).applyMatrix4(this.layer.group.matrixWorld).normalize().clone());
    };
    find.addEventListener('input', () => {
      const hits = look();
      found.replaceChildren(
        ...hits.map((i) => {
          const b = el('button');
          b.append(el('span', '', data.names[i]));
          b.addEventListener('click', () => go(i));
          const li = el('li');
          li.append(b);
          return li;
        }),
        ...(!hits.length && find.value.trim().length > 1 ? [el('li', 'type', 'Nothing by that name')] : []),
      );
    });
    find.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && look().length) go(look()[0]);
      if (e.key === 'Escape') find.blur();
    });
    const time = el('label', 'time');
    time.append(el('span', '', 'Speed'), this.slider, this.speedOut);
    const now = el('button', '', 'Right now');
    now.addEventListener('click', () => {
      this.ms = Date.now();
      this.setSpeed(0);
    });
    const actions = el('div', 'actions');
    actions.append(now);
    const boxes: HTMLInputElement[] = [];
    const list = el('div', 'orbit-groups');
    GROUPS.forEach((g, i) => {
      const row = el('label', 'tick');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = this.layer.shown[i];
      box.addEventListener('change', () => {
        this.layer.show(i, box.checked);
        if (!box.checked && this.layer.selected >= 0 && data.group[this.layer.selected] === i) this.select(-1);
      });
      boxes.push(box);
      const dot = el('i');
      dot.style.background = `rgb(${g.colour.map((c) => Math.round(c * 255)).join()})`;
      row.append(box, dot, el('span', '', g.name), el('span', 'type', this.counts[i].toLocaleString('en-US')));
      list.append(row);
    });
    this.shownFor = -2;
    this.fillFacts();
    return [
      hide,
      el('h2', '', 'Around the Earth'),
      el('p', 'lead', `${data.count.toLocaleString('en-US')} things people have put up there, each where it really is.`),
      find, found, this.chosen, this.clock, time, actions, list,
      el('p', 'note', `Almost everything that works, and only the best known junk. Dots are far bigger than the real thing. Paths by CelesTrak from ${new Date(data.epoch).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}: the longer after that, the less exact.`),
    ];
  }

  dispose(): void {
    this.scene.remove(this.layer.group);
    this.layer.dispose();
    for (const e of [this.ring, this.tag, this.tip]) e.remove();
  }
}
