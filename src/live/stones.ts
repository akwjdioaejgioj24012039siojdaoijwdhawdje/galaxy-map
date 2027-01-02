import { Vector3 } from 'three';
import type { Solid } from '../data/places';
import { Bricks, raise } from '../render/cityMesh';
import { box, frame, loft, round } from '../render/monuments';
import { chhatri, pierced } from '../render/mumbai';
import { famousIn, type Around } from './famous';
import { boxAround, colourOf, heightOf, HOUSE_FACTS, own, townOf } from './houses';
import type { Look } from './lands';
import { areasOf, type Fact, type Feature } from './mvt';
import { packed, type Chunk, type Pack } from './pack';

/** Gates, columns, temples, mosques, churches, forts and tombs: buildings that never have storeys and office windows. The map knows their outlines, their
 *  names and sometimes their parts; where it knows no more, they get a shape as is usual for such a building there. Also: buildings of several parts
 *  whose heights the map leaves open. The other houses are built in Rust (city/src), which leaves out what is built here. */

export const STONE_FACTS = [...HOUSE_FACTS, '@name', 'names', 'id', 'building_id', 'facade_material'] as const;
export type Sort = 'arch' | 'column' | 'tower' | 'mosque' | 'temple' | 'church' | 'fort' | 'tomb' | 'mast' | 'plain';
type Facts = Record<string, Fact>;
type RGB = readonly number[];
type At = ReturnType<typeof frame>;

/** where people live, work, shop and learn, whatever its name says */
const HOMELY = /^(apartments|residential|house|detached|semidetached_house|terrace|bungalow|dormitory|hotel|office|commercial|retail|supermarket|kiosk|industrial|warehouse|factory|manufacture|hospital|school|kindergarten|college|university|library|parking|garages?|train_station|transportation|stadium|sports_hall|sports_centre|government|public|civic|fire_station|post_office|shed|roof|hangar)$/;
const NOT = /hotel|hôtel|hostel|apartment|residen[cz]|condo|flats|school|college|hospital|clinic|universit|institut|academy|library|plaza|mall\b|market|shop|store|metro|station|office|bank\b|restaurant|caf[eé]|parking|hall\b|auditorium|stadium|theatre|cinema|museum|centre|center\b|towers\b|building|house\b|garage|foundation|club|\bgate \d/i;
const SACRED: Record<string, Sort> = { church: 'church', cathedral: 'church', chapel: 'church', mosque: 'mosque', temple: 'temple', shrine: 'temple', monastery: 'plain', synagogue: 'plain', religious: 'plain', presbytery: 'plain' };
const WORDS: readonly (readonly [Sort, RegExp])[] = [
  ['mosque', /\b(masjid|mosque|moschee|mosquée|mezquita|camii|cami|jami)\b|مسجد|جامع/i],
  ['tomb', /\b(tomb|maqbara|mausoleum|mausoleo|mausolée|dargah|türbe|samadhi|cenotaph)\b|मकबरा|ضريح/i],
  ['temple', /\b(temple|mandir|kovil|koil|devalaya|devasthanam|gurdwara|gurudwara|pagoda|stupa|vihara|wat)\b|मंदिर|मन्दिर|寺|神社|廟|庙/i],
  ['church', /\b(church|cathedral|basilica|chapel|minster|abbey|kirche|dom|église|cathédrale|basilique|chapelle|iglesia|catedral|igreja|chiesa|duomo|basiliek|kerk|kościół|kirke|kyrka)\b|церковь|собор|教堂|교회/i],
  ['column', /\b(column|pillar|stambh|stambha|obelisk|obelisco|columna|colonna|colonne|siegessäule|stele|monolith)\b|säule\b|स्तंभ|колонна|обелиск/i],
  ['mast', /\b(tv|t\.v\.|television|radio|transmission|telecom(munications?)?|communications?|broadcast(ing)?|microwave|doordarshan) ?(tower|mast)\b|fernseh|fernmelde|funkturm|телебашня|टीवी टावर|電波塔|电视塔/i],
  ['tower', /minar\b|\b(minaret|clock ?tower|ghanta ?ghar|bell ?tower|campanile|belfry|lighthouse|phare|faro|leuchtturm|watch ?tower|water ?tower)\b|मीनार/i],
  ['arch', /\b(arch|arc|arco|gate|gateway|darwaza|darwaja|porte|porta|puerta|tor|brama|toran|torana)\b|दरवाज़ा|गेट|ворота|门$|門$|문$/i],
  ['fort', /\b(fort|fortress|qila|quila|garh|citadel|citadelle|ciudadela|castle|castillo|castello|burg|kasbah|bastion|buruj|burj)\b|क़िला|किला|крепость/i],
  ['plain', /\b(monument|memorial|monumento|denkmal|mémorial|statue|war grave|ruins?)\b|स्मारक|памятник|紀念|纪念/i],
];
/** What a building is, by what the map calls it; null for houses. */
export function sortOf(f: Facts, high: number, box: Around, thinness = Infinity): Sort | null {
  const what = String(f.class ?? '');
  const said = SACRED[what];
  const english = /"en":"([^"]+)"/.exec(String(f.names ?? ''))?.[1] ?? '';
  const name = `${f['@name'] ?? ''} | ${english}`;
  const slim = high > 2.2 * Math.min(box.w, box.d);
  if (said && said !== 'plain') return said;
  if (HOMELY.test(what)) return null;
  if (name.length > 3 && !NOT.test(name)) for (const [sort, words] of WORDS) if (words.test(name)) return (sort === 'column' || sort === 'tower' || sort === 'mast') && high > 1.5 && !slim ? 'plain' : sort;
  // the walls round a fort or an old town: very long, and hardly any floor behind them
  if (!what && !f.num_floors && Math.max(box.w, box.d) > 140 && thinness < 11) return 'fort';
  if (said || f.subtype === 'religious' || (f.subtype === 'entertainment' && /stone|marble/.test(String(f.facade_material ?? '')))) return 'plain';
  // far taller than any house of that width, and no floors: a tower for radio and television
  const wide = Math.max(box.w, box.d);
  if (!f.num_floors && high > 75 && high > 4.5 * wide && wide < 45) return 'mast';
  // as slim as a mast, and no floors: nobody lives in it
  return !f.num_floors && high > 24 && Math.max(box.w, box.d) < 11 && high > 3.4 * Math.max(box.w, box.d) ? 'column' : null;
}

