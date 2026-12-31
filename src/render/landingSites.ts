import { Quaternion, Vector2, Vector3, type Object3D, type PerspectiveCamera, type WebGLRenderer } from 'three';
import type { Site } from '../data/spacecraft';
import { el } from '../ui/plain';

/** Where a latitude and longitude lie on a body with a map, seen from its middle (unit vector in its own frame). */
export function siteAt({ lat, lon }: { lat: number; lon: number }): Vector3 {
  const [la, lo] = [(lat * Math.PI) / 180, (lon * Math.PI) / 180];
  return new Vector3(Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo));
}

/** Places where spacecraft have landed, marked on a planet or moon. */
export class LandingSites {
  open = false;
  private readonly marks = el('div', 'sites');
  private readonly items: { site: Site & { id?: string }; at: Vector3; mark: HTMLElement; button: HTMLElement }[] = [];
  private readonly words = el('p', 'site-words');
  private readonly visit = el('button', 'primary');
  private chosen = '';
  private goal: number | null = null;
  private readonly q = new Quaternion();
  private readonly v = new Vector3();
  private readonly size = new Vector2();

  constructor(sites: readonly (Site & { id?: string })[], private readonly planet: { spin: number; body: Object3D; group: Object3D }, private readonly sun: Vector3, private readonly camera: PerspectiveCamera, private readonly renderer: WebGLRenderer, private readonly onVisit: ((id: string) => void) | null = null) {
    this.visit.hidden = true;
    this.visit.addEventListener('click', () => {
      const id = this.items.find((i) => i.site.name === this.chosen)?.site.id;
      if (id) this.onVisit?.(id);
    });
    for (const site of sites) {
      const mark = el('button', 'site');
      mark.append(el('i'), el('span', '', site.name));
      mark.tabIndex = -1; // the list does the same
      const button = el('button');
      button.append(el('span', '', site.name));
      for (const b of [mark, button]) b.addEventListener('click', () => this.choose(site.name));
      this.items.push({ site, at: siteAt(site), mark, button });
      this.marks.append(mark);
    }
    this.marks.hidden = true;
    document.body.append(this.marks);
  }

  private choose(name: string): void {
    this.chosen = name;
    for (const i of this.items) {
      const on = i.site.name === name;
      i.mark.classList.toggle('selected', on);
      if (on) i.button.setAttribute('aria-current', 'true');
      else i.button.removeAttribute('aria-current');
      if (on) this.words.textContent = i.site.about;
      if (on && i.site.id) {
        this.visit.textContent = `Fly to ${name.split(',')[0]}`;
        this.visit.hidden = false;
        i.button.closest('li')?.append(this.words, this.visit);
      }
      if (on && !this.wellSeen(i.at)) this.turnTo(i.at);
    }
  }

  private facing(at: Vector3): boolean {
    const p = this.v.copy(at).applyMatrix4(this.body.matrixWorld);
    return p.dot(this.camera.position) > p.lengthSq() * 1.02;
  }

  /** On this side and in daylight. */
  private wellSeen(at: Vector3): boolean {
    return this.facing(at) && this.v.copy(at).transformDirection(this.body.matrixWorld).dot(this.sun) > 0.2;
  }

  /** asks the view to look at this side */
  onTurn: ((dir: Vector3) => void) | null = null;
  /** Turn the planet until the site is in daylight and in front of the camera. */
  private turnTo(at: Vector3): void {
    const eye = this.camera.position.clone().normalize();
    const day = this.sun.clone().addScaledVector(eye, 0.95).normalize();
    const local = day.clone().applyQuaternion(this.planet.group.getWorldQuaternion(this.q).invert());
    const turn = Math.atan2(-local.z, local.x) - Math.atan2(-at.z, at.x) - this.planet.spin;
    this.goal = this.planet.spin + Math.atan2(Math.sin(turn), Math.cos(turn));
    if (day.dot(eye) < 0.6) this.onTurn?.(day); // we were looking at the night side
  }

  private get body(): Object3D {
    return this.planet.body;
  }

  /** The list for the panel; opening it puts the marks up. */
  list(): HTMLElement {
    const d = el('details', 'more small-list') as HTMLDetailsElement;
    const ul = el('ul', 'sys-planets');
    for (const i of this.items) {
      const li = el('li');
      li.append(i.button);
      ul.append(li);
    }
    d.append(el('summary', '', this.onVisit ? 'Real places to find' : 'Where spacecraft have landed'), ...(this.onVisit ? [] : [this.words]), ul);
    d.open = this.open;
    d.addEventListener('toggle', () => {
      this.open = d.open;
      this.marks.hidden = !d.open;
    });
    return d;
  }

  frame(dt: number): void {
    if (this.goal !== null) {
      const left = this.goal - this.planet.spin;
      this.planet.spin += left * (1 - Math.exp(-4 * dt));
      if (Math.abs(left) < 0.002) this.goal = null;
    }
    if (this.marks.hidden) return;
    const { x: w, y: h } = this.renderer.getSize(this.size);
    const placed: [number, number][] = [];
    for (const i of [...this.items].sort((a, b) => Number(b.site.name === this.chosen) - Number(a.site.name === this.chosen))) {
      const seen = this.facing(i.at);
      i.mark.hidden = !seen;
      if (!seen) continue;
      const p = this.v.copy(i.at).applyMatrix4(this.body.matrixWorld).project(this.camera);
      const [x, y] = [(p.x * 0.5 + 0.5) * w, (-p.y * 0.5 + 0.5) * h];
      const clash = placed.some(([a, b]) => Math.abs(a - x) < 90 && Math.abs(b - y) < 17);
      if (!clash) placed.push([x, y]);
      i.mark.classList.toggle('bare', clash);
      i.mark.style.transform = `translate(${x}px, ${y}px)`;
    }
  }

  dispose(): void {
    this.marks.remove();
  }
}
