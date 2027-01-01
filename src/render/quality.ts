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
  /** 2 all finishing touches, 1 no smooth edges, 0 none (post.ts) */
  finish: number;
}

/** The part of them that comes from the bright-star catalogue; the rest is from Gaia. */
export const BRIGHT_SHARE = 0.4;

/** From the finest picture down. The hundred thousand brightest stars fill the sky; the other millions take their place
 *  as you fly to them. On a sharp screen the number of pixels costs more than the stars do. */
export const QUALITY_LEVELS: readonly QualityLevel[] = [
  { maxPixelRatio: 2, dots: 3_700_000, maxStars: 100_000, density: 1, growth: 1, finish: 2 },
  { maxPixelRatio: 1.5, dots: 2_100_000, maxStars: 100_000, density: 1, growth: 0.7, finish: 2 },
  { maxPixelRatio: 1.25, dots: 1_400_000, maxStars: 80_000, density: 0.8, growth: 0.45, finish: 1 },
  { maxPixelRatio: 1, dots: 900_000, maxStars: 60_000, density: 0.6, growth: 0.3, finish: 0 },
  { maxPixelRatio: 0.75, dots: 550_000, maxStars: 40_000, density: 0.4, growth: 0.12, finish: 0 },
];
const START_LEVEL = 1;
export const START = QUALITY_LEVELS[START_LEVEL];

/** Slower than this for three windows: one level down. Full speed comes first; the last step, which makes the picture
 *  blurry, is only for when it would stutter. */
const MIN_FPS = [56, 56, 56, 40, 0];
/** As fast as this for five windows: one level up. */
const SMOOTH_FPS = 58;
const WINDOW_S = 2;
/** Longer gaps mean a hidden tab, not slow drawing. */
const MAX_GAP_S = 2;
/** Start-up decodes and shader compiles say nothing about steady speed. */
const WARMUP_S = 5;
const PATIENCE = 12;
/** Two levels down should give at least this much more speed. If not, the drawing isn't what holds it back (a 50 Hz
 *  screen, or a laptop saving power), and the finer picture comes back. */
const MIN_GAIN = 1.04;

/** Dots per point of the page for a picture of this size. */
export const pixelRatio = (level: QualityLevel, w: number, h: number, screen: number): number => Math.min(screen, Math.max(level.maxPixelRatio, Math.sqrt(level.dots / Math.max(1, w * h))));

/** The best level for this device. A phone is as good as any other machine: how smoothly the map runs decides, unless it says it has little memory. */
export function starCeiling(): number {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return (nav.deviceMemory ?? 8) < 6 ? START_LEVEL : 0;
}

/** Finds how fine a picture this machine can draw at full speed: finer while frames stay fast, coarser when they stay
 *  slow for three windows in a row. A level that was too slow gets another chance only after a long smooth while, since
 *  something else may have slowed it down, such as a city being built; each failure doubles that while. */
export class AdaptiveQuality {
  level = START_LEVEL;
  private warmup = WARMUP_S;
  private time = 0;
  private frames = 0;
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

  /** `best`: the level it may climb to. */
  constructor(private best = 0) {
    this.top = best;
  }
  private readonly top: number;

  get current(): QualityLevel {
    return QUALITY_LEVELS[this.level];
  }

  /** Call once per frame with the frame time in seconds; true when the level just changed. */
  tick(dt: number): boolean {
    if (!(dt > 0) || dt > MAX_GAP_S) {
      this.time = this.frames = this.slowWindows = this.fastWindows = 0;
      return false;
    }
    if (this.warmup > 0) {
      this.warmup -= dt;
      return false;
    }
    this.time += dt;
    this.frames++;
    if (this.time < WINDOW_S) return false;
    const fps = this.frames / this.time;
    this.time = this.frames = 0;
    this.slowWindows = fps < MIN_FPS[0] ? this.slowWindows + 1 : 0;
    this.fastWindows = fps >= SMOOTH_FPS ? this.fastWindows + 1 : 0;
    this.calm = fps >= SMOOTH_FPS ? this.calm + 1 : 0;
    if (this.slowWindows >= 3 && !this.settled) {
      if (this.trying) this.patience *= 2;
      this.trying = false;
      this.from ??= { level: this.level, fps };
      if (this.level - this.from.level >= 2 && fps < this.from.fps * MIN_GAIN && fps > 25) {
        this.level = this.best = this.from.level;
        this.settled = true;
      } else if (fps < MIN_FPS[this.level]) this.best = ++this.level;
      else return false;
    } else if (this.fastWindows >= 5) {
      this.from = null;
      if (this.level <= this.best) {
        if (this.calm >= this.patience * 2) this.trying = false; // it holds
        if (this.calm < this.patience || this.best <= this.top) return false;
        this.best--;
        this.trying = true;
      }
      this.level--;
      this.calm = 0;
    } else return false;
    this.slowWindows = this.fastWindows = 0;
    this.warmup = WARMUP_S;
    return true;
  }
}
