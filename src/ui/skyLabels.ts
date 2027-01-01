import { Matrix4, Vector3, type PerspectiveCamera } from 'three';
import type { SkyGuide } from '../data/nightSky';

/** Names and outlines written over the night sky. */
export class SkyLabels {
  private readonly canvas = document.createElement('canvas');
  private readonly v = new Vector3();
  guide: SkyGuide | null = null;

  constructor() {
    this.canvas.className = 'sky-names';
    this.canvas.hidden = true;
    document.body.append(this.canvas);
  }

  /** `turn`: from the galaxy's axes to the camera's world; `show`: 0..1. `hidden` says what the ground covers. */
  update(camera: PerspectiveCamera, turn: Matrix4, show: number, w: number, h: number): void {
    const g = this.guide;
    this.canvas.hidden = !g || show < 0.02;
    if (this.canvas.hidden) return;
    const k = Math.min(2, devicePixelRatio);
    if (this.canvas.width !== Math.round(w * k) || this.canvas.height !== Math.round(h * k)) [this.canvas.width, this.canvas.height] = [Math.round(w * k), Math.round(h * k)];
    const c = this.canvas.getContext('2d')!;
    c.setTransform(k, 0, 0, k, 0, 0);
    c.clearRect(0, 0, w, h);
    c.globalAlpha = show;
    c.textBaseline = 'middle';
    const spot = (dir: readonly number[]): { x: number; y: number; up: number } | null => {
      const p = this.v.set(dir[0], dir[1], dir[2]).transformDirection(turn);
      const up = p.y;
      p.transformDirection(camera.matrixWorldInverse);
      if (p.z > -0.05) return null;
      const e = camera.projectionMatrix.elements;
      return { x: ((p.x * e[0]) / -p.z + 1) * 0.5 * w, y: (1 - (p.y * e[5]) / -p.z) * 0.5 * h, up };
    };
    const taken: [number, number, number][] = [];
    const write = (text: string, x: number, y: number, size: number): void => {
      c.font = `${size}px "Atkinson Hyperlegible Next Variable", "Atkinson Hyperlegible Next", sans-serif`;
      const long = c.measureText(text).width;
      if (taken.some(([a, b, l]) => Math.abs(b - y) < 17 && x < a + l + 8 && a < x + long + 8)) return;
      taken.push([x, y, long]);
      c.fillText(text, x, y);
    };
    if (g!.sun) {
      const p = spot(g!.sun.dir);
      if (p && p.up > 0) {
        c.strokeStyle = '#fff';
        c.lineWidth = 1.5;
        c.beginPath();
        c.arc(p.x, p.y, 11, 0, 7);
        c.stroke();
        c.fillStyle = '#fff';
        write(g!.sun.name, p.x + 17, p.y, 16);
      }
    }
    c.lineWidth = 1;
    c.strokeStyle = 'rgba(157, 180, 216, 0.5)';
    c.fillStyle = 'rgba(157, 180, 216, 0.95)';
    for (const s of g!.shapes) {
      let [x, y, n] = [0, 0, 0];
      c.beginPath();
      for (const [a, b] of s.lines) {
        const [p, q] = [spot(a), spot(b)];
        if (!p || !q || p.up < 0 || q.up < 0) continue;
        c.moveTo(p.x, p.y);
        c.lineTo(q.x, q.y);
        x += p.x + q.x;
        y += p.y + q.y;
        n += 2;
      }
      c.stroke();
      if (n) write(s.name, x / n + 10, y / n, 14);
    }
    c.fillStyle = 'rgba(226, 229, 235, 0.86)';
    for (const s of g!.stars) {
      const p = spot(s.dir);
      if (p && p.up > 0.1 && p.x > -60 && p.x < w && p.y > 0 && p.y < h) write(s.name, p.x + 9, p.y, 13);
    }
  }

  hide(): void {
    this.canvas.hidden = true;
  }
}
