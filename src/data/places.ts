import { fetchBinary } from './binary';

/** A real place on Earth to walk about in. The files come from pipeline/places.py. */
export interface EarthPlace {
  id: string;
  name: string;
  /** what else people type to find it */
  alt: string[];
  lat: number;
  lon: number;
  about: string;
}

export const EARTH_PLACES: readonly EarthPlace[] = [
  { id: 'paris', name: 'Paris, Eiffel Tower', alt: ['Eiffel Tower', 'Tour Eiffel'], lat: 48.8584, lon: 2.2945, about: 'The iron tower of 1889, from the lawns at its feet, with the Seine and the roofs of Paris around it.' },
  { id: 'newyork', name: 'New York, Empire State Building', alt: ['Empire State Building', 'Manhattan', 'NYC'], lat: 40.7484, lon: -73.9857, about: 'Midtown Manhattan. Nearly every tower here has its surveyed height.' },
  { id: 'london', name: 'London, Big Ben', alt: ['Big Ben', 'Westminster', 'Houses of Parliament'], lat: 51.5007, lon: -0.1246, about: 'Parliament and its clock tower beside the Thames, with Westminster Abbey behind you.' },
  { id: 'rome', name: 'Rome, Colosseum', alt: ['Colosseum', 'Colosseo'], lat: 41.8902, lon: 12.4922, about: 'The arena that held some 50,000 people, next to the Forum and the Palatine Hill.' },
  { id: 'giza', name: 'Pyramids of Giza', alt: ['Pyramids', 'Giza', 'Cairo', 'Great Pyramid', 'Egypt'], lat: 29.9765, lon: 31.1325, about: 'Three royal tombs, about 4,500 years old, at the edge of the desert. You can walk up them here.' },
  { id: 'dubai', name: 'Dubai, Burj Khalifa', alt: ['Burj Khalifa'], lat: 25.1972, lon: 55.2744, about: 'The tallest building there is, 828 m, beside its lake.' },
  { id: 'agra', name: 'Agra, Taj Mahal', alt: ['Taj Mahal'], lat: 27.175, lon: 78.0421, about: 'The marble tomb Shah Jahan built for Mumtaz Mahal, on the bank of the Yamuna.' },
  { id: 'mumbai', name: 'Mumbai, Gateway of India', alt: ['Gateway of India', 'Bombay', 'Colaba'], lat: 18.922, lon: 72.8347, about: 'The arch on the harbour, opposite the Taj Mahal Palace hotel.' },
  { id: 'tokyo', name: 'Tokyo Tower', alt: ['Tokyo', 'Minato'], lat: 35.6586, lon: 139.7454, about: 'The red and white tower of 1958, 333 m high, and the streets of Minato below it.' },
  { id: 'hongkong', name: 'Hong Kong, Central', alt: ['Victoria Harbour', 'Victoria Peak', 'IFC'], lat: 22.2851, lon: 114.1585, about: 'Towers squeezed between Victoria Harbour and the steep green side of the Peak.' },
  { id: 'singapore', name: 'Singapore, Marina Bay', alt: ['Marina Bay Sands', 'Merlion'], lat: 1.2834, lon: 103.86, about: 'The bay with the three towers of Marina Bay Sands across the water.' },
  { id: 'sydney', name: 'Sydney Opera House', alt: ['Sydney', 'Opera House', 'Circular Quay'], lat: -33.8568, lon: 151.2153, about: 'Circular Quay, with the Opera House on its point in the harbour.' },
  { id: 'sanfrancisco', name: 'San Francisco, Transamerica Pyramid', alt: ['Transamerica Pyramid', 'SF'], lat: 37.7952, lon: -122.4028, about: 'The hills of North Beach running down to the towers of the financial district.' },
  { id: 'barcelona', name: 'Barcelona, Sagrada Família', alt: ['Sagrada Familia', 'Sagrada Família'], lat: 41.4036, lon: 2.1744, about: 'Gaudí’s church, begun in 1882, among the cut-off corners of the Eixample blocks.' },
];
/** Better places to start from than the ones in the files: with nothing tall in front of what you came for. Metres east and south. */
const STANDS: Record<string, [number, number]> = { tokyo: [181, 59], singapore: [-614, -368] };
export const earthPlace = (id: string): EarthPlace | undefined => EARTH_PLACES.find((p) => p.id === id);

export type Ring = Float32Array; // x, z, x, z, ...

