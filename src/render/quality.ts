export interface QualityLevel {
  /** upper bound on the device pixel ratio */
  maxPixelRatio: number;
  /** A small screen with fine dots may go beyond that, up to this many dots in all: they are what costs time. */
  dots: number;
  /** real stars drawn at once: always those that look brightest from where you are */
  maxStars: number;
  /** 0..1: share of the invented background stars that is drawn */
  density: number;
  /** 0..1: how much grass and how many plants grow on the ground */
  growth: number;
  /** never more than this many dots, however large the window is */
  most: number;
  /** 2 all finishing touches, 1 no smooth edges, 0 none (post.ts) */
  finish: number;
  /** how many sizes of fine grain planets get on top of their maps, 0..6 */
  grain: number;
}

/** The part of them that comes from the bright-star catalogue; the rest is from Gaia. */
export const BRIGHT_SHARE = 0.4;

/** From the finest picture down. The hundred thousand brightest stars fill the sky; the other millions take their place
 *  as you fly to them. On a sharp screen the number of pixels costs more than the stars do. */
export const QUALITY_LEVELS: readonly QualityLevel[] = [
  { maxPixelRatio: 2, dots: 3_700_000, most: 7_000_000, maxStars: 100_000, density: 1, growth: 1, finish: 2, grain: 6 },
  { maxPixelRatio: 1.5, dots: 2_100_000, most: 3_400_000, maxStars: 100_000, density: 1, growth: 0.7, finish: 2, grain: 5 },
  { maxPixelRatio: 1.25, dots: 1_400_000, most: 2_100_000, maxStars: 80_000, density: 0.8, growth: 0.45, finish: 1, grain: 4 },
  { maxPixelRatio: 1, dots: 900_000, most: 1_400_000, maxStars: 60_000, density: 0.6, growth: 0.3, finish: 0, grain: 2 },
  { maxPixelRatio: 0.75, dots: 550_000, most: 850_000, maxStars: 40_000, density: 0.4, growth: 0.12, finish: 0, grain: 1 },
  { maxPixelRatio: 0.5, dots: 300_000, most: 480_000, maxStars: 25_000, density: 0.3, growth: 0.05, finish: 0, grain: 0 },
];
/** Where a machine that has not been here before starts: light, and finer as soon as that runs smoothly. */
const START_LEVEL = 2;
export const START = QUALITY_LEVELS[START_LEVEL];

/** Slower than this for three windows: one level down. Full speed comes first; the last steps, which make the picture
 *  blurry, are only for when it would stutter. */
const MIN_FPS = [56, 56, 56, 48, 36, 0];
/** Slower than this for one window: two levels down at once. */
const HEAVY_FPS = 26;
/** As fast as this for five windows: one level up. */
const SMOOTH_FPS = 57;
const WINDOW_S = 1;
/** Longer gaps mean a hidden tab, not slow drawing. */
const MAX_GAP_S = 2;
/** Start-up decodes and a change of level say nothing about steady speed. */
const WARMUP_S = 3;
const PAUSE_S = 1;
const PATIENCE = 20;
/** Blurry levels are left sooner: from this one on, this many smooth windows are enough at first. */
const BLURRY = 3;
const SOON = 6;
/** A picture that took this many times as long as most of them was a stop, such as a shader being made ready: it doesn't count. */
const STOP = 5;
/** Two levels down should give at least this much more speed. If not, the drawing isn't what holds it back (a 50 Hz
 *  screen, or a laptop saving power), and the finer picture comes back. */
const MIN_GAIN = 1.04;

/** Dots per point of the page for a picture of this size. */
export const pixelRatio = (level: QualityLevel, w: number, h: number, screen: number): number => Math.min(screen, Math.max(level.maxPixelRatio, Math.sqrt(level.dots / Math.max(1, w * h))), Math.sqrt(level.most / Math.max(1, w * h)));

/** The best level for this device. A phone is as good as any other machine: how smoothly the map runs decides, unless it says it has little memory. */
export function starCeiling(): number {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return (nav.deviceMemory ?? 8) < 6 ? 1 : 0;
}

/** What this machine could do the last time, for each kind of view. */
const KEY = 'map-quality-';
function known(what: string): number | null {
  try {
    const v = Number(localStorage.getItem(KEY + what) ?? NaN);
    return Number.isInteger(v) && v >= 0 && v < QUALITY_LEVELS.length ? v : null;
  } catch {
    return null;
  }
}
function keep(what: string, level: number): void {
  try {
    localStorage.setItem(KEY + what, String(level));
  } catch {
    // not allowed here: found out again next time
  }
}

