import { describe, expect, it } from 'vitest';
import { AU_KM, far, inSky, jdOf, KM_S, planetPlace, voyage, type P3 } from './voyage';
import { JourneyClock } from './journeyClock';
import { SPACECRAFT } from '../data/spacecraft';

const apart = (a: P3, b: P3): number => far([a[0] - b[0], a[1] - b[1], a[2] - b[2]]);
/** km³/s² */
const PULL: Record<string, number> = { Jupiter: 1.26687e8, Saturn: 3.7931e7, Uranus: 5.794e6, Neptune: 6.8365e6 };

describe.each(['Voyager 1', 'Voyager 2'] as const)('the route of %s', (name) => {
  const v = voyage(name);
  it('starts at the Earth and ends where it is today, at the speed it has', () => {
    expect(apart(v.at(v.start), planetPlace('Earth', v.start))).toBeLessThan(1e-6);
    const { ra, dec, au, kmS } = SPACECRAFT.find((c) => c.name === name)!.craft.away!;
    const [a, d, r] = inSky(v.at(v.end));
    expect(a).toBeCloseTo(ra, 1);
    expect(d).toBeCloseTo(dec, 1);
    expect(r).toBeCloseTo(au, 1);
    expect(Math.abs(v.lastSpeed - kmS)).toBeLessThan(0.2);
  });
  it('is bent by each planet as much as that planet can bend it', () => {
    v.bends.forEach((b, i) => {
      expect(apart(v.at(b.jd), planetPlace(b.planet, b.jd)) * AU_KM).toBeCloseTo(b.km, -2);
      const speed = ((far(b.vin) + far(b.vout)) / 2) * KM_S;
      const most = (2 * Math.asin(1 / (1 + (b.km * speed ** 2) / PULL[b.planet])) * 180) / Math.PI;
      expect(Math.abs(v.turned(i) - most)).toBeLessThan(2);
    });
  });
  it('has no jumps', () => {
    const m = v.moments();
    for (let i = 1; i < m.length; i++) expect((apart(v.at(m[i]), v.at(m[i - 1])) / (m[i] - m[i - 1])) * KM_S).toBeLessThan(60);
  });
});

it('was as far out as was measured when the wind from the Sun stopped', () => {
  expect(far(voyage('Voyager 1').at(jdOf('2012-08-25T00:00:00Z')))).toBeCloseTo(121.6, 0);
  expect(far(voyage('Voyager 2').at(jdOf('2018-11-05T00:00:00Z')))).toBeCloseTo(119, 0);
});

it('the clock creeps past the stops and never runs back', () => {
  const c = new JourneyClock([{ jd: 0, pace: 0.02, stay: 1 }, { jd: 600, pace: 0.1, stay: 2 }, { jd: 17_000, pace: 100, stay: 0 }], [20, 22]);
  expect(c.when(0)).toBe(0);
  expect(c.when(20)).toBeCloseTo(600, 3);
  expect(c.when(42)).toBeCloseTo(17_000, 0);
  expect(c.when(21) - c.when(20)).toBeCloseTo(0.1, 3);
  let last = -1;
  for (let t = 0; t <= 42; t += 0.1) {
    expect(c.when(t)).toBeGreaterThan(last);
    last = c.when(t);
  }
  expect(c.when(c.second(300))).toBeCloseTo(300, 1);
});
