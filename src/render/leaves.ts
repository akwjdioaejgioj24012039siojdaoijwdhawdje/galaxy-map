import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, type Texture } from 'three';
import { mulberry32 } from '../gen/rng';

/** Pictures of twigs full of leaves, drawn once: a tree is some hundred cards with one of them. Quarters of the sheet: two broadleaved twigs, a palm frond
 *  and a fir twig. White where a leaf is, with its veins and shade; see-through elsewhere. */
export const LEAF = { broad: [0, 1], frond: 2, fir: 3 } as const;
const SIZE = 512;
const Q = SIZE / 2;
let sheet: Texture | null = null;

export function leafSheet(): Texture {
  if (sheet) return sheet;
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d')!;
  const r = mulberry32(4242);
  const grey = (v: number): string => `rgb(${v * 255},${v * 255},${v * 255})`;
  const leaf = (x: number, y: number, a: number, long: number, wide: number, tone: number): void => {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(long * 0.25, -wide, long * 0.7, -wide * 0.8, long, 0);
    g.bezierCurveTo(long * 0.7, wide * 0.8, long * 0.25, wide, 0, 0);
    g.fillStyle = grey(tone);
    g.fill();
    // one half in shade, and the vein between them
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(long * 0.25, wide, long * 0.7, wide * 0.8, long, 0);
    g.closePath();
    g.fillStyle = `rgba(0,0,0,0.2)`;
    g.fill();
    g.strokeStyle = `rgba(255,255,255,0.35)`;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(long * 0.9, 0);
    g.stroke();
    g.restore();
  };
  const quarter = (k: number, paint: () => void): void => {
    g.save();
    g.translate((k % 2) * Q, Math.floor(k / 2) * Q);
    g.beginPath();
    g.rect(2, 2, Q - 4, Q - 4);
    g.clip();
    paint();
    g.restore();
  };
  for (const k of LEAF.broad)
    quarter(k, () => {
      // darker leaves behind, brighter ones before them
      for (let i = 0; i < 84; i++) {
        const [a, d] = [r() * 6.283, Math.sqrt(r()) * Q * 0.36];
        const t = i / 84;
        leaf(Q / 2 + Math.cos(a) * d, Q / 2 + Math.sin(a) * d, a + (r() - 0.5) * 2.4, (k ? 34 : 26) * (0.75 + 0.5 * r()), (k ? 9 : 11) * (0.8 + 0.4 * r()), 0.42 + 0.5 * t + 0.08 * r());
      }
    });
  quarter(LEAF.frond, () => {
    g.strokeStyle = grey(0.7);
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(4, Q / 2);
    g.lineTo(Q - 8, Q / 2);
    g.stroke();
    for (let i = 0; i < 46; i++) {
      const t = i / 46;
      const long = Q * 0.5 * Math.sin(Math.PI * Math.min(1, 0.16 + 0.8 * t)) ** 0.7;
      for (const s of [-1, 1]) leaf(8 + t * (Q - 30), Q / 2, s * (1.15 - 0.55 * t) + (r() - 0.5) * 0.12, long, 4.2, 0.62 + 0.36 * r());
    }
  });
  quarter(LEAF.fir, () => {
    for (let i = 0; i < 420; i++) {
      const t = r();
      const s = r() < 0.5 ? -1 : 1;
      const out = Q * 0.42 * (1 - t * 0.75) * r();
      const [x, y] = [10 + t * (Q - 40) + out * 0.5, Q / 2 + s * out];
      leaf(x, y, s * (0.5 + 0.5 * r()), 30, 2.6, 0.4 + 0.55 * r());
    }
  });
  const t = new CanvasTexture(c);
  t.colorSpace = NoColorSpace;
  t.flipY = false;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = 4;
  t.premultiplyAlpha = false;
  return (sheet = t);
}
