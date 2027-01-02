import { describe, expect, it } from 'vitest';
import { generateSector } from '../gen/sectors';
import { OBJECTS } from '../data/objects';
import type { SystemRecord } from '../data/systems';
import { type Place, placeFromHash, placeToHash, slug } from './shareLink';

const systems = [{ name: 'α Cen' }, { name: 'β Cen' }, { name: 'TRAPPIST-1' }] as SystemRecord[];
const bodies = (): string[] => ['Mars', 'Moon', 'TRAPPIST-1 e', 'ʻOumuamua', '67P/Churyumov–Gerasimenko'];
const round = (p: Place, name = 'A star'): Place | null => {
  const h = placeToHash(p, name, systems)!;
  expect(h).toMatch(/^[a-z0-9-]+$/);
  return placeFromHash(h, systems, bodies);
};

describe('share links', () => {
  it('bring back every kind of star', () => {
    const star = generateSector(70, 0, -3)[2];
    const refs: Place['ref'][] = [
      { kind: 'hyg', index: 32263 },
      { kind: 'system', index: 0 },
      { kind: 'system', index: 1 },
      { kind: 'gaia', id: '5853498713190525696', pos: [-1.234, 0.5, -20123.004], absMagQ: 200, bpRpQ: 0 },
      { kind: 'gen', star },
      ...OBJECTS.map((o) => ({ kind: 'object' as const, id: o.id })),
    ];
    for (const ref of refs) expect(round({ ref })).toEqual({ ref });
  });
  it('bring back the planet, moon or asteroid and standing on it', () => {
    const ref = { kind: 'hyg' as const, index: 0 };
    expect(placeToHash({ ref, body: 'Mars', ground: true }, 'Sol', systems)).toBe('h0-sol--mars--ground');
    for (const body of bodies()) for (const ground of [true, false]) expect(round({ ref, body, ground })).toEqual({ ref, close: true, body, ground });
    expect(round({ ref, close: true })).toEqual({ ref, close: true });
  });
  it('ignore nonsense', () => {
    for (const h of ['', 'home', 'sys-zzz', 'o-nothing', 'gaia-1-2-3', 'gaia-1-a-b-c-1-1', 'gen-0-0-0-5', 'gen-70-0-0-999999', 'gaia-1-1-1-1-999-0']) {
      expect(placeFromHash(h, systems, bodies), h).toBeNull();
    }
    expect(placeFromHash('h0-sol--vulcan', systems, bodies)).toEqual({ ref: { kind: 'hyg', index: 0 } });
    expect(slug('!!')).toBe('x');
  });
});

describe('links to real places', () => {
  const ref = { kind: 'hyg' as const, index: 0 };
  const all = (): string[] => ['Earth', 'Moon', 'Mars'];
  const there = (p: Place): Place | null => placeFromHash(placeToHash(p, 'Sol', [])!, [], all);
  it('remember which place it was, on every world', () => {
    for (const [body, site, ground] of [['Earth', 'paris', true], ['Moon', 'moon-at-apollo-11', false], ['Moon', 'moon-at-apollo-11', true], ['Mars', 'mars-sharp', false], ['Mars', 'mars-olympus', true]] as const) {
      expect(there({ ref, body, site, ground }), site).toEqual({ ref, close: true, body, site, ground });
    }
  });
  it('do not put a place on another world', () => {
    expect(placeFromHash('h0-sol--moon--at-paris', [], all)).toEqual({ ref, close: true, body: 'Moon', ground: false });
    expect(placeFromHash('h0-sol--moon--at-nowhere--ground', [], all)).toEqual({ ref, close: true, body: 'Moon', ground: true });
  });
});
