import { AdditiveBlending, Group, Vector3, type PerspectiveCamera } from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { equatorialToScene } from '../core/coords';
import { SPACECRAFT } from '../data/spacecraft';

const AU_PC = 1 / 206_264.8;
/** parsecs flown in a year at 1 km/s */
const PC_PER_YEAR = 1.0227e-6;
/** The way ahead is drawn this far into the future: about when the Voyagers come near other stars. */
export const YEARS_AHEAD = 40_000;
const ICON = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 8a7 7 0 0 0 14 0zM10 4v4M10 15v3M1 18l6-4M19 18l-6-4"/></svg>';
const PICKED = [1, 0.776, 0.36] as const;

/** The path of a spacecraft from the Sun, pc along it, and how bright it is there: full up to where it is now, then
 *  fading away over the years ahead. */
export function pathAhead(flownPc: number, kmS: number): { at: number; light: number }[] {
  const end = flownPc + kmS * PC_PER_YEAR * YEARS_AHEAD;
  const n = 60;
  const ahead = Array.from({ length: n }, (_, i) => {
    const t = (i + 1) / n;
    // steps grow with the distance, so that it is as smooth close by as far away
    return { at: flownPc * (end / flownPc) ** t, light: 0.6 * (1 - t) ** 1.3 };
  });
  return [{ at: 0, light: 1 }, { at: flownPc, light: 1 }, { at: flownPc, light: 0.6 }, ...ahead];
}

/** Farther out than this (pc) the marks go: by then the paths themselves are specks. */
const SHOWN_WITHIN = 5;
/** nearest to the Sun that a mark is put, and the steps outward to clear another, px */
const CLEAR = 46;
const STEP = 24;

/** Where on the screen to put a mark. From outside, the spacecraft all sit nearly on top of the Sun, so a mark is moved out
 *  along its own path until it can be read and picked. */
export function apart([sx, sy]: [number, number], [x, y]: [number, number], placed: [number, number, boolean?][]): [number, number] {
  const far = Math.hypot(x - sx, y - sy);
  if (far < 1e-6) return [x, y + CLEAR];
  const [ux, uy] = [(x - sx) / far, (y - sy) / far];
  for (let r = Math.max(far, CLEAR), k = 0; ; r += STEP, k++) {
    // (a picked one has a second line of text)
    const [a, b] = [sx + ux * r, sy + uy * r];
    if (k > 7 || !placed.some(([c, d, wide]) => (wide ? a > c - 105 && a < c + 270 && b > d - 22 && b < d + 50 : Math.abs(c - a) < 105 && Math.abs(d - b) < 22))) return [a, b];
  }
}

interface Mark {
  name: string;
  at: Vector3;
  el: HTMLElement;
  button: HTMLButtonElement;
  path: Line2;
}

/** The spacecraft that have left the planets behind, marked where they really are between the stars. Picking one lights
 *  up its path: from the Sun to where it is, and on to where it is heading. */
export class CraftMarks {
  /** add this to the scene */
  readonly paths = new Group();
  /** name of the one that is picked, or '' */
  selected = '';
  private readonly marks: Mark[] = [];
  private readonly v = new Vector3();
  private readonly sun = new Vector3();

  constructor(root: HTMLElement, canvas: HTMLElement, visit: (name: string) => void, private readonly onSelect: (name: string) => void) {
    for (const { name, craft } of SPACECRAFT) {
      if (!craft.away) continue;
      const { ra, dec, au, kmS } = craft.away;
      const at = new Vector3(...equatorialToScene(ra, dec, au * AU_PC));
      const el = document.createElement('div');
      el.className = 'craft-mark';
      el.hidden = true;
      const button = document.createElement('button');
      button.innerHTML = ICON;
      button.append(name);
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', () => {
        this.select(this.selected === name ? '' : name);
        this.onSelect(this.selected);
      });
      const more = document.createElement('span');
      more.className = 'craft-more';
      const far = document.createElement('span');
      far.textContent = `${Math.round(au)} times as far out as the Earth`;
      const go = document.createElement('button');
      go.textContent = 'Visit';
      go.setAttribute('aria-label', `Visit ${name}`);
      go.addEventListener('click', () => visit(name));
      more.append(far, go);
      el.append(button, more);
      // zooming with the pointer on a mark still zooms
      el.addEventListener('wheel', (e) => {
        e.preventDefault();
        canvas.dispatchEvent(new WheelEvent('wheel', e));
      }, { passive: false });
      root.append(el);

      const steps = pathAhead(at.length(), kmS);
      const g = new LineGeometry();
      const dir = at.clone().normalize();
      g.setPositions(steps.flatMap((s) => dir.clone().multiplyScalar(s.at).toArray()));
      g.setColors(steps.flatMap((s) => PICKED.map((c) => c * s.light)));
      const path = new Line2(g, new LineMaterial({ linewidth: 2.6, vertexColors: true, transparent: true, blending: AdditiveBlending, depthTest: false, depthWrite: false }));
      path.frustumCulled = false;
      path.visible = false;
      path.renderOrder = 5;
      this.paths.add(path);
      this.marks.push({ name, at, el, button, path });
    }
  }

  /** Pick one by name; '' for none. */
  select(name: string): void {
    this.selected = name;
    for (const m of this.marks) {
      const on = m.name === name;
      m.path.visible = on;
      m.el.classList.toggle('picked', on);
      m.button.setAttribute('aria-pressed', String(on));
    }
  }

  /** where the names are: left edge, middle height, width */
  readonly boxes: [number, number, number][] = [];

  update(camera: PerspectiveCamera, w: number, h: number, outside: boolean): void {
    const sun = this.sun.set(0, 0, 0).project(camera);
    const [sx, sy] = [(sun.x * 0.5 + 0.5) * w, (0.5 - sun.y * 0.5) * h];
    const sunSeen = Math.abs(sun.z) < 1;
    const near = camera.position.length() < SHOWN_WITHIN;
    const placed: [number, number, boolean][] = [];
    this.boxes.length = 0;
    // the one that is picked finds its place first
    for (const m of [...this.marks].sort((a, b) => Number(b.name === this.selected) - Number(a.name === this.selected))) {
      const { at, el } = m;
      const p = this.v.copy(at).applyMatrix4(camera.matrixWorldInverse);
      const front = p.z < 0;
      p.applyMatrix4(camera.projectionMatrix);
      let [x, y] = [(p.x * 0.5 + 0.5) * w, (0.5 - p.y * 0.5) * h];
      if (sunSeen) [x, y] = apart([sx, sy], [x, y], placed);
      el.hidden = outside || !near || !front || x < 0 || y < 0 || x > w || y > h;
      if (el.hidden) continue;
      const picked = m.name === this.selected;
      placed.push([x, y, picked]);
      this.boxes.push([x - 12, y, 116]);
      if (picked) this.boxes.push([x, y + 26, 290]);
      el.style.transform = `translate(${Math.round(x - 9)}px, ${Math.round(y - 11)}px)`;
    }
  }
}
