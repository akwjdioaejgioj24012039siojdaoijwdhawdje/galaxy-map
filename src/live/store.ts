/** What was fetched once stays on the device: the streets and heights of a place come from there on the next visit. */
const NAME = 'earth-1';
/** rooms on the device, in bytes: beyond that the oldest pieces go */
const ROOM = 350e6;

export interface Shelf {
  match(key: string): Promise<Response | undefined>;
  put(key: string, r: Response): Promise<void>;
  keys(): Promise<readonly Request[]>;
  delete(key: Request): Promise<boolean>;
}
let shelf: Promise<Shelf | null> | null = null;
const open = (): Promise<Shelf | null> =>
  (shelf ??= (async () => {
    try {
      const c = await caches.open(NAME);
      void tidy(c);
      return c;
    } catch {
      return null; // private windows and old browsers: everything is fetched each time
    }
  })());

/** Oldest first, a third at a time. */
export async function tidy(c: Shelf, used?: number): Promise<void> {
  try {
    if ((used ?? (await navigator.storage?.estimate())?.usage ?? 0) < ROOM) return;
    const all = await c.keys();
    for (const k of all.slice(0, Math.ceil(all.length / 3))) await c.delete(k);
  } catch {
    // it stays as it is
  }
}

let put = 0;
/** The piece with this name from the device, or else from `get`. Names are addresses, with the part of a file after a ?. */
export async function stored(key: string, get: () => Promise<Uint8Array<ArrayBuffer>>, from = open()): Promise<Uint8Array<ArrayBuffer>> {
  const c = await from;
  const had = await c?.match(key).catch(() => undefined);
  if (had) return new Uint8Array(await had.arrayBuffer());
  const b = await get();
  if (c) {
    c.put(key, new Response(b)).catch(() => undefined); // full: then not
    if (++put % 400 === 0) void tidy(c);
  }
  return b;
}
