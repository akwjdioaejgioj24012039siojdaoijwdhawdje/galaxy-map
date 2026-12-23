import { PerspectiveCamera, type Points, type ShaderMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { farThinning, levelFade, StarField, wrapped } from './starField';

describe('StarField', () => {
  it('wraps to one period, also for negative and huge coordinates', () => {
    expect(wrapped(1700, 1600)).toBe(100);
    expect(wrapped(-100, 1600)).toBe(1500);
    expect(wrapped(-1.6e8 + 5, 1600)).toBe(5);
  });
  it('drops the levels that move with the camera once it is well above the disc', () => {
    expect(levelFade(1600, 20)).toBe(1);
    expect(levelFade(1600, -500)).toBe(0);
    expect(levelFade(25600, 9000)).toBe(0);
    const f = new StarField();
    const cam = new PerspectiveCamera();
    cam.position.set(0, 9000, 0);
    f.update(cam, 1);
    expect(f.group.children.filter((o) => o.visible)).toHaveLength(1);
  });
  it('thins the whole galaxy out from far away, and not from within it', () => {
    expect(farThinning(0)).toBe(1);
    expect(farThinning(8178)).toBe(1);
    expect(farThinning(20000)).toBeLessThan(0.5);
    expect(farThinning(45000)).toBeLessThan(0.1);
    expect(farThinning(110000)).toBeGreaterThan(0);
  });
  it('gives the shader finite positions and the wrapped camera', () => {
    const f = new StarField();
    const cam = new PerspectiveCamera();
    cam.position.set(-9000.5, 40, 12000);
    f.update(cam, 0.25);
    for (const o of f.group.children as Points[]) {
      const u = (o.material as ShaderMaterial).uniforms;
      expect(u.uCamWrap.value.x).toBeGreaterThanOrEqual(0);
      expect(u.uCamWrap.value.x).toBeLessThan(u.uPeriod.value);
      expect(u.uReal.value).toBe(0.25);
      expect((o.geometry.getAttribute('position').array as Float32Array).every(Number.isFinite)).toBe(true);
    }
  });
});
