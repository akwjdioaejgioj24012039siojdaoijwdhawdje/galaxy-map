// @ts-expect-error node's own module, only here in the tests
import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { loadCity } from './city';
import { HOUSE_FACTS, townOf, type Kit } from './houses';
import { lookOf } from './lands';
import { readTile } from './mvt';
import { packed } from './pack';

const code = new Uint8Array(readFileSync('src/live/city.wasm'));
const dir = 'src/live/fixtures';
const row: Kit = { shape: 1, x: 10, z: -20, turn: 1, w: 9, h: 5, d: 7, top: 2, wall: [200, 190, 180], seed: 0.4, roof: [120, 80, 60], kind: 16 };

const near = (what: string, a: ArrayLike<number>, b: ArrayLike<number>, by: number): void => {
  expect(a.length, what).toBe(b.length);
  let worst = 0;
  let at = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > worst) [worst, at] = [Math.abs(a[i] - b[i]), i];
  expect(worst, `${what} at ${at}: ${a[at]} and ${b[at]}`).toBeLessThanOrEqual(by);
};

const covered = ({ pos, idx }: { pos: Float32Array; idx: Uint32Array }): number => {
  let all = 0;
  const p = (i: number, k: number): number => pos[idx[i] * 3 + k];
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b] = [0, 1].map((n) => [0, 1, 2].map((k) => p(i + 1 + n, k) - p(i, k)));
    all += Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]) / 2;
  }
  return all;
};

it.each(readdirSync(dir) as string[])('Rust builds the same houses as TypeScript: %s', async (name) => {
  const tile = new Uint8Array(readFileSync(`${dir}/${name}`));
  const build = (await loadCity(code))!;
  expect(build).not.toBeNull();
  for (const [land, plain, split] of [['France', false, 4], ['Japan', true, 2], ['India', false, 4]] as const) {
    const look = lookOf(land);
    const l = readTile(tile, { building: HOUSE_FACTS, building_part: HOUSE_FACTS });
    const a = packed(townOf(l.building ?? [], l.building_part ?? [], 1850, look, plain), 1850, look, split, [row]);
    const b = build(tile, 1850, look, plain, split, [row])!;
    expect(b.chunks.length).toBe(a.chunks.length);
    near('boxes', b.boxes, a.boxes, 0.001);
    near('rings', b.rings, a.rings, 0);
    a.chunks.forEach((c, i) => {
      const d = b.chunks[i];
      expect(d.kits.map((k) => [k.shape, k.n])).toEqual(c.kits.map((k) => [k.shape, k.n]));
      c.kits.forEach((k, j) => {
        near('place', d.kits[j].place, k.place, 0.001);
        near('size', d.kits[j].size, k.size, 0.001);
        near('wall', d.kits[j].wall, k.wall, 1);
        near('roof', d.kits[j].roof, k.roof, 1);
      });
      expect(!d.own).toBe(!c.own);
      if (!c.own || !d.own) return;
      near('corners', d.own.pos, c.own.pos, 0.001);
      near('windows', d.own.wall, c.own.wall, 0.002);
      near('sides', d.own.face, c.own.face, 1);
      near('paint', d.own.paint, c.own.paint, 1);
      near('spans', d.own.spans, c.own.spans, 0.001);
      // the two cut flat roofs into triangles each in its own way, but cover the same ground
      const [x, y] = [covered(d.own), covered(c.own)];
      expect(Math.abs(x - y) / y).toBeLessThan(0.004);
    });
  }
});

it('a broken tile or file stops nothing', async () => {
  const build = (await loadCity(code))!;
  expect(build(Uint8Array.of(26, 200, 1, 9, 9), 1850, lookOf('France'), false, 4, [])?.boxes.length).toBe(0);
  expect(build(new Uint8Array(0), 1850, lookOf('France'), false, 4, [])?.chunks.length).toBe(16);
  expect(await loadCity(new Uint8Array(4))).toBeNull();
});
