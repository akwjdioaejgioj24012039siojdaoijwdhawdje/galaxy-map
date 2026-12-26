import { expect, it } from 'vitest';
import { apart, loudness, MEET_S, MERGERS, pitch, turned, turnRate, wave } from './collision';

it('brings them together, faster and louder, without a jump', () => {
  let last = { a: apart(0), r: turnRate(0), l: loudness(0), p: turned(0) };
  for (let t = 0.01; t < MEET_S; t += 0.01) {
    const now = { a: apart(t), r: turnRate(t), l: loudness(t), p: turned(t) };
    expect(now.a).toBeLessThanOrEqual(last.a);
    expect(now.r).toBeGreaterThanOrEqual(last.r);
    expect(now.l).toBeGreaterThanOrEqual(last.l);
    expect(now.p - last.p).toBeGreaterThan(0);
    expect(now.p - last.p).toBeLessThan(0.7);
    last = now;
  }
  expect(apart(MEET_S + 0.2)).toBe(0);
  expect(Math.abs(turned(MEET_S + 0.001) - turned(MEET_S - 0.001))).toBeLessThan(0.2);
  expect(Math.abs(wave(MEET_S + 5))).toBeLessThan(0.001);
});
it('ends on the real pitch and loses the published mass', () => {
  expect(pitch(MEET_S, 66)).toBeGreaterThan(150);
  expect(pitch(MEET_S, 66)).toBeLessThan(300);
  for (const m of MERGERS) expect(m.left).toBeLessThan(m.pair[0] + m.pair[1]);
});
