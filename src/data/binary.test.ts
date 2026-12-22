import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeBase64, fetchBinary } from './binary';

afterEach(() => vi.unstubAllGlobals());

describe('binary data', () => {
  it('round-trips every byte value', () => {
    const all = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(new Uint8Array(decodeBase64(btoa(String.fromCharCode(...all))))).toEqual(all);
  });
  it('fetches the .json form and reports HTTP errors', async () => {
    const f = vi.fn(async (_url: string) => ({ ok: true, status: 200, json: async () => btoa('AB') }) as unknown as Response);
    vi.stubGlobal('fetch', f);
    expect([...new Uint8Array(await fetchBinary('data/x.bin'))]).toEqual([65, 66]);
    expect(f.mock.calls[0][0]).toBe('data/x.bin.json');
    vi.stubGlobal('fetch', async () => ({ ok: false, status: 415 }) as Response);
    await expect(fetchBinary('data/x.bin')).rejects.toThrow('415');
  });
});
