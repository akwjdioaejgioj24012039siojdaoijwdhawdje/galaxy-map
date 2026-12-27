import { expect, it } from 'vitest';
import { lightAt, PASSES, passAt, RIDE_S, sinceText } from './lightRide';

it('passes everything on time and never turns back', () => {
  PASSES.forEach((p, i) => expect(lightAt(passAt(i))).toBeCloseTo(p.at, 0));
  let last = 0;
  for (let t = 0; t <= RIDE_S; t += 0.05) {
    const l = lightAt(t);
    expect(l).toBeGreaterThanOrEqual(last);
    last = l;
  }
});
it('says how long it has been', () => {
  expect(sinceText(499)).toBe('8 minutes 19 seconds');
  expect(sinceText(15_006)).toBe('4 hours 10 minutes');
  expect(sinceText(86_230)).toBe('1 day'.replace('1 day', '23 hours 57 minutes'));
  expect(sinceText(PASSES[9].at)).toBe('4.2 years');
});
