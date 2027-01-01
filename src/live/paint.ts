import { areasOf, type Feature } from './mvt';
import type { Look } from './lands';

/** Draws the ground as the map has it: streets, water, parks, woods, fields, squares. Where the map says nothing the picture stays clear, and the
 *  land underneath shows. */

export const GROUND_FACTS = {
  segment: ['class', 'subtype', 'road_flags', 'level_rules', 'rail_flags'],
  water: ['class', 'subtype', 'is_intermittent'],
  land: ['class', 'subtype'],
  land_cover: ['subtype'],
  land_use: ['class', 'subtype'],
  infrastructure: ['class', 'subtype'],
  building: ['is_underground'],
} as const;

/** One tile, ready to be drawn at any size. */
export interface Sheet {
  z: number;
  x: number;
  y: number;
  /** metres to each side of the tile's length, for widths of streets */
  size: number;
  fills: Map<string, Path2D>;
  strokes: Map<string, { path: Path2D; kind: 'road' | 'path' | 'rail' | 'water' | 'run'; width: number }>;
  houses: Path2D | null;
}

const WIDTH: Record<string, number> = { motorway: 21, trunk: 16, primary: 13, secondary: 10.5, tertiary: 8.4, residential: 6.2, unclassified: 6, living_street: 5, service: 3.8, pedestrian: 5, footway: 1.9, sidewalk: 1.9, steps: 2, path: 1.3, cycleway: 2.2, bridleway: 1.5, track: 2.5, unknown: 4.5 };
const PATHS = new Set(['pedestrian', 'footway', 'steps', 'path', 'cycleway', 'bridleway', 'sidewalk', 'track']);
const RIVERS: Record<string, number> = { river: 16, canal: 9, stream: 2.2, ditch: 1.4, drain: 1.6 };

/** What a piece of land is drawn as; null: nothing. */
function landOf(layer: string, f: Feature): string | null {
  const [a, b] = [String(f.facts.subtype ?? ''), String(f.facts.class ?? '')];
  if (layer === 'water') return f.facts.is_intermittent ? null : b === 'swimming_pool' ? 'pool' : 'water';
  if (layer === 'land_cover') return a === 'urban' ? 'town' : a === 'snow' ? 'ice' : a === 'forest' ? 'cover' : a === 'mangrove' ? 'wood' : a === 'wetland' ? 'marsh' : a === 'crop' ? 'crop' : a === 'shrub' ? 'bush' : a === 'grass' ? 'green' : null;
  if (layer === 'land') return /forest|wood|tree/.test(a + b) ? 'wood' : a === 'glacier' ? 'ice' : a === 'wetland' ? 'marsh' : b === 'beach' ? 'sand' : a === 'sand' || b === 'sand' ? 'dunes' : a === 'grass' ? 'meadow' : a === 'shrub' ? 'scrub' : b === 'bare_rock' || b === 'scree' || b === 'shingle' ? 'rock' : null;
  if (layer === 'infrastructure') return b === 'runway' || b === 'taxiway' ? 'runway' : b === 'apron' ? 'apron' : a === 'transit' && b === 'parking' ? 'parking' : b === 'pier' || b === 'breakwater' || b === 'quay' ? 'pier' : null;
  switch (a) {
    case 'agriculture': return b === 'farmyard' ? 'yard' : b === 'meadow' ? 'meadow' : 'farm';
    case 'horticulture': return b === 'garden' || b === 'flowerbed' ? 'park' : b === 'greenhouse_horticulture' ? 'yard' : 'orchard';
    case 'park': case 'protected': return a === 'park' ? 'park' : null;
    case 'managed': case 'grass': return 'park';
    case 'golf': return b === 'green' || b === 'tee' || b === 'driving_range' || b === 'fairway' ? 'lawn' : b === 'bunker' ? 'sand' : b === 'golf_course' ? 'park' : null;
    case 'recreation': return b === 'pitch' || b === 'playground' || b === 'track' || b === 'stadium' ? 'pitch' : b === 'recreation_ground' ? 'park' : null;
    case 'cemetery': return 'meadow';
    case 'residential': return 'town';
    case 'developed': return b === 'industrial' || b === 'works' || b === 'railway' ? 'works' : b === 'brownfield' ? 'rock' : 'centre';
    case 'education': case 'medical': case 'religious': case 'military': case 'entertainment': return a === 'military' ? null : 'campus';
    case 'pedestrian': return 'square';
    case 'transportation': return 'works';
    case 'construction': case 'landfill': case 'resource_extraction': return 'rock';
    default: return null;
  }
}

