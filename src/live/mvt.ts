/** Reads vector tiles (github.com/mapbox/vector-tile-spec), only the layers and the facts that are asked for. */

export type Fact = string | number | boolean;
export interface Feature {
  /** 1 points, 2 lines, 3 areas */
  type: number;
  facts: Record<string, Fact>;
  /** x, y by turns, 0..4096 over the tile; areas: outlines and holes one after the other */
  parts: Int32Array[];
}

const text = new TextDecoder();

class Cursor {
  constructor(readonly b: Uint8Array, public at = 0, public end = b.length) {}
  u(): number {
    const { b } = this;
    let v = 0;
    for (let k = 1; ; k *= 128) {
      const c = b[this.at++];
      v += (c & 127) * k;
      if (c < 128) return v;
    }
  }
  /** A part with a length in front. */
  sub(): Cursor {
    const n = this.u();
    const c = new Cursor(this.b, this.at, this.at + n);
    this.at += n;
    return c;
  }
  skip(wire: number): void {
    if (wire === 0) this.u();
    else if (wire === 1) this.at += 8;
    else if (wire === 2) this.at += this.u();
    else this.at += 4;
  }
}

function value(c: Cursor): Fact {
  const v = new DataView(c.b.buffer, c.b.byteOffset);
  while (c.at < c.end) {
    const tag = c.u();
    switch (tag >> 3) {
      case 1: { const s = c.sub(); return text.decode(c.b.subarray(s.at, s.end)); }
      case 2: return v.getFloat32(c.at, true);
      case 3: return v.getFloat64(c.at, true);
      case 4: case 5: return c.u();
      case 6: { const n = c.u(); return n % 2 ? -(n + 1) / 2 : n / 2; }
      case 7: return !!c.u();
      default: c.skip(tag & 7);
    }
  }
  return '';
}

function shape(c: Cursor, scale: number): Int32Array[] {
  const parts: Int32Array[] = [];
  let [x, y] = [0, 0];
  let now: number[] = [];
  const close = (): void => {
    if (now.length) parts.push(Int32Array.from(now));
    now = [];
  };
  while (c.at < c.end) {
    const head = c.u();
    const [what, n] = [head & 7, head >> 3];
    if (what === 7) continue;
    for (let i = 0; i < n; i++) {
      if (what === 1) close();
      const [dx, dy] = [c.u(), c.u()];
      x += (dx >>> 1) ^ -(dx & 1);
      y += (dy >>> 1) ^ -(dy & 1);
      now.push(x * scale, y * scale);
    }
  }
  close();
  return parts;
}

export function readTile(b: Uint8Array, want: Record<string, readonly string[]>): Record<string, Feature[]> {
  const out: Record<string, Feature[]> = {};
  const all = new Cursor(b);
  while (all.at < all.end) {
    const tag = all.u();
    if (tag >> 3 !== 3) {
      all.skip(tag & 7);
      continue;
    }
    const layer = all.sub();
    let name = '';
    let extent = 4096;
    const keys: string[] = [];
    const values: Cursor[] = [];
    const features: Cursor[] = [];
    while (layer.at < layer.end) {
      const t = layer.u();
      switch (t >> 3) {
        case 1: { const s = layer.sub(); name = text.decode(b.subarray(s.at, s.end)); break; }
        case 2: features.push(layer.sub()); break;
        case 3: { const s = layer.sub(); keys.push(text.decode(b.subarray(s.at, s.end))); break; }
        case 4: values.push(layer.sub()); break;
        case 5: extent = layer.u(); break;
        default: layer.skip(t & 7);
      }
    }
    const asked = want[name];
    if (!asked) continue;
    const known = keys.map((k) => asked.includes(k));
    const read = new Map<number, Fact>();
    const list: Feature[] = (out[name] ??= []);
    for (const f of features) {
      const feature: Feature = { type: 0, facts: {}, parts: [] };
      while (f.at < f.end) {
        const t = f.u();
        switch (t >> 3) {
          case 2: {
            const s = f.sub();
            while (s.at < s.end) {
              const [k, v] = [s.u(), s.u()];
              if (!known[k]) continue;
              if (!read.has(v)) read.set(v, value(values[v]));
              feature.facts[keys[k]] = read.get(v)!;
            }
            break;
          }
          case 3: feature.type = f.u(); break;
          case 4: feature.parts = shape(f.sub(), 4096 / extent); break;
          default: f.skip(t & 7);
        }
      }
      list.push(feature);
    }
  }
  return out;
}

/** Twice the area of an outline; above 0 for outsides, below 0 for holes. */
export function area2(r: ArrayLike<number>): number {
  let a = 0;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) a += r[j] * r[i + 1] - r[i] * r[j + 1];
  return a;
}
/** Outlines, each with its holes. */
export function areasOf(f: Feature): Int32Array[][] {
  const out: Int32Array[][] = [];
  for (const r of f.parts) {
    if (r.length < 6) continue;
    if (area2(r) > 0 || !out.length) out.push([r]);
    else out[out.length - 1].push(r);
  }
  return out;
}
