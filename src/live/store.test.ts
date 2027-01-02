import { expect, it } from 'vitest';
import { stored, tidy, type Shelf } from './store';

const shelf = (): Shelf & { all: Map<string, Response> } => {
  const all = new Map<string, Response>();
  return {
    all,
    match: async (k) => all.get(k)?.clone(),
    put: async (k, r) => void all.set(k, r),
    keys: async () => [...all.keys()].map((url) => ({ url }) as Request),
    delete: async (r) => all.delete(r.url),
  };
};

it('fetches a piece once, and takes it from the device after that', async () => {
  const s = shelf();
  let asked = 0;
  const get = async (): Promise<Uint8Array<ArrayBuffer>> => (asked++, new Uint8Array([1, 2, 3]));
  await stored('a', get, Promise.resolve(s));
  expect([...(await stored('a', get, Promise.resolve(s)))]).toEqual([1, 2, 3]);
  expect(asked).toBe(1);
});

it('works without room on the device, and keeps nothing that failed', async () => {
  expect((await stored('a', async () => new Uint8Array(2), Promise.resolve(null))).length).toBe(2);
  const s = shelf();
  await expect(stored('a', () => Promise.reject(new Error('no')), Promise.resolve(s))).rejects.toThrow('no');
  expect(s.all.size).toBe(0);
});

it('throws out the oldest when there is too much', async () => {
  const s = shelf();
  for (const k of ['a', 'b', 'c']) await s.put(k, new Response());
  await tidy(s, 1e6);
  expect(s.all.size).toBe(3);
  await tidy(s, 1e9);
  expect([...s.all.keys()]).toEqual(['b', 'c']);
});
