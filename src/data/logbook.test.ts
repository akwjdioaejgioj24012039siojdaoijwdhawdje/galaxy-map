import { describe, expect, it } from 'vitest';
import { Logbook, placeId, readVisit, type Visit } from './logbook';

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const mars = { id: 'h0-sol--mars', name: 'Mars', what: 'Planet of the Sun', invented: false, landed: false };

describe('Logbook', () => {
  it('uses one entry for a place, its close-up and its ground', () => {
    expect(placeId('h0-sol--mars--ground')).toBe('h0-sol--mars');
    expect(placeId('o-cyg-x1--view')).toBe('o-cyg-x1');
  });
  it('remembers visits, landings, names and favourites after a reload', () => {
    const m = memory();
    const a = new Logbook(m);
    expect(a.arrive(mars, 1)).toBe(true);
    expect(a.arrive({ ...mars, landed: true }, 2)).toBe(false);
    a.arrive(mars, 3);
    a.change(mars.id, { own: '  Red   home ', fav: true }, 4);
    const v = new Logbook(m).get(mars.id)!;
    expect(v).toMatchObject({ landed: true, own: 'Red home', fav: true, first: 1, last: 3 });
  });
  it('keeps the newest copy when two devices differ, and does not bring back removed places', () => {
    const a = new Logbook(memory());
    a.arrive(mars, 10);
    a.change(mars.id, { gone: true }, 20);
    const old = readVisit({ ...mars, own: 'Old', edited: 15 })!;
    const saved: Visit[] = [];
    a.join({ save: (v) => void saved.push(v) }, [old]);
    expect(a.all).toHaveLength(0);
    expect(saved.map((v) => v.gone)).toEqual([true]);
    a.merge([{ ...old, edited: 30 }]);
    expect(a.get(mars.id)!.own).toBe('Old');
  });
  it('knows places that were once written down as the world they are on', () => {
    expect(readVisit({ ...mars, id: 'h0-sol--earth--at-paris', name: 'Earth', own: 'Tower' })).toMatchObject({ name: 'Paris, Eiffel Tower', what: 'Real place on Earth', own: 'Tower' });
    expect(readVisit({ ...mars, id: 'h0-sol--moon--at-moon-at-apollo-11', name: 'Moon' })).toMatchObject({ name: 'Apollo 11', what: 'Real place on the Moon' });
  });
  it('drops malformed entries', () => {
    expect(readVisit({ id: '../x', name: 'a' })).toBeNull();
    expect(readVisit(null)).toBeNull();
    const broken = memory();
    broken.setItem('galaxy-map.log', '{oops');
    expect(new Logbook(broken).all).toEqual([]);
  });
});
