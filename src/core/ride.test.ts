import { expect, it } from 'vitest';
import { smallBody } from '../data/smallBodies';
import { dayText, julian, planetAt, rideAt } from './ride';

it('rides past the Sun at the speeds that were measured', () => {
  const halley = rideAt(smallBody('Halley’s Comet')!, 0);
  expect(halley.au).toBeCloseTo(0.587, 2);
  expect(halley.kmS).toBeCloseTo(54.5, 0);
  expect(rideAt(smallBody('ʻOumuamua')!, 0).kmS).toBeCloseTo(87.3, 0);
  expect(rideAt(smallBody('3I/ATLAS')!, 0).kmS).toBeCloseTo(68.3, 0);
  expect(rideAt(smallBody('Halley’s Comet')!, 400).au).toBeGreaterThan(3);
});
it('knows the day and where the Earth is', () => {
  expect(dayText(julian('2061-07-28'))).toBe('28 July 2061');
  // in March the Sun is seen toward the equinox, so the Earth is on the other side
  const [x, , z] = planetAt('Earth', julian('2026-03-20'));
  expect(x).toBeLessThan(-0.98);
  expect(Math.abs(z)).toBeLessThan(0.05);
});