const known = (f: Facts): number => (Number(f.height) > 1.5 ? Number(f.height) : Number(f.num_floors) >= 1 ? Number(f.num_floors) * 3.2 : 0);
const low = (f: Facts): number => Number(f.min_height) || (Number(f.min_floor) || 0) * 3.2;
const extent = (f: Feature): [number, number, number, number] => {
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const r of f.parts) for (let i = 0; i < r.length; i += 2) [x0, x1, y0, y1] = [Math.min(x0, r[i]), Math.max(x1, r[i]), Math.min(y0, r[i + 1]), Math.max(y1, r[i + 1])];
  return [x0, x1, y0, y1];
};

/** A part that the map leaves hanging in the air, with nothing of its building below, comes down to what is there. Null where all of them stand. */
export function grounded(parts: readonly Feature[]): Feature[] | null {
  // (where all of them hang, the whole outline is drawn as walls under them)
  if (!parts.some((p) => low(p.facts) > 2.5) || parts.every((p) => low(p.facts) > 2.5)) return null;
  const all = parts.map((p) => { const e = extent(p); return { lo: low(p.facts), hi: known(p.facts), e, x: (e[0] + e[1]) / 2, y: (e[2] + e[3]) / 2 }; });
  const over = (a: (typeof all)[number], b: (typeof all)[number]): boolean => a.x >= b.e[0] && a.x <= b.e[1] && a.y >= b.e[2] && a.y <= b.e[3];
  let moved = false;
  const out = parts.map((p, i) => {
    const a = all[i];
    if (a.lo <= 2.5 || !a.hi) return p;
    const below = all.filter((b, j) => j !== i && b.lo < a.lo && (over(a, b) || over(b, a)));
    if (below.some((b) => !b.hi || b.hi >= a.lo - 1.6)) return p;
    moved = true;
    return { ...p, facts: { ...p.facts, min_floor: 0, min_height: Math.max(0, ...below.map((b) => b.hi)) } };
  });
  return moved ? out : null;
}

/** Parts without a height get one that fits the others: what carries them ends where they begin. Parts that only repeat the whole outline go. */
export function settle(whole: Feature | undefined, parts: readonly Feature[], scale: number): Feature[] {
  if (parts.every((p) => known(p.facts))) return [...parts];
  const sure = parts.filter((p) => known(p.facts)).map((p) => ({ f: p.facts, e: extent(p) }));
  const body = whole ? known(whole.facts) : 0;
  return parts.flatMap((p) => {
    if (known(p.facts)) return [p];
    const [x0, x1, y0, y1] = extent(p);
    const on = sure.filter(({ e }) => { const [x, y] = [(e[0] + e[1]) / 2, (e[2] + e[3]) / 2]; return x > x0 && x < x1 && y > y0 && y < y1; });
    const wide = Math.min(x1 - x0, y1 - y0) * scale;
    if (/dome|onion|round/.test(String(p.facts.roof_shape ?? ''))) {
      const from = low(p.facts) || body || 12;
      return [{ ...p, facts: { ...p.facts, min_height: from, height: from + 0.95 * wide, roof_height: 0.7 * wide } }];
    }
    const above = on.map(({ f }) => low(f)).filter((v) => v > 2.5);
    if (on.filter(({ f }) => low(f) < 1).length > (above.length ? 1 : 0)) return [];
    const height = above.length ? Math.min(...above) : body;
    return height > low(p.facts) + 0.3 ? [{ ...p, facts: { ...p.facts, height } }] : height ? [] : [p];
  });
}

