/** Small HUD pieces: FPS counter, legend counts, first-visit intro hint. */

/** Frames per second over windows of `windowMs`. */
export class FpsMeter {
  private start = NaN;
  private last = NaN;
  private frames = 0;

  constructor(private readonly windowMs = 500) {}

  /** Call once per frame with a timestamp (ms); returns the fps when a window completes, else null. */
  tick(now: number): number | null {
    if (Number.isNaN(this.start)) {
      this.start = this.last = now;
      return null;
    }
    if (!(now > this.last)) return null;
    this.last = now;
    this.frames++;
    const dt = now - this.start;
    if (dt < this.windowMs) return null;
    const fps = (this.frames * 1000) / dt;
    this.start = now;
    this.frames = 0;
    return fps;
  }
}

export interface StarCounts {
  /** HYG stars on screen */
  hyg: number;
  /** Gaia stars in loaded octree nodes */
  gaia: number;
  /** generated stars currently shown */
  generated: number;
}

const fmt = (n: number): string => n.toLocaleString('en-US');

/** Legend lines: real stars loaded / generated stars shown. */
export function legendCounts(c: StarCounts): { real: string; generated: string } {
  const real = c.hyg + c.gaia;
  return {
    real: real > 0 ? `Real: ${fmt(real)} stars loaded (HYG${c.gaia > 0 ? ' + Gaia DR3' : ''})` : 'Real: loading…',
    generated: c.generated > 0 ? `Generated (est.): ${fmt(c.generated)} stars shown` : 'Generated: the galaxy glow only',
  };
}

/** On-screen FPS counter driven by its own animation-frame loop. */
export function startFpsCounter(el: HTMLElement): void {
  const meter = new FpsMeter();
  const loop = (t: number): void => {
    const fps = meter.tick(t);
    if (fps !== null) el.textContent = `${fps < 10 ? fps.toFixed(1) : Math.round(fps)} fps`;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

/** Shows `el` until the first interaction (drag, wheel, key, touch, search focus) or its close button. */
export function showIntroHint(el: HTMLElement, canvas: HTMLElement, search: HTMLElement): void {
  el.hidden = false;
  const events: [EventTarget, string][] = [
    [canvas, 'pointerdown'],
    [canvas, 'wheel'],
    [window, 'keydown'],
    [search, 'focus'],
  ];
  const dismiss = (): void => {
    el.hidden = true;
    for (const [t, type] of events) t.removeEventListener(type, dismiss);
  };
  for (const [t, type] of events) t.addEventListener(type, dismiss, { passive: true });
  el.querySelector('button')?.addEventListener('click', dismiss);
}
