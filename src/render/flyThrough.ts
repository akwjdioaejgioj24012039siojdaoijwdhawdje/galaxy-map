import { CatmullRomCurve3, Vector3 } from 'three';
import type { NebulaLook, SkyObject } from '../data/objects';
import { nebulaAxes } from './nebula';

/** Through the middle, past the brightest part and out at the far side, looking back at the end. In radii. */
const THROUGH: NonNullable<NebulaLook['way']> = [
  [[0, 0.1, 2.7], [0, 0, 0]],
  [[0.32, 0.14, 1.35], [0, 0, 0]],
  [[0.3, 0.1, 0.5], [-0.1, 0, -0.6]],
  [[0.02, 0.12, -0.12], [-0.45, 0.05, -1]],
  [[-0.42, 0.22, -0.62], [-0.9, 0.1, -0.7]],
  [[-1.05, 0.3, -0.55], [-0.9, 0.05, 0.3]],
  [[-1.5, 0.35, 0.35], [-0.2, 0, 0.1]],
];

/** The same way, joined smoothly to where the camera is now. */
export function joinFrom(way: ReturnType<typeof flyThrough>, eye0: Vector3, look0: Vector3, share = 0.16): ReturnType<typeof flyThrough> {
  return (t, eye, look) => {
    way(t, eye, look);
    const s = Math.min(1, t / share);
    const k = 1 - s * s * (3 - 2 * s);
    eye.lerp(eye0, k);
    look.lerp(look0, k);
  };
}

/** The way through a nebula for Controls.follow(). */
export function flyThrough(o: SkyObject): (t: number, eye: Vector3, look: Vector3) => void {
  const [x, y, z] = nebulaAxes(o);
  const middle = new Vector3(...o.pos);
  const out = (p: readonly number[]): Vector3 => new Vector3().addScaledVector(x, p[0]).addScaledVector(y, p[1]).addScaledVector(z, p[2]);
  const way = o.look?.way ?? THROUGH;
  const eyes = new CatmullRomCurve3(way.map((w) => out(w[0])), false, 'centripetal');
  const looks = new CatmullRomCurve3(way.map((w) => out(w[1])), false, 'centripetal');
  return (t, eye, look) => {
    // sets off and arrives gently, steady in between
    const e = t < 0.12 ? (t * t) / 0.24 : t > 0.88 ? 0.88 - (1 - t) ** 2 / 0.24 : t - 0.06;
    const s = Math.min(1, Math.max(0, e / 0.88));
    eyes.getPoint(s, eye).multiplyScalar(o.radiusPc!).add(middle);
    looks.getPoint(s, look).multiplyScalar(o.radiusPc!).add(middle);
  };
}
