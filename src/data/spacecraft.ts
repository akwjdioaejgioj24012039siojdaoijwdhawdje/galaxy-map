import type { SmallBody } from './smallBodies';

export type CraftModel = 'voyager' | 'pioneer' | 'horizons' | 'parker' | 'webb' | 'roadster' | 'iss' | 'tiangong' | 'hubble' | 'starlink' | 'vanguard' | 'station' | 'gps' | 'comsat' | 'watcher' | 'relay' | 'stage' | 'capsule' | 'shard';

/** What is known about a spacecraft besides its path. */
export interface CraftFacts {
  model: CraftModel;
  launched: string;
  /** "Working", "Silent since 2003"… */
  state: string;
  /** leaving the Solar System: where it was on `CRAFT_DAY`, seen from the Sun */
  away?: { ra: number; dec: number; au: number; kmS: number };
  /** it keeps close to the Earth: how far off, km */
  nearEarthKm?: number;
  /** number in the satellite catalogue */
  norad?: number;
  /** only in a film: it isn't out there */
  invented?: true;
  /** more lines for the panel */
  more?: [string, string][];
}

/** So close to the Earth that the Earth's own dot hides it on the map of the Solar System. */
export const lowOrbit = (c?: CraftFacts): boolean => !!c?.nearEarthKm && c.nearEarthKm < 1e5 && !c.invented;

/** Half the width of each, with its booms and panels, m */
export const CRAFT_M: Record<CraftModel, number> = { voyager: 8, pioneer: 3.5, horizons: 1.6, parker: 1.6, webb: 10.6, roadster: 2, iss: 54.5, tiangong: 27.5, hubble: 6.6, starlink: 15, vanguard: 0.45, station: 80_000, gps: 8.5, comsat: 18, watcher: 7.5, relay: 3.6, stage: 5.6, capsule: 5.2, shard: 1.1 };

/** The day the positions of the far ones are for. */
export const CRAFT_DAY = '26 December 2026';

const craft = (b: Omit<SmallBody, 'kind' | 'q' | 'e' | 'inc' | 'node' | 'peri' | 't0' | 'colour' | 'found'> & Partial<SmallBody> & { craft: CraftFacts }): SmallBody & { craft: CraftFacts } => ({
  kind: 'craft', q: b.craft.away?.au ?? 1, e: 0, inc: 0, node: 0, peri: 0, t0: 0, colour: [0.8, 0.8, 0.8], found: b.craft.launched, ...b,
});