/** A building or a part of one: an outline pulled up from `low` to `top` (m above the ground it stands on). */
export interface Solid {
  rings: Ring[];
  top: number;
  low: number;
  /** 0 house, 1 stone, 2 glass tower, 3 iron lattice */
  kind: number;
  /** 0 flat, 1 pyramid, 2 dome, 3 gabled, 4 hipped, 5 sloping */
  roof: number;
  roofHeight: number;
  /** roof 5, slopes on all sides: how steep */
  pitch?: number;
  /** numbers in `colours`; 0: unknown */
  wall: number;
  cover: number;
  /** What is added here to the map of a place, for buildings that get a front of their own (facades in cityShaders.ts). */
  /** you bump into it, but something better is drawn in its place */
  ghost?: boolean;
  /** which front: 0 stone piers, 1 thin fins, 2 bands, 3 deep small windows, 4 a frame of concrete, 5 dark glass, 6 balconies, 7 bare panels */
  face?: number;
  /** m from pier to pier */
  bay?: number;
  ink?: readonly number[];
  /** all of one skin like this, walls and roof (the small things of cityShaders.ts) */
  gloss?: number;
  /** 0..1, the same for all parts of one building */
  kin?: number;
  /** the outline of a storey that was put on its roof */
  crown?: Ring;
}
export interface StreetLines {
  /** 0 road, 1 path, 2 rails */
  kind: number;
  bridge: boolean;
  width: number;
  lines: Float32Array[];
}
export interface PlaceData {
  id?: string;
  /** height of the water above the sea, m; all other heights count from it */
  level: number;
  stand: [number, number];
  look: [number, number];
  colours: [number, number, number][];
  /** how many heights are measured, worked out from floors, or guessed from the neighbours */
  known: { height?: number; floors?: number; none?: number };
  solids: Solid[];
  lines: StreetLines[];
  /** by kind: water, grass, squares, sports, woods, pools, sand; each a list of rings, the first of them the outside */
  areas: Ring[][][];
  trees: Float32Array;
  /** heights on a square grid, `half` m to each side */
  near: Grid;
  far: Grid;
}
export interface Grid {
  half: number;
  n: number;
  h: Float32Array;
}

/** Reads the numbers of a packed place: 7 bits a byte, smallest first; signed ones zigzag. */
class Reader {
  constructor(private readonly b: Uint8Array, private at: number) {}
  byte(): number {
    return this.b[this.at++];
  }
  u(): number {
    let v = 0;
    for (let k = 1; ; k *= 128) {
      const c = this.b[this.at++];
      v += (c & 127) * k;
      if (c < 128) return v;
    }
  }
  s(): number {
    const v = this.u();
    return v % 2 ? -(v + 1) / 2 : v / 2;
  }
  line(n: number, from: [number, number], scale: number): Float32Array {
    const out = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      from[0] += this.s();
      from[1] += this.s();
      out[2 * i] = from[0] / scale;
      out[2 * i + 1] = from[1] / scale;
    }
    return out;
  }
}

export function decodePlace(buf: ArrayBuffer): PlaceData {
  const size = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, size))) as PlaceData & Record<string, unknown> & { count: number };
  const start = 4 + size;
  const read = (name: string): Reader => new Reader(new Uint8Array(buf, start), (head[name] as unknown as [number, number])[0]);

  let r = read('solids');
  let at: [number, number] = [0, 0];
  const solids: Solid[] = [];
  for (let i = 0; i < head.count; i++) {
    const f = r.byte();
    const top = r.u() / 5;
    const low = f & 128 ? r.u() / 5 : 0;
    const roof = (f >> 3) & 7;
    const roofHeight = roof ? r.u() / 5 : 0;
    const [wall, cover] = [r.byte(), r.byte()];
    const rings = [r.line(r.u(), at, 4)];
    if (f & 64) for (let n = r.u(); n > 0; n--) rings.push(r.line(r.u(), at, 4));
    solids.push({ rings, top, low, kind: f & 7, roof, roofHeight, wall, cover });
  }

  r = read('lines');
  const lines: StreetLines[] = [];
  for (let n = r.u(); n > 0; n--) {
    const f = r.byte();
    const width = r.byte() / 2;
    const count = r.u();
    at = [0, 0];
    lines.push({ kind: f & 3, bridge: !!(f & 4), width, lines: Array.from({ length: count }, () => r.line(r.u(), at, 2)) });
  }

  r = read('areas');
  const areas = Array.from({ length: 7 }, () => {
    const from: [number, number] = [0, 0];
    return Array.from({ length: r.u() }, () => Array.from({ length: r.u() }, () => r.line(r.u(), from, 4)));
  });
  r = read('trees');
  const trees = r.line(r.u(), [0, 0], 1);

  const [hAt, hLen] = head.heights as unknown as [number, number];
  const deltas = new Int16Array(buf.slice(start + hAt, start + hAt + hLen));
  let k = 0;
  const grid = ([half, n]: [number, number]): Grid => {
    const h = new Float32Array(n * n);
    let v = 0;
    for (let i = 0; i < h.length; i++) {
      v = ((v + deltas[k++] + 32768) & 65535) - 32768; // the steps may run over 16 bits
      h[i] = v / 10;
    }
    return { half, n, h };
  };
  const near = grid(head.near as unknown as [number, number]);
  const far = grid(head.far as unknown as [number, number]);
  return { level: head.level, stand: head.stand, look: head.look, colours: head.colours, known: head.known, solids, lines, areas, trees, near, far };
}

export async function loadPlace(id: string): Promise<{ data: PlaceData; photo: ImageBitmap }> {
  const zipped = fetchBinary(`data/places/${id}.bin`);
  const photo = fetch(`data/places/${id}.jpg`).then((r) => {
    if (!r.ok) throw new Error(`picture of ${id}: HTTP ${r.status}`);
    return r.blob();
  }).then((b) => createImageBitmap(b));
  const open = new Response(new Blob([await zipped]).stream().pipeThrough(new DecompressionStream('gzip')));
  const data = decodePlace(await open.arrayBuffer());
  return { data: { ...data, stand: STANDS[id] ?? data.stand }, photo: await photo };
}
