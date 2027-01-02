import { describe, expect, it } from 'vitest';
import { buildIndex, expandQuery, normalizeQuery, parseGaiaQuery, refKey, search, searchEntries, type IndexEntry, type StarRef } from './search';
import type { HygNameEntry } from '../data/hyg';
import type { SystemRecord } from '../data/systems';

const hyg = (index: number): StarRef => ({ kind: 'hyg', index });

// a small slice shaped like the real index: proper names, catalog ids (Bayer, Flamsteed, Gliese, HD, HIP), systems
const ENTRIES: IndexEntry[] = [
  { key: 'Sol', label: 'Sol', ref: hyg(0), rank: 0 },
  { key: 'Sirius', label: 'Sirius', ref: hyg(29786), rank: 0 },
  { key: 'Alpha CMa', label: 'Sirius', ref: hyg(29786), rank: 1 },
  { key: '9 CMa', label: 'Sirius', ref: hyg(29786), rank: 1 },
  { key: 'Gliese 244A', label: 'Sirius', ref: hyg(29786), rank: 1 },
  { key: 'HD 48915', label: 'Sirius', ref: hyg(29786), rank: 1 },
  { key: 'HIP 32349', label: 'Sirius', ref: hyg(29786), rank: 1 },
  { key: 'Alpha CMi', label: 'Procyon', ref: hyg(37173), rank: 1 },
  { key: 'Procyon', label: 'Procyon', ref: hyg(37173), rank: 0 },
  { key: 'Sirrah', label: 'Alpheratz', ref: hyg(677), rank: 1 },
  { key: 'Rigil Kentaurus', label: 'Rigil Kentaurus', ref: hyg(65262), rank: 0 },
  { key: 'Alpha1 Cen', label: 'Rigil Kentaurus', ref: hyg(65262), rank: 1 },
  { key: 'Toliman', label: 'Toliman', ref: hyg(65259), rank: 0 },
  { key: 'Alpha2 Cen', label: 'Toliman', ref: hyg(65259), rank: 1 },
  { key: 'Alpha Centauri', label: 'Alpha Centauri', ref: { kind: 'system', index: 2 }, rank: 0 },
  { key: 'HD 209458', label: 'HD 209458', ref: hyg(99063), rank: 0 },
  { key: 'HD 209458 b', label: 'HD 209458', ref: hyg(99063), rank: 0 },
  { key: 'HD 20945', label: 'HD 20945', ref: hyg(1234), rank: 1 },
  { key: 'Gliese 581', label: 'Gliese 581', ref: { kind: 'system', index: 7 }, rank: 0 },
  { key: 'Earth', label: 'Earth', body: 'Earth', ref: hyg(0), rank: 0 },
];

describe('normalizeQuery', () => {
  it('lower-cases and strips spaces and punctuation', () => {
    expect(normalizeQuery('  SIRIUS ')).toBe('sirius');
    expect(normalizeQuery('HD 209458')).toBe(normalizeQuery('HD209458'));
    expect(normalizeQuery('Gliese 244-A.')).toBe('gj244a');
  });
  it('maps greek letters and their short forms to one token', () => {
    expect(normalizeQuery('alpha cma')).toBe(normalizeQuery('alp CMa'));
    expect(normalizeQuery('Alpha1 Cen')).toBe(normalizeQuery('alp1 cen'));
    expect(normalizeQuery('Beta Ori')).toBe(normalizeQuery('bet ori'));
  });
  it('treats gliese / gl / gj alike', () => {
    expect(normalizeQuery('Gliese 581')).toBe('gj581');
    expect(normalizeQuery('GL 581')).toBe('gj581');
    expect(normalizeQuery('gj581')).toBe('gj581');
  });
  it('folds accents', () => {
    expect(normalizeQuery('Ácamar')).toBe('acamar');
  });
});

