import type { WebGLRenderer } from 'three';

const FADE_MS = 650;

/** Replaces one 3D view with another without a cut: a still of the old view lies over the canvas and melts away,
 *  growing (going closer) or shrinking (going back) as it does. */
export class Crossfade {
  private readonly still = document.createElement('canvas');
  private running: Animation | null = null;

  constructor(private readonly renderer: WebGLRenderer) {
    this.still.className = 'still';
    this.still.hidden = true;
    renderer.domElement.insertAdjacentElement('afterend', this.still);
  }

  /** Copy what `draw` renders and cover the canvas with it. */
  hold(draw: () => void): void {
    this.running?.cancel();
    draw(); // the canvas can only be read right after it was drawn
    const c = this.renderer.domElement;
    // half size is enough for a picture that is moving and fading, and quick to copy
    const k = Math.min(1, 1600 / Math.max(1, c.width));
    this.still.width = Math.round(c.width * k);
    this.still.height = Math.round(c.height * k);
    this.still.getContext('2d')?.drawImage(c, 0, 0, this.still.width, this.still.height);
    this.still.hidden = false;
  }

  /** Let the view underneath show through. `zoom`: how much the old picture grows (above 1) or shrinks. */
  release(zoom = 1): void {
    if (this.still.hidden) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) zoom = 1;
    const a = this.still.animate(
      [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `scale(${zoom})` }],
      { duration: FADE_MS, easing: 'cubic-bezier(0.45, 0, 0.35, 1)' },
    );
    this.running = a;
    a.onfinish = a.oncancel = () => {
      if (this.running !== a) return;
      this.running = null;
      this.still.hidden = true;
    };
  }
}
