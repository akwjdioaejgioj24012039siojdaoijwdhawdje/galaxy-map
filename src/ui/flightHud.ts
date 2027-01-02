import { bearing, distance, type EarthMap, type Geo } from '../data/earth';
import type { WorldPlace } from '../data/worldPlaces';
import { STATION_AT } from '../render/stationSky';

const FACE = '"Atkinson Hyperlegible Next Variable", "Atkinson Hyperlegible Next", sans-serif';
const DEG = 180 / Math.PI;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
export const far = (m: number): string => (m < 95 ? `${Math.round(m / 5) * 5} m` : m < 950 ? `${Math.round(m / 50) * 50} m` : m < 9950 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 1000).toLocaleString('en-US')} km`);

export interface Seen {
  x: number;
  y: number;
}

/** What a pilot sees of the way: a compass along the top with the real places on it, and names over places and towns near by. */
export class FlightHud {
  private readonly canvas = document.createElement('canvas');
  /** towns near you, looked up now and then */
  private towns: { name: string; at: Geo; people: number }[] = [];
  private from: Geo | null = null;
  /** the first line that is free for names, px */
  private top = 78;

  constructor() {
    this.canvas.className = 'sky-names flight-hud';
    this.canvas.hidden = true;
    this.canvas.setAttribute('aria-hidden', 'true'); // the panel says the same in words
    document.body.append(this.canvas);
  }

  hide(): void {
    this.canvas.hidden = true;
    document.body.removeAttribute('data-flight');
  }

  /** `spot`: where a place shows on screen, or null; `goal`: the place the ship is set to fly to. */
  update(map: EarthMap | null, list: readonly WorldPlace[], radius: number, at: Geo & { up: number; heading: number }, spot: (g: Geo) => Seen | null, goal: string, found: ReadonlySet<string>, w: number, h: number, left: number): void {
    const { canvas } = this;
    canvas.hidden = false;
    document.body.setAttribute('data-flight', '');
    const k = Math.min(2, devicePixelRatio);
    if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(h * k)) [canvas.width, canvas.height] = [Math.round(w * k), Math.round(h * k)];
    const c = canvas.getContext('2d')!;
    c.setTransform(k, 0, 0, k, 0, 0);
    c.clearRect(0, 0, w, h);
    c.lineJoin = 'round';
    this.top = (w <= 720 ? 120 : 78) + (document.getElementById('hint')?.textContent ? 46 : 0);
    const places = list.map((p) => ({ p, away: distance(at, p, radius) })).sort((a, b) => a.away - b.away);
    this.names(c, map, at, spot, goal, places, w, h, left);
    this.compass(c, at, goal, found, places, w, left, !!map);
  }

  private write(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, colour: string, weight = 500): void {
    c.font = `${weight} ${size}px ${FACE}`;
    c.strokeStyle = 'rgba(12, 14, 18, 0.6)';
    c.lineWidth = 3;
    c.strokeText(text, x, y);
    c.fillStyle = colour;
    c.fillText(text, x, y);
  }

  private names(c: CanvasRenderingContext2D, map: EarthMap | null, at: Geo & { up: number }, spot: (g: Geo) => Seen | null, goal: string, places: { p: WorldPlace; away: number }[], w: number, h: number, left: number): void {
    if (!this.from || distance(at, this.from) > 6000) {
      this.from = { lat: at.lat, lon: at.lon };
      // small towns are named only when near
      this.towns = !map ? [] : map.towns(at, 260000).filter((t) => t.far < 26000 + t.town.people ** 0.62 * 1500).sort((a, b) => b.town.people - a.town.people).slice(0, 26)
        .map((t) => ({ name: t.town.name, at: t.town, people: t.town.people }));
    }
    const taken: [number, number, number, number][] = [];
    const free = (x: number, y: number, long: number, high: number): boolean => {
      if (x - long / 2 < left + 6 || x + long / 2 > w - 6 || y < this.top || y > h - 20) return false;
      if (taken.some(([a, b, l, t]) => Math.abs(b - y) < (t + high) / 2 + 3 && Math.abs(a - x) < (l + long) / 2 + 8)) return false;
      taken.push([x, y, long, high]);
      return true;
    };
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const { p, away } of places) {
      if (away > 420000 || away < (p.id.includes('-at-') ? 60 : 900)) continue;
      const s = spot(p);
      if (!s) continue;
      const colour = p.id === goal ? '#ffc65c' : '#fff';
      c.font = `650 14.5px ${FACE}`;
      const y = s.y - 46;
      if (!free(s.x, y, c.measureText(p.name).width, 34)) continue;
      c.strokeStyle = colour;
      c.globalAlpha = 0.75;
      c.lineWidth = 1.2;
      c.beginPath();
      c.moveTo(s.x, y + 20);
      c.lineTo(s.x, s.y);
      c.stroke();
      c.globalAlpha = 1;
      this.write(c, p.name, s.x, y - 7, 14.5, colour, 650);
      this.write(c, far(away), s.x, y + 10, 12.5, colour);
    }
    for (const t of this.towns) {
      const away = distance(at, t.at);
      if (away < 1500 || places.some(({ p }) => distance(p, t.at) < 9000)) continue;
      const s = spot(t.at);
      if (!s) continue;
      const size = Math.min(13.5, 11.5 + Math.log10(Math.max(1, t.people / 100)));
      c.font = `500 ${size}px ${FACE}`;
      if (!free(s.x, s.y - 12, c.measureText(t.name).width, 15)) continue;
      c.globalAlpha = 0.85;
      this.write(c, t.name, s.x, s.y - 12, size, 'rgba(236, 238, 242, 0.95)');
      c.globalAlpha = 1;
    }
  }

  private compass(c: CanvasRenderingContext2D, at: Geo & { heading: number }, goal: string, found: ReadonlySet<string>, places: { p: WorldPlace; away: number }[], w: number, left: number, earth: boolean): void {
    // over the ship's nose, unless the sidebar leaves too little room there
    const centred = Math.min(460, w - 24, 2 * (w / 2 - left - 12));
    const wide = centred > 280 ? centred : Math.min(460, w - left - 24);
    const [mid, top] = [centred > 280 ? w / 2 : left + (w - left) / 2, w <= 720 ? 54 : 12];
    const per = wide / (110 / DEG); // 110 degrees fit in
    const x = (a: number): number => mid + a * per;
    c.fillStyle = 'rgba(21, 22, 24, 0.72)';
    c.beginPath();
    c.roundRect(mid - wide / 2, top, wide, 44, 10);
    c.fill();
    c.save();
    c.beginPath();
    c.rect(mid - wide / 2 + 4, top, wide - 8, 44);
    c.clip();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (let d = 0; d < 360; d += 15) {
      const a = wrap(d / DEG - at.heading);
      if (Math.abs(a) > 62 / DEG) continue;
      const name = d % 45 === 0 ? ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][d / 45] : '';
      if (name) {
        c.font = `${name.length === 1 ? 650 : 500} 12.5px ${FACE}`;
        c.fillStyle = name.length === 1 ? '#f1efea' : 'rgba(241, 239, 234, 0.62)';
        c.fillText(name, x(a), top + 10.5);
      } else {
        c.fillStyle = 'rgba(241, 239, 234, 0.35)';
        c.fillRect(x(a) - 0.5, top + 8, 1, 5);
      }
    }
    // far places are small, near ones big; those you have found are filled
    let ahead: { p: WorldPlace; away: number; a: number } | null = null;
    // where several lie one behind the other, only the nearest gets a dot, unless you fly to another of them
    const dots: number[] = [];
    for (const q of [...places].sort((p, o) => Number(o.p.id === goal) - Number(p.p.id === goal))) {
      const a = wrap(bearing(at, q.p) - at.heading);
      if (Math.abs(a) > 60 / DEG) continue;
      if (dots.some((o) => Math.abs(o - x(a)) < 12)) continue;
      dots.push(x(a));
      const r = q.away < 100000 ? 5 : q.away < 1000000 ? 4 : 3;
      c.beginPath();
      c.arc(x(a), top + 23, r, 0, 7);
      c.lineWidth = 1.4;
      c.strokeStyle = c.fillStyle = q.p.id === goal ? '#ffc65c' : '#f1efea';
      if (found.has(q.p.id)) c.fill();
      else c.stroke();
      const cost = (v: { a: number; away: number }): number => Math.abs(v.a) + v.away / 4e7;
      if (q.away < 3e6 && Math.abs(a) < 26 / DEG && (!ahead || cost({ a, away: q.away }) < cost(ahead))) ahead = { ...q, a };
    }
    // the Death Star hangs in the same part of the sky everywhere
    const there = wrap(STATION_AT - at.heading);
    if (earth && Math.abs(there) < 60 / DEG) {
      c.fillStyle = '#f1efea';
      c.beginPath();
      c.arc(x(there), top + 23, 5.5, 0, 7);
      c.fill();
      c.fillStyle = '#26282c';
      c.fillRect(x(there) - 5.5, top + 23, 11, 1.2);
      c.beginPath();
      c.arc(x(there) - 1.7, top + 20.4, 1.5, 0, 7);
      c.fill();
    }
    c.restore();
    c.fillStyle = '#f1efea';
    c.beginPath();
    c.moveTo(mid - 4, top);
    c.lineTo(mid + 4, top);
    c.lineTo(mid, top + 4.5);
    c.fill();
    c.font = `500 12.5px ${FACE}`;
    c.textAlign = 'center';
    // the way to where the ship is set to fly, else what lies ahead, else the nearest
    const aim = places.find((q) => q.p.id === goal);
    const near = aim ?? places[0];
    const turn = wrap(bearing(at, near.p) - at.heading);
    c.fillStyle = 'rgba(241, 239, 234, 0.92)';
    const text = ahead && (!aim || ahead.p.id === goal) ? `${ahead.p.name}, ${far(ahead.away)}` : `${turn < 0 ? '‹ ' : ''}${near.p.name}, ${far(near.away)}${turn < 0 ? '' : ' ›'}`;
    if (aim) c.fillStyle = '#ffc65c';
    c.fillText(text, mid, top + 36);
  }
}
