// @ts-expect-error the tests run in Node, the page doesn't
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { decodeHyg } from '../data/decode';
import type { HygNameEntry } from '../data/hyg';
import { setYears, starAt, whenText } from '../core/time';
import { SHAPES } from '../data/constellationShapes';
import { Constellations } from './constellations';

const file = (name: string): ArrayBuffer => new Uint8Array(readFileSync(`public/data/${name}`)).buffer;
const stars = { ...decodeHyg(file('hyg_stars.bin')), vel: new Int16Array(file('hyg_motion.bin')) };
const meta = JSON.parse(readFileSync('public/data/hyg_meta.json', 'utf8')) as { names: [number, string, string, string][] };
const names = new Map<number, HygNameEntry>(meta.names.map(([i, name, altNames, spect]) => [i, { name, altNames, spect }]));

it('finds every star of every shape', () => {
  const c = new Constellations(names, stars);
  const lines = SHAPES.flatMap((s) => s.lines).reduce((n, l) => n + l.length - 1, 0);
  for (const g of c.group.children) expect((g as unknown as { geometry: { attributes: { position: { count: number } } } }).geometry.attributes.position.count).toBe(2 * lines);
  // the Big Dipper is in the northern sky, away from the galaxy's plane
  expect(c.direction('Big Dipper').y).toBeGreaterThan(0.7);
});

it('brings the Alpha Centauri stars closest in about 28,000 years', () => {
  const i = [...names].find(([, n]) => n.name === 'Proxima Centauri')![0];
  const far = (y: number): number => {
    setYears(y);
    const d = starAt(stars.pos, stars.vel, i, new Vector3()).length() * 3.2616;
    setYears(0);
    return d;
  };
  expect(far(0)).toBeCloseTo(4.24, 1);
  expect(far(27_000)).toBeCloseTo(3.1, 1);
  expect(far(60_000)).toBeGreaterThan(4);
});

it('says when', () => {
  expect([whenText(0), whenText(50_000), whenText(-1200)]).toEqual(['Today', '50,000 years from now', '1,200 years ago']);
});