describe('search', () => {
  const index = buildIndex(ENTRIES);
  const first = (q: string) => search(index, q)[0];

  it('finds Sirius first for the different spellings', () => {
    for (const q of ['sirius', 'SIRIUS ', 'alpha cma', 'alp cma', 'Alpha  CMa', 'gl 244a', 'hip32349']) {
      const r = first(q);
      expect(r, q).toBeDefined();
      expect(r.ref, q).toEqual(hyg(29786));
      expect(r.label, q).toBe('Sirius');
    }
  });

  it('returns nothing for empty, blank or unmatched queries', () => {
    expect(search(index, '')).toEqual([]);
    expect(search(index, '   ')).toEqual([]);
    expect(search(index, '...')).toEqual([]);
    expect(search(index, 'zzzz')).toEqual([]);
  });

  it('ranks exact, then prefix, then substring, and dedupes by star', () => {
    const r = search(index, 'HD209458');
    expect(r[0].ref).toEqual(hyg(99063));
    expect(r.filter((x) => x.ref.kind === 'hyg' && x.ref.index === 99063)).toHaveLength(1);
    const p = search(index, 'hd20945');
    expect(p[0].ref).toEqual(hyg(1234)); // exact beats the longer prefix matches
    expect(p.map((x) => x.label)).toContain('HD 209458');
    // substring: "centauri" is inside "alphacentauri"
    expect(search(index, 'centauri')[0].label).toBe('Alpha Centauri');
  });

  it('prefers proper names over catalog ids among prefix matches', () => {
    const r = search(index, 'si');
    expect(r[0].label).toBe('Sirius');
  });

  it('finds the system for "alpha centauri" and both components for "alpha cen"', () => {
    expect(first('alpha centauri').ref).toEqual({ kind: 'system', index: 2 });
    const labels = search(index, 'alpha cen').map((x) => x.label);
    expect(labels).toContain('Rigil Kentaurus');
    expect(labels).toContain('Toliman');
  });

  it('respects the limit and shows the matched alias', () => {
    expect(search(index, 'a', 3)).toHaveLength(3);
    const r = first('alpha cma');
    expect(r.match).toBe('Alpha CMa');
    expect(first('earth')).toMatchObject({ label: 'Earth', body: 'Earth', ref: hyg(0) });
    expect(first('the earth').label).toBe('Earth');
    expect(search(index, 'the')).toBeDefined();
  });

  it('never throws on odd input', () => {
    for (const q of ['gaia dr3 123', '\u0000', '((', '\\', '*', '???', 'α', '🚀', 'a'.repeat(500)]) {
      expect(() => search(index, q)).not.toThrow();
    }
  });

  it('stays fast on an index the size of the real one', () => {
    const big: IndexEntry[] = [];
    for (let i = 0; i < 110_000; i++) {
      big.push({ key: `HIP ${i}`, label: `HIP ${i}`, ref: hyg(i), rank: 1 });
      big.push({ key: `HD ${i * 3}`, label: `HIP ${i}`, ref: hyg(i), rank: 1 });
      big.push({ key: `TYC ${i}-${i % 97}-1`, label: `HIP ${i}`, ref: hyg(i), rank: 1 });
      if (i % 25 === 0) big.push({ key: `Star ${i}`, label: `Star ${i}`, ref: hyg(i), rank: 0 });
    }
    const idx = buildIndex(big);
    let worst = 0;
    for (const q of ['h', 'hi', 'hip 1', '1', '12', 'star', 'tyc 5', 'zz', 'x']) {
      const t0 = performance.now();
      search(idx, q);
      worst = Math.max(worst, performance.now() - t0);
    }
    expect(worst).toBeLessThan(16);
  });
});

describe('search as you type', () => {
  const index = buildIndex(ENTRIES);
  const ids = (q: string) => search(index, q).map((r) => r.label);

  it('is monotonic for Greek words: no prefix of "alpha cma" loses the match once "alp" matched', () => {
    const full = 'alpha cma';
    let matched = false;
    for (let n = 1; n <= full.length; n++) {
      const q = full.slice(0, n);
      const hits = search(index, q);
      if (q.trim().length >= 3) matched = true;
      if (matched) expect(hits.length, q).toBeGreaterThan(0);
    }
    expect(ids('alph')).toContain('Sirius');
    expect(ids('alpha c')).toContain('Sirius');
  });

  it('is monotonic for other Greek words and Gliese', () => {
    for (const w of ['epsilon', 'omicron', 'gliese']) {
      const prefixes = Array.from({ length: w.length - 2 }, (_, i) => w.slice(0, i + 3));
      for (const p of prefixes) expect(expandQuery(p), p).toBe(expandQuery(w));
    }
    expect(ids('gli')).toContain('Gliese 581');
    expect(ids('glie')).toContain('Gliese 581');
    expect(ids('gliese 5')).toContain('Gliese 581');
  });

  it('splits a leading Greek/Gliese word off joined spellings', () => {
    expect(ids('alphacma')[0]).toBe('Sirius');
    expect(ids('alphacentauri')).toContain('Alpha Centauri');
    expect(ids('gliese581')).toContain('Gliese 581');
    expect(ids('alphacm')).toContain('Sirius');
  });

  it('still finds names that merely start with a Greek word', () => {
    const idx = buildIndex([{ key: 'Alphard', label: 'Alphard', ref: hyg(5), rank: 0 }, ...ENTRIES]);
    expect(search(idx, 'alphard')[0].label).toBe('Alphard');
    expect(search(idx, 'alphar')[0].label).toBe('Alphard');
  });
});

