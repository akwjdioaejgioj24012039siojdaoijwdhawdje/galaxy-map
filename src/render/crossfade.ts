import type { WebGLRenderer } from 'three';

const FADE_MS = 650;
/** While the new view is being made ready the still keeps moving a little, so nothing seems to hang. The browser does
 *  that by itself, also while the page is busy. */
const DRIFT_MS = 6000;

const calm = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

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
