import type { Kit } from './houses';
import type { Look } from './lands';
import type { Chunk, Pack } from './pack';

/** The part of the map written in Rust (city/src): one tile of houses, from the map's own file to walls and roofs for the graphics card. */

interface City {
  memory: WebAssembly.Memory;
  room(bytes: number): number;
  free(at: number, bytes: number): void;
  town(tile: number, bytes: number, facts: number, count: number): number;
}
export type Build = (tile: Uint8Array, size: number, look: Look, plain: boolean, split: number, more: readonly Kit[], skip?: ReadonlySet<number>) => Pack | null;

/** null where it doesn't load; then pack.ts does the work. */
export async function loadCity(from: string | Uint8Array<ArrayBuffer>): Promise<Build | null> {
  try {
    const code = typeof from === 'string' ? await (await fetch(from)).arrayBuffer() : from;
    const made = await WebAssembly.instantiate(code);
    return builder((made as unknown as WebAssembly.WebAssemblyInstantiatedSource).instance.exports as unknown as City);
  } catch {
    return null;
  }
}

function builder(city: City): Build {
  let broken = false;
  return (tile, size, look, plain, split, more, skip) => {
    if (broken) return null;
    try {
      return build(city, tile, size, look, plain, split, more, skip ?? new Set());
    } catch {
      // after a fault nothing in its memory can be trusted
      broken = true;
      return null;
    }
  };
}

function build(city: City, tile: Uint8Array, size: number, look: Look, plain: boolean, split: number, more: readonly Kit[], skip: ReadonlySet<number>): Pack {
  const { houses, tall, pitched, brick, stone, panels, mansard } = look.style;
  const facts = Float64Array.of(
    size, +plain, split, look.steep, ...look.floors, tall, pitched, brick, stone, panels, mansard, houses.length, look.tiles.length, more.length,
    ...houses.flat(), ...look.tiles.flat(),
    ...more.flatMap((k) => [k.shape, k.x, k.z, k.turn, k.w, k.h, k.d, k.top, ...k.wall, k.seed, ...k.roof, k.kind]),
    skip.size, ...skip,
  );
  const [a, b] = [city.room(tile.length), city.room(facts.byteLength)];
  new Uint8Array(city.memory.buffer, a, tile.length).set(tile);
  new Float64Array(city.memory.buffer, b, facts.length).set(facts);
  const at = city.town(a, tile.length, b, facts.length);
  city.free(a, tile.length);
  city.free(b, facts.byteLength);

  const m = city.memory.buffer;
  const list = new Uint32Array(m, at, new Uint32Array(m, at, 1)[0]);
  let i = 1;
  // copies: the next tile writes over these
  const floats = (p: number, n: number): Float32Array<ArrayBuffer> => new Float32Array(m, p, n).slice() as Float32Array<ArrayBuffer>;
  const bytes = (p: number, n: number): Uint8Array<ArrayBuffer> => new Uint8Array(m, p, n).slice() as Uint8Array<ArrayBuffer>;
  const chunks: Chunk[] = [];
  for (let left = list[i++]; left > 0; left--) {
    const chunk: Chunk = { kits: [], own: null };
    for (let kinds = list[i++]; kinds > 0; kinds--) {
      const [shape, n, place, measure, wall, roof] = list.subarray(i, (i += 6));
      chunk.kits.push({ shape, n, place: floats(place, n * 4), size: floats(measure, n * 4), wall: bytes(wall, n * 4), roof: bytes(roof, n * 4) });
    }
    const [corners, sides, spans, pos, wall, face, paint, idx, span] = list.subarray(i, (i += 9));
    if (corners)
      chunk.own = {
        pos: floats(pos, corners * 3),
        wall: floats(wall, corners * 2),
        face: new Int8Array(m, face, corners * 4).slice() as Int8Array<ArrayBuffer>,
        paint: bytes(paint, corners * 4),
        idx: new Uint32Array(m, idx, sides).slice() as Uint32Array<ArrayBuffer>,
        spans: floats(span, spans),
      };
    chunks.push(chunk);
  }
  const [boxes, boxesAt, rings, ringsAt] = list.subarray(i, i + 4);
  return { chunks, boxes: floats(boxesAt, boxes), rings: floats(ringsAt, rings) };
}