/** Spacecraft that can be visited. Positions of the far ones: Heavens-Above. */
export const SPACECRAFT: readonly (SmallBody & { craft: CraftFacts })[] = [
  craft({ name: 'Voyager 1', size: '3.7 m dish', about: 'The farthest thing people have ever made. In November 2026 it became the first to be a whole light-day from Earth. It carries a golden record with sounds and music from home.',
    craft: { model: 'voyager', launched: '5 September 1977', state: 'Still calling home', away: { ra: 259.25, dec: 12.05, au: 172.8, kmS: 16.9 }, more: [['Next star', 'Gliese 445, in about 40,000 years']] } }),
  craft({ name: 'Voyager 2', size: '3.7 m dish', about: 'The only spacecraft that has been to Uranus and Neptune. It left the Sun’s bubble of wind in 2018, and still sends back what it measures out there.',
    craft: { model: 'voyager', launched: '20 August 1977', state: 'Still calling home', away: { ra: 301.75, dec: -59.58, au: 144.8, kmS: 15.3 }, more: [['Next star', 'Ross 248, in about 40,000 years']] } }),
  craft({ name: 'Pioneer 10', size: '2.7 m dish', about: 'The first to cross the asteroid belt and visit Jupiter, in 1973. It carries a plaque showing a man, a woman and where the Sun is.',
    craft: { model: 'pioneer', launched: '3 March 1972', state: 'Silent since January 2003', away: { ra: 78.25, dec: 26, au: 142.6, kmS: 11.9 } } }),
  craft({ name: 'Pioneer 11', size: '2.7 m dish', about: 'The first to visit Saturn, in 1979. It flew past Jupiter on the way, and has the same plaque on board as Pioneer 10.',
    craft: { model: 'pioneer', launched: '6 April 1973', state: 'Silent since November 1995', away: { ra: 283.75, dec: -9.03, au: 119.9, kmS: 11.1 } } }),
  craft({ name: 'New Horizons', size: '2.1 m dish', about: 'It showed us Pluto’s heart in 2015, then flew past Arrokoth, the farthest world ever visited. It carries some of the ashes of Clyde Tombaugh, who found Pluto.',
    craft: { model: 'horizons', launched: '19 January 2006', state: 'Working', away: { ra: 289.5, dec: -20.23, au: 66.4, kmS: 13.6 } } }),
  craft({ name: 'Parker Solar Probe', size: '3 m tall', about: 'The fastest thing ever made. At its closest it dives through the Sun’s outer air at 690,000 km/h, behind a white shield that glows at almost 1,000 °C.',
    q: 0.0459, e: 0.8824, inc: 3.4, node: 76.6, peri: 337, t0: -20, craft: { model: 'parker', launched: '12 August 2018', state: 'Working' } }),
  craft({ name: 'James Webb Space Telescope', alt: ['Webb', 'JWST'], size: '6.5 m mirror', about: 'It sees heat, not light, and looks back to the first galaxies. A sunshade the size of a tennis court keeps it at −233 °C.',
    craft: { model: 'webb', launched: '25 December 2021', state: 'Working', nearEarthKm: 1_500_000 } }),
  craft({ name: 'Tesla Roadster', alt: ['Starman'], size: '3.9 m long', about: 'A real car, with a dummy in a spacesuit at the wheel. It was the test load of the first Falcon Heavy rocket, and has been going round the Sun ever since.',
    q: 0.9861, e: 0.2559, inc: 1.077, node: 317.1, peri: 177.5, t0: 160, craft: { model: 'roadster', launched: '6 February 2018', state: 'Junk, with style' } }),
  craft({ name: 'International Space Station', alt: ['ISS'], size: '109 m wide', about: 'People have lived here without a break since November 2000. It rounds the Earth every 93 minutes, so the crew see 16 sunrises a day.',
    craft: { model: 'iss', launched: 'First part 20 November 1998', state: 'Lived in', nearEarthKm: 417, norad: 25544 } }),
  craft({ name: 'Tiangong', alt: ['Chinese space station', 'CSS'], size: '55 m wide', about: 'China’s space station. Its name means “Heavenly Palace”. Three people usually live on board.',
    craft: { model: 'tiangong', launched: 'First part 29 April 2021', state: 'Lived in', nearEarthKm: 389, norad: 48274 } }),
  craft({ name: 'Hubble Space Telescope', alt: ['Hubble', 'HST'], size: '13 m long', about: 'It has shown us the universe for more than 35 years. The thin air up there slows it down, so it is sinking a little every year.',
    craft: { model: 'hubble', launched: '24 April 1990', state: 'Working', nearEarthKm: 467, norad: 20580 } }),
  craft({ name: 'Starlink satellite', alt: ['Starlink'], size: 'about 30 m with its panels', about: 'One of more than 11,000, more than all other working satellites together. They pass internet to the ground and to each other by laser.',
    craft: { model: 'starlink', launched: 'Since 2019', state: 'Working', nearEarthKm: 550 } }),
  craft({ name: 'Vanguard 1', size: '16 cm wide', about: 'The oldest thing people have put up there that is still there. It is as small as a grapefruit, and will probably stay for centuries.',
    craft: { model: 'vanguard', launched: '17 March 1958', state: 'Silent since 1964', nearEarthKm: 2200, norad: 5 } }),
  craft({ name: 'Death Star', alt: ['Battle station'], size: '160 km wide', about: 'That’s no moon. It is the battle station from Star Wars, parked 1,000 km above the Earth for fun.',
    craft: { model: 'station', launched: 'Never: it is from a film', state: 'Invented, so it isn’t really there', nearEarthKm: 1000, invented: true } }),
];

/** Somewhere a spacecraft has landed. */
export interface Site {
  name: string;
  /** what you find there when you go and look */
  left?: string;
  lat: number;
  /** east */
  lon: number;
  about: string;
}

