export interface OctreeNode {
  /** centre, scene pc */
  c: [number, number, number];
  /** half-size of the cube */
  h: number;
  /** star count */
  n: number;
  /** child ids */
  k: string[];
  /** pack file index, and this node's byte offset in it */
  p: number;
  o: number;
}

export interface OctreeManifest {
  half: number;
  nodes: Record<string, OctreeNode>;
}

export interface SelectOptions {
  fovY: number; // radians
  screenH: number; // px
  minPx?: number;
  maxStars?: number;
}

export const ROOT_ID = 'r';

/** Distance from point to the axis-aligned cube (0 inside). */
export function distToCube(p: [number, number, number], c: [number, number, number], h: number): number {
  let s = 0;
  for (let i = 0; i < 3; i++) {
    const d = Math.max(Math.abs(p[i] - c[i]) - h, 0);
    s += d * d;
  }
  return Math.sqrt(s);
}

/** Projected pixel size of a node's cube as seen from camPos (Infinity when the camera is inside/on it). */
export function projectedPx(node: OctreeNode, camPos: [number, number, number], fovY: number, screenH: number): number {
  const d = distToCube(camPos, node.c, node.h);
  const f = screenH / (2 * Math.tan(fovY / 2));
  if (!(d > 1e-9)) return Infinity;
  return ((2 * node.h) / d) * f;
}

/** Breadth-first node selection by projected size, within a star budget. Root is always included. */
export function selectNodes(manifest: OctreeManifest, camPos: [number, number, number], opts: SelectOptions): string[] {
  const minPx = opts.minPx ?? 80;
  const maxStars = opts.maxStars ?? 1_200_000;
  const root = manifest.nodes[ROOT_ID];
  if (!root) return [];
  const out = [ROOT_ID];
  let total = root.n;
  let queue = [ROOT_ID];
  while (queue.length) {
    const next: string[] = [];
    for (const id of queue) {
      for (const kid of manifest.nodes[id].k) {
        const node = manifest.nodes[kid];
        if (!node) continue;
        if (!(projectedPx(node, camPos, opts.fovY, opts.screenH) >= minPx)) continue;
        if (total + node.n > maxStars) return out;
        out.push(kid);
        total += node.n;
        next.push(kid);
      }
    }
    queue = next;
  }
  return out;
}
