import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { Controls, flightAt, MAX_DISTANCE, MIN_DISTANCE } from './controls';

describe('flightAt', () => {
  const a = new Vector3(0, 0, 0);
  const b = new Vector3(8178, 20.8, 0);

  it('starts at the origin state and ends at the target state', () => {
    const s0 = flightAt(a, b, 10, 1, 0);
    expect(s0.focus.toArray()).toEqual([0, 0, 0]);
    expect(s0.distance).toBeCloseTo(10);
    const s1 = flightAt(a, b, 10, 1, 1);
    expect(s1.focus.x).toBeCloseTo(8178);
    expect(s1.distance).toBeCloseTo(1);
  });

  it('rises mid-flight on long hops and stays within distance limits', () => {
    const mid = flightAt(a, b, 10, 1, 0.5);
    expect(mid.distance).toBeGreaterThan(1000);
    for (let t = 0; t <= 1; t += 0.05) {
      const s = flightAt(a, new Vector3(1e6, 0, 0), 1e-9, 1e9, t);
      expect(Number.isFinite(s.distance)).toBe(true);
      expect(s.distance).toBeGreaterThanOrEqual(MIN_DISTANCE);
      expect(s.distance).toBeLessThanOrEqual(MAX_DISTANCE);
    }
  });

  it('does not rise or produce NaN for a zero-length hop', () => {
    const s = flightAt(a, a, 1, 1, 0.5);
    expect(s.distance).toBeCloseTo(1);
    expect(s.focus.toArray()).toEqual([0, 0, 0]);
  });
});

describe('Controls input', () => {
  // node has no DOM: window and the canvas are plain EventTargets, events carry the fields Controls reads
  const ev = (type: string, fields: Record<string, unknown>): Event => Object.assign(new Event(type), fields);
  const ptr = (type: string, id: number, x: number, y: number, pointerType = 'touch'): Event =>
    ev(type, { pointerId: id, clientX: x, clientY: y, button: 0, pointerType, preventDefault() {} });

  let win: EventTarget;
  let dom: EventTarget;
  let controls: Controls;
  beforeEach(() => {
    win = new EventTarget();
    vi.stubGlobal('window', win);
    dom = new EventTarget();
    controls = new Controls(new PerspectiveCamera(), dom as unknown as HTMLElement);
    controls.setView(new Vector3(), 10, new Vector3(1, 0, 0));
  });
  afterEach(() => {
    controls.dispose();
    vi.unstubAllGlobals();
  });

  it('flies on WASD but ignores keys held with Ctrl, Meta or Alt (browser shortcuts)', () => {
    for (const mod of ['ctrlKey', 'metaKey', 'altKey']) {
      win.dispatchEvent(ev('keydown', { key: 'w', [mod]: true }));
      controls.update(0.05);
      expect(controls.focus.length()).toBe(0);
    }
    win.dispatchEvent(ev('keydown', { key: 'w' }));
    controls.update(0.05);
    expect(controls.focus.length()).toBeGreaterThan(0);
  });

  it('flies at a visible speed next to a star, and faster while the key is held', () => {
    controls.minSpeed = 6;
    controls.setView(new Vector3(), 0.0001, new Vector3(1, 0, 0));
    win.dispatchEvent(ev('keydown', { key: 'w' }));
    for (let i = 0; i < 20; i++) controls.update(0.05);
    const first = controls.focus.x;
    expect(first).toBeGreaterThan(5);
    for (let i = 0; i < 20; i++) controls.update(0.05);
    expect(controls.focus.x - first).toBeGreaterThan(first * 1.8);
    win.dispatchEvent(ev('keyup', { key: 'w' }));
    const stop = controls.focus.x;
    controls.update(0.05);
    expect(controls.focus.x).toBe(stop);
  });

  it('dragging after free flight looks around without moving the camera; before it, it circles the focus', () => {
    const camera = new PerspectiveCamera();
    controls.dispose();
    controls = new Controls(camera, dom as unknown as HTMLElement);
    controls.setView(new Vector3(), 100, new Vector3(1, 0, 0));
    const drag = (): number => {
      const was = camera.position.clone();
      dom.dispatchEvent(ptr('pointerdown', 1, 100, 100, 'mouse'));
      win.dispatchEvent(ptr('pointermove', 1, 300, 140, 'mouse'));
      win.dispatchEvent(ptr('pointerup', 1, 300, 140, 'mouse'));
      controls.update(0.016);
      return camera.position.distanceTo(was);
    };
    expect(drag()).toBeGreaterThan(50);
    win.dispatchEvent(ev('keydown', { key: 'd' }));
    controls.update(0.05);
    win.dispatchEvent(ev('keyup', { key: 'd' }));
    controls.update(0.05);
    const look = camera.getWorldDirection(new Vector3());
    expect(drag()).toBeLessThan(1e-6);
    expect(camera.getWorldDirection(new Vector3()).dot(look)).toBeLessThan(0.9);
  });

  it('stops dragging on pointercancel', () => {
    dom.dispatchEvent(ptr('pointerdown', 1, 100, 100, 'mouse'));
    win.dispatchEvent(ptr('pointercancel', 1, 100, 100, 'mouse'));
    const yaw = controls.yaw;
    win.dispatchEvent(ptr('pointermove', 1, 300, 100, 'mouse'));
    expect(controls.yaw).toBe(yaw);
  });

  it('zooms with a two-finger pinch without rotating', () => {
    const { yaw, pitch } = controls;
    dom.dispatchEvent(ptr('pointerdown', 1, 100, 100));
    dom.dispatchEvent(ptr('pointerdown', 2, 200, 100));
    // fingers spread to twice the distance -> twice as close
    win.dispatchEvent(ptr('pointermove', 2, 300, 100));
    expect(controls.distance).toBeCloseTo(5);
    expect(controls.yaw).toBe(yaw);
    expect(controls.pitch).toBe(pitch);
    // lifting one finger ends the pinch; the remaining finger does not jump the view
    win.dispatchEvent(ptr('pointerup', 2, 300, 100));
    win.dispatchEvent(ptr('pointermove', 1, 100, 100));
    expect(controls.yaw).toBe(yaw);
    expect(Number.isFinite(controls.distance)).toBe(true);
  });

  it('zooming in heads for the selected star without a camera jump; zooming out keeps the pivot', () => {
    const camera = new PerspectiveCamera();
    controls.dispose();
    controls = new Controls(camera, dom as unknown as HTMLElement);
    controls.setView(new Vector3(), 1000, new Vector3(1, -0.4, 0));
    const star = new Vector3(300, 120, -200);
    const before = camera.position.clone();
    const wheel = (deltaY: number): void => {
      dom.dispatchEvent(ev('wheel', { deltaY, deltaMode: 0, preventDefault() {} }));
      controls.update(0.016);
    };
    controls.target = star;
    wheel(100);
    expect(controls.focus.toArray()).toEqual([0, 0, 0]);
    wheel(-100);
    expect(controls.focus.toArray()).toEqual(star.toArray());
    // the camera moved along its line to the star, by one wheel step
    const want = star.clone().sub(before).normalize();
    expect(star.clone().sub(camera.position).normalize().dot(want)).toBeGreaterThan(0.99);
    for (let i = 0; i < 200; i++) wheel(-600);
    expect(camera.position.distanceTo(star)).toBeLessThan(0.001);
  });
});
