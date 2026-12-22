import { describe, expect, it } from 'vitest';
import { projectedPx, selectNodes, type OctreeManifest, type OctreeNode } from './octree';

/** Full octree of given depth over a cube of half 1000, n stars per node. */
function synth(depth: number, n = 100): OctreeManifest {
  const nodes: Record<string, OctreeNode> = {};
  const build = (id: string, c: [number, number, number], h: number, d: number): void => {
    const k: string[] = [];
    if (d < depth) {
      for (let i = 0; i < 8; i++) {
        const cc: [number, number, number] = [
          c[0] + (i & 1 ? h / 2 : -h / 2),
          c[1] + (i & 2 ? h / 2 : -h / 2),
          c[2] + (i & 4 ? h / 2 : -h / 2),
        ];
        k.push(id + i);
        build(id + i, cc, h / 2, d + 1);
      }
    }
    nodes[id] = { c, h, n, k, p: 0, o: 0 };
  };
  build('r', [0, 0, 0], 1000, 0);
  return { half: 1000, nodes };
}

const base = { fovY: Math.PI / 3, screenH: 1000 };

describe('selectNodes', () => {
  const m = synth(4);
  it('camera inside selects root and near children, not far deep nodes', () => {
    const ids = selectNodes(m, [10, 10, 10], base);
    expect(ids[0]).toBe('r');
    expect(ids).toContain('r7');
    expect(ids.some((i) => i.length === 5)).toBe(true); // deep near nodes
    // a deep node in the far (-,-,-) corner is not selected
    expect(ids).not.toContain('r0000');
    expect(ids.every((i) => !i.startsWith('r0000'))).toBe(true);
  });
  it('respects the star budget', () => {
    const ids = selectNodes(m, [10, 10, 10], { ...base, maxStars: 1000 });
    expect(ids.length * 100).toBeLessThanOrEqual(1000);
    expect(ids[0]).toBe('r');
  });
  it('very far camera selects only root', () => {
    expect(selectNodes(m, [1e6, 0, 0], base)).toEqual(['r']);
  });
  it('is NaN-free and deterministic for cameras inside/on node boundaries', () => {
    for (const cam of [[0, 0, 0], [1000, 1000, 1000], [-500, 250, 0]] as [number, number, number][]) {
      const ids = selectNodes(m, cam, base);
      expect(ids.length).toBeGreaterThan(0);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.every((i) => i in m.nodes)).toBe(true);
      for (const id of Object.keys(m.nodes)) {
        const px = projectedPx(m.nodes[id], cam, base.fovY, base.screenH);
        expect(Number.isNaN(px)).toBe(false);
        expect(px === Infinity || Number.isFinite(px)).toBe(true);
      }
    }
  });
  it('empty manifest yields nothing', () => {
    expect(selectNodes({ half: 1, nodes: {} }, [0, 0, 0], base)).toEqual([]);
  });
});
