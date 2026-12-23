import { describe, expect, it, vi } from 'vitest';
import type { WebGLRenderer } from 'three';
import { glowSizes, Post, STEPS } from './post';

describe('finishing touches', () => {
  it('halves the glow pictures from a quarter down, never below one pixel', () => {
    const s = glowSizes(1920, 1080);
    expect(s).toHaveLength(STEPS);
    expect(s[0]).toEqual([480, 270]);
    expect(s[1]).toEqual([240, 135]);
    expect(glowSizes(3, 3).flat().every((v) => v === 1)).toBe(true);
  });
  it('draws straight to the canvas when switched off', () => {
    const r = { getRenderTarget: () => null, setRenderTarget: vi.fn() } as unknown as WebGLRenderer;
    const post = new Post(r);
    post.level = 0;
    const draw = vi.fn();
    post.view('galaxy', draw);
    expect(draw).toHaveBeenCalledTimes(1);
    expect(r.setRenderTarget).not.toHaveBeenCalled();
  });
});