/** Finds how fine a picture this machine can draw at full speed: finer while frames stay fast, coarser when they stay
 *  slow for three windows in a row, and much coarser at once when it can hardly keep up. A level that was too slow gets
 *  another chance only after a long smooth while, since something else may have slowed it down, such as a city being
 *  built; each failure doubles that while. */
export class AdaptiveQuality {
  level: number;
  private warmup = WARMUP_S;
  private time = 0;
  private gaps: number[] = [];
  private slowWindows = 0;
  private fastWindows = 0;
  /** where the last run of steps down began, and the speed there */
  private from: { level: number; fps: number } | null = null;
  /** smooth windows in a row, and how many it takes to try a level again that was too slow */
  private calm = 0;
  private patience = PATIENCE;
  private trying = false;
  /** going down didn't help: stay */
  private settled = false;
  /** the level it may climb to now */
  private best: number;
  /** frames a second in the last window */
  fps = 0;

  /** `top`: the finest level it may ever climb to; `what`: the kind of view, to start where it ended the last time. */
  constructor(private readonly top = 0, private readonly what = '') {
    this.best = top;
    this.level = Math.max(top, (what && known(what)) || START_LEVEL);
    if (what && known(what) === 0) this.level = Math.max(top, 1);
    // a bad moment the last time, such as a city coming in, is no reason to start blurry
    this.level = Math.min(this.level, Math.max(top, 3));
  }

  get current(): QualityLevel {
    return QUALITY_LEVELS[this.level];
  }

  private reset(): void {
    this.time = this.slowWindows = this.fastWindows = 0;
    this.gaps.length = 0;
  }

  /** Call once per frame with the frame time in seconds; true when the level just changed. */
  tick(dt: number): boolean {
    if (!(dt > 0) || dt > MAX_GAP_S) {
      this.reset();
      return false;
    }
    if (this.warmup > 0) {
      this.warmup -= dt;
      return false;
    }
    this.time += dt;
    this.gaps.push(dt);
    if (this.time < WINDOW_S || this.gaps.length < 5) return false;
    const usual = [...this.gaps].sort((a, b) => a - b)[this.gaps.length >> 1];
    let [n, sum] = [0, 0];
    for (const g of this.gaps) if (g < STOP * usual) [n, sum] = [n + 1, sum + g];
    this.time = this.gaps.length = 0;
    const fps = (this.fps = n / sum);
    const last = QUALITY_LEVELS.length - 1;
    this.slowWindows = fps < MIN_FPS[0] ? this.slowWindows + 1 : 0;
    this.fastWindows = fps >= SMOOTH_FPS ? this.fastWindows + 1 : 0;
    // one slower window among smooth ones doesn't start the count anew
    this.calm = fps >= SMOOTH_FPS ? this.calm + 1 : fps >= MIN_FPS[3] ? Math.max(0, this.calm - 2) : 0;
    const heavy = fps < HEAVY_FPS;
    if (heavy && this.level < last) {
      if (this.trying) this.patience *= 2;
      this.trying = this.settled = false;
      this.from ??= { level: this.level, fps };
      this.best = this.level = Math.min(last, this.level + 2);
    } else if (this.slowWindows >= 3 && !this.settled) {
      if (this.trying) this.patience *= 2;
      this.trying = false;
      this.from ??= { level: this.level, fps };
      if (this.level - this.from.level >= 2 && fps < this.from.fps * MIN_GAIN && fps > HEAVY_FPS) {
        this.level = this.best = this.from.level;
        this.settled = true;
      } else if (fps < MIN_FPS[this.level]) this.best = ++this.level;
      else return false;
    } else if (this.fastWindows >= 5) {
      this.from = null;
      if (this.level <= this.best) {
        if (this.calm >= this.patience * 2) this.trying = false; // it holds
        if (this.calm < (this.level >= BLURRY ? (SOON * this.patience) / PATIENCE : this.patience) || this.best <= this.top) return false;
        this.best--;
        this.trying = true;
      }
      this.level--;
      this.calm = 0;
    } else return false;
    this.reset();
    this.warmup = PAUSE_S;
    if (this.what) keep(this.what, this.level);
    return true;
  }
}