const under = (v: unknown, word: string): boolean => typeof v === 'string' && v.includes(word);

export function sheetOf(tiles: Record<string, Feature[]>[], z: number, x: number, y: number, size: number): Sheet {
  const sheet: Sheet = { z, x, y, size, fills: new Map(), strokes: new Map(), houses: null };
  const trace = (p: Path2D, r: Int32Array, close: boolean): void => {
    p.moveTo(r[0], r[1]);
    for (let i = 2; i < r.length; i += 2) p.lineTo(r[i], r[i + 1]);
    if (close) p.closePath();
  };
  const line = (key: string, kind: 'road' | 'path' | 'rail' | 'water' | 'run', width: number, f: Feature): void => {
    let s = sheet.strokes.get(key);
    if (!s) sheet.strokes.set(key, (s = { path: new Path2D(), kind, width }));
    for (const r of f.parts) trace(s.path, r, false);
  };
  for (const layers of tiles)
    for (const [layer, list] of Object.entries(layers))
      for (const f of list) {
        if (layer === 'segment') {
          const what = String(f.facts.class ?? 'unknown');
          if (under(f.facts.road_flags, 'is_tunnel') || under(f.facts.rail_flags, 'is_tunnel') || f.facts.subtype === 'water') continue;
          if (f.facts.subtype === 'rail') {
            if (what !== 'subway') line('rail', 'rail', 3.6, f);
          } else line(what, PATHS.has(what) ? 'path' : 'road', WIDTH[what] ?? 4.5, f);
        } else if (layer === 'building') {
          if (f.facts.is_underground) continue;
          sheet.houses ??= new Path2D();
          for (const rings of areasOf(f)) for (const r of rings) trace(sheet.houses, r, true);
        } else if (f.type === 3) {
          const what = landOf(layer, f);
          if (!what) continue;
          // one by one: two woods that overlap are still woods
          const p = new Path2D();
          for (const r of f.parts) if (r.length > 5) trace(p, r, true);
          for (const name of layer === 'water' && f.facts.subtype === 'ocean' ? [what, 'sea'] : [what]) {
            const all = sheet.fills.get(name);
            if (all) all.addPath(p);
            else sheet.fills.set(name, new Path2D(p));
          }
        } else if (f.type === 2 && layer === 'water') {
          const what = String(f.facts.class ?? '');
          if (RIVERS[what] && !f.facts.is_intermittent) line(`w-${what}`, 'water', RIVERS[what], f);
        } else if (f.type === 2 && layer === 'infrastructure') {
          const what = landOf(layer, f);
          if (what === 'runway') line(String(f.facts.class), 'run', f.facts.class === 'runway' ? 45 : 18, f);
          else if (what === 'pier') line('pier', 'run', 6, f);
        }
      }
  return sheet;
}

const WATER = 'rgb(58,98,128)';
/** colour and how much of it covers the land, from the bottom up */
const FILLS: readonly (readonly [string, string, number])[] = [
  ['crop', '', 1], ['bush', '112,116,76', 0.25], ['green', '118,126,72', 0.3], ['cover', '58,74,40', 0.5], ['town', '', 1], ['farm', '', 1], ['meadow', '118,128,66', 0.55], ['scrub', '106,106,64', 0.5], ['marsh', '92,104,70', 0.5],
  ['rock', '146,138,126', 0.5], ['sand', '204,186,146', 0.85], ['dunes', '204,180,134', 0.34], ['ice', '232,238,244', 0.95], ['orchard', '92,106,52', 0.6], ['yard', '150,138,116', 0.6],
  ['campus', '140,138,122', 0.55], ['works', '140,136,130', 0.75], ['centre', '148,144,136', 0.75], ['wood', '52,70,36', 0.82], ['park', '96,116,54', 0.72], ['lawn', '104,134,58', 0.8],
  ['square', '168,160,146', 0.8], ['pitch', '98,126,66', 0.75], ['apron', '150,150,146', 0.9], ['parking', '108,107,106', 0.8],
];

