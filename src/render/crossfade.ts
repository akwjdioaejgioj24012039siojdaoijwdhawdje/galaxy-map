import type { WebGLRenderer } from 'three';

const FADE_MS = 650;
/** While the new view is being made ready the still keeps moving a little, so nothing seems to hang. The browser does
 *  that by itself, also while the page is busy. */
const DRIFT_MS = 6000;

const calm = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** least time between two full flashes, ms */
const REST_MS = 3000;

/** A soft flash in the colour of a world's air, over the change from space to the ground and back. It comes up, the views change at its brightest,
 *  and it melts away. Right after another one it stays faint, so that going in and out again never flickers. */
export class Flash {
  private readonly veil = document.createElement('div');
  private running: Animation | null = null;
  private last = -1e9;
  private full = 1;
  /** it has started and not yet been let go */
  on = false;

  constructor(private readonly under: HTMLElement) {
    this.veil.className = 'flash';
    this.veil.hidden = true;
  }

  /** `color`: 0..1 each, as on screen. Gives the moment when it is brightest. */
  async rise(color: readonly number[], ms = 190): Promise<void> {
    if (!this.veil.isConnected) this.under.after(this.veil);
    const from = this.veil.hidden ? 0 : Number(getComputedStyle(this.veil).opacity);
    this.full = calm() ? 0 : performance.now() - this.last < REST_MS ? 0.45 : 1;
    this.last = performance.now();
    this.on = true;
    const [r, g, b] = color.map((v) => Math.round(255 * Math.min(1, Math.max(0, v))));
    // not one flat colour: lighter in the middle, like air lit from ahead
    const mid = [r, g, b].map((v) => Math.round(v + (255 - v) * 0.35));
    this.veil.style.background = `radial-gradient(ellipse at 50% 55%, rgb(${mid}), rgb(${r}, ${g}, ${b}) 75%)`;
    this.veil.hidden = false;
    this.running?.cancel();
    const a = (this.running = this.veil.animate([{ opacity: from }, { opacity: this.full }], { duration: ms, easing: 'ease-in', fill: 'forwards' }));
    await Promise.race([a.finished.catch(() => undefined), new Promise((ok) => setTimeout(ok, ms + 250))]);
  }

  /** Is the change behind it out of sight? If not, a still has to lie over it. */
  get hides(): boolean {
    return this.full === 1;
  }

  /** Two pictures later, so that the first slow one of the new view stays hidden. */
  fall(ms = 750): void {
    if (!this.on) return;
    this.on = false;
    const go = (): void => {
      if (this.on) return;
      this.running?.cancel();
      const a = (this.running = this.veil.animate([{ opacity: this.full }, { opacity: this.full * 0.45, offset: 0.35 }, { opacity: 0 }], { duration: ms, easing: 'ease-out', fill: 'forwards' }));
      a.onfinish = () => void (this.running === a && !this.on && (this.veil.hidden = true));
    };
    requestAnimationFrame(() => requestAnimationFrame(go));
  }
}

/** Replaces one 3D view with another without a cut: a still of the old view lies over the canvas and melts away,
 *  growing (going closer) or shrinking (going back) as it does. */
export class Crossfade {
  private readonly still = document.createElement('canvas');
  private running: Animation | null = null;
  private drift: Animation | null = null;

  constructor(private readonly renderer: WebGLRenderer) {
    this.still.className = 'still';
    this.still.hidden = true;
    renderer.domElement.insertAdjacentElement('afterend', this.still);
  }

  /** Copy what `draw` renders and cover the canvas with it. `toward`: how much it will grow (above 1) or shrink. */
  hold(draw: () => void, toward = 1): void {
    this.running?.cancel();
    this.drift?.cancel();
    draw(); // the canvas can only be read right after it was drawn
    const c = this.renderer.domElement;
    // half size is enough for a picture that is moving and fading, and quick to copy
    const k = Math.min(1, 1600 / Math.max(1, c.width));
    this.still.width = Math.round(c.width * k);
    this.still.height = Math.round(c.height * k);
    this.still.getContext('2d')?.drawImage(c, 0, 0, this.still.width, this.still.height);
    this.still.hidden = false;
    this.drift = toward === 1 || calm() ? null : this.still.animate([{ transform: 'none' }, { transform: `scale(${1 + (toward - 1) * 0.6})` }], { duration: DRIFT_MS, easing: 'cubic-bezier(0.2, 0.6, 0.3, 1)', fill: 'forwards' });
  }

  /** Let the view underneath show through. `zoom`: how much the old picture grows (above 1) or shrinks. */
  release(zoom = 1, ms = FADE_MS): void {
    if (this.still.hidden) return;
    if (calm()) zoom = 1;
    const from = this.drift ? getComputedStyle(this.still).transform : 'none';
    const a = this.still.animate(
      [{ opacity: 1, transform: from }, { opacity: 0, transform: `scale(${zoom})` }],
      { duration: ms, easing: 'cubic-bezier(0.45, 0, 0.35, 1)' },
    );
    this.running = a;
    this.drift?.cancel();
    this.drift = null;
    a.onfinish = a.oncancel = () => {
      if (this.running !== a) return;
      this.running = null;
      this.still.hidden = true;
    };
  }
}
