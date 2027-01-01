import { expect, it } from 'vitest';
import { actual, isDesert } from '../data/weather';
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
  await rest();
  // a city on another continent: the old answer is put away, and no long wait for the new one
  expect(room.here({ lat: 52, lon: 0 })).not.toBe(null);
  expect(room.here({ lat: 35.7, lon: 139.7 })).toBe(null);
  room.follow({ lat: 35.7, lon: 139.7 }, 105);
  expect(asked).toBe(4);
});

it('knows a desert from space', () => {
  const at: [string, [number, number, number], number, boolean][] = [['Giza', [0.58, 0.51, 0.37], 0.43, true], ['Dubai', [0.67, 0.62, 0.52], 0.55, true], ['Sahara', [0.69, 0.6, 0.46], 0.32, true], ['Paris', [0.24, 0.24, 0.11], 1, false], ['Madrid', [0.39, 0.33, 0.2], 0.27, false], ['Delhi', [0.38, 0.36, 0.22], 0.68, false], ['Athens', [0.32, 0.3, 0.22], 0.61, false]];
  for (const [name, colour, green, sand] of at) expect([name, isDesert(colour, green)]).toEqual([name, sand]);
});

it('knows where the sun stands', () => {
  // noon by the sun in Greenwich on 1 January is at about 12:03
  expect(Math.abs(sunHour(0, new Date('2027-01-01T12:03:30Z')))).toBeLessThan(0.01);
  expect(sunHour(90, new Date('2027-01-01T12:03:30Z'))).toBeCloseTo(Math.PI / 2, 1);
});
