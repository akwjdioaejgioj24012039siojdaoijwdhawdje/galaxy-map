import { Vector3, type PerspectiveCamera } from 'three';
import { equatorialToScene } from '../core/coords';
import { SPACECRAFT } from '../data/spacecraft';

const AU_PC = 1 / 206_264.8;
const ICON = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M3 8a7 7 0 0 0 14 0zM10 4v4M10 15v3M1 18l6-4M19 18l-6-4"/></svg>';

/** The spacecraft that have left the planets behind, marked where they really are between the stars. */
export class CraftMarks {
  private readonly marks: { name: string; at: Vector3; el: HTMLButtonElement }[] = [];
  private readonly v = new Vector3();
  private readonly sun = new Vector3();

  constructor(root: HTMLElement, visit: (name: string) => void) {
    for (const { name, craft } of SPACECRAFT) {
      if (!craft.away) continue;
      const { ra, dec, au } = craft.away;
      const el = document.createElement('button');
      el.className = 'craft-mark';
      el.innerHTML = ICON;
      el.append(name);
      el.setAttribute('aria-label', `Visit ${name}`);
      el.hidden = true;
      el.addEventListener('click', () => visit(name));
      el.addEventListener('wheel', (e) => {
        e.preventDefault();
        if (e.deltaY < 0) visit(name);
      }, { passive: false });
      root.append(el);
      this.marks.push({ name, at: new Vector3(...equatorialToScene(ra, dec, au * AU_PC)), el });
    }
  }

  update(camera: PerspectiveCamera, w: number, h: number, outside: boolean): void {
    const sun = this.sun.set(0, 0, 0).project(camera);
    const [sx, sy] = [(sun.x * 0.5 + 0.5) * w, (0.5 - sun.y * 0.5) * h];
    const sunSeen = Math.abs(sun.z) < 1;
    const placed: [number, number][] = [];
    for (const { at, el } of this.marks) {
      const p = this.v.copy(at).applyMatrix4(camera.matrixWorldInverse);
      const front = p.z < 0;
      p.applyMatrix4(camera.projectionMatrix);
      const [x, y] = [(p.x * 0.5 + 0.5) * w, (0.5 - p.y * 0.5) * h];
      // from far away they all sit on top of the Sun
      const lost = sunSeen && Math.hypot(x - sx, y - sy) < 26 && camera.position.lengthSq() > 1e-5;
      const clash = placed.some(([a, b]) => Math.abs(a - x) < 90 && Math.abs(b - y) < 18);
      el.hidden = outside || !front || lost || clash || x < 0 || y < 0 || x > w || y > h;
      if (el.hidden) continue;
      placed.push([x, y]);
      el.style.transform = `translate(${Math.round(x - 9)}px, ${Math.round(y - 11)}px)`;
    }
  }
}
