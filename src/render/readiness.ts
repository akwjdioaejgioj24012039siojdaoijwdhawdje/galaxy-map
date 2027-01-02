import { SRGBColorSpace, WebGLRenderTarget, type BufferAttribute, type Camera, type Material, type Mesh, type Object3D, type Scene, type WebGLProgram, type WebGLRenderer } from 'three';
import { screenColours } from './post';

/** Getting things onto the graphics card before they are needed, a little in each frame. */

const held = new WeakSet<WebGLProgram>();
/** Shaders stay once they are made: the next land or ship uses the same ones, and making them again would stop the picture.
 *  The first material of each is never let go. */
export function holdPrograms(r: WebGLRenderer, scene: Object3D): void {
  scene.traverse((o) => {
    const mine = (o as Mesh).material as Material | Material[] | undefined;
    for (const m of Array.isArray(mine) ? mine : mine ? [mine] : []) {
      const p = (r.properties.get(m) as { currentProgram?: WebGLProgram }).currentProgram;
      if (!p || held.has(p)) continue;
      held.add(p);
      m.dispose = () => {};
    }
  });
}

export const breath = (): Promise<void> => new Promise((done) => {
  const t = setTimeout(done, 60);
  requestAnimationFrame(() => (clearTimeout(t), setTimeout(done)));
});

const BYTES = 1.5e6;
/** programs that have been drawn with: the first time, a graphics card finishes making them */
const drawn = new WeakSet<WebGLProgram>();

/** How many of `all`, from `i` on, go into the next step: up to one that needs a new shader, or about a megabyte and a half. */
export function nextStep(all: readonly { bytes: number; fresh: unknown }[], i: number): number {
  let [bytes, fresh] = [0, null as unknown];
  let n = i;
  for (; n < all.length && bytes < BYTES; n++) {
    const f = all[n].fresh;
    if (f && fresh && f !== fresh) break;
    fresh = f || fresh;
    bytes += all[n].bytes;
  }
  return n;
}

/** A tiny picture of the same kind as the real one. With any other kind three builds every shader once more in mid-flight. */
export function likeScreen(w: number, h: number): WebGLRenderTarget {
  const t = new WebGLRenderTarget(w, h, { colorSpace: SRGBColorSpace });
  screenColours(t, false);
  return t;
}

/** Draws all of a scene into a tiny picture, a few things in each frame. `go`: false to stop. */
export async function drawAhead(r: WebGLRenderer, scene: Scene, camera: Camera, go: () => boolean = () => true, tell?: (share: number) => void): Promise<void> {
  const all: Object3D[] = [];
  scene.traverseVisible((o) => void (((o as Mesh).isMesh || (o as unknown as { isPoints?: boolean }).isPoints || (o as unknown as { isLine?: boolean }).isLine) && all.push(o)));
  const tiny = likeScreen(4, 4);
  const shown = all.map((m) => m.frustumCulled);
  const sent = new Set<unknown>();
  const program = (o: Object3D): WebGLProgram | undefined => {
    const m = (o as Mesh).material as Material | Material[];
    return (r.properties.get(Array.isArray(m) ? m[0] : m) as { currentProgram?: WebGLProgram }).currentProgram;
  };
  const size = (o: Object3D): number => {
    const g = (o as Mesh).geometry;
    if (!g || sent.has(g)) return 0;
    sent.add(g);
    return [g.index, ...Object.values(g.attributes)].reduce((s, a) => s + ((a as BufferAttribute | null)?.array?.byteLength ?? 0), 0);
  };
  const list = all.map((o) => {
    const p = program(o);
    return { bytes: size(o), fresh: p ? (drawn.has(p) ? null : p) : (o as Mesh).material };
  });
  try {
    for (let i = 0; i < all.length; ) {
      const to = nextStep(list, i);
      const was = all.map((m) => m.visible);
      for (const m of all) m.visible = false;
      for (const m of all.slice(i, to)) [m.visible, m.frustumCulled] = [true, false];
      const into = r.getRenderTarget();
      try {
        r.setRenderTarget(tiny);
        r.render(scene, camera);
      } finally {
        r.setRenderTarget(into);
        // nothing may stay hidden while others have their turn: it may be shown or taken down meanwhile
        all.forEach((m, k) => ([m.visible, m.frustumCulled] = [was[k], shown[k]]));
      }
      for (const o of all.slice(i, to)) {
        const p = program(o);
        if (p) drawn.add(p);
      }
      i = to;
      tell?.(i / all.length);
      await breath();
      if (!go()) return;
    }
  } finally {
    holdPrograms(r, scene);
    tiny.dispose();
  }
}

let small: WebGLRenderTarget | null = null;
/** Build the shaders of a scene for where it is really drawn: into the picture that gets its finishing touches. For the canvas itself three makes others,
 *  and then the right ones are built again in the middle of the flight. */
export function compileAhead(r: WebGLRenderer, scene: Scene, camera: Camera): Promise<unknown> {
  small ??= likeScreen(1, 1);
  const into = r.getRenderTarget();
  r.setRenderTarget(small);
  try {
    return r.compileAsync(scene, camera); // what it needs to know about the target is read right away
  } finally {
    r.setRenderTarget(into);
  }
}
