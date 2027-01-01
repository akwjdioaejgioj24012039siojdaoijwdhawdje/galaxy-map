// @ts-expect-error the tests run in Node, the page doesn't
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { starName, type StarContext } from '../ui/infoPanel';
import { decodeHyg } from './decode';
import { HYG_FLAG_PROPER_NAME } from './hyg';
import { PROPER_NAMES } from './properNames';

const meta = JSON.parse(readFileSync('public/data/hyg_meta.json', 'utf8')) as { names: [number, string, string, string][] };

it('knows every star with a name of its own, as the large table does', () => {
  const raw = readFileSync('public/data/hyg_stars.bin');
  const { flags } = decodeHyg(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
  const want = meta.names.filter(([i]) => flags[i] & HYG_FLAG_PROPER_NAME).map(([i, name]) => [i, name]);
  expect([...PROPER_NAMES]).toEqual(want);
});
it('calls the Sun by its name before the large table has come', () => {
  const ctx: StarContext = { hyg: null, hygNames: null, systems: null, hygSystem: null };
  expect(starName({ kind: 'hyg', index: 0 }, ctx)).toBe('Sol');
  expect(starName({ kind: 'hyg', index: 1 }, ctx)).toBe('HYG 1');
});
