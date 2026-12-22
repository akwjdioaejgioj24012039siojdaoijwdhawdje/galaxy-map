import { describe, expect, it } from 'vitest';
import { plainRow, starColourWord } from './plain';

describe('plainRow', () => {
  it('says "about" or "probably" for estimates and leaves measured values alone', () => {
    expect(plainRow({ label: 'Temperature est.', value: '5770 K', gen: true })).toEqual({ label: 'Temperature', value: 'about 5770 K' });
    expect(plainRow({ label: 'Type est.', value: 'Hot Jupiter', gen: true })).toEqual({ label: 'Type', value: 'probably Hot Jupiter' });
    expect(plainRow({ label: 'Mass', value: '2 × Earth', gen: false })).toEqual({ label: 'Mass', value: '2 × Earth' });
    expect(plainRow({ label: 'Radius est.', value: 'unknown', gen: true }).value).toBe('unknown');
    expect(plainRow({ label: 'Mass (generated)', value: '1 × Sun', gen: true })).toEqual({ label: 'Mass', value: '1 × Sun' });
  });
  it('names star colours', () => {
    expect([30000, 5772, 3000].map(starColourWord)).toEqual(['blue', 'yellow', 'red']);
    expect(starColourWord(null)).toBe('');
  });
});
