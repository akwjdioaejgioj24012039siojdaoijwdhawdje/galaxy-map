import { BufferGeometry } from 'three';

/** The same shape with far fewer triangles, for when it covers only a few pixels: corners that lie in one cube of `cell` metres become one. */
export function coarse(g: BufferGeometry, cell: number): BufferGeometry {
  const at = g.attributes.position;
  const first = new Map<string, number>();
  const of = Uint32Array.from({ length: at.count }, (_, i) => {
    const key = `${Math.round(at.getX(i) / cell)},${Math.round(at.getY(i) / cell)},${Math.round(at.getZ(i) / cell)}`;
    const had = first.get(key);
    if (had === undefined) first.set(key, i);
    return had ?? i;
  });
  const out: number[] = [];
  const seen = new Set<string>();
  const n = g.index ? g.index.count : at.count;
  const corner = (i: number): number => of[g.index ? g.index.getX(i) : i];
  for (let i = 0; i < n; i += 3) {
    const t = [corner(i), corner(i + 1), corner(i + 2)];
    if (t[0] === t[1] || t[1] === t[2] || t[0] === t[2]) continue;
    const key = [...t].sort((a, b) => a - b).join();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(...t);
  }
  const far = new BufferGeometry();
  for (const [name, a] of Object.entries(g.attributes)) far.setAttribute(name, a);
  far.setIndex(out);
  far.boundingSphere = g.boundingSphere;
  return far;
}
