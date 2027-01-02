import { EARTH_PLACES, type EarthPlace } from './places';
import { SITES } from './spacecraft';

/** Worlds you can fly round over their real ground. */
export type World = 'Earth' | 'Moon' | 'Mars';

export interface WorldPlace extends EarthPlace {
  /** how near counts as being there, m; unset: 9 km */
  wide?: number;
  /** where the ship comes in: this far off, km, at this height over the ground, m; `side`: from which side, degrees from north. Unset: about 22 km, 1,900 m, with the sun behind you */
  from?: { km: number; up: number; side: number };
}

const MOON: readonly WorldPlace[] = [
  { id: 'moon-tycho', name: 'Tycho', alt: ['Tycho crater'], lat: -43.31, lon: -11.36, wide: 30000, from: { km: 52, up: 7500, side: 20 }, about: 'A crater 85 km wide and nearly 5 km deep, with a mountain in its middle. It is young for the Moon, about 108 million years, and its bright rays cross half the near side.' },
  { id: 'moon-copernicus', name: 'Copernicus', alt: ['Copernicus crater'], lat: 9.62, lon: -20.08, wide: 30000, from: { km: 56, up: 7000, side: 200 }, about: 'A crater about 95 km wide with walls that slid down in steps.' },
  { id: 'moon-aristarchus', name: 'Aristarchus', alt: ['Aristarchus crater'], lat: 23.73, lon: -47.49, wide: 22000, from: { km: 30, up: 5200, side: 130 }, about: 'The brightest large spot on the near side, a crater 40 km wide and 3 km deep.' },
  { id: 'moon-hadley', name: 'Hadley Rille', alt: ['Rima Hadley', 'Hadley'], lat: 25.9, lon: 3.1, wide: 14000, from: { km: 26, up: 3400, side: 200 }, about: 'A winding valley more than a kilometre wide that lava once ran through, at the foot of the Apennine mountains. Apollo 15 landed beside it.' },
  { id: 'moon-straight-wall', name: 'Straight Wall', alt: ['Rupes Recta'], lat: -21.8, lon: -7.8, wide: 16000, from: { km: 30, up: 1900, side: 300 }, about: 'A step in the ground more than 100 km long and a few hundred metres high.' },
  { id: 'moon-clavius', name: 'Clavius', alt: ['Clavius crater'], lat: -58.4, lon: -14.4, wide: 60000, from: { km: 118, up: 11000, side: 20 }, about: 'A very old crater 230 km wide, with a curve of smaller ones on its floor.' },
  { id: 'moon-orientale', name: 'Mare Orientale', alt: ['Orientale'], lat: -19.4, lon: -92.8, wide: 130000, from: { km: 330, up: 16000, side: 60 }, about: 'Three rings of mountains, the outer one over 900 km wide, left by one huge impact. From Earth you only see its edge.' },
  { id: 'moon-tsiolkovskiy', name: 'Tsiolkovskiy', alt: ['Tsiolkovsky'], lat: -20.4, lon: 129.1, wide: 50000, from: { km: 100, up: 9000, side: 30 }, about: 'On the far side: a crater 185 km wide, half filled with dark lava, with a mountain standing out of it.' },
  { id: 'moon-schrodinger', name: 'Schrödinger', alt: ['Schrodinger', 'Schroedinger'], lat: -75, lon: 132.4, wide: 70000, from: { km: 120, up: 11000, side: 10 }, about: 'On the far side near the south pole: a basin 320 km wide with a ring of mountains inside it.' },
];

