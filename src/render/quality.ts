export interface QualityLevel {
  /** upper bound on the device pixel ratio */
  maxPixelRatio: number;
  /** Gaia stars streamed at once */
  maxStars: number;
}

export const QUALITY_LEVELS: readonly QualityLevel[] = [
  { maxPixelRatio: 2, maxStars: 1_200_000 },
  { maxPixelRatio: 1, maxStars: 700_000 },
  { maxPixelRatio: 0.75, maxStars: 300_000 },
];

const TARGET_FPS = 26;
const WINDOW_S = 2;
/** Longer gaps mean a hidden tab, not slow drawing. */
const MAX_GAP_S = 2;
/** Start-up decodes and shader compiles say nothing about steady speed. */
const WARMUP_S = 5;

/** Steps quality down when frames stay slow for two windows in a row. It never steps back up, so it can't oscillate. */
export class AdaptiveQuality {
  level = 0;
  private warmup = WARMUP_S;
  private time = 0;
  private frames = 0;
  private slowWindows = 0;

  get current(): QualityLevel {
    return QUALITY_LEVELS[this.level];
  }

  /** Call once per frame with the frame time in seconds; true when the level just changed. */
  tick(dt: number): boolean {
    if (this.level === QUALITY_LEVELS.length - 1) return false;
    if (!(dt > 0) || dt > MAX_GAP_S) {
      this.time = this.frames = this.slowWindows = 0;
      return false;
    }
    if (this.warmup > 0) {
      this.warmup -= dt;
      return false;
    }
    this.time += dt;
    this.frames++;
    if (this.time < WINDOW_S) return false;
    const slow = this.frames / this.time < TARGET_FPS;
    this.time = this.frames = 0;
    this.slowWindows = slow ? this.slowWindows + 1 : 0;
    if (this.slowWindows < 2) return false;
    this.slowWindows = 0;
    this.warmup = WARMUP_S;
    this.level++;
    return true;
  }
}