export interface Window {
  /** the corner and the side, as parts of the whole map */
  x: number;
  y: number;
  side: number;
  /** metres along the side */
  metres: number;
}

type Board = OffscreenCanvasRenderingContext2D;
const place = (g: Board, s: Sheet, w: Window, px: number): number => {
  const k = px / w.side; // points for the whole map
  const t = 1 / 2 ** s.z;
  g.setTransform((k * t) / 4096, 0, 0, (k * t) / 4096, (s.x * t - w.x) * k, (s.y * t - w.y) * k);
  g.beginPath();
  return 4096 / s.size; // units for a metre
};
/** only inside its own square: what hangs over its edge is drawn by the next one too */
const clipped = (g: Board, s: Sheet, w: Window, px: number, draw: (unit: number) => void): void => {
  g.save();
  const unit = place(g, s, w, px);
  const over = (1.2 * w.metres * unit) / px;
  g.rect(-over, -over, 4096 + 2 * over, 4096 + 2 * over);
  g.clip();
  draw(unit);
  g.restore();
};

const QUILT = 512;
let quilt: { of: readonly [number, number]; picture: OffscreenCanvas } | null = null;
/** Farmland: the map knows where it is, but not where one field ends. Those are laid out as large as is usual in the country. */
function patchwork(g: Board, s: Sheet, look: Look): CanvasPattern {
  const [w, d] = look.fields;
  const [cols, rows] = [6, 10];
  if (quilt?.of !== look.fields) {
    const picture = new OffscreenCanvas(QUILT, QUILT);
    const q = picture.getContext('2d')!;
    const r = (a: number, b: number): number => {
      const v = Math.sin(a * 127.1 + b * 311.7 + 4.7) * 43758.5453;
      return v - Math.floor(v);
    };
    const tints = [[150, 142, 84], [116, 126, 64], [178, 160, 108], [94, 110, 54], [140, 118, 82], [130, 134, 74], [162, 148, 92]];
    for (let j = 0; j < rows; j++) {
      const [y0, y1] = [j, j + 1].map((k) => ((k + (k % rows ? 0.5 * (r(k, 90) - 0.5) : 0)) / rows) * QUILT);
      const shift = r(j, 50);
      for (let i = 0; i < cols; i++) {
        const [x0, x1] = [i, i + 1].map((k) => ((k + shift + 0.6 * (r(k % cols, j) - 0.5)) / cols) * QUILT);
        const t = tints[Math.floor(r(i + 9, j + 3) * tints.length)];
        for (const back of [0, QUILT]) {
          q.fillStyle = `rgba(${t.join()},0.5)`;
          q.fillRect(x0 - back, y0, x1 - x0, y1 - y0);
          // a bank or a track between two fields
          q.fillStyle = 'rgba(84,90,50,0.3)';
          q.fillRect(x0 - back, y0, 1.6, y1 - y0);
          q.fillRect(x0 - back, y0, x1 - x0, 1.6);
        }
      }
    }
    quilt = { of: look.fields, picture };
  }
  // laid from the same corner of the world everywhere, and turned a little where streets don't run by the compass
  const north = Math.PI * (1 - (2 * (s.y + 0.5)) / 2 ** s.z);
  const unit = 4096 / (40030174 / 2 ** s.z / Math.cosh(Math.round(north * 30) / 30));
const a = w > 500 ? 0 : 0.42;
  const [c, n, pw, ph] = [Math.cos(a), Math.sin(a), w * cols * unit, d * rows * unit];
  // only what is left of whole patterns: the numbers of the whole world are too large to draw with
  const [u, v] = [(((c * s.x + n * s.y) * 4096) / pw) % 1, (((c * s.y - n * s.x) * 4096) / ph) % 1];
  const m = new DOMMatrix([(c * pw) / QUILT, (n * pw) / QUILT, (-n * ph) / QUILT, (c * ph) / QUILT, -(c * u * pw - n * v * ph), -(n * u * pw + c * v * ph)]);
  const p = g.createPattern(quilt.picture, 'repeat')!;
  p.setTransform(m);
  return p;
}

