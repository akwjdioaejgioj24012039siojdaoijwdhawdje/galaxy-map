import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { ahead, Battle, BOLT_SPEED, crosses, lead, TRAITS, turnTo, WAVES, type Stick } from './battle';

const still: Stick = { x: 0, y: 0, roll: 0, gas: 0, fire: false, rocket: false };
const run = (b: Battle, s: number, stick: (b: Battle) => Stick = () => still): void => {
  for (let t = 0; t < s && !b.over; t += 1 / 30) {
    b.step(1 / 30, stick(b));
    b.news = [];
  }
};
/** Flies like a person who follows the marker. */
const pilot = (b: Battle): Stick => {
  const e = b.foes().sort((a, c) => a.pos.distanceTo(b.you.pos) - c.pos.distanceTo(b.you.pos))[0];
  if (!e) return still;
  const to = lead(b.you.pos, e.pos, b.velocity(e).sub(b.velocity(b.you))).sub(b.you.pos);
  const far = to.length();
  // away from the big ship now and then, and back at it
  if (e.kind === 'anvil' && b.now % 9 < 4 && far < 500) to.negate();
  to.normalize().applyQuaternion(b.you.q.clone().invert());
  const k = (v: number): number => Math.max(-1, Math.min(1, v * 2.5));
  const close = far < 60;
  return { x: to.z > 0 ? 1 : k(to.x), y: close ? 1 : k(to.y), roll: 0, gas: far > 800 ? 1 : 0, fire: to.z < -0.95 && far < 900, rocket: to.z < -0.98 && far < 900 && b.now % 3 < 0.1 };
};

describe('aiming', () => {
  it('leads a moving ship so that the shot meets it', () => {
    const at = new Vector3(100, 20, -600);
    const vel = new Vector3(120, -30, 40);
    const p = lead(new Vector3(), at, vel);
    const t = p.length() / BOLT_SPEED;
    expect(at.clone().addScaledVector(vel, t).distanceTo(p)).toBeLessThan(0.5);
  });
  it('sees a fast bolt pass through a small ship', () => {
    expect(crosses(new Vector3(0, 0, 0), new Vector3(0, 0, -100), new Vector3(3, 0, -50), 5)).toBe(true);
    expect(crosses(new Vector3(0, 0, 0), new Vector3(0, 0, -100), new Vector3(3, 0, -120), 5)).toBe(false);
  });
  it('turns no faster than allowed, and also right round', () => {
    const q = new Quaternion();
    turnTo(q, new Vector3(0, 0, 1), 0.5);
    expect(ahead(q).angleTo(new Vector3(0, 0, -1))).toBeCloseTo(0.5);
    turnTo(q, new Vector3(1, 0, 0), 9);
    expect(ahead(q).x).toBeCloseTo(1);
  });
});

describe('a battle', () => {
  it('comes in waves, with the big ship last', () => {
    const b = new Battle(1);
    run(b, 3);
    expect(b.wave).toBe(0);
    expect(b.left).toBe(WAVES[0].dart);
    expect(WAVES[WAVES.length - 1].anvil).toBe(1);
    expect(WAVES.slice(0, -1).some((w) => w.anvil)).toBe(false);
  });
  it('can be won by someone who aims fairly well, and takes a few minutes', () => {
    const ends = [1, 2, 3, 4, 5, 6].map((seed) => {
      const b = new Battle(seed);
      run(b, 420, pilot);
      return b;
    });
    expect(ends.filter((b) => b.over === 'won').length).toBeGreaterThanOrEqual(3);
    for (const b of ends) if (b.over === 'won') {
      expect(b.now).toBeGreaterThan(40);
      expect(b.kills).toBeGreaterThan(4);
    }
  });
  it('is not lost at once by someone who does nothing, but it is dangerous', () => {
    const ends = [1, 2, 3, 4].map((seed) => {
      const b = new Battle(seed, 1);
      run(b, 240);
      return b.over === 'lost' ? b.now : 999;
    });
    expect(Math.min(...ends)).toBeGreaterThan(12);
    expect(ends.some((t) => t < 240)).toBe(true);
  });
  it('has a shield that takes the first hits and comes back', () => {
    const b = new Battle(1);
    b.hurt(b.you, 60);
    expect(b.you.hull).toBe(TRAITS.you.hull);
    expect(b.shield).toBeCloseTo(0.4);
    b.hurt(b.you, 60);
    expect(b.you.hull).toBeCloseTo(80);
    b.pause = 99;
    run(b, 10);
    expect(b.shield).toBe(1);
  });
  it('keeps ships out of the rocks and at sane numbers', () => {
    const b = new Battle(5, 2);
    for (let t = 0; t < 60 && !b.over; t += 1 / 30) {
      b.step(1 / 30, pilot(b));
      for (const c of b.crafts) {
        expect(Number.isFinite(c.pos.x + c.q.w + c.speed)).toBe(true);
        for (const r of b.rocks) expect(c.pos.distanceTo(r.pos)).toBeGreaterThan(c.kind === 'anvil' ? 0 : r.size * 0.9);
      }
      b.news = [];
    }
  });
  it('is lost only once, also when the wreck lies against the big ship', () => {
    const b = new Battle(1);
    (b as unknown as { begin(n: number): void }).begin(WAVES.length - 1);
    const big = b.crafts.find((c) => c.kind === 'anvil')!;
    const before = b.left;
    b.shield = 0;
    b.you.hull = 1;
    b.you.pos.copy(big.pos);
    for (let t = 0; t < 3; t += 1 / 30) {
      b.step(1 / 30, { x: 0, y: 0, roll: 0, gas: 0, fire: false, rocket: false });
      b.wall(1 / 30);
    }
    expect(b.over).toBe('lost');
    expect(b.news.filter((e) => e.type === 'lost').length).toBe(1);
    expect(b.crafts).toContain(big);
    expect(b.left).toBeGreaterThan(before - 2); // a wingman may have shot one
  });
  it('stays won, whatever you fly into afterwards', () => {
    const b = new Battle(1);
    b.over = 'won';
    b.shield = 0;
    b.hurt(b.you, 500);
    expect(b.over).toBe('won');
    expect(b.you.hull).toBe(TRAITS.you.hull);
  });
});
