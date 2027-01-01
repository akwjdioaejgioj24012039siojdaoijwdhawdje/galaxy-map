import { heightOf, type Kit } from './houses';
import type { Look } from './lands';
import type { Feature } from './mvt';

/** From afar the map only comes with the larger houses. The small ones in between are made up here: rows along the real streets, where the map says
 *  that people live. They give way to the real ones when you come near. */

const HOMELY = new Set(['residential', 'living_street', 'unclassified', 'tertiary', 'secondary']);
const MOST = 6000;
const SETBACK = 9; // from the middle of the street to the front of a house

/** `free`: may something stand on this spot, metres from the middle of the tile? */
export function rowsOf(segments: readonly Feature[], size: number, look: Look, free: (x: number, z: number) => boolean): Kit[] {
  const k = size / 4096;
  const ways: [number, number, number, number][] = [];
  let long = 0;
  for (const f of segments) {
    if (f.type !== 2 || !HOMELY.has(String(f.facts.class)) || /is_tunnel|is_bridge/.test(String(f.facts.road_flags ?? ''))) continue;
    for (const r of f.parts)
      for (let i = 2; i < r.length; i += 2) {
        const w: (typeof ways)[number] = [r[i - 2] * k - size / 2, r[i - 1] * k - size / 2, r[i] * k - size / 2, r[i + 1] * k - size / 2];
        ways.push(w);
        long += Math.hypot(w[2] - w[0], w[3] - w[1]);
      }
  }
  const dense = look.paved;
  const pitch = Math.min(70, Math.max(13 + 5 * (1 - dense), (2 * long) / MOST));
  const out: Kit[] = [];
  const N = Math.ceil(size / 8);
  const taken = new Uint8Array(N * N);
  const cell = (x: number, z: number): number => Math.floor((z / size + 0.5) * N) * N + Math.floor((x / size + 0.5) * N);
  const own = (x: number, z: number, n: number): number => Math.abs(Math.sin(Math.round(x) * 12.9898 + Math.round(z) * 78.233 + n * 37.7) * 43758.5453) % 1;
  for (const [x0, z0, x1, z1] of ways) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 8) continue;
    const [ux, uz] = [(x1 - x0) / len, (z1 - z0) / len];
    const n = Math.max(1, Math.round(len / pitch));
    for (let i = 0; i < n; i++)
      for (const side of [-1, 1]) {
        const s = ((i + 0.5) / n) * len;
        const [a, b, c] = [own(x0 + s * ux, z0 + s * uz, side), own(x0 + s * ux, z0 + s * uz, side + 5), own(x0 + s * ux, z0 + s * uz, side + 9)];
        const w = Math.min(len, (len / n) * (0.62 + 0.3 * dense + 0.06 * a));
        const d = Math.min(w * 1.3, 9 + 4 * b);
        const off = side * (SETBACK + d / 2 + 3 * c * (1 - dense));
        const [x, z] = [x0 + s * ux - uz * off, z0 + s * uz + ux * off];
        if (Math.abs(x) > size / 2 - 1 || Math.abs(z) > size / 2 - 1) continue;
        const at = cell(x, z);
        if (taken[at]) continue;
        const [hx, hz] = [(w / 2) * ux, (w / 2) * uz];
        if (!free(x, z) || !free(x + hx, z + hz) || !free(x - hx, z - hz)) continue;
        for (let t = -w / 2; t <= w / 2; t += 6) taken[Math.min(N * N - 1, Math.max(0, cell(x + t * ux, z + t * uz)))] = 1;
        const h = heightOf({}, Math.min(200, w * d), 0.35 + 0.35 * dense, look, a);
        const pitched = h < 13 && b < look.style.pitched;
        const ridge = pitched ? Math.min(5, look.steep * d) : 0;
        const wall = look.style.houses[Math.floor(c * look.style.houses.length)];
        out.push({ shape: pitched ? 0 : 3, x, z, turn: Math.atan2(-uz, ux), w, h, d, top: pitched ? ridge : 1, wall, seed: a, roof: pitched ? look.tiles[Math.floor(b * look.tiles.length)] : [146, 142, 136], kind: 0 });
      }
  }
  return out;
}
