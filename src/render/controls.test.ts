import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { Controls, flightAt, warpAt, MAX_DISTANCE, MIN_DISTANCE, zoomGain } from './controls';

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

describe('warpAt', () => {
  it('is quiet at both ends and full in the middle', () => {
    expect(warpAt(0)).toBe(0);
    expect(warpAt(1)).toBe(0);
    expect(warpAt(0.55)).toBeCloseTo(1);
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

  it('jumps to a star in a straight line, facing it', () => {
    const cam = new PerspectiveCamera(60, 1.6);
    controls.dispose();
    controls = new Controls(cam, dom as unknown as HTMLElement);
    controls.minSpeed = 6;
    controls.setView(new Vector3(), 0.0001, new Vector3(0, 0, 1));
    const star = new Vector3(300, 40, -200);
    const t0 = performance.now();
    const clock = vi.spyOn(performance, 'now').mockReturnValue(t0);
    void controls.warpTo(star, 0.05);
    let last = cam.position.distanceTo(star);
    for (let ms = 100; ms <= 4200; ms += 100) {
      clock.mockReturnValue(t0 + ms);
      controls.update(0.1);
      const d = cam.position.distanceTo(star);
      expect(d).toBeLessThanOrEqual(last + 1e-6);
      expect(cam.position.clone().cross(star).length() / star.length()).toBeLessThan(0.01); // never off the line
      last = d;
      if (ms === 2000) expect(controls.warp).toBeGreaterThan(0.5);
    }
    expect(last).toBeCloseTo(0.05);
    expect(controls.warp).toBe(0);
    clock.mockRestore();
  });

  it('stays where it is when a jump is interrupted', () => {
    controls.minSpeed = 6;
    const t0 = performance.now();
    const clock = vi.spyOn(performance, 'now').mockReturnValue(t0);
    void controls.warpTo(new Vector3(300, 0, 0), 0.05);
    clock.mockReturnValue(t0 + 1500);
    controls.update(0.1);
    const cam = (controls as unknown as { camera: PerspectiveCamera }).camera;
    const at = cam.position.clone();
    controls.cancelFlight();
    controls.update(0.016);
    expect(cam.position.distanceTo(at)).toBeLessThan(1e-3);
    expect(controls.distance).toBeLessThanOrEqual(1);
    clock.mockRestore();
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

  describe('with a star selected and close by', () => {
    let camera: PerspectiveCamera;
    const star = new Vector3(7, 2, -1);
    const wheel = (deltaY: number, n: number): void => {
      for (let i = 0; i < n; i++) {
        dom.dispatchEvent(ev('wheel', { deltaY, deltaMode: 0, preventDefault() {} }));
        controls.update(0.016);
      }
      for (let i = 0; i < 60; i++) controls.update(0.016);
    };
    const hold = (key: string, seconds: number): void => {
      win.dispatchEvent(ev('keydown', { key }));
      for (let t = 0; t < seconds; t += 0.016) controls.update(0.016);
      win.dispatchEvent(ev('keyup', { key }));
    };
    beforeEach(() => {
      camera = new PerspectiveCamera(60, 1.6);
      controls.dispose();
      controls = new Controls(camera, dom as unknown as HTMLElement);
      controls.minSpeed = 6;
      controls.setView(star, 0.05, new Vector3(1, 0, 0));
      controls.target = star.clone();
    });

    it('leaves it smoothly, then picks up speed', () => {
      hold('d', 0.3);
      expect(camera.position.distanceTo(star)).toBeLessThan(0.06);
      hold('d', 5);
      expect(camera.position.distanceTo(star)).toBeGreaterThan(5);
    });

    it('never flies through it', () => {
      hold('w', 6);
      expect(camera.position.x).toBeLessThan(star.x);
    });

    it('zooms out into open space within a few wheel steps, also after flying', () => {
      wheel(100, 10);
      expect(controls.distance).toBeGreaterThan(5);
      controls.setView(star, 0.05, new Vector3(1, 0, 0));
      hold('d', 2);
      const p = camera.position.clone();
      wheel(100, 10);
      expect(camera.position.distanceTo(p)).toBeGreaterThan(5);
    });

    it('zooming in after flying off does not swing round to a star behind you', () => {
      hold('s', 1);
      controls.setView(new Vector3(20, 2, -1), 1, new Vector3(1, 0, 0));
      hold('d', 0.2);
      const look = camera.getWorldDirection(new Vector3());
      const x = camera.position.x;
      wheel(-100, 5);
      expect(camera.getWorldDirection(new Vector3()).dot(look)).toBeGreaterThan(0.999);
      expect(camera.position.x).toBeGreaterThan(x + 3);
    });
  });

  it('zoomGain falls from 5 near a star to 1.6 between the stars', () => {
    expect(zoomGain(0.0001)).toBe(5);
    expect(zoomGain(10)).toBeCloseTo(1.6);
    expect(zoomGain(1e5)).toBeCloseTo(1.6);
  });

  it('dragging after free flight looks around without moving the camera; before it, it circles the focus', () => {
    const camera = new PerspectiveCamera();
    controls.dispose();
    controls = new Controls(camera, dom as unknown as HTMLElement);
    controls.minSpeed = 6;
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

  it('glides through a zoom, without a leap when a frame takes long, and turns back at once', () => {
    const wheel = (deltaY: number): boolean => dom.dispatchEvent(ev('wheel', { deltaY, deltaMode: 0, clientX: 3, clientY: 4, preventDefault() {} }));
    const steps: number[] = [];
    controls.onZoom = (f, x, y) => (expect([x, y]).toEqual([3, 4]), steps.push(f));
    wheel(-300);
    expect(controls.distance).toBe(10);
    controls.update(1);
    expect(controls.distance).toBeGreaterThan(8);
    for (let i = 0; i < 80; i++) controls.update(0.016);
    expect(controls.distance).toBeCloseTo(10 * Math.exp(-0.48), 2);
    expect(steps.reduce((a, b) => a * b)).toBeCloseTo(Math.exp(-0.48), 5);
    wheel(-600);
    controls.update(0.016);
    const near = controls.distance;
    wheel(100);
    controls.update(0.016);
    expect(controls.distance).toBeGreaterThan(near);
  });

  it('zooms in no farther than the floor, and out of it freely', () => {
    controls.floor = 6;
    for (let i = 0; i < 200; i++) {
      dom.dispatchEvent(ev('wheel', { deltaY: -100, deltaMode: 0, preventDefault() {} }));
      controls.update(0.016);
    }
    expect(controls.distance).toBe(6);
    dom.dispatchEvent(ev('wheel', { deltaY: 300, deltaMode: 0, preventDefault() {} }));
    for (let i = 0; i < 80; i++) controls.update(0.016);
    expect(controls.distance).toBeGreaterThan(9);
  });

  it('zooms with a two-finger pinch without rotating', () => {
    const { yaw, pitch } = controls;
    dom.dispatchEvent(ptr('pointerdown', 1, 100, 100));
    dom.dispatchEvent(ptr('pointerdown', 2, 200, 100));
    // fingers spread to twice the distance -> twice as close
    win.dispatchEvent(ptr('pointermove', 2, 300, 100));
    for (let i = 0; i < 80; i++) controls.update(0.016);
    expect(controls.distance).toBeCloseTo(5);
    expect(controls.yaw).toBe(yaw);
    expect(controls.pitch).toBe(pitch);
    // lifting one finger ends the pinch; the remaining finger does not jump the view
    win.dispatchEvent(ptr('pointerup', 2, 300, 100));
    win.dispatchEvent(ptr('pointermove', 1, 100, 100));
    expect(controls.yaw).toBe(yaw);
    expect(Number.isFinite(controls.distance)).toBe(true);
  });

  it.each(['the button first', 'the view first'])('still pinches when one finger rests on a button: %s', (order) => {
    const onButton = (): void => void win.dispatchEvent(Object.assign(ptr('pointerdown', 2, 200, 100), { pointerType: 'touch' }));
    if (order === 'the button first') onButton();
    dom.dispatchEvent(ptr('pointerdown', 1, 100, 100));
    if (order === 'the view first') onButton();
    win.dispatchEvent(ptr('pointermove', 2, 300, 100));
    for (let i = 0; i < 80; i++) controls.update(0.016);
    expect(controls.distance).toBeCloseTo(5);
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
