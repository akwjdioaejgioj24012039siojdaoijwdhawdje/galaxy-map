// @ts-expect-error no node types in this project
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { airborne, cruiseAt, decodeFlights, findFlights, flightName, flightWay, geoOf, heightAt, pointAt, speedAt, wayDone, WIDE } from './planes';

const f = decodeFlights(JSON.parse(readFileSync('public/data/planes.json', 'utf8')));
const up = (minute: number): number[] => Array.from({ length: f.count }, (_, i) => i).filter((i) => airborne(f, i, minute) >= 0);

describe('flights', () => {
  it('unpacks every flight, each between two different airports', () => {
    expect(f.count).toBeGreaterThan(100000);
    expect(f.number.length).toBe(f.count);
    for (let i = 0; i < f.count; i++) if (f.from[i] === f.to[i] || !f.airports[f.to[i]]) throw new Error(`flight ${i}`);
    expect(f.airports.filter((a) => !/^[A-Z]{3}$/.test(a.code) || !a.city).length).toBe(0);
  });
  it('knows flights that exist', () => {
    const ba = f.airlines.findIndex((a) => a.iata === 'BA');
    expect(f.airlines[ba].name).toBe('British Airways');
    const lhr = f.airports.findIndex((a) => a.code === 'LHR');
    const jfk = f.airports.findIndex((a) => a.code === 'JFK');
    expect(f.airports[lhr].lat).toBeCloseTo(51.47, 1);
    const ways = Array.from({ length: f.count }, (_, i) => i).filter((i) => f.airline[i] === ba && f.from[i] === lhr && f.to[i] === jfk);
    expect(ways.length).toBeGreaterThan(0);
    expect(f.km[ways[0]]).toBeGreaterThan(5400);
    expect(f.lasts[ways[0]]).toBeGreaterThan(6 * 60);
    expect(f.lasts[ways[0]]).toBeLessThan(8 * 60);
    expect(flightWay(f, ways[0])).toBe('London → New York');
  });
  it('has about as many in the air as there really are, more by day than at night over Europe', () => {
    for (const m of [0, 360, 720, 1080]) expect(up(m).length).toBeGreaterThan(7000);
    expect(up(900).length).toBeLessThan(20000);
    const europe = (m: number): number => up(m).filter((i) => f.airports[f.from[i]].lon > -10 && f.airports[f.from[i]].lon < 30 && f.airports[f.from[i]].lat > 36 && f.km[i] < 3000).length;
    expect(europe(720)).toBeGreaterThan(5 * europe(150));
  });
  it('goes the whole way, never backwards, slower at both ends', () => {
    for (const lasts of [18, 50, 420]) {
      expect(wayDone(lasts, 0)).toBeCloseTo(0);
      expect(wayDone(lasts, lasts)).toBeCloseTo(1);
      let last = -1;
      for (let t = 0; t <= lasts; t += lasts / 200) {
        const k = wayDone(lasts, t);
        expect(k).toBeGreaterThan(last);
        last = k;
      }
    }
    const i = f.size.findIndex((s) => s === WIDE);
    expect(speedAt(f, i, 0.1)).toBeLessThan(420);
    expect(speedAt(f, i, f.lasts[i] / 2)).toBeGreaterThan(820);
    expect(speedAt(f, i, f.lasts[i] / 2)).toBeLessThan(960);
  });
  it('climbs from one airport and comes down to the other', () => {
    for (let i = 0; i < f.count; i += 997) {
      expect(heightAt(f, i, 0)).toBeCloseTo(f.airports[f.from[i]].m, 0);
      expect(heightAt(f, i, f.lasts[i])).toBeCloseTo(f.airports[f.to[i]].m, 0);
      expect(heightAt(f, i, f.lasts[i] / 2)).toBeGreaterThan(cruiseAt(f, i) * 0.94);
      const end = geoOf(pointAt(f, i, 1));
      expect(end.lat).toBeCloseTo(f.airports[f.to[i]].lat, 1);
      expect(end.lon).toBeCloseTo(f.airports[f.to[i]].lon, 1);
    }
  });
  it('finds flights by number, city, letters and airline', () => {
    const i = up(720)[500];
    expect(findFlights(f, flightName(f, i).toLowerCase(), 720).map((k) => flightName(f, k))).toContain(flightName(f, i));
    expect(flightName(f, findFlights(f, 'ba 11', 720)[0])).toMatch(/^BA11/);
    for (const q of ['tokyo', 'HND']) for (const k of findFlights(f, q, 720)) expect(flightWay(f, k)).toContain('Tokyo');
    expect(f.airlines[f.airline[findFlights(f, 'qantas', 720)[0]]].name).toContain('Qantas');
    for (const q of ['BA', 'baw']) for (const k of findFlights(f, q, 720)) expect(f.airlines[f.airline[k]].iata).toBe('BA');
    for (const q of ['new york london', 'JFK - LHR', 'New York to London']) expect(flightWay(f, findFlights(f, q, 120)[0])).toBe('New York → London');
    expect(findFlights(f, 'x', 720)).toEqual([]);
    expect(findFlights(f, 'zzzzqq', 720)).toEqual([]);
  });
});