/** The picture of the ground, over a clear sheet. */
export function paint(g: Board, px: number, w: Window, sheets: readonly Sheet[], look: Look): void {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, px, px);
  g.lineJoin = g.lineCap = 'round';
  const dot = w.metres / px; // m for a point
  const each = (draw: (s: Sheet, unit: number) => void): void => sheets.forEach((s) => clipped(g, s, w, px, (unit) => draw(s, unit)));
  const yard = look.yard.join();
  // from high up a town is as much roofs and streets as gardens
  const far = Math.min(1, Math.max(0, (dot - 1.5) / 6));
  const above = look.yard.map((v, i) => {
    const roofs = look.tiles.reduce((a, t) => a + t[i], 0) / look.tiles.length;
    const top = look.style.pitched * roofs + (1 - look.style.pitched) * 150;
    return Math.round(v + (0.55 * top + 0.45 * 138 - v) * 0.7 * far);
  }).join();
  for (const [what, colour, much] of FILLS)
    each((s) => {
      const p = s.fills.get(what);
      if (!p) return;
      if (what === 'crop' || what === 'farm') g.fillStyle = patchwork(g, s, look);
      else g.fillStyle = `rgba(${colour || (what === 'town' ? above : yard)},${what === 'town' ? Math.max(0.35 + 0.5 * look.paved, 0.85 * far) : much})`;
      g.fill(p, what === 'town' ? 'nonzero' : 'evenodd');
    });
  // round every house lies a yard or a pavement, also where the map has no name for the land
  if (dot < 4)
    each((s, unit) => {
      if (!s.houses) return;
      for (const [wide, a] of [[34, 0.34], [18, 0.4], [7, 0.4]]) {
        g.strokeStyle = `rgba(${yard},${a * (0.45 + 0.9 * look.paved)})`;
        g.lineWidth = wide * unit;
        g.stroke(s.houses);
      }
    });
  each((s, unit) => {
    const p = s.fills.get('water');
    g.fillStyle = WATER;
    if (p) g.fill(p, 'nonzero');
    const pool = s.fills.get('pool');
    if (pool) {
      g.fillStyle = 'rgb(70,140,160)';
      g.fill(pool, 'nonzero');
    }
    for (const l of s.strokes.values()) if (l.kind === 'water') {
      if (l.width < dot * 0.6) continue;
      g.strokeStyle = WATER;
      g.lineWidth = l.width * unit;
      g.stroke(l.path);
    }
    const pier = s.fills.get('pier');
    if (pier) {
      g.fillStyle = 'rgb(150,146,138)';
      g.fill(pier, 'nonzero');
    }
  });
  const stroke = (s: Sheet, unit: number, l: { path: Path2D; width: number }, extra: number, colour: string, a: number): void => {
    // what is thinner than a point gets paler instead
    const wide = l.width * (l.width < 20 ? look.streets : 1) + extra;
    const thin = Math.min(1, wide / (1.15 * dot));
    if (a * thin < 0.1) return;
    g.strokeStyle = `rgba(${colour},${a * thin})`;
    g.lineWidth = Math.max(wide, 1.15 * dot) * unit;
    g.stroke(l.path);
  };
  const order = (s: Sheet, kind: string): { path: Path2D; width: number; kind: string }[] => [...s.strokes.values()].filter((l) => l.kind === kind).sort((a, b) => a.width - b.width);
  each((s, unit) => {
    const field = s.fills.get('runway');
    if (field) {
      g.fillStyle = 'rgb(92,92,94)';
      g.fill(field, 'nonzero');
    }
    for (const l of order(s, 'run')) stroke(s, unit, l, 0, '94,94,96', 1);
  });
  each((s, unit) => {
    for (const l of order(s, 'path')) stroke(s, unit, l, 0, l.width === WIDTH.track || l.width === WIDTH.path ? '156,138,108' : '172,165,152', 0.85);
  });
  // pavements and verges first, all of them, so that crossings stay open
  if (dot < 4) each((s, unit) => order(s, 'road').forEach((l) => stroke(s, unit, l, l.width > 15 ? 5 : l.width > 5 ? 2.6 : 0.8, '150,146,138', 0.7)));
  each((s, unit) => order(s, 'road').forEach((l) => stroke(s, unit, l, 0, l.width > 9 ? '78,77,76' : l.width > 5 ? '92,90,87' : '112,108,102', 0.96)));
  each((s, unit) => {
    for (const l of order(s, 'rail')) {
      stroke(s, unit, l, 1.4, '122,112,102', 0.9);
      if (dot < 0.4) stroke(s, unit, { path: l.path, width: 1.6 }, 0, '70,64,60', 0.9);
    }
  });
  if (dot < 1) {
    // lines down the middle of wider streets
    each((s, unit) => {
      g.setLineDash([5 * unit, 6 * unit]);
      for (const l of order(s, 'road')) if (l.width > 8) {
        g.strokeStyle = `rgba(222,220,210,${Math.min(0.75, 0.22 / dot)})`;
        g.lineWidth = Math.max(0.22, 0.7 * dot) * unit;
        g.stroke(l.path);
      }
      g.setLineDash([]);
    });
  }
  each((s, unit) => {
    if (!s.houses) return;
    if (dot < 2) for (const [wide, a] of [[5, 0.1], [2.6, 0.14], [1.2, 0.2]]) {
      // darker at the foot of walls
      g.strokeStyle = `rgba(20,20,24,${a})`;
      g.lineWidth = wide * unit;
      g.stroke(s.houses);
    }
    const t = look.tiles[0];
    g.fillStyle = look.style.pitched > 0.5 ? `rgb(${t.map((v) => Math.round(0.55 * v + 0.45 * ((t[0] + t[1] + t[2]) / 3) - 4)).join()})` : 'rgb(146,140,130)';
    g.fill(s.houses, 'nonzero');
  });
}

