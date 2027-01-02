import { stored } from './store';

/** Reads single tiles out of a PMTiles archive on a server, by asking for pieces of the file (github.com/protomaps/PMTiles, version 3). */

type Entry = { id: number; run: number; length: number; offset: number };

/** Number of a tile on the curve that runs through all of them. */
export function tileId(z: number, x: number, y: number): number {
  let [acc, d] = [(4 ** z - 1) / 3, 0];
  for (let s = 2 ** (z - 1); s >= 1; s /= 2) {
    const rx = Math.floor(x / s) % 2;
    const ry = Math.floor(y / s) % 2;
    d += s * s * ((3 * rx) ^ ry);
    [x, y] = [x % s, y % s];
    if (!ry) {
      if (rx) [x, y] = [s - 1 - x, s - 1 - y];
      [x, y] = [y, x];
    }
  }
  return acc + d;
}

export function readDirectory(b: Uint8Array): Entry[] {
  let at = 0;
  const next = (): number => {
    let v = 0;
    for (let k = 1; ; k *= 128) {
      const c = b[at++];
      v += (c & 127) * k;
      if (c < 128) return v;
    }
  };
  const n = next();
  const list: Entry[] = [];
  let id = 0;
  for (let i = 0; i < n; i++) list.push({ id: (id += next()), run: 0, length: 0, offset: 0 });
  for (const e of list) e.run = next();
  for (const e of list) e.length = next();
  for (let i = 0; i < n; i++) {
    const v = next();
    list[i].offset = v ? v - 1 : list[i - 1].offset + list[i - 1].length;
  }
  return list;
}

/** The entry that a tile lies in, if any. */
export function lookUp(list: readonly Entry[], id: number): Entry | null {
  let [lo, hi] = [0, list.length - 1];
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (list[m].id <= id) lo = m + 1;
    else hi = m - 1;
  }
  const e = list[hi];
  return e && (!e.run || id < e.id + e.run) ? e : null;
}

export async function gunzip(b: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

const KEPT = 60;

export class Archive {
  private head: Promise<{ root: Entry[]; leaves: number; data: number }> | null = null;
  private readonly leaves = new Map<number, Promise<Entry[]>>();

  constructor(private readonly url: string) {}

  private piece(from: number, length: number): Promise<Uint8Array<ArrayBuffer>> {
    return stored(`${this.url}?${from}-${length}`, async () => {
      const r = await fetch(this.url, { headers: { Range: `bytes=${from}-${from + length - 1}` } });
      if (r.status !== 206) throw new Error(`map: HTTP ${r.status}`);
      return new Uint8Array(await r.arrayBuffer());
    });
  }

  private async open(): Promise<{ root: Entry[]; leaves: number; data: number }> {
    const b = await this.piece(0, 16384);
    const v = new DataView(b.buffer);
    const n = (i: number): number => Number(v.getBigUint64(8 + 8 * i, true));
    return { root: readDirectory(await gunzip(b.slice(n(0), n(0) + n(1)))), leaves: n(4), data: n(6) };
  }

  /** What the archive holds for a tile, unpacked; null where there is nothing. */
  async tile(z: number, x: number, y: number): Promise<Uint8Array<ArrayBuffer> | null> {
    this.head ??= this.open().catch((e) => ((this.head = null), Promise.reject(e)));
    const h = await this.head;
    const id = tileId(z, x, y);
    let e = lookUp(h.root, id);
    while (e && !e.run) {
      const { offset, length } = e;
      let leaf = this.leaves.get(offset);
      if (!leaf) {
        leaf = this.piece(h.leaves + offset, length).then(gunzip).then(readDirectory);
        leaf.catch(() => this.leaves.delete(offset));
        if (this.leaves.size >= KEPT) this.leaves.delete(this.leaves.keys().next().value!);
        this.leaves.set(offset, leaf);
      }
      e = lookUp(await leaf, id);
    }
    return e ? gunzip(await this.piece(h.data + e.offset, e.length)) : null;
  }
}
