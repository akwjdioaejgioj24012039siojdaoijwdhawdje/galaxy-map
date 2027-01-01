// @ts-expect-error the tests run in Node, the page doesn't
import { readFileSync } from 'node:fs';
// @ts-expect-error the same
import { gzipSync } from 'node:zlib';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { EARTH_KM, earthTurn, elementsAt, GROUPS, loadSatellites, placeOn, plainName, sunAt, type Satellites } from './satellites';
import { smallBodyAt } from './smallBodies';
import { SPACECRAFT } from './spacecraft';

let s: Satellites;
beforeAll(async () => {
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify(gzipSync(readFileSync('public/data/satellites.json')).toString('base64'))));
  s = await loadSatellites();
});
const height = (i: number, days: number): number => {
  const e = elementsAt(s, i, days);
  return (Math.hypot(...placeOn(e, e[4])) - 1) * EARTH_KM;
};

describe('satellites', () => {
  it('holds most of what is tracked, all above the ground', () => {
    expect(s.count).toBeGreaterThan(17000);
    expect(new Set(s.group).size).toBe(GROUPS.length);
    expect(s.names).toHaveLength(s.count);
    let low = 0;
    for (let i = 0; i < s.count; i++) if (height(i, 0.3) < 100) low++;
    expect(low).toBe(0);
  });
  it('knows the space station, and where every GPS-like and TV satellite belongs', () => {
    const iss = s.names.indexOf('International Space Station');
    for (const d of [0, 0.02, 1, 30]) expect(height(iss, d)).toBeGreaterThan(395), expect(height(iss, d)).toBeLessThan(440);
    const high = s.group.findIndex((g) => g === 3);
    expect(height(high, 0)).toBeGreaterThan(30000);
  });
  it('writes names as people would', () => {
    expect(plainName('STARLINK-1007')).toBe('Starlink-1007');
    expect(plainName('FENGYUN 1C DEB')).toBe('Piece of Fengyun 1C');
    expect(plainName('SL-16 R/B')).toBe('Rocket (SL-16)');
  });
  it('puts the Sun over the right place', () => {
    // midsummer: high in the north; noon in Greenwich: over Greenwich
    expect(sunAt(Date.UTC(2026, 5, 21, 8))[1]).toBeCloseTo(Math.sin((23.44 * Math.PI) / 180), 3);
    const t = Date.UTC(2026, 3, 15, 12);
    const [x, , z] = sunAt(t);
    const off = Math.atan2(-z, x) - earthTurn(t);
    expect(Math.abs(Math.atan2(Math.sin(off), Math.cos(off)))).toBeLessThan(0.02);
  });
});

describe('spacecraft', () => {
  it('are where they are said to be', () => {
    const v1 = SPACECRAFT.find((c) => c.name === 'Voyager 1')!;
    const [x, y, z] = smallBodyAt(v1, 0);
    expect(Math.hypot(x, y, z)).toBeCloseTo(172.8, 1);
    expect((Math.asin(y / 172.8) * 180) / Math.PI).toBeCloseTo(35, 0); // above the planets' plane
    expect(Math.hypot(...smallBodyAt(v1, 365.25)) - 172.8).toBeCloseTo(3.57, 1);
    const v2 = SPACECRAFT.find((c) => c.name === 'Voyager 2')!;
    expect((Math.asin(smallBodyAt(v2, 0)[1] / 144.8) * 180) / Math.PI).toBeCloseTo(-38.5, 0);
  });
});