/** Where it is light at night. Red: towns; green: streets and squares, brighter than the yards; blue: roads out in the country, and roofs, which are dark. */
export function lamps(g: Board, px: number, w: Window, sheets: readonly Sheet[]): void {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#000';
  g.fillRect(0, 0, px, px);
  g.globalCompositeOperation = 'lighten';
  g.lineJoin = g.lineCap = 'round';
  const dot = w.metres / px;
  for (const s of sheets)
    clipped(g, s, w, px, (unit) => {
      const fill = (colour: string, ...kinds: string[]): void => {
        g.fillStyle = colour;
        for (const k of kinds) {
          const p = s.fills.get(k);
          if (p) g.fill(p, 'nonzero');
        }
      };
      fill('#f00', 'town');
      fill('#f80', 'centre', 'works', 'square', 'parking', 'apron');
      if (s.houses && dot < 4) {
        g.strokeStyle = '#f00';
        g.lineWidth = 60 * unit;
        g.stroke(s.houses);
      }
      // no lamps on the water, but on the bridges over it
      g.globalCompositeOperation = 'source-over';
      fill('#000', 'water');
      g.strokeStyle = '#000';
      for (const l of s.strokes.values()) if (l.kind === 'water') {
        g.lineWidth = Math.max(l.width, dot) * unit;
        g.stroke(l.path);
      }
      g.globalCompositeOperation = 'lighten';
      for (const l of s.strokes.values()) if (l.kind === 'road' || l.kind === 'run') {
        const wide = Math.max(l.width + 3, 1.3 * dot);
        const v = Math.round(255 * Math.min(1, (l.width + 3) / wide) * (l.width > 7 ? 1 : 0.72));
        g.strokeStyle = `rgb(0,${v},${l.width > 15 || l.kind === 'run' ? Math.round(v * 0.5) : 0})`;
        g.lineWidth = wide * unit;
        g.stroke(l.path);
      }
    });
  g.globalCompositeOperation = 'source-over';
}
/** How much of `alpha` tells how much of the land a picture covers; what is above that is light from lamps. The same in earthShaders.ts. */
export const COVERS = 0.875;

