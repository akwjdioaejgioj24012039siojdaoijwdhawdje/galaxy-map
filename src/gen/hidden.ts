import { planetSeed } from '../core/planetClass';
import { ANDROMEDA, inDisc } from './andromeda';
import { generatePlanets, type GenPlanet } from './planets';
import { bpRpFromTeff, type GenStar } from './sectors';

/** Stars that are hidden on the map, to be come across while flying about. None of them is real. Search only knows
 *  them by their whole name. */

/** The planet where nobody may land. */
export const BARRED = 'VCDI';
export const GO_AWAY = `${BARRED} says go away`;
export const BARRED_SEED = planetSeed(BARRED);
export const isBarred = (p: { seed: number }): boolean => p.seed === BARRED_SEED;

/** Names show from this near, pc. */
export const HIDDEN_NEAR_PC = 14;

/** name, way from the Sun (pc) and direction (degrees round and above the disc), temperature, mass, absolute magnitude, spectral type, a line about it */
type Row = [string, number, number, number, number, number, number, string, string];
const ROWS: Row[] = [
  ['Seravilyn', 38, 212, 24, 10400, 2.5, 0.4, 'A0V', 'It shines brighter than every other star hidden on this map, and it is the only one in another galaxy.'],
  ['Navneet', 64, 41, -18, 6300, 1.25, 3.4, 'F6V', 'A steady, warm white star in a quiet corner.'],
  ['Naman', 71, 118, 33, 5750, 1.0, 4.8, 'G2V', 'Nearly a twin of the Sun, and nobody ever wrote it down.'],
  ['Ishaan', 57, 301, -41, 4900, 0.82, 6.0, 'K2V', 'A calm orange star that will outlive the Sun by billions of years.'],
  ['REDACTED', 93, 168, -9, 3650, 1.1, -1.2, 'M1III', '██████ ███ ████████ ██ █████.'],
  ['Erythselis', 120, 254, 12, 3900, 1.6, -0.9, 'K9III', 'A swollen red giant. Its light falls on its four planets like embers.'],
  ['supremeblast211', 145, 190, -28, 16500, 4.8, -1.0, 'B5V', 'Hot, blue and burning through its fuel as fast as it can.'],
];

const place = (d: number, round: number, up: number): [number, number, number] => {
  const [a, b] = [(round * Math.PI) / 180, (up * Math.PI) / 180];
  return [d * Math.cos(b) * Math.cos(a), d * Math.sin(b), -d * Math.cos(b) * Math.sin(a)];
};

/** The four round Erythselis: name, radius (Earths), mass (Earths), way from the star (AU), days for one round, temperature (K). */
const FOUR: [string, number, number, number, number, number][] = [
  ['beny', 0.9, 0.7, 2.05, 848, 560],
  ['bill', 1.1, 1.3, 11.5, 11261, 380],
  ['mami', 1.4, 2.6, 19.7, 25248, 290],
  ['ragy', 1.0, 0.9, 57, 124262, 170],
];

/** Everyone gets a few planets. */
function family(star: GenStar): GenPlanet[] {
  if (star.name === 'Erythselis') return FOUR.map(([name, radiusE, massE, aAU, periodD, teqK]) => ({
    name, radiusE, massE, aAU, periodD, teqK, ecc: 0.04, method: null, year: null, est: ['name', 'massE', 'radiusE', 'aAU', 'periodD', 'ecc', 'teqK'],
  }));
  for (let k = 0; ; k++) {
    const ps = generatePlanets({ ...star, name: undefined, id: `${star.id}-${k}` });
    if (ps.length > 3) return ps.map((p, i) => ({ ...p, name: `${star.name} ${'bcdefghij'[i]}` }));
  }
}

const idOf = (name: string): string => `hid-${name.toLowerCase()}`;

const found = ROWS.map(([name, d, round, up, teff, massSun, absMag, spect, about]): GenStar => {
  const star: GenStar = { id: idOf(name), name, pos: place(d, round, up), teff, massSun, absMag, bpRp: bpRpFromTeff(teff), spect, about, hidden: true };
  // one of them is not in the Milky Way at all: a little above the disc of Andromeda, which fills its sky
  if (name === 'Seravilyn') Object.assign(star, { galaxy: ANDROMEDA, pos: inDisc(11200, 122, 900) });
  return { ...star, planets: family(star) };
});

/** A dim star with one planet, far from all the others. */
const LAIR: GenStar = {
  id: 'hid-nameless', name: 'Nameless', pos: place(310, 272, -16), teff: 4200, massSun: 0.68, absMag: 2.6, bpRp: bpRpFromTeff(4200), spect: 'K6V', hidden: true,
  about: 'Something is burning on its only planet.',
  planets: [{ name: BARRED, radiusE: 1.45, massE: 3.4, aAU: 0.46, periodD: 138, ecc: 0.07, teqK: 340, method: null, year: null, est: ['name', 'massE', 'radiusE', 'aAU', 'periodD', 'ecc', 'teqK'] }],
};

export const HIDDEN_STARS: readonly GenStar[] = [...found, LAIR];
export const hiddenStar = (id: string): GenStar | undefined => HIDDEN_STARS.find((s) => s.id === id);

/** The one with exactly this name, or with a planet of this name. */
export function hiddenNamed(q: string): { star: GenStar; body?: string } | null {
  const name = q.trim().toLowerCase();
  if (name === BARRED.toLowerCase()) return { star: LAIR, body: BARRED };
  const star = found.find((s) => s.name!.toLowerCase() === name);
  if (star) return { star };
  const of = found.find((s) => s.name === 'Erythselis')!;
  const body = FOUR.find(([n]) => n === name)?.[0];
  return body ? { star: of, body } : null;
}
