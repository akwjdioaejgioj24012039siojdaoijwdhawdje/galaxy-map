import { describe, expect, it } from 'vitest';
import type { Solid } from '../data/places';
import { Blocks } from './city';
import { Bricks } from './cityMesh';
import { touchUp } from './landmarks';
import { monuments } from './monuments';

const stand = (id: string): Blocks => {
  const blocks = new Blocks();
  for (const s of monuments(id, new Bricks(), [], () => 0)) blocks.add(s, 0);
  return blocks;
};
const box = (x: number, z: number, half: number, top: number, kind: number): Solid =>
  ({ rings: [new Float32Array([x - half, z - half, x + half, z - half, x + half, z + half, x - half, z + half])], low: 0, top, kind, roof: 0, roofHeight: 0, wall: 0, cover: 0 }) as Solid;

describe('what you bump into', () => {
  it('at the Opera House: halls, restaurant and steps, but not the air beside them', () => {
    const b = stand('sydney');
    expect(b.top(-39, 10)).toBeGreaterThan(40);
    expect(b.top(-60.5, 61)).toBeGreaterThan(14);
    expect(b.top(-95, 40)).toBeLessThan(1);
    const [top, foot] = [b.top(-30, 84), b.top(-36, 112)];
    expect(top).toBeGreaterThan(foot);
    expect(foot).toBeGreaterThan(0);
  });
  it('at the Taj Mahal: terrace, tomb, dome and the tank in the garden', () => {
    const b = stand('agra');
    expect(b.top(30, 35)).toBeCloseTo(5.4);
    expect(b.top(-1.3, -3.6)).toBeGreaterThan(55);
    expect(b.top(10, 204)).toBeCloseTo(1.3);
    expect(b.top(-1.3, 60)).toBeLessThan(1);
  });
  it('leaves out the blocks the map has for Tokyo Tower, and only those', () => {
    const [tower, kiosk, next] = [box(4, 1, 30, 150, 2), box(15, 57, 4, 7, 0), box(150, 20, 20, 90, 2)];
    expect(touchUp('tokyo', [tower, kiosk, next], [0, 0])).toEqual([kiosk, next]);
  });
});