/** White where people live and nothing stands yet, black elsewhere. */
export function homes(g: Board, px: number, w: Window, sheets: readonly Sheet[]): void {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#000';
  g.fillRect(0, 0, px, px);
  const each = (draw: (s: Sheet, unit: number) => void): void => {
    for (const s of sheets) clipped(g, s, w, px, (unit) => draw(s, unit));
  };
  each((s) => {
    g.fillStyle = '#fff';
    const p = s.fills.get('town');
    if (p) g.fill(p, 'nonzero');
  });
  each((s, unit) => {
    g.fillStyle = g.strokeStyle = '#000';
    for (const k of ['water', 'wood', 'park', 'lawn', 'pitch', 'square', 'runway', 'apron', 'parking', 'pool', 'works', 'campus', 'farm', 'meadow', 'orchard', 'sand', 'dunes', 'ice', 'marsh']) {
      const p = s.fills.get(k);
      if (p) g.fill(p, 'nonzero');
    }
    for (const l of s.strokes.values()) {
      g.lineWidth = (l.width + 4) * unit;
      g.stroke(l.path);
    }
    if (s.houses) {
      g.fill(s.houses, 'nonzero');
      g.lineWidth = 8 * unit;
      g.stroke(s.houses);
    }
  });
}

/** White where the sea is, black elsewhere. */
export function seaMask(g: Board, px: number, w: Window, sheets: readonly Sheet[]): void {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#000';
  g.fillRect(0, 0, px, px);
  for (const s of sheets)
    clipped(g, s, w, px, () => {
      g.fillStyle = '#fff';
      const sea = s.fills.get('sea');
      if (sea) g.fill(sea, 'nonzero');
    });
}

/** What may grow or be dug where. Red: streets, houses and water; green: woods; blue: water, and a little of it in parks and round houses. */
export function mask(g: Board, px: number, w: Window, sheets: readonly Sheet[]): void {
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#000';
  g.fillRect(0, 0, px, px);
  g.globalCompositeOperation = 'lighter';
  for (const s of sheets)
    clipped(g, s, w, px, (unit) => {
      g.fillStyle = '#0f0';
      const wood = s.fills.get('wood');
      if (wood) g.fill(wood, 'nonzero');
      const cover = s.fills.get('cover');
      g.fillStyle = '#080';
      if (cover) g.fill(cover, 'nonzero');
      // now and then one in the fields and in the bush, none in the desert
      g.fillStyle = '#000002';
      for (const k of ['crop', 'farm', 'bush', 'green']) {
        const p = s.fills.get(k);
        if (p) g.fill(p, 'nonzero');
      }
      g.fillStyle = g.strokeStyle = '#00001c';
      for (const k of ['park', 'orchard', 'campus']) {
        const p = s.fills.get(k);
        if (p) g.fill(p, 'nonzero');
      }
      if (s.houses) {
        g.lineWidth = 22 * unit;
        g.stroke(s.houses);
      }
      g.fillStyle = '#f0f';
      const water = s.fills.get('water');
      if (water) g.fill(water, 'nonzero');
      g.fillStyle = g.strokeStyle = '#f00';
      for (const l of s.strokes.values()) {
        g.lineWidth = (l.width + 2) * unit;
        g.stroke(l.path);
      }
      for (const k of ['pitch', 'square', 'runway', 'apron', 'parking', 'pool', 'works', 'centre', 'sand', 'dunes']) {
        const p = s.fills.get(k);
        if (p) g.fill(p, 'nonzero');
      }
      if (s.houses) {
        g.fill(s.houses, 'nonzero');
        g.lineWidth = 4 * unit;
        g.stroke(s.houses);
      }
    });
  g.globalCompositeOperation = 'source-over';
}
