// Scene unit = 1 pc, origin = Sun. Galactic (x,y,z) -> scene (X=x, Y=z, Z=-y).
// IAU J2000 equatorial -> galactic rotation matrix (same constants as pipeline/coords.py).
const M = [
  [-0.0548755604162154, -0.873437090234885, -0.4838350155487132],
  [0.4941094278755837, -0.4448296299600112, 0.7469822444972189],
  [-0.8676661490190047, -0.1980763734312015, 0.4559837761750669],
];

export const GALACTIC_CENTER_SCENE: [number, number, number] = [8178, 20.8, -0];

export function equatorialToScene(
  raDeg: number,
  decDeg: number,
  distPc: number,
): [number, number, number] {
  const ra = (raDeg * Math.PI) / 180;
  const dec = (decDeg * Math.PI) / 180;
  const e = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
  const g = M.map((r) => (r[0] * e[0] + r[1] * e[1] + r[2] * e[2]) * distPc);
  return [g[0] + 0, g[2] + 0, -g[1] + 0];
}

/** The same direction and length in equatorial axes (x to RA 0, z to the north pole). */
export function sceneToEquatorial(x: number, y: number, z: number): [number, number, number] {
  return [0, 1, 2].map((k) => M[0][k] * x - M[1][k] * z + M[2][k] * y) as [number, number, number];
}
