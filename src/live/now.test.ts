import { expect, it } from 'vitest';
import { actual } from '../data/weather';
import { askFor, Newsroom, readNow, sunHour, wordFor } from './now';

const reply = { utc_offset_seconds: 3600, current: { temperature_2m: -3.1, cloud_cover: 80, weather_code: 73, wind_speed_10m: 6, wind_direction_10m: 350, snow_depth: 0.12 } };

it('reads the weather, and knows when there is none', () => {
  const n = readNow({ lat: 60, lon: 10 }, reply)!;
  expect(n).toMatchObject({ warm: -3.1, clouds: 0.8, snow: 0.12, offset: 3600 });
  expect(wordFor(n.code)).toBe('snow');
  expect(wordFor(99)).toBe('thunderstorm');
  expect(readNow({ lat: 0, lon: 0 }, { error: true })).toBe(null);
  expect(askFor({ lat: 48.85837, lon: 2.294481 })).toContain('latitude=48.9&longitude=2.3&');
  expect(actual(n)).toMatchObject({ kind: 'snow', lightning: false });
  expect(actual({ ...n, code: 95 })).toMatchObject({ kind: 'rain', lightning: true, fall: 1 });
  expect(actual({ ...n, code: 0 }).fall).toBe(0);
});

it('asks seldom, and again after a failure', async () => {
  let asked = 0;
  let ok = false;
  const room = new Newsroom(async () => (asked++, ok ? reply : Promise.reject(new Error('gone'))));
  const rest = (): Promise<void> => new Promise((r) => setTimeout(r));
  room.follow({ lat: 50, lon: 0 }, 0);
  await rest();
  expect([asked, room.failed, room.now]).toEqual([1, true, null]);
  ok = true;
  room.follow({ lat: 50, lon: 0 }, 10);
  expect(asked).toBe(1);
  room.follow({ lat: 50, lon: 0 }, 31);
  await rest();
  expect([asked, room.failed, room.now?.code]).toEqual([2, false, 73]);
  room.follow({ lat: 50.2, lon: 0 }, 100);
  expect(asked).toBe(2);
  room.follow({ lat: 52, lon: 0 }, 101);
  expect(asked).toBe(3);
});

it('knows where the sun stands', () => {
  // noon by the sun in Greenwich on 1 January is at about 12:03
  expect(Math.abs(sunHour(0, new Date('2027-01-01T12:03:30Z')))).toBeLessThan(0.01);
  expect(sunHour(90, new Date('2027-01-01T12:03:30Z'))).toBeCloseTo(Math.PI / 2, 1);
});
