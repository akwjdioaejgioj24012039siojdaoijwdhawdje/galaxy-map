import { expect, it } from 'vitest';
import { boxAround } from './houses';
import { lookOf } from './lands';
import type { Feature } from './mvt';
import { grounded, settle, sortOf, stonesOf } from './stones';

const square = (x: number, y: number, r: number): Int32Array => Int32Array.of(x - r, y - r, x + r, y - r, x + r, y + r, x - r, y + r);
const f = (facts: Feature['facts'], ...parts: Int32Array[]): Feature => ({ type: 3, facts, parts });
const box = (w: number, d = w): ReturnType<typeof boxAround> => ({ x: 0, z: 0, w, d, turn: 0 });

it('knows monuments by what the map calls them, and leaves houses alone', () => {
  const sort = (name: string, more: Feature['facts'] = {}, high = 10, w = 20): string | null => sortOf({ '@name': name, ...more }, high, box(w));
  expect(sort('Qutb Minar', {}, 72, 14)).toBe('tower');
  expect(sort('Delhi Gate')).toBe('arch');
  expect(sort('Jama Masjid')).toBe('mosque');
  expect(sort('Humayun’s Tomb')).toBe('tomb');
  expect(sort('天性寺')).toBe('temple');
  expect(sort('', { class: 'church' })).toBe('church');
  expect(sort('Nelson’s Column', {}, 50, 6)).toBe('column');
  for (const name of ['Golden Gate Apartments', 'Temple Bar Hotel', 'Church Street Market', 'Memorial Hospital', 'Arc Towers', '', 'Taj Mahal Hotel']) expect(sort(name), name).toBeNull();
  expect(sort('Old Church', { class: 'apartments' })).toBeNull();
  // as slim as a mast
  expect(sort('', {}, 40, 6)).toBe('column');
  expect(sort('', { num_floors: 12 }, 40, 9)).toBeNull();
  // masts carry no office windows, office towers do
  expect(sort('Delhi TV Tower', {}, 235, 24)).toBe('mast');
  expect(sort('', {}, 120, 20)).toBe('mast');
  expect(sort('', { num_floors: 30 }, 120, 20)).toBeNull();
});

it('parts without a height get one from the others', () => {
  const whole = f({ id: 'a', has_parts: true }, square(0, 0, 50));
  // a body that carries a dome
  expect(settle(whole, [f({}, square(0, 0, 50)), f({ min_height: 20, height: 30 }, square(0, 0, 10))], 1).map((p) => p.facts.height)).toEqual([20, 30]);
  // an arch: the outline once more, over its piers
  expect(settle(whole, [f({}, square(0, 0, 50)), f({ height: 30 }, square(-40, 0, 8)), f({ height: 30 }, square(40, 0, 8)), f({ min_height: 26, height: 38 }, square(0, 0, 50))], 1)).toHaveLength(3);
  // domes stand on the walls
  expect(settle(f({ height: 12 }, square(0, 0, 50)), [f({ roof_shape: 'onion' }, square(0, 0, 10))], 1)[0].facts.min_height).toBe(12);
});

it('nothing hangs in the air', () => {
  expect(grounded([f({ height: 20 }, square(40, 0, 8)), f({ min_height: 45, height: 62 }, square(0, 0, 8)), f({ min_height: 62, height: 84 }, square(0, 0, 5))])!.map((p) => p.facts.min_height)).toEqual([undefined, 0, 62]);
  // nothing but domes: the outline carries them
  expect(grounded([f({ min_height: 12, height: 30 }, square(0, 0, 8))])).toBeNull();
  // a bridge between two piers is fine
  expect(grounded([f({ min_height: 26, height: 38 }, square(0, 0, 50)), f({ height: 27 }, square(-40, 0, 8)), f({ height: 27 }, square(40, 0, 8))])).toBeNull();
});

it('builds every sort without a fault, and says what it has taken over', () => {
  const names = ['Delhi Gate', 'Jama Masjid', 'Shiv Mandir', 'St Mary Church', 'Red Fort', 'War Memorial', 'Safdarjung Tomb', 'Ashoka Pillar', 'Clock Tower'];
  const list = [f({ id: 'h', class: 'house' }, square(200, 200, 20)), ...names.map((n, i) => f({ id: n, '@name': n, ...(i > 6 ? { height: 30 } : {}) }, square(600 + 300 * i, 900, i > 6 ? 8 : 30)))];
  for (const land of ['India', 'Japan', 'France']) {
    const { skip, pack } = stonesOf(list, [], { z: 14, x: 0, y: 8000 }, 2000, lookOf(land), land, 4);
    expect([...skip]).toEqual(names.map((_, i) => i + 1));
    for (const c of pack!.chunks) if (c.own) {
      expect(c.own.pos.every(Number.isFinite)).toBe(true);
      expect(Math.max(...c.own.idx)).toBeLessThan(c.own.pos.length / 3);
      expect(Math.max(...c.own.pos.filter((_, i) => i % 3 === 1))).toBeLessThan(80);
    }
    expect(pack!.boxes.length % 8).toBe(0);
  }
});
