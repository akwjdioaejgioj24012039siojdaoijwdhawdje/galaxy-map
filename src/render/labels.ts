import { Vector3, type PerspectiveCamera } from 'three';

export interface LabelCandidate {
  index: number;
  name: string;
  x: number;
  y: number;
  z: number;
  absMag: number;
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
): LabelCandidate[] {
  const scored: { c: LabelCandidate; m: number }[] = [];
  for (const c of cands) {
    const d = Math.max(Math.hypot(c.x - cam.x, c.y - cam.y, c.z - cam.z), 1e-9);
    const m = c.absMag + 5 * (Math.log10(d) - 1);
    // near stars always come first (nearest first), then the rest by apparent magnitude
    if (c.always) scored.push({ c, m: -2000 });
    else if (d <= LABEL_NEAR_PC) scored.push({ c, m: -1000 + d });
    else if (m <= LABEL_MAG_LIMIT) scored.push({ c, m });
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
  private readonly v = new Vector3();

  constructor(private readonly root: HTMLElement) {}

  setCandidates(cands: LabelCandidate[]): void {
    this.cands = cands;
  }

  update(camera: PerspectiveCamera, width: number, height: number): void {
    const cam = camera.position;
    // rank a few extra so labels behind the camera / off-screen don't eat the budget
    const ranked = rankLabels(this.cands, cam, MAX_LABELS * 3);
    let used = 0;
    const placed: [number, number, number][] = [];
    for (const c of ranked) {
      if (used >= MAX_LABELS) break;
      if (c.index === this.skip) continue;
      this.v.set(c.x, c.y, c.z).project(camera);
      if (this.v.z > 1 || this.v.z < -1 || Math.abs(this.v.x) > 1 || Math.abs(this.v.y) > 1) continue;
      const px = ((this.v.x + 1) / 2) * width;
      const py = ((1 - this.v.y) / 2) * height;
      const w = 16 + 7 * c.name.length;
      if (placed.some(([x, y, pw]) => Math.abs(y - py) < 16 && px < x + pw && x < px + w)) continue;
      placed.push([px, py, w]);
      const el = this.pool[used] ?? this.makeLabel();
      if (el.textContent !== c.name) el.textContent = c.name;
      el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
      el.style.display = '';
      used++;
    }
    for (let i = used; i < this.pool.length; i++) this.pool[i].style.display = 'none';
  }

  private makeLabel(): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'star-label';
    this.root.appendChild(el);
    this.pool.push(el);
    return el;
  }
}
