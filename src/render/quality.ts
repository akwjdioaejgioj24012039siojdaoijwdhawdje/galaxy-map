export interface QualityLevel {
  /** upper bound on the device pixel ratio */
  maxPixelRatio: number;
  /** Gaia stars streamed at once */
  maxStars: number;
  /** 0..1: how much grass and how many plants grow on the ground */
  growth: number;
}

/** From the most stars down. More than 2 million stars hardly change the picture, but cost a lot of drawing time. */
export const QUALITY_LEVELS: readonly QualityLevel[] = [
  { maxPixelRatio: 2, maxStars: 2_000_000, growth: 1 },
  { maxPixelRatio: 2, maxStars: 1_200_000, growth: 0.7 },
  { maxPixelRatio: 2, maxStars: 700_000, growth: 0.4 },
  { maxPixelRatio: 1, maxStars: 700_000, growth: 0.3 },
  { maxPixelRatio: 0.75, maxStars: 300_000, growth: 0.12 },
];
const START_LEVEL = 1;
export const START = QUALITY_LEVELS[START_LEVEL];

/** Slower than this for three windows: fewer stars. The extra stars are only worth it at full speed, the usual number
 *  while everything stays smooth, and a coarser picture only when it would stutter. */
const MIN_FPS = [53, 45, 26, 26, 0];
/** As fast as this for two windows: more stars. */
const SMOOTH_FPS = 57;
const WINDOW_S = 2;
/** Longer gaps mean a hidden tab, not slow drawing. */
const MAX_GAP_S = 2;
/** Start-up decodes and shader compiles say nothing about steady speed. */
const WARMUP_S = 5;

/** The best level for this device: phones and tablets have less memory and slower graphics. */
export function starCeiling(): number {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return nav.connection?.saveData || matchMedia('(pointer: coarse)').matches || (nav.deviceMemory ?? 8) < 8 ? START_LEVEL : 0;
}

/** Finds how many stars this machine can draw smoothly: more while frames stay fast, fewer when they stay slow for
 *  three windows in a row. It never goes back to a level that was too slow, so it can't swing to and fro. */
export class AdaptiveQuality {
  level = START_LEVEL;
  private warmup = WARMUP_S;
  private time = 0;
  private frames = 0;
  private slowWindows = 0;
  private fastWindows = 0;

  /** `best`: the level it may climb to. */
  constructor(private best = 0) {}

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
    this.slowWindows = fps < MIN_FPS[this.level] ? this.slowWindows + 1 : 0;
    this.fastWindows = fps >= SMOOTH_FPS ? this.fastWindows + 1 : 0;
    if (this.slowWindows >= 3 && this.level < QUALITY_LEVELS.length - 1) {
      this.level++;
      this.best = this.level;
    } else if (this.fastWindows >= 2 && this.level > this.best) this.level--;
    else return false;
    this.slowWindows = this.fastWindows = 0;
    this.warmup = WARMUP_S;
    return true;
  }
}