const MARS: readonly WorldPlace[] = [
  { id: 'mars-olympus', name: 'Olympus Mons', alt: ['Olympus', 'Mount Olympus'], lat: 18.35, lon: -133.15, wide: 60000, from: { km: 75, up: 9000, side: 150 }, about: 'The highest volcano known: about 22 km, two and a half times as high as Mount Everest, and some 600 km wide. It rises so gently that standing on it you can’t see all of it.' },
  { id: 'mars-olympus-cliff', name: 'Cliffs of Olympus Mons', alt: ['Olympus Rupes'], lat: 21.9, lon: -130.4, wide: 20000, from: { km: 46, up: 2600, side: 40 }, about: 'The volcano ends in a cliff, in places several kilometres high.' },
  { id: 'mars-marineris', name: 'Valles Marineris', alt: ['Mariner Valley', 'Mariner Valleys', 'Coprates Chasma', 'Grand Canyon of Mars'], lat: -13.3, lon: -61.4, wide: 40000, from: { km: 75, up: 5500, side: 300 }, about: 'A canyon more than 4,000 km long and up to 7 km deep. On Earth it would reach across the whole of the United States. This is its long straight arm, Coprates Chasma.' },
  { id: 'mars-melas', name: 'Melas Chasma', alt: ['Melas'], lat: -10.4, lon: -72.6, wide: 90000, from: { km: 165, up: 6500, side: 176 }, about: 'The widest part of Valles Marineris. Water once left layers of minerals on its floor.' },
  { id: 'mars-noctis', name: 'Noctis Labyrinthus', alt: ['Labyrinth of the Night', 'Noctis'], lat: -6.9, lon: -101.3, wide: 60000, from: { km: 80, up: 7000, side: 330 }, about: 'The Labyrinth of the Night: a maze of deep valleys at the west end of Valles Marineris.' },
  { id: 'mars-sharp', name: 'Gale Crater, Mount Sharp', alt: ['Gale Crater', 'Mount Sharp', 'Aeolis Mons', 'Gale'], lat: -5.08, lon: 137.85, wide: 35000, from: { km: 62, up: 5500, side: 325 }, about: 'A crater 154 km wide with a mountain 5 km high in it, built of layers laid down in old lakes. Curiosity is climbing it.' },
  { id: 'mars-jezero', name: 'Jezero Crater', alt: ['Jezero'], lat: 18.38, lon: 77.58, wide: 20000, from: { km: 34, up: 4200, side: 130 }, about: 'Once a lake about 45 km across. A river left a fan of mud at its edge, and Perseverance looks for traces of life there.' },
  { id: 'mars-korolev', name: 'Korolev Crater', alt: ['Korolev'], lat: 72.8, lon: 164.5, wide: 35000, from: { km: 54, up: 6000, side: 190 }, about: 'A crater 81 km wide that holds a dome of water ice up to 1.8 km thick, all year round.' },
  { id: 'mars-face', name: 'Face on Mars', alt: ['Cydonia', 'Face of Cydonia'], lat: 40.75, lon: -9.46, wide: 9000, from: { km: 7, up: 1700, side: 215 }, about: 'In a photo from 1976 this hill in Cydonia looked like a face. Sharper pictures showed a plain flat-topped hill, about 2 km long.' },
  { id: 'mars-ascraeus', name: 'Ascraeus Mons', alt: ['Ascraeus', 'Tharsis Montes'], lat: 11.1, lon: -104.4, wide: 45000, from: { km: 62, up: 8000, side: 150 }, about: 'The second highest volcano on Mars, some 18 km high, with a chain of sunken craters at its top, the deepest of them over 3 km deep.' },
  { id: 'mars-elysium', name: 'Elysium Mons', alt: ['Elysium'], lat: 24.72, lon: 147.0, wide: 30000, from: { km: 60, up: 8000, side: 160 }, about: 'A volcano standing some 12 km above the plains around it.' },
  { id: 'mars-hebes', name: 'Hebes Chasma', alt: ['Hebes'], lat: -1.1, lon: -76.2, wide: 60000, from: { km: 135, up: 6500, side: 100 }, about: 'A canyon closed on all sides, over 300 km long and up to 8 km deep, with a table mountain standing in it. Nobody knows for sure where all that rock went.' },
  { id: 'mars-victoria', name: 'Victoria Crater', alt: ['Victoria'], lat: -2.05, lon: -5.5, wide: 7000, from: { km: 3.2, up: 900, side: 200 }, about: 'A small crater 750 m wide with a scalloped rim. Opportunity spent two years here.' },
];

const landed = (world: 'Moon' | 'Mars'): WorldPlace[] =>
  SITES[world].map((s) => ({ id: `${world.toLowerCase()}-at-${s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, name: s.name, alt: [], lat: s.lat, lon: s.lon, about: s.left ? `${s.about} ${s.left}` : s.about, wide: 6000, from: { km: 3, up: 420, side: s.lat > 0 ? 200 : 20 } }));

export const WORLD_PLACES: Record<World, readonly WorldPlace[]> = { Earth: EARTH_PLACES, Moon: [...MOON, ...landed('Moon')], Mars: [...MARS, ...landed('Mars')] };

/** A real place on any of the worlds. */
export function worldPlace(id: string): WorldPlace | undefined {
  for (const list of Object.values(WORLD_PLACES)) {
    const p = list.find((q) => q.id === id);
    if (p) return p;
  }
  return undefined;
}
export const worldOf = (id: string): World => (id.startsWith('moon-') ? 'Moon' : id.startsWith('mars-') ? 'Mars' : 'Earth');
