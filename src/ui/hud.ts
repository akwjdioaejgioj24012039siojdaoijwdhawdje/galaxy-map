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
  /** galaxies drawn, when you are outside the Milky Way */
  galaxies?: number;
}

const fmt = (n: number): string => n.toLocaleString('en-US');

/** Legend lines: real stars shown / generated stars shown. */
export function legendCounts(c: StarCounts): { real: string; generated: string } {
  if (c.galaxies) return { real: `${fmt(c.galaxies)} real galaxies shown`, generated: c.generated > 0 ? `${fmt(c.generated)} invented stars nearby` : '' };
  const real = c.hyg + c.gaia;
  return {
    real: real > 0 ? `${fmt(real)} real stars shown` : 'Loading stars…',
    generated: c.generated > 0 ? `${fmt(c.generated)} invented stars nearby` : '',
  };
}

/** "ANGLE (Intel, Intel(R) Arc(TM) Graphics (0x00007D55) Direct3D11 vs_5_0 ps_5_0, D3D11)" -> "Intel Arc Graphics" */
export function cardName(raw: string): string {
  const inner = /^ANGLE \([^,]*, (.*?)(?:,[^,]*)?\)$/.exec(raw)?.[1] ?? raw;
  return inner.replace(/\((?:R|TM|0x[0-9a-f]+)\)/gi, '').replace(/ (?:Direct3D|OpenGL|Vulkan|vs_).*$/, '').replace(/^ANGLE Metal Renderer: /, '').replace(/\s+/g, ' ').trim();
}

const CORNER = 'map-speed';
/** On-screen FPS counter driven by its own animation-frame loop, with the size of the picture that is drawn and what draws it. */
export function startFpsCounter(el: HTMLElement, canvas: HTMLCanvasElement, card = '', load = (): string => ''): void {
  const meter = new FpsMeter();
  const corner = document.getElementById('speed') as HTMLElement;
  const box = document.getElementById('speed-on') as HTMLInputElement;
  try {
    box.checked = localStorage.getItem(CORNER) === 'on';
  } catch {
    // not allowed here
  }
  corner.hidden = !box.checked;
  box.addEventListener('change', () => {
    corner.hidden = !box.checked;
    try {
      localStorage.setItem(CORNER, box.checked ? 'on' : 'off');
    } catch {
      // only for now, then
    }
  });
  const loop = (t: number): void => {
    const fps = meter.tick(t);
    if (fps !== null) {
      const text = `${fps < 10 ? fps.toFixed(1) : Math.round(fps)} fps at ${canvas.width} × ${canvas.height}`;
      el.textContent = card ? `${text}, ${card}` : text;
      corner.textContent = load() ? `${text} · ${load()}` : text;
    }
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