const PALE: RGB[] = [[214, 200, 172], [204, 188, 158], [222, 212, 192], [196, 182, 158]];
const GREYS: RGB[] = [[164, 157, 144], [150, 144, 134], [172, 164, 148], [140, 136, 130]];
const RED: RGB = [172, 104, 78];
const WHITE: RGB = [206, 200, 186];
const tone = (c: RGB, k: number): RGB => c.map((v) => Math.min(255, v * k));
function stoneOf(f: Facts, sort: Sort, land: string, n: number): RGB {
  const painted = colourOf(f.facade_color);
  if (painted) return tone(painted, 0.84);
  const south = /^(India|Pakistan|Bangladesh|Nepal)$/.test(land);
  const made = String(f.facade_material ?? '');
  if (sort === 'mast') return [168, 166, 160];
  if (made === 'marble') return WHITE;
  if (made === 'brick') return [158, 96, 76];
  if (south && (sort === 'fort' || made === 'sandstone' || (sort === 'tomb' && n < 0.5))) return RED;
  if (south && sort === 'tower') return [188, 128, 94];
  if (south && sort !== 'arch' && sort !== 'column') return n < 0.6 ? WHITE : PALE[Math.floor(n * 4)];
  const north = /^(United Kingdom|Ireland|France|Germany|Belgium|Netherlands|Norway|Sweden|Finland|Denmark|Poland|Czechia|Switzerland|Austria|United States of America|Canada)$/.test(land);
  return (north ? GREYS : PALE)[Math.floor(n * 4)];
}