describe('parseGaiaQuery', () => {
  it('recognises "gaia dr3 <id>" in any case/spacing and long bare numbers', () => {
    expect(parseGaiaQuery('Gaia DR3 4472832130942575872')).toBe(4472832130942575872n);
    expect(parseGaiaQuery('gaia dr4 4472832130942575872')).toBe(4472832130942575872n);
    expect(parseGaiaQuery('gaiadr3 4472832130942575872')).toBe(4472832130942575872n);
    expect(parseGaiaQuery('  4472832130942575872 ')).toBe(4472832130942575872n);
    expect(parseGaiaQuery('gaia dr3 123')).toBe(123n);
  });
  it('ignores names and short numbers', () => {
    expect(parseGaiaQuery('123')).toBeNull();
    expect(parseGaiaQuery('HD 209458')).toBeNull();
    expect(parseGaiaQuery('')).toBeNull();
    expect(parseGaiaQuery('gaia dr3')).toBeNull();
    expect(parseGaiaQuery('9'.repeat(40))).toBeNull(); // does not fit in 64 bits
  });
});

// The real catalogue files are build outputs (git-ignored); check against them when present.
const DATA = import.meta.glob<string>(['../../public/data/hyg_meta.json', '../../public/data/systems.json'], {
  query: '?raw',
  import: 'default',
});
const META = '../../public/data/hyg_meta.json';
const SYSTEMS = '../../public/data/systems.json';
const haveData = META in DATA && SYSTEMS in DATA;

describe.skipIf(!haveData)('search over the real catalogue', async () => {
  const read = async (f: string) => JSON.parse(await DATA[f]());
  const meta = (await read(META)) as { names: [number, string, string, string][] };
  const names = new Map<number, HygNameEntry>(meta.names.map(([i, name, altNames, spect]) => [i, { name, altNames, spect }]));
  const systems = (await read(SYSTEMS)) as SystemRecord[];
  const t0 = performance.now();
  const index = buildIndex(searchEntries(names, systems));
  const buildMs = performance.now() - t0;
  const label = (q: string) => search(index, q)[0]?.label;

  it('finds well-known stars, systems and planets', () => {
    expect(label('sirius')).toBe('Sirius');
    expect(label('alpha cma')).toBe('Sirius');
    expect(label('betelgeuse')).toBe('Betelgeuse');
    expect(label('HD209458')).toBe(names.get(99063)!.name);
    expect(label('alpha centauri')).toMatch(/Rigil Kentaurus|Toliman|Alpha Centauri/);
    expect(label('proxima')).toBe('Proxima Centauri');
    expect(label('earth')).toBe('Earth');
    for (const q of ['moon', 'the moon', 'The Moon']) expect(label(q), q).toBe('Moon');
    for (const q of ['sun', 'the sun', 'sol']) expect(label(q), q).toBe('Sol');
    for (const q of ['north star', 'the north star', 'pole star']) expect(label(q), q).toBe('Polaris');
    for (const q of ['proxima b', 'proxima cen b']) expect(label(q), q).toBe('Proxima Centauri b');
    expect(search(index, 'mars rover').map((r) => r.label).slice(0, 3)).toEqual(['Perseverance', 'Curiosity', 'Opportunity']);
    expect(search(index, 'gaia dr3 123')).toEqual([]);
    expect(search(index, '')).toEqual([]);
  });

  it('systems are reachable by their names (every 5th checked)', () => {
    for (const [i, s] of systems.entries()) {
      if (i % 5) continue;
      const hits = search(index, s.name, 50);
      const want = s.hyg !== null ? `hyg:${s.hyg}` : `system:${i}`;
      expect(hits.map((h) => refKey(h.ref)), s.name).toContain(want);
    }
  });

  it('answers each keystroke in < 16 ms', () => {
    let worst = 0;
    for (const word of ['betelgeuse', 'hd 209458', 'alpha centauri', 'kepler-22', 'hip 1']) {
      for (let n = 1; n <= word.length; n++) {
        const t = performance.now();
        search(index, word.slice(0, n));
        worst = Math.max(worst, performance.now() - t);
      }
    }
    console.info(`real index: ${index.size} keys, built in ${buildMs.toFixed(0)} ms, worst keystroke ${worst.toFixed(2)} ms`);
    expect(worst).toBeLessThan(16);
  });
});

it('finds both Voyagers, though both belong to the Sun', () => {
  const sun = { name: 'Solar System', alt: [], planets: [], hyg: 0 } as unknown as Parameters<typeof searchEntries>[1][number];
  const found = search(buildIndex(searchEntries(new Map(), [sun])), 'voyager').map((r) => r.label);
  expect(found).toEqual(['Voyager 1', 'Voyager 2', 'The way the Voyagers went']);
});
