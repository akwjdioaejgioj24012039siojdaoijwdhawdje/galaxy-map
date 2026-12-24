import { describe, expect, it } from 'vitest';
import { buttonNames, readPad, stick } from './gamepad';

describe('game controllers', () => {
  it('ignores a resting stick and reaches full in every direction', () => {
    expect(stick(0.1, -0.08)).toEqual([0, 0]);
    expect(stick(1, 0)[0]).toBe(1);
    expect(Math.hypot(...stick(-0.75, 0.75))).toBeCloseTo(1);
    expect(stick(0.4, 0)[0]).toBeLessThan(0.25);
  });
  it('tells a press from a button held down', () => {
    const p = { axes: [0, 0, 0, 0], buttons: [{ pressed: true, value: 1 }, { pressed: false, value: 0 }] };
    expect(readPad(p, new Set()).hit(0)).toBe(true);
    expect(readPad(p, new Set([0])).hit(0)).toBe(false);
    expect(readPad(p, new Set([0])).down(0)).toBe(true);
    expect(readPad(p, new Set()).down(9)).toBe(false);
  });
  it('knows whose buttons they are', () => {
    expect(buttonNames('Xbox 360 Controller (XInput STANDARD GAMEPAD)')[0]).toBe('A');
    expect(buttonNames('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)')[0]).toBe('cross');
  });
});