export const SITES: Record<string, readonly Site[]> = {
  Moon: [
    { name: 'Apollo 11', lat: 0.67416, lon: 23.47314, about: 'Neil Armstrong and Buzz Aldrin walked here on 20 July 1969, the first people on another world.', left: 'Only the lower half of the lander still stands here: the upper half took the crew back up. The flag fell over when they left.' },
    { name: 'Apollo 12', lat: -3.01281, lon: -23.42157, about: 'November 1969. They landed within walking distance of Surveyor 3, a robot that had been there for two years, and brought pieces of it home.', left: 'Only the lower half of the lander still stands here: the upper half took the crew back up.' },
    { name: 'Apollo 14', lat: -3.64589, lon: -17.47194, about: 'February 1971. Alan Shepard hit two golf balls here. They’re still there.', left: 'Only the lower half of the lander still stands here: the upper half took the crew back up.' },
    { name: 'Apollo 15', lat: 26.13239, lon: 3.6333, about: 'July 1971, the first drive on the Moon. The car is still parked here.', left: 'Only the lower half of the lander still stands here: the upper half took the crew back up.' },
    { name: 'Apollo 16', lat: -8.97344, lon: 15.50106, about: 'April 1972, in the bright highlands. Charles Duke left a photo of his family on the ground.', left: 'Only the lower half of the lander still stands here: the upper half took the crew back up.' },
    { name: 'Apollo 17', lat: 20.19106, lon: 30.77228, about: 'December 1972. Nobody has walked on the Moon since.', left: 'Only the lower half of the lander still stands here: the upper half took the crew back up.' },
    { name: 'Luna 9', lat: 7.13, lon: -64.37, about: 'February 1966: the first soft landing on the Moon, and the first photos from its surface.', left: 'Its exact spot isn’t known.' },
    { name: 'Lunokhod 1', lat: 38.3152, lon: -35.0081, about: 'The first rover on another world, driven from Earth for ten months in 1970 and 1971.' },
    { name: 'Chang’e 3', lat: 44.1214, lon: -19.5116, about: 'China’s first landing, in December 2013, with the rover Yutu.' },
    { name: 'Chang’e 4', lat: -45.4446, lon: 177.5991, about: 'January 2019: the first landing on the far side of the Moon.' },
    { name: 'Chang’e 6', lat: -41.64, lon: -153.99, about: 'June 2024: it brought the first stones from the far side back to Earth.', left: 'The lower half of the lander still stands here.' },
    { name: 'Chandrayaan-3', lat: -69.37, lon: 32.32, about: 'August 2023: India’s first landing, closer to the south pole than anyone before.' },
    { name: 'Blue Ghost', lat: 18.56, lon: 61.81, about: 'March 2025: the first fully successful landing by a company.' },
  ],
  Mars: [
    { name: 'Viking 1', lat: 22.27, lon: -47.95, about: 'July 1976: the first lander to work on Mars for long. It lasted more than six years.' },
    { name: 'Viking 2', lat: 47.64, lon: 134.29, about: 'September 1976. In winter it photographed frost on the ground.' },
    { name: 'Pathfinder', lat: 19.13, lon: -33.22, about: 'July 1997. It carried Sojourner, the first rover on Mars, about as big as a microwave oven.' },
    { name: 'Spirit', lat: -14.5684, lon: 175.4726, about: 'January 2004. Built for 90 days, it drove for six years until it got stuck in sand.', left: 'The model stands where it landed; the real one has driven on.' },
    { name: 'Opportunity', lat: -1.9462, lon: -5.5266, about: 'January 2004. Built for 90 days, it lasted 14 years and drove 45 km, until a dust storm in 2018.', left: 'The model stands where it landed; the real one has driven on.' },
    { name: 'Phoenix', lat: 68.22, lon: -125.75, about: 'May 2008, near the north pole. It dug up ice and watched snow fall.' },
    { name: 'Curiosity', lat: -4.5895, lon: 137.4417, about: 'August 2012. A rover as big as a car, climbing a mountain inside Gale Crater.', left: 'The model stands where it landed; the real one has driven on.' },
    { name: 'InSight', lat: 4.5024, lon: 135.6234, about: 'November 2018. It listened to more than 1,300 marsquakes.' },
    { name: 'Perseverance', lat: 18.4447, lon: 77.4508, about: 'February 2021, in an old river delta. It brought Ingenuity, the first helicopter to fly on another world.', left: 'The model stands where it landed; the real one has driven on.' },
    { name: 'Zhurong', lat: 25.066, lon: 109.925, about: 'May 2021: China’s first rover on Mars. It worked for about a year.', left: 'The model stands where it landed; the real one has driven on.' },
  ],
};
