export interface QualityLevel {
  /** upper bound on the device pixel ratio */
  maxPixelRatio: number;
  /** Gaia stars streamed at once */
  maxStars: number;
}

/** From the most stars down. The first level is the whole catalogue. */
export const QUALITY_LEVELS: readonly QualityLevel[] = [
  { maxPixelRatio: 2, maxStars: 10_000_000 },
  { maxPixelRatio: 2, maxStars: 5_000_000 },
  { maxPixelRatio: 2, maxStars: 2_500_000 },
  { maxPixelRatio: 2, maxStars: 1_200_000 },
  { maxPixelRatio: 1, maxStars: 700_000 },
  { maxPixelRatio: 0.75, maxStars: 300_000 },
];
const START_LEVEL = 3;
export const START = QUALITY_LEVELS[START_LEVEL];

/** Slower than this for two windows: fewer stars. */
const TARGET_FPS = 26;
/** Extra stars are only worth it while everything stays smooth, so the levels above the start are held to more. */
const EXTRA_FPS = 40;
/** As fast as this for two windows: more stars. */
const SMOOTH_FPS = 52;
const WINDOW_S = 2;
/** Longer gaps mean a hidden tab, not slow drawing. */
const MAX_GAP_S = 2;
/** Start-up decodes and shader compiles say nothing about steady speed. */
const WARMUP_S = 5;

/** The best level for this device: phones and tablets have too little memory for the whole catalogue. */
export function starCeiling(): number {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return START_LEVEL;
  return matchMedia('(pointer: coarse)').matches || (nav.deviceMemory ?? 8) < 8 ? 2 : 0;
}

/** Finds how many stars this machine can draw smoothly: more while frames stay fast, fewer when they stay slow for
 *  two windows in a row. It never goes back to a level that was too slow, so it can't swing to and fro. */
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
    this.slowWindows = fps < (this.level < START_LEVEL ? EXTRA_FPS : TARGET_FPS) ? this.slowWindows + 1 : 0;
    this.fastWindows = fps >= SMOOTH_FPS ? this.fastWindows + 1 : 0;
    if (this.slowWindows >= 2 && this.level < QUALITY_LEVELS.length - 1) {
      this.level++;
      this.best = this.level;
    } else if (this.fastWindows >= 2 && this.level > this.best) this.level--;
    else return false;
    this.slowWindows = this.fastWindows = 0;
    this.warmup = WARMUP_S;
    return true;
  }
}
