import { describe, expect, it } from 'vitest';
import { Flight, STANCE, type FlightInput } from './flight';

const none: FlightInput = { throttle: 0, turn: 0, nose: 0, lift: false, climb: 0, roll: 0, boost: false };
const fly = (f: Flight, s: number, i: Partial<FlightInput> = {}): boolean => {
  let down = false;
  for (let t = 0; t < s; t += 1 / 60) down = f.step(1 / 60, { ...none, ...i }) || down;
  return down;
};

describe('the ship', () => {
  it('never goes into the ground, even diving at full speed into mountains', () => {
    const hills = (x: number, z: number): number => 600 * Math.sin(x / 700) * Math.cos(z / 900);
    const f = new Flight(hills, 16000);
    f.arrive(0, 0, 0.4);
    for (let i = 0; i < 60 * 60; i++) {
      f.step(1 / 60, { ...none, throttle: 1, nose: -1, boost: i % 600 > 300 });
      expect(f.height).toBeGreaterThan(2);
    }
  });
  it('comes in from the edge of space with the place ahead', () => {
    const f = new Flight(() => 0, 16000);
    f.arrive(100, 200, 1);
    expect(f.height).toBeLessThan(16000);
    const before = Math.hypot(f.x - 100, f.z - 200);
    fly(f, 5);
    expect(Math.hypot(f.x - 100, f.z - 200)).toBeLessThan(before);
  });
  it('lands on the ground beside the water, and takes off again', () => {
    const f = new Flight((x) => (x > 30 ? 5 : 0), 16000);
    f.park(0, 0, 0);
    f.takeOff();
    fly(f, 2, { lift: true });
    expect(f.land(() => 0, (x) => x < 30)).toBe('ok');
    expect(fly(f, 12)).toBe(true);
    expect(f.state).toBe('parked');
    expect(f.x).toBeGreaterThan(30);
    expect(f.y).toBeCloseTo(5 + STANCE);
    f.takeOff();
    fly(f, 3, { throttle: 1, nose: 0.4 });
    expect(f.height).toBeGreaterThan(20);
  });
  it('does not land on open water or from far up', () => {
    const f = new Flight(() => 0, 16000);
    f.arrive(0, 0, 0);
    expect(f.land(() => 0, () => false)).toBe('high');
    f.y = 100;
    expect(f.land(() => 0, () => true)).toBe('nowhere');
    expect(f.state).toBe('flying');
  });
  it('rolls right round while the key is held, and stays as you leave it until you land', () => {
    const f = new Flight(() => 0, 16000);
    f.arrive(0, 0, 0);
    let [turned, before] = [0, f.roll];
    for (let i = 0; i < 60 * 5; i++) {
      f.step(1 / 60, { ...none, roll: 1 });
      const by = f.roll - before;
      turned += Math.atan2(Math.sin(by), Math.cos(by));
      before = f.roll;
    }
    expect(turned).toBeGreaterThan(4 * Math.PI);
    fly(f, 0.4, { roll: 1 });
    fly(f, 1);
    const left = f.roll;
    fly(f, 10);
    expect(Math.abs(left)).toBeGreaterThan(0.2);
    expect(f.roll).toBeCloseTo(left, 1);
    f.y = 300;
    f.speed = 20;
    expect(f.land(() => 0, () => false)).toBe('ok');
    fly(f, 10);
    expect(Math.abs(f.roll)).toBeLessThan(0.05);
  });
  it('climbs and dives at 45 degrees while the key is held, then goes on as before', () => {
    const f = new Flight(() => 0, 16000);
    f.park(0, 0, 0);
    f.takeOff();
    fly(f, 4, { climb: 1 });
    const [y, z] = [f.y, f.z];
    fly(f, 3, { climb: 1 });
    expect((f.y - y) / (z - f.z)).toBeGreaterThan(0.93);
    expect(f.y - y).toBeGreaterThan(120);
    fly(f, 5);
    expect(Math.abs(f.pitch - 0.06)).toBeLessThan(0.03);
    const top = f.y;
    fly(f, 4, { climb: -1 });
    expect(f.y).toBeLessThan(top - 100);
    fly(f, 30, { climb: -1 });
    expect(f.height).toBeGreaterThan(2);
  });
  it('keeps its wings out of a higher roof beside it', () => {
    // a roof 20 m high everywhere, and one of 23 m from 5 m to the right of the middle
    const top = (x: number): number => (x > 5 ? 23 : 20);
    const f = new Flight((x, _z, y = Infinity) => (top(x) <= y + 0.75 ? top(x) : 0), 30000, (x, _z, y) => y - 1 < top(x));
    Object.assign(f, { state: 'flying', x: 0, z: 0, y: 23.2, yaw: 0 });
    fly(f, 3);
    expect(f.y).toBeGreaterThan(25.5);
    expect(f.y).toBeLessThan(29);
  });
  it('dives from space to the treetops in about 13 seconds, and never hits the ground', () => {
    for (const [ceiling, fast, rise] of [[30000, 9000, 1.25], [30000, 4200, 1.25], [16000, undefined, undefined]] as const)
      for (const pitch of [-0.5, -0.78, -1.3]) {
        const f = new Flight(() => 0, ceiling, null, fast, rise);
        Object.assign(f, { state: 'flying', x: 0, z: 0, y: ceiling * 1.5, pitch, lookPitch: pitch, speed: ceiling * 0.7 });
        let t = 0;
        let worst = 0;
        for (; f.height > 120 && t < 60; t += 1 / 60) {
          const was = f.speed;
          f.step(1 / 60, { ...none, throttle: 1 });
          worst = Math.max(worst, was / f.speed);
        }
        expect(t, `${ceiling} ${pitch}`).toBeGreaterThan(8);
        expect(t, `${ceiling} ${pitch}`).toBeLessThan(18);
        expect(worst).toBeLessThan(1.04);
        for (let i = 0; i < 240; i++) {
          f.step(1 / 60, { ...none, throttle: 1, boost: true });
          expect(f.height).toBeGreaterThan(2);
        }
      }
  });
  it('can leave for space within a minute', () => {
    const f = new Flight(() => 0, 16000);
    f.park(0, 0, 0);
    f.takeOff();
    fly(f, 60, { throttle: 1, nose: 0.5, boost: true });
    expect(f.height).toBeGreaterThan(16000);
  });
});