const stone = (b: Bricks, c: RGB): void => void ([b.kind, b.mat, b.colour] = [1, 0, c]);
const within = (r: ArrayLike<number>, x: number, z: number): boolean => {
  let odd = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > z !== r[j + 1] > z && x < ((r[j] - r[i]) * (z - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) odd = !odd;
  return odd;
};

function dome(b: Bricks, p: Vector3, r: number, colour: RGB, bulb = true): void {
  stone(b, tone(colour, 0.98));
  round(b, p.x, p.y - 0.5, p.z, [[r * 0.98, 0], [r * 0.98, r * 0.5 + 0.5]], 20, r * 0.314);
  b.small(0, tone(colour, 1.06));
  const k = bulb ? 1 : 0.8;
  round(b, p.x, p.y + r * 0.5, p.z, [[r * 1.08, 0], [r * 1.08, r * 0.06], [r * 0.96, r * 0.1], [r * (bulb ? 1.07 : 0.97), r * 0.42 * k], [r * 0.99, r * 0.72 * k], [r * 0.78, r * 1.02 * k], [r * 0.46, r * 1.28 * k], [r * 0.16, r * 1.46 * k], [r * 0.05, r * 1.56 * k], [0.03, r * 1.95 * k]], 22);
}
function minaret(b: Bricks, x: number, z: number, r: number, h: number, colour: RGB): void {
  stone(b, colour);
  round(b, x, -3, z, [[r * 1.15, 0], [r * 1.1, 4], [r, 4.2], [r * 0.78, h + 3]], 10, r * 0.63);
  b.small(0, tone(colour, 1.07));
  for (const u of [0.62, 1]) round(b, x, h * u - 0.6, z, [[r * 0.8, 0], [r * 1.3, 0.5], [r * 1.3, 1.1], [r * 0.8, 1.2]], 12);
  chhatri(b, new Vector3(x, h + 0.5, z), r * 0.85, colour);
}

/** What lies between its walls on average: twice its area by the length of its outlines. */
const thick = (rings: readonly Int32Array[]): number => {
  let [area, long] = [0, 0];
  rings.forEach((r) => {
    for (let q = 0, j = r.length - 2; q < r.length; j = q, q += 2) {
      area += r[j] * r[q + 1] - r[q] * r[j + 1];
      long += Math.hypot(r[q] - r[j], r[q + 1] - r[j + 1]);
    }
  });
  return Math.abs(area) / Math.max(1, long);
};

interface Lot { rings: Float32Array[]; area: number; b: Around; h: number; sure: boolean; ink: RGB; n: number; look: Look; asian: boolean }
type Piece = { hat?: RGB; solids: Solid[]; more: (b: Bricks) => void; boxes?: number[][] };
const solid = (rings: Float32Array[], top: number, ink: RGB, n: number, o: Partial<Solid> = {}): Solid => ({ rings, top, low: 0, kind: 1, roof: 0, roofHeight: 0, wall: 0, cover: 1, ink, kin: n, ...o });
const thin = (at: At, out: number, a: number, half: number, u0: number, u1: number, b: Bricks): void => box(b, at, a - half, a + half, u0, u1, out - 0.25, out + 0.06);

/** A ledge along the top of the walls. */
function trim(b: Bricks, ring: Float32Array, h: number, c: RGB): void {
  b.small(0, c);
  for (let i = 0; i < Math.min(ring.length, 160); i += 2) {
    const [x, z, x1, z1] = [ring[i], ring[i + 1], ring[(i + 2) % ring.length], ring[(i + 3) % ring.length]];
    const w = Math.hypot(x1 - x, z1 - z);
    if (w > 0.6) box(b, frame(x, h, z, Math.atan2(z1 - z, x1 - x)), -0.25, w + 0.25, -0.7, 0.6, -0.25, 0.25);
  }
}
/** Tall narrow windows with pointed heads along the walls of a church or a mosque. */
function lancets(b: Bricks, ring: Float32Array, h: number, every: number): void {
  const area = ring.reduce((s, _, i) => (i % 2 ? s : s + ring[i] * ring[(i + 3) % ring.length] - ring[(i + 2) % ring.length] * ring[i + 1]), 0);
  const n = ring.length / 2;
  let left = 90;
  for (let i = 0; i < n; i++) {
    const [p, q] = [i, (i + 1) % n].map((k) => [ring[2 * k], ring[2 * k + 1]]);
    const w = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const count = Math.min(left, Math.floor(w / every));
    left -= count;
    const at = frame(p[0], 0, p[1], Math.atan2(q[1] - p[1], q[0] - p[0]));
    const out = area > 0 ? -1 : 1;
    for (let k = 0; k < count; k++) {
      const a = ((k + 0.5) / count) * w;
      const half = Math.min(0.9, every * 0.16);
      const side: At = (x, u, d) => at(out > 0 ? x : 2 * a - x, u, d * out);
      b.small(2, [58, 64, 76]);
      const [lo, hi] = [0.24 * h, 0.68 * h];
      const face = [[-half, lo], [half, lo], [half, hi], [0, hi + 1.9 * half], [-half, hi]].map(([x, u]) => side(a + (out > 0 ? x : -x), u, 0.05));
      const turned = face.map((v): [number, number] => [v.distanceTo(face[0]), v.y]);
      // seen from both sides, so that it doesn't matter which way the outline runs
      b.sheet(face, turned);
    }
  }
}

function shape(sort: Sort, l: Lot): Piece {
  const { rings, b: around, n, look } = l;
  const ring = rings[0];
  let { w, d } = around;
  let turn = -around.turn;
  if (w < d) [w, d, turn] = [d, w, turn + Math.PI / 2];
  const at = frame(around.x, 0, around.z, turn);
  const fill = l.area / Math.max(1, w * d);
  const { ink } = l;
  const body = (h: number, o: Partial<Solid> = {}): Solid => solid(rings, h, ink, n, o);
  const edge = (b: Bricks, h: number): void => { trim(b, ring, h, tone(ink, 1.07)); };
  const band = (b: Bricks, u: number, out: number, h: number): void => { b.small(0, tone(ink, 1.1)); box(b, at, -w / 2 - out, w / 2 + out, u, u + h, -d / 2 - out, d / 2 + out); };

  if (sort === 'column' || sort === 'tower' || sort === 'mast') {
    const round_ = ring.length >= 14 && fill < 0.9;
    const h = l.sure ? l.h : sort === 'mast' ? Math.max(60, d * 8) : sort === 'column' ? Math.min(28, Math.max(6, d * 4.5)) : Math.min(26, Math.max(9, d * 3.4));
    const r = d / 2;
    const mast = sort === 'mast';
    const grand = sort === 'tower' && round_ && d > 8;
    const thinTop = grand ? Math.max(0.24, 1 - 0.15 * (h / d)) : mast ? 0.5 : sort === 'tower' ? 0.86 : 0.8;
    return {
      solids: [], boxes: [[around.x, around.z, w / 2, d / 2, around.turn, 0, h, -1]],
      more: (b) => {
        const [x, z] = [around.x, around.z];
        stone(b, ink);
        if (sort === 'column' && d > 3) {
          // a pedestal in steps, and the shaft on it
          for (const [k, u] of [[1, 0.05], [0.84, 0.09], [0.66, 0.2]]) box(b, at, -r * k, r * k, -3, h * u, -r * k, r * k);
          band(b, h * 0.2, r * 0.7 - w / 2, 0);
        }
        const s = sort === 'column' && d > 3 ? 0.42 : 1;
        const foot = s < 1 ? h * 0.2 : -3;
        if (mast) {
          // a concrete shaft, a round room for the aerials near the top, and the mast itself
          const top = h * 0.72;
          round(b, x, 0, z, [[r, -3], [r * 0.72, h * 0.2], [r * 0.5, top]], 20, (2 * Math.PI * r) / 20);
          const q = Math.max(r * 0.95, 4);
          b.small(0, tone(ink, 1.1));
          round(b, x, top, z, [[r * 0.5, -q * 0.5], [q, 0], [q * 1.08, q * 0.2], [q * 1.08, q * 0.55], [q * 0.9, q * 0.7], [q * 0.3, q * 0.95]], 20);
          b.small(0, [176, 60, 48]);
          round(b, x, top, z, [[q * 0.16, q * 0.9], [q * 0.12, h * 0.2], [0.05, h * 0.28]], 8);
        } else if (round_ || s < 1) {
          round(b, x, 0, z, [[r * s, foot], [r * s * thinTop, h * 0.94]], grand ? 24 : 16, (2 * Math.PI * r * s) / (grand ? 24 : 16), grand ? 0.05 : 0);
          b.small(0, tone(ink, 1.08));
          const rings_ = grand ? [0.38, 0.56, 0.72, 0.86, 0.94] : [0.94];
          for (const u of rings_) { const q = r * s * (1 + (thinTop - 1) * u); round(b, x, h * u - 0.7, z, [[q, -0.8], [q + 0.9, 0], [q + 0.9, 0.9], [q * 0.96, 1]], grand ? 24 : 16); }
          const q = r * s * thinTop;
          round(b, x, h * 0.94, z, [[q * 0.9, 0], [q * 0.86, h * 0.02], [q * 0.6, h * 0.045], [0.03, h * 0.06]], 16);
        } else {
          const q = (k: number, u: number): Vector3[] => [at(-w / 2 * k, u, -d / 2 * k), at(w / 2 * k, u, -d / 2 * k), at(w / 2 * k, u, d / 2 * k), at(-w / 2 * k, u, d / 2 * k)];
          loft(b, q(1, -3), q(thinTop, h * 0.86));
          for (const u of [0.6, 0.84]) { b.small(0, tone(ink, 1.1)); const k = 1 + (thinTop - 1) * u; box(b, at, -w / 2 * k - 0.4, w / 2 * k + 0.4, h * u, h * u + 0.5, -d / 2 * k - 0.4, d / 2 * k + 0.4); }
          stone(b, tone(ink, 0.9));
          loft(b, q(thinTop, h * 0.86 + 0.5), q(0.03, h));
        }
      },
    };
  }

  if (sort === 'arch' && fill > 0.62 && l.area < 1500 && w / d < 7 && w > 3) {
    const h = l.sure ? l.h : Math.min(22, Math.max(5, w * 0.85));
    const half = Math.min(w * 0.2, h * 0.3);
    const spring = Math.min(h * 0.68 - half * 1.1, h * 0.5);
    const pier = (w / 2 - half) / 2;
    return {
      solids: [],
      // only its piers stand in the way: you can fly through
      boxes: [-1, 1].map((s) => { const p = at(s * (half + pier), 0, 0); return [p.x, p.z, pier, d / 2, -turn, 0, h, -1]; }),
      more: (b) => {
        pierced(b, at, -w / 2, w / 2, h * 0.86, -d / 2, d / 2, [[0, half, spring, spring + half * 1.25]], ink);
        stone(b, ink);
        for (const s of [-1, 1]) box(b, at, s * (half + pier) - pier, s * (half + pier) + pier, -3, 0, -d / 2, d / 2);
        box(b, at, -w / 2, w / 2, h * 0.86, h, -d / 2, d / 2);
        band(b, h * 0.84, 0.35, h * 0.03);
        band(b, h * 0.98, 0.25, h * 0.03);
        if (l.asian && h > 8) for (const s of [-1, 1]) chhatri(b, at(s * (w / 2 - Math.min(1.6, d * 0.3) * 1.3), h + 0.3, 0), Math.min(1.5, d * 0.28), ink);
      },
    };
  }

  const square = fill > 0.72 && w / d < 1.7;
  if (sort === 'mosque' || sort === 'tomb') {
    const h = l.sure ? (l.h > 1.1 * d ? d * 0.6 : l.h) : Math.min(13, Math.max(4.5, d * 0.45));
    const r = Math.min(11, d * (square ? 0.3 : 0.24));
    return {
      solids: [body(h)],
      more: (b) => {
        edge(b, h);
        if (d > 7) lancets(b, ring, h, 4.2);
        const c = at(0, h, 0);
        if (d > 4.5 && within(ring, c.x, c.z)) dome(b, c, r, tone(ink, sort === 'mosque' ? 1.06 : 1));
        if (w > 1.7 * d && d > 7) for (const s of [-1, 1]) { const p = at(s * w * 0.28, h, 0); if (within(ring, p.x, p.z)) dome(b, p, r * 0.72, ink); }
        if (sort === 'mosque' && l.area > 220) for (const s of [-1, 1]) { const p = at(s * (w / 2 - 1.2), 0, d / 2 - 1.2); minaret(b, p.x, p.z, Math.min(1.9, d * 0.07), h * 1.3 + r * 2, ink); }
        if (sort === 'tomb' && square && d > 9) for (const s of [-1, 1]) for (const e of [-1, 1]) chhatri(b, at(s * (w / 2 - d * 0.1), h + 0.3, e * (d / 2 - d * 0.1)), d * 0.05, ink);
      },
    };
  }
  if (sort === 'temple') {
    const south = l.asian;
    const h = l.sure ? (l.h > d ? d * 0.5 : l.h) : Math.min(11, Math.max(3.4, d * 0.4));
    // east of India halls under wide tiled roofs
    if (!south) return { hat: look.tiles[Math.floor(n * look.tiles.length)], solids: [body(h * 1.3, { roof: 5, roofHeight: h * 0.6, pitch: 0.75 })], more: () => undefined };
    const s = Math.min(8, d * 0.27);
    const tall = l.sure && l.h > d ? l.h - h : s * 3.1;
    const spot = [-0.26, 0].map((k) => at(k * (w - d * 0.5), h, 0)).find((p) => within(ring, p.x, p.z));
    return {
      solids: [body(h)],
      more: (b) => {
        edge(b, h);
        if (d > 6) lancets(b, ring, h, 3.8);
        if (!spot) return;
        const rows = [[1, 0], [0.97, 0.18], [0.88, 0.4], [0.72, 0.62], [0.5, 0.82], [0.3, 0.92], [0.26, 0.93]];
        const q = (k: number, u: number): Vector3[] => { const g = frame(spot.x, 0, spot.z, turn); return [[-1, -0.5], [-0.5, -1], [0.5, -1], [1, -0.5], [1, 0.5], [0.5, 1], [-0.5, 1], [-1, 0.5]].map(([x, z]) => g(x * s * k, h + u * tall, z * s * k)); };
        stone(b, tone(ink, 1.03));
        for (let i = 0; i + 1 < rows.length; i++) loft(b, q(rows[i][0], rows[i][1]), q(rows[i + 1][0], rows[i + 1][1]));
        b.small(0, tone(ink, 1.1));
        for (const [k, u] of rows.slice(1, 5)) loft(b, q(k * 1.06, u - 0.02), q(k * 1.06, u + 0.01));
        round(b, spot.x, h + tall * 0.92, spot.z, [[s * 0.2, 0], [s * 0.4, tall * 0.02], [s * 0.4, tall * 0.045], [s * 0.14, tall * 0.06], [s * 0.18, tall * 0.085], [0.03, tall * 0.14]], 14);
      },
    };
  }
  if (sort === 'church' && d > 5) {
    const h = l.sure && l.h > 1.3 * d ? l.h * 0.42 : l.sure ? l.h : Math.min(24, Math.max(6.5, d * 0.95));
    const steep = Math.min(0.5 * d * Math.max(0.5, look.steep * 1.9), 0.45 * h);
    const t = Math.min(4.2, Math.max(1.6, d * 0.19));
    const spire = l.sure && l.h > 1.3 * d ? l.h : h * 2.1;
    const ends = n < 0.5 ? [-1, 1] : [1, -1];
    const spot = ends.map((s) => at(s * (w / 2 - t * 1.05), 0, 0)).find((p) => within(ring, p.x, p.z));
    return {
      hat: look.tiles[Math.floor(n * look.tiles.length)],
      solids: [body(h, ring.length === 8 ? { roof: 3, roofHeight: steep } : { roof: 5, roofHeight: steep, pitch: 2 * steep / d })],
      more: (b) => {
        lancets(b, ring, h - steep, 4.6);
        if (!spot) return;
        const g = frame(spot.x, 0, spot.z, turn);
        const up = spire * 0.62;
        stone(b, ink);
        box(b, g, -t, t, -3, up, -t, t);
        b.small(0, tone(ink, 1.1));
        for (const u of [up * 0.55, up]) box(b, g, -t - 0.25, t + 0.25, u, u + 0.45, -t - 0.25, t + 0.25);
        b.small(2, [52, 56, 66]);
        for (const s of [-1, 1]) { box(b, g, -t * 0.3, t * 0.3, up * 0.66, up * 0.9, s * t - 0.05, s * t + 0.05); box(b, g, s * t - 0.05, s * t + 0.05, up * 0.66, up * 0.9, -t * 0.3, t * 0.3); }
        b.small(0, look.steep > 0.3 ? [84, 92, 96] : look.tiles[0]);
        const top = look.steep > 0.3 ? spire : up + t * 1.1;
        loft(b, [g(-t, up + 0.45, -t), g(t, up + 0.45, -t), g(t, up + 0.45, t), g(-t, up + 0.45, t)], [g(-0.03, top, -0.03), g(0.03, top, -0.03), g(0.03, top, 0.03), g(-0.03, top, 0.03)]);
      },
    };
  }
  // walls of plain stone, those of a fort with battlements
  const h = l.sure ? l.h : Math.min(sort === 'fort' ? 12 : 8, Math.max(3, d * 0.5));
  return {
    solids: [body(h)],
    more: (b) => {
      if (sort !== 'fort') return edge(b, h);
      let left = 220;
      b.small(0, tone(ink, 1.04));
      for (let i = 0; i < ring.length; i += 2) {
        const [x, z, x1, z1] = [ring[i], ring[i + 1], ring[(i + 2) % ring.length], ring[(i + 3) % ring.length]];
        const long = Math.hypot(x1 - x, z1 - z);
        const count = Math.min(left, Math.floor(long / 2.6));
        left -= count;
        const g = frame(x, h, z, Math.atan2(z1 - z, x1 - x));
        for (let k = 0; k < count; k++) thin(g, 0.1, ((k + 0.5) / count) * long, 0.75, -0.1, 1.2, b);
      }
    },
  };
}

export interface Stones { skip: Set<number>; pack: Pack | null }
/** All of a tile's buildings of that kind, and the numbers of what is built here. */
export function stonesOf(list: readonly Feature[], parts: readonly Feature[], tile: { z: number; x: number; y: number }, size: number, look: Look, land: string, split: number): Stones {
  const skip = new Set<number>();
  const k = size / 4096;
  const groups = new Map<unknown, number[]>();
  parts.forEach((p, i) => {
    const id = p.facts.building_id;
    if (id === undefined) return;
    const g = groups.get(id);
    if (g) g.push(i);
    else groups.set(id, [i]);
  });
  const metres = (r: Int32Array): Float32Array => Float32Array.from(r, (v) => v * k - size / 2);
  const mine = (r: Int32Array): boolean => {
    const [x0, x1, y0, y1] = extent({ type: 3, facts: {}, parts: [r] });
    return x0 + x1 >= 0 && x0 + x1 < 8192 && y0 + y1 >= 0 && y0 + y1 < 8192;
  };
  const asian = /^(India|Pakistan|Bangladesh|Nepal|Sri Lanka)$/.test(land);
  const quarters = Array.from({ length: split * split }, () => ({ b: new Bricks(), spans: [] as number[] }));
  const part = (v: number): number => Math.min(split - 1, Math.max(0, Math.floor((v / size + 0.5) * split)));
  const boxes: number[] = [];
  const outlines: number[] = [];
  const open: [Feature[], Feature[]] = [[], []];
  const put = (x: number, z: number, r: number, p: Piece): void => {
    const q = quarters[part(x) + split * part(z)];
    q.spans.push(q.b.corners, x, z, r);
    for (const s of p.solids) {
      const cover = p.hat ?? s.ink!;
      raise(q.b, s, 0, s.low ? 0 : -3, [cover, tone(cover, 0.94)], () => cover, look.style);
      const [x0, x1, y0, y1] = extentOf(s.rings[0]);
      boxes.push((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2, 0, s.low, s.top, outlines.length);
      outlines.push(s.rings.length);
      for (const ring of s.rings) outlines.push(ring.length, ...ring);
    }
    q.b.seed = 90;
    p.more(q.b);
    for (const c of p.boxes ?? []) boxes.push(...c);
  };
  // each of them once, on the outline closest to it; what else the map has on that spot goes
  const middles = list.map((f) => { const [x0, x1, y0, y1] = extent(f); return [((x0 + x1) / 2) * k - size / 2, ((y0 + y1) / 2) * k - size / 2, Math.max(x1 - x0, y1 - y0) * k]; });
  const famous = famousIn(tile, size).map((v) => {
    let [best, off] = [-1, v.reach];
    middles.forEach(([x, z, w], i) => { const far = Math.hypot(x - v.x, z - v.z); if (far < off && w > v.least) [best, off] = [i, far]; });
    return { ...v, i: best, over: best < 0 ? [] : middles.flatMap(([x, z, w], i) => (i !== best && Math.hypot(x - middles[best][0], z - middles[best][1]) < middles[best][2] * 0.5 + 8 && w < middles[best][2] * 1.5 && middles[best][2] < 60 ? [i] : [])) };
  });
  list.forEach((f, i) => {
    const group = groups.get(f.facts.id) ?? [];
    const outline = f.parts[0];
    if (!outline || outline.length < 6 || f.facts.is_underground) return;
    const around = boxAround(metres(outline));
    if (famous.some((v) => v.over.includes(i))) {
      skip.add(i);
      return;
    }
    const fame = famous.find((v) => v.i === i);
    const of = group.map((g) => parts[g]);
    const high = Math.max(known(f.facts), ...of.map((p) => known(p.facts)), 0);
    const sort = fame ? 'plain' : sortOf(f.facts, high, around, thick(f.parts) * k);
    const fixed = settle(f, of, k);
    const down = group.length ? grounded(fixed) : null;
    const lowest = fixed.length ? Math.min(...fixed.map((p) => low(p.facts))) : 0;
    const gaps = group.length ? !!down || lowest > 2.5 || of.some((p) => !known(p.facts)) : !!f.facts.has_parts;
    if (!sort && !gaps) return;
    skip.add(i);
    for (const g of group) skip.add(list.length + g);
    const n = own(around.x, around.z);
    if (fame) {
      if (mine(outline)) put(around.x, around.z, Math.min(around.w, around.d) / 2, fame.build(around, of.map((p) => ({ facts: p.facts, rings: p.parts.map(metres) })), f.parts.map(metres)));
      return;
    }
    if (down) fixed.splice(0, fixed.length, ...down);
    if (!sort) {
      if (lowest > 2.5) open[0].push({ ...f, facts: { ...f.facts, has_parts: false, height: lowest, min_height: 0, min_floor: 0 } });
      if (fixed.length) open[1].push(...fixed);
      else open[0].push({ ...f, facts: { ...f.facts, has_parts: false } });
      return;
    }
    const ink = stoneOf(f.facts, sort, land, own(around.x, around.z, 5));
    if (!fixed.length) {
      for (const rings of areasOf(f)) {
        if (!mine(rings[0])) continue;
        const m = rings.map(metres);
        const b = boxAround(m[0]);
        const area = areaOf(m);
        if (area < 3 || b.w < 1 || b.d < 1) continue;
        const sure = known(f.facts) > 0;
        put(b.x, b.z, Math.min(b.w, b.d) / 2, shape(sort, { rings: m, area, b, h: sure ? known(f.facts) : Math.min(14, heightOf(f.facts, area, 0, look, n)), sure, ink, n, look, asian }));
      }
      return;
    }
    if (!mine(outline)) return;
    // all its parts as one, so that they stand on the same ground
    const solids: Solid[] = [];
    // only its domes are drawn on the map: walls under them
    const walls = lowest > 2.5 ? f.parts.map(metres) : null;
    if (walls) solids.push(solid(walls, lowest, ink, n));
    const round_: (() => void)[] = [];
    let to: Bricks | null = null;
    for (const p of fixed) for (const rings of areasOf(p)) {
      const m = rings.map(metres);
      const b = boxAround(m[0]);
      const [h, from] = [known(p.facts) || Math.min(12, b.d * 0.6), low(p.facts)];
      if (h <= from + 0.2 || areaOf(m) < 0.4) continue;
      const roof = String(p.facts.roof_shape ?? '');
      const painted = colourOf(p.facts.facade_color);
      const mine_ = painted ? tone(painted, 0.84) : ink;
      const cover = colourOf(p.facts.roof_color);
      const top = cover ? tone(cover, 0.84) : mine_;
      const wide = Math.min(b.w, b.d);
      const rise = Math.min(h - from, Number(p.facts.roof_height) || (/dome|round/.test(roof) ? wide / 2 : /onion/.test(roof) ? wide * 0.9 : look.steep * wide));
      if (/dome|onion/.test(roof) && Math.max(b.w, b.d) < 1.35 * wide) {
        if (h - rise > from + 0.1) solids.push(solid(m, h - rise, mine_, n, { low: from }));
        const r = wide / 2;
        const bulb = /onion/.test(roof);
        round_.push(() => {
          to!.small(0, top);
          round(to!, b.x, h - rise, b.z, bulb ? [[r * 0.9, 0], [r * 1.12, rise * 0.24], [r * 1.05, rise * 0.42], [r * 0.7, rise * 0.64], [r * 0.24, rise * 0.82], [0.03, rise]] : [0, 0.2, 0.4, 0.6, 0.8, 0.93, 1].map((t) => [Math.max(0.03, r * Math.cos(t * Math.PI / 2)), rise * Math.sin(t * Math.PI / 2)] as const), 20);
        });
        continue;
      }
      const kind = /pyramid/.test(roof) ? 1 : /gabled/.test(roof) && m[0].length === 8 ? 3 : /hipped/.test(roof) ? 5 : 0;
      if (from < 1 && h > 7 && areaOf(m) > 60 && (sort === 'church' || sort === 'mosque')) round_.push(() => lancets(to!, m[0], kind ? h - rise : h, 5));
      solids.push(solid(m, h, mine_, n, { low: from, roof: kind, roofHeight: kind ? rise : 0, pitch: (2 * rise) / wide }));
    }
    put(around.x, around.z, Math.min(around.w, around.d) / 2, { solids, more: (b) => {
      to = b;
      round_.forEach((g) => g());
      if (!walls) return;
      trim(b, walls[0], lowest, tone(ink, 1.07));
      if (sort === 'mosque' || sort === 'temple' || sort === 'church') lancets(b, walls[0], lowest, 4.2);
    } });
  });
  if (!skip.size) return { skip, pack: null };
  const chunks: Chunk[] = quarters.map(({ b, spans }) => ({ kits: [], own: b.size ? { ...b.arrays(), spans: Float32Array.from(spans) } : null }));
  const made: Pack = { chunks, boxes: Float32Array.from(boxes), rings: Float32Array.from(outlines) };
  return { skip, pack: open[0].length + open[1].length ? both(made, packed(townOf(open[0], open[1], size, look), size, look, split, [])) : made };
}
const extentOf = (r: Float32Array): [number, number, number, number] => {
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < r.length; i += 2) [x0, x1, z0, z1] = [Math.min(x0, r[i]), Math.max(x1, r[i]), Math.min(z0, r[i + 1]), Math.max(z1, r[i + 1])];
  return [x0, x1, z0, z1];
};
const areaOf = (m: readonly Float32Array[]): number => m.reduce((s, r, i) => {
  let a = 0;
  for (let q = 0, j = r.length - 2; q < r.length; j = q, q += 2) a += r[j] * r[q + 1] - r[q] * r[j + 1];
  return s + ((i ? -1 : 1) * Math.abs(a)) / 2;
}, 0);

/** Two packs as one. */
export function both(a: Pack, b: Pack): Pack {
  const boxes = new Float32Array(a.boxes.length + b.boxes.length);
  boxes.set(a.boxes);
  boxes.set(b.boxes, a.boxes.length);
  for (let i = a.boxes.length + 7; i < boxes.length; i += 8) if (boxes[i] >= 0) boxes[i] += a.rings.length;
  const rings = new Float32Array(a.rings.length + b.rings.length);
  rings.set(a.rings);
  rings.set(b.rings, a.rings.length);
  return { chunks: [...a.chunks, ...b.chunks.filter((c) => c.own || c.kits.length)], boxes, rings };
}
