import { Vector3, type PerspectiveCamera } from 'three';
import type { SkyObject } from '../data/objects';

/** something with a mark of its own; `type` is its CSS class */
export type Marked = Pick<SkyObject, 'id' | 'name' | 'pos' | 'radiusPc'> & { type: string; /** shown only from this near, pc */ within?: number };

export interface LabelCandidate {
  index: number;
  name: string;
  x: number;
  y: number;
  z: number;
  absMag: number;
  /** pc: from close by, the name goes below it */
  radius?: number;
  /** Always labelled (e.g. the Sun), ahead of everything else. */
  always?: boolean;
}

export const MAX_LABELS = 40;
/** Label a named star when it appears at least this bright (apparent magnitude)... */
export const LABEL_MAG_LIMIT = 3.5;
/** ...or when the camera is within this many parsecs of it. */
export const LABEL_NEAR_PC = 4;

/** Picks the named stars worth labelling from `cam`: bright or near, brightest first, capped. */
export function rankLabels(
  cands: readonly LabelCandidate[],
  cam: { x: number; y: number; z: number },
  max = MAX_LABELS,
  limit = LABEL_MAG_LIMIT,
): LabelCandidate[] {
  const scored: { c: LabelCandidate; m: number }[] = [];
  for (const c of cands) {
    const d = Math.max(Math.hypot(c.x - cam.x, c.y - cam.y, c.z - cam.z), 1e-9);
    const m = c.absMag + 5 * (Math.log10(d) - 1);
    // near stars always come first (nearest first), then the rest by apparent magnitude
    if (c.always) scored.push({ c, m: -2000 });
    else if (d <= LABEL_NEAR_PC) scored.push({ c, m: -1000 + d });
    else if (m <= limit) scored.push({ c, m });
  }
  scored.sort((a, b) => a.m - b.m);
  return scored.slice(0, max).map((s) => s.c);
}

/** HTML overlay of star names, projected each frame. */
export class LabelLayer {
  private cands: LabelCandidate[] = [];
  private pool: HTMLDivElement[] = [];
  /** HYG index whose label is hidden (it carries the selection marker's name) */
  skip = -1;
  /** black holes, nebulae... : a mark each, with a name where there is room, most notable first */
  objects: readonly Marked[] = [];
  /** id of the object that is selected (it carries the selection marker's name) */
  skipObject = '';
  /** ids of the objects marked in the last frame */
  readonly shownObjects = new Set<string>();
  private readonly marks = new Map<string, HTMLDivElement>();
  private readonly v = new Vector3();

  /** faintest that is labelled */
  limit = LABEL_MAG_LIMIT;
  /** places that are taken by something else: left edge, middle height, width */
  blocked: readonly [number, number, number][] = [];
  /** how much of the left side is covered, px: nothing is named there */
  inset = 0;
  /** no labels at all */
  off = false;

  constructor(private readonly root: HTMLElement, private readonly cls = 'star-label') {}

  setCandidates(cands: LabelCandidate[]): void {
    this.cands = cands;
  }

  /** Named stars have moved. */
  move(place: (index: number, out: Vector3) => Vector3): void {
    for (const c of this.cands) ({ x: c.x, y: c.y, z: c.z } = place(c.index, this.v));
  }

  update(camera: PerspectiveCamera, width: number, height: number): void {
    const cam = camera.position;
    // rank a few extra so labels behind the camera / off-screen don't eat the budget
    const ranked = this.off ? [] : rankLabels(this.cands, cam, MAX_LABELS * 3, this.limit);
    let used = 0;
    const placed = [...this.blocked];
    this.placeObjects(camera, width, height, placed);
    for (const c of ranked) {
      if (used >= MAX_LABELS) break;
      if (c.index === this.skip) continue;
      const near = c.radius ? c.radius / camera.position.distanceTo(this.v.set(c.x, c.y, c.z)) : 0;
      this.v.set(c.x, c.y, c.z).project(camera);
      if (this.v.z > 1 || this.v.z < -1 || Math.abs(this.v.x) > 1 || Math.abs(this.v.y) > 1) continue;
      const w = 16 + 7 * c.name.length;
      const r = (near * height) / 2 / Math.tan((camera.fov * Math.PI) / 360);
      if (r > height * 0.45) continue;
      const px = ((this.v.x + 1) / 2) * width - (r > 14 ? w / 2 : 0);
      const py = ((1 - this.v.y) / 2) * height + (r > 14 ? r * 0.85 + 12 : 0);
      if (px + 8 < this.inset || placed.some(([x, y, pw]) => Math.abs(y - py) < 16 && px < x + pw && x < px + w)) continue;
      placed.push([px, py, w]);
      const el = this.pool[used] ?? this.makeLabel();
      if (el.textContent !== c.name) el.textContent = c.name;
      el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
      el.style.display = '';
      used++;
    }
    for (let i = used; i < this.pool.length; i++) this.pool[i].style.display = 'none';
  }

  private placeObjects(camera: PerspectiveCamera, width: number, height: number, placed: [number, number, number][]): void {
    this.shownObjects.clear();
    const icons: [number, number][] = [];
    // a nebula or cluster that fills part of the view hides the marks of everything behind it
    const covers: { x: number; y: number; r: number; d: number }[] = [];
    for (const o of this.objects) {
      if (!o.radiusPc) continue;
      const d = camera.position.distanceTo(this.v.set(...o.pos));
      if (d > o.radiusPc * 9) continue;
      this.v.project(camera);
      if (this.v.z > 1 || this.v.z < -1) continue;
      const r = (o.radiusPc / d) * (height / 2 / Math.tan((camera.fov * Math.PI) / 360));
      covers.push({ x: ((this.v.x + 1) / 2) * width, y: ((1 - this.v.y) / 2) * height, r: r * 1.05, d });
    }
    for (const o of this.objects) {
      let m = this.marks.get(o.id);
      if (this.off) {
        if (m) m.style.display = 'none';
        continue;
      }
      this.v.set(...o.pos);
      const dist = camera.position.distanceTo(this.v);
      const near = o.radiusPc ? dist / o.radiusPc : Infinity;
      this.v.project(camera);
      const px = ((this.v.x + 1) / 2) * width;
      const py = ((1 - this.v.y) / 2) * height;
      const off = dist > (o.within ?? Infinity) || px < this.inset || this.v.z > 1 || this.v.z < -1 || Math.abs(this.v.x) > 1 || Math.abs(this.v.y) > 1;
      // from close by you see the thing itself; and marks never pile up
      if (off || near < 9 || covers.some((c) => dist > c.d && Math.hypot(c.x - px, c.y - py) < c.r) || icons.some(([x, y]) => Math.hypot(x - px, y - py) < 17)) {
        if (m) m.style.display = 'none';
        continue;
      }
      icons.push([px, py]);
      this.shownObjects.add(o.id);
      if (!m) {
        m = document.createElement('div');
        m.className = `object-mark ${o.type}`;
        const name = document.createElement('span');
        name.textContent = o.name;
        m.append(document.createElement('i'), name);
        this.root.appendChild(m);
        this.marks.set(o.id, m);
      }
      const w = 26 + 7 * o.name.length;
      const named = o.id !== this.skipObject && !placed.some(([x, y, pw]) => Math.abs(y - py) < 16 && px < x + pw && x < px + w);
      placed.push([px - 8, py, named ? w : 18]);
      m.classList.toggle('bare', !named);
      m.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
      m.style.display = '';
    }
  }

  private makeLabel(): HTMLDivElement {
    const el = document.createElement('div');
    el.className = this.cls;
    this.root.appendChild(el);
    this.pool.push(el);
    return el;
  }
}
