import { describe, expect, it } from 'vitest';
import { Group, Mesh, Vector3 } from 'three';
import { aimAt, topSpeed, toughness } from './cruise';
import type { Target } from './smash';

const world = (name: string, at: [number, number, number], size: number): Target => {
  const group = new Group();
  group.position.set(...at);
  return { name, slot: 0, moon: '', obj: { group, body: new Mesh() }, size };
};
const from = new Vector3();
const ahead = new Vector3(0, 0, -1);

describe('the laser', () => {
  it('hits the nearest world, on the side that faces you', () => {
    const hit = aimAt(from, ahead, [world('far', [0, 0, -20], 1), world('near', [0, 0, -5], 1)], () => false)!;
    expect(hit.t.name).toBe('near');
    expect(hit.hit.z).toBeCloseTo(-4);
  });
  it('is drawn to the edge of a world it would just miss, but not across half the sky', () => {
    expect(aimAt(from, ahead, [world('a', [1.1, 0, -5], 1)], () => false)?.hit.distanceTo(new Vector3(1.1, 0, -5))).toBeCloseTo(1);
    expect(aimAt(from, ahead, [world('a', [2, 0, -5], 1)], () => false)).toBeNull();
    expect(aimAt(from, ahead, [world('a', [0, 0, 5], 1)], () => false)).toBeNull();
  });
  it('goes through what is gone', () => {
    expect(aimAt(from, ahead, [world('a', [0, 0, -5], 1), world('b', [0, 0, -9], 1)], (n) => n === 'a')?.t.name).toBe('b');
  });
  it('takes longer for big worlds', () => {
    expect(toughness(1, 0.3)).toBeGreaterThan(toughness(0.3, 0.3));
    expect(toughness(0.001, 0.3)).toBeGreaterThan(1);
  });
});
describe('its speed', () => {
  it('falls near a world but never to nothing', () => {
    expect(topSpeed(10, 0.03)).toBeGreaterThan(topSpeed(0.2, 0.03));
    expect(topSpeed(0, 0.03)).toBeGreaterThan(0);
  });
});
