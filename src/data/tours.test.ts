import { describe, expect, it } from 'vitest';
import { hasCloseUp, objectById } from './objects';
import { stay, TOURS } from './tours';

describe('tours', () => {
  it('only go to places that are there', () => {
    for (const t of TOURS)
      for (const s of t.stops) {
        const p = s.place;
        if (p.kind === 'object' || p.kind === 'close' || p.kind === 'through') {
          const o = objectById(p.id);
          expect(o, p.id).toBeDefined();
          if (p.kind === 'close') expect(hasCloseUp(o!), p.id).toBe(true);
          if (p.kind === 'through') expect(o!.type).toBe('nebula');
        }
      }
  });
  it('leave time to read, and to watch a star explode', () => {
    for (const s of TOURS.flatMap((t) => t.stops)) {
      const words = s.text.split(' ').length;
      const time = stay(s) + (s.place.kind === 'through' ? 24 : 0);
      expect(time / words, s.title).toBeGreaterThan(0.25);
      if (s.place.kind === 'end') expect(stay(s)).toBeGreaterThan(40);
    }
  });
});
