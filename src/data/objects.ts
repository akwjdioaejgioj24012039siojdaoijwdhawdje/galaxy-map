import { equatorialToScene, GALACTIC_CENTER_SCENE } from '../core/coords';
import { LY_PER_PC } from '../core/starPhysics';

/** Real objects in the galaxy that are not ordinary stars. Positions are J2000; distances, masses and sizes are
 *  rounded published values (see CREDITS.md). */
export type ObjectType = 'blackhole' | 'neutron' | 'nebula' | 'globular' | 'cluster';

export type RGB = [number, number, number];

/** How a nebula is drawn. Only its place, size and main colours are real. */
export interface NebulaLook {
  shape: 'cloud' | 'hollow' | 'shell' | 'filaments' | 'bipolar' | 'pillars' | 'horse' | 'blast';
  inner: RGB;
  outer: RGB;
  dust?: number;
  /** way through it: where you are and what you look at, in radii (x right, y up, z toward the Sun) */
  way?: [RGB, RGB][];
}

export interface SkyObject {
  id: string;
  name: string;
  alt: string[];
  type: ObjectType;
  /** scene position, pc */
  pos: [number, number, number];
  distPc: number;
  /** what makes it worth a visit, one or two plain sentences */
  about: string;
  /** e.g. "1054, as a new star in the sky" */
  found: string;
  /** radius (pc) of a nebula or cluster */
  radiusPc?: number;
  /** in Suns, as text */
  mass?: string;
  look?: NebulaLook;
  /** black hole: what is around it */
  disc?: 'bright' | 'faint' | 'none';
  /** black hole: temperature (K) of the star it circles with */
  companionK?: number;
  companion?: string;
  /** neutron star: seconds per turn */
  spinS?: number;
  magnetar?: boolean;
}

type Row = Omit<SkyObject, 'pos' | 'alt'> & { ra: number; dec: number; alt?: string[] };

const PINK: RGB = [1.0, 0.36, 0.45];
const RED: RGB = [0.95, 0.24, 0.26];
const TEAL: RGB = [0.35, 0.85, 0.82];
const BLUE: RGB = [0.45, 0.62, 1.0];
const CREAM: RGB = [1.0, 0.86, 0.72];

const ROWS: Row[] = [
  // black holes
  { id: 'sgr-a', name: 'Sagittarius A*', alt: ['Sgr A*', 'Galactic Centre', 'Galactic Center'], type: 'blackhole', ra: 266.4168, dec: -29.0078, distPc: 8178,
    mass: '4.3 million', disc: 'faint', found: '1974, by Bruce Balick and Robert Brown', about: 'The giant black hole that the whole Milky Way turns around. It was photographed by the Event Horizon Telescope in 2022.' },
  { id: 'cyg-x1', name: 'Cygnus X-1', alt: ['Cyg X-1', 'HDE 226868'], type: 'blackhole', ra: 299.5903, dec: 35.2016, distPc: 2220,
    mass: 'about 14 to 21', disc: 'bright', companionK: 31000, companion: 'a blue supergiant, every 5.6 days', found: '1964, from its X-rays', about: 'The first object widely accepted as a black hole. It pulls gas off a huge blue star beside it.' },
  { id: 'gaia-bh1', name: 'Gaia BH1', type: 'blackhole', ra: 262.1712, dec: -0.5811, distPc: 480,
    mass: '9.6', disc: 'none', companionK: 5850, companion: 'a star like the Sun, every 186 days', found: '2022, in Gaia data', about: 'The nearest black hole known. It is quiet: with no gas falling in, only its companion star gives it away.' },
  { id: 'gaia-bh3', name: 'Gaia BH3', type: 'blackhole', ra: 294.828, dec: 14.9317, distPc: 590,
    mass: '33', disc: 'none', companionK: 5200, companion: 'an old giant star, every 11.6 years', found: '2024, in Gaia data', about: 'One of the heaviest black holes known to have formed from a single star in our galaxy. It is dark and quiet.' },
  { id: 'gaia-bh2', name: 'Gaia BH2', type: 'blackhole', ra: 207.5697, dec: -59.239, distPc: 1160,
    mass: '8.9', disc: 'none', companionK: 4600, companion: 'a red giant, every 3.5 years', found: '2023, in Gaia data', about: 'A quiet black hole with a red giant going slowly around it.' },
  { id: 'v404', name: 'V404 Cygni', type: 'blackhole', ra: 306.0159, dec: 33.8673, distPc: 2390,
    mass: '9', disc: 'bright', companionK: 4800, companion: 'an orange star, every 6.5 days', found: '1989, from its X-rays', about: 'It sleeps for decades, then flares up as gas falls in. The last big outburst was in 2015.' },
  { id: 'a0620', name: 'A0620-00', alt: ['V616 Monocerotis', 'V616 Mon'], type: 'blackhole', ra: 95.6854, dec: -0.3458, distPc: 1440,
    mass: 'about 6 to 11', disc: 'faint', companionK: 4500, companion: 'an orange dwarf, every 7.8 hours', found: '1975, from its X-rays', about: 'A black hole and a small star whirling around each other three times a day.' },
  { id: 'j1655', name: 'GRO J1655-40', type: 'blackhole', ra: 253.5006, dec: -39.8458, distPc: 3200,
    mass: '5 to 6', disc: 'bright', companionK: 6500, companion: 'a white star, every 2.6 days', found: '1994, from its X-rays', about: 'It shoots out jets of gas at a large fraction of the speed of light.' },
  { id: 'j1118', name: 'XTE J1118+480', type: 'blackhole', ra: 169.545, dec: 48.037, distPc: 1720,
    mass: 'about 7', disc: 'faint', companionK: 4200, companion: 'a small orange star, every 4.1 hours', found: '2000, from its X-rays', about: 'It sits high above the disc of the galaxy, probably kicked out there when it formed.' },
  { id: 'grs1915', name: 'GRS 1915+105', alt: ['V1487 Aquilae'], type: 'blackhole', ra: 288.7981, dec: 10.9458, distPc: 8600,
    mass: 'about 12', disc: 'bright', companionK: 4700, companion: 'an orange giant, every 34 days', found: '1992, from its X-rays', about: 'It spins close to the fastest a black hole can. Its flickering X-rays have been turned into sound, like a heartbeat.' },
  { id: 'v4641', name: 'V4641 Sagittarii', alt: ['V4641 Sgr'], type: 'blackhole', ra: 274.8401, dec: -25.4072, distPc: 6200,
    mass: '6.4', disc: 'faint', companionK: 10500, companion: 'a blue-white star, every 2.8 days', found: '1999, from its X-rays', about: 'It flared to a dozen times the X-ray brightness of the Crab Nebula within hours, then faded just as fast.' },

  // neutron stars
  { id: 'vela', name: 'Vela Pulsar', alt: ['PSR B0833-45'], type: 'neutron', ra: 128.8361, dec: -45.1764, distPc: 287, spinS: 0.0893, mass: 'about 1.4',
    found: '1968', about: 'The heart of a star that exploded about 11,000 years ago, turning 11 times a second.' },
  { id: 'crab-pulsar', name: 'Crab Pulsar', alt: ['PSR B0531+21'], type: 'neutron', ra: 83.6331, dec: 22.0145, distPc: 1999.4, spinS: 0.0334, mass: 'about 1.4',
    found: '1968', about: 'It sits in the middle of the Crab Nebula and makes the whole cloud glow, turning 30 times a second.' },
  { id: 'geminga', name: 'Geminga', type: 'neutron', ra: 98.4756, dec: 17.7703, distPc: 250, spinS: 0.237, mass: 'about 1.4',
    found: '1975, from its gamma rays', about: 'One of the nearest pulsars. For about 20 years nobody could tell what it was.' },
  { id: 'b1919', name: 'PSR B1919+21', alt: ['CP 1919', 'LGM-1'], type: 'neutron', ra: 290.4367, dec: 21.884, distPc: 300, spinS: 1.3373, mass: 'about 1.4',
    found: '1967, by Jocelyn Bell Burnell', about: 'The first pulsar ever found. Its ticking was so regular that it was jokingly labelled LGM-1, for “little green men”.' },
  { id: 'b1257', name: 'PSR B1257+12', alt: ['Lich'], type: 'neutron', ra: 195.0149, dec: 12.6821, distPc: 710, spinS: 0.00622, mass: 'about 1.4',
    found: '1990, by Aleksander Wolszczan', about: 'The first planets found outside our Solar System go around this dead star, three of them.' },
  { id: 'j1856', name: 'RX J1856.5-3754', type: 'neutron', ra: 284.1463, dec: -37.9088, distPc: 123, spinS: 7.06, mass: 'about 1.4',
    found: '1992, from its X-rays', about: 'The nearest neutron star known. It drifts alone, still hot from its birth.' },
  { id: 'j0437', name: 'PSR J0437-4715', type: 'neutron', ra: 69.3162, dec: -47.2525, distPc: 157, spinS: 0.00576, mass: 'about 1.4',
    found: '1993', about: 'It turns 174 times a second and keeps time about as well as an atomic clock.' },
  { id: 'hulse-taylor', name: 'Hulse–Taylor Pulsar', alt: ['PSR B1913+16'], type: 'neutron', ra: 288.8666, dec: 16.1076, distPc: 6400, spinS: 0.05903, mass: '1.4',
    found: '1974, by Russell Hulse and Joseph Taylor', about: 'Two neutron stars slowly spiralling together. They gave the first proof that gravitational waves exist.' },
  { id: 'sgr1806', name: 'SGR 1806-20', type: 'neutron', ra: 272.1638, dec: -20.411, distPc: 8700, spinS: 7.556, magnetar: true, mass: 'about 1.4',
    found: '1979', about: 'A magnetar, with one of the strongest magnetic fields known. Its flare in December 2004 disturbed Earth’s upper air from across the galaxy.' },

  // nebulae
  { id: 'orion', name: 'Orion Nebula', alt: ['M42', 'NGC 1976'], type: 'nebula', ra: 83.82, dec: -5.39, distPc: 412, radiusPc: 3.7, look: { shape: 'cloud', inner: CREAM, outer: PINK, dust: 0.7 },
    found: '1610, by Nicolas-Claude Fabri de Peiresc', about: 'The nearest big star factory. You can see it without a telescope, as the fuzzy “star” in Orion’s sword.' },
  { id: 'crab', name: 'Crab Nebula', alt: ['M1', 'NGC 1952', 'Taurus A'], type: 'nebula', ra: 83.6331, dec: 22.0145, distPc: 2000, radiusPc: 1.7, look: { shape: 'filaments', inner: [0.5, 0.66, 1], outer: [1, 0.5, 0.28] },
    found: '1054, when people saw the star explode', about: 'What is left of a star that exploded. The blast was bright enough to see in daytime for about three weeks.' },
  { id: 'ring', name: 'Ring Nebula', alt: ['M57', 'NGC 6720'], type: 'nebula', ra: 283.396, dec: 33.029, distPc: 790, radiusPc: 0.2, look: { shape: 'shell', inner: [0.3, 0.75, 0.95], outer: [1, 0.48, 0.26] },
    found: '1779, by Antoine Darquier', about: 'A dying star like the Sun puffed its outer layers into this ring.' },
  { id: 'helix', name: 'Helix Nebula', alt: ['NGC 7293', 'Eye of God'], type: 'nebula', ra: 337.41, dec: -20.837, distPc: 200, radiusPc: 0.47, look: { shape: 'shell', inner: TEAL, outer: RED },
    found: 'before 1824, by Karl Ludwig Harding', about: 'One of the nearest dying stars of this kind. The Sun should end like this in about 5 billion years.' },
  { id: 'eagle', name: 'Eagle Nebula', alt: ['M16', 'NGC 6611'], type: 'nebula', ra: 274.7, dec: -13.807, distPc: 1740, radiusPc: 9, look: { shape: 'hollow', inner: [0.6, 0.8, 0.75], outer: RED, dust: 1 },
    found: '1745, by Jean-Philippe Loys de Chéseaux', about: 'Home of the Pillars of Creation, the towers of dust in the famous Hubble picture.' },
  { id: 'pillars', name: 'Pillars of Creation', type: 'nebula', ra: 274.712, dec: -13.84, distPc: 1740, radiusPc: 0.9,
    look: { shape: 'pillars', inner: [0.26, 0.56, 0.66], outer: [1, 0.66, 0.36], way: [
      [[0.1, 0.05, 2.7], [-0.05, 0, 0]], [[-0.3, 0.2, 1.5], [-0.1, 0.05, 0]], [[-0.14, 0.12, 0.62], [-0.13, 0.12, -0.6]], [[-0.14, 0.2, 0.0], [-0.1, 0.25, -1]], [[0.1, 0.42, -0.62], [-0.6, 0.35, -1.2]], [[0.75, 0.62, -0.9], [-0.2, 0.2, -0.4]], [[1.35, 0.6, -0.15], [-0.05, 0, 0]],
    ] },
    found: 'made famous by the Hubble telescope in 1995', about: 'Three towers of dust inside the Eagle Nebula, the tallest about 4 light-years high. New stars are forming in their tips.' },
  { id: 'horsehead', name: 'Horsehead Nebula', alt: ['Barnard 33', 'B33', 'IC 434'], type: 'nebula', ra: 85.2458, dec: -2.4583, distPc: 400, radiusPc: 0.9,
    look: { shape: 'horse', inner: [1, 0.55, 0.5], outer: [0.95, 0.2, 0.27], way: [
      [[0, 0.05, 2.7], [0, 0, 0]], [[0.45, 0.1, 1.5], [0, 0, 0]], [[0.62, 0.22, 0.55], [-0.02, 0.08, 0]], [[0.6, 0.3, 0.02], [-0.05, 0.1, 0.05]], [[0.25, 0.62, 0.1], [-0.05, 0.12, 0]], [[-0.55, 0.5, 0.45], [0, 0.08, 0]], [[-0.6, 0.2, 1.5], [0, 0, 0]],
    ] },
    found: '1888, by Williamina Fleming', about: 'A cloud of dark dust shaped like a horse’s head. It only shows because gas glows red behind it.' },
  { id: 'carina', name: 'Carina Nebula', alt: ['NGC 3372', 'Eta Carinae Nebula'], type: 'nebula', ra: 161.265, dec: -59.867, distPc: 2300, radiusPc: 40, look: { shape: 'cloud', inner: [0.72, 0.8, 1], outer: [1, 0.42, 0.34], dust: 1 },
    found: '1752, by Nicolas-Louis de Lacaille', about: 'Four times as wide as the Orion Nebula in our sky, and far bigger in truth. Eta Carinae, a star on the edge of exploding, is inside.' },
  { id: 'lagoon', name: 'Lagoon Nebula', alt: ['M8', 'NGC 6523'], type: 'nebula', ra: 270.92, dec: -24.38, distPc: 1250, radiusPc: 12, look: { shape: 'cloud', inner: CREAM, outer: PINK, dust: 0.9 },
    found: '1654, by Giovanni Hodierna', about: 'A pink cloud split by a dark lane of dust, on the way to the centre of the galaxy.' },
  { id: 'trifid', name: 'Trifid Nebula', alt: ['M20', 'NGC 6514'], type: 'nebula', ra: 270.675, dec: -22.972, distPc: 1260, radiusPc: 5, look: { shape: 'cloud', inner: PINK, outer: BLUE, dust: 1 },
    found: '1764, by Charles Messier', about: 'Glowing pink gas next to blue dust that only reflects starlight.' },
  { id: 'rosette', name: 'Rosette Nebula', alt: ['NGC 2237', 'Caldwell 49'], type: 'nebula', ra: 97.95, dec: 4.95, distPc: 1550, radiusPc: 19, look: { shape: 'hollow', inner: PINK, outer: RED, dust: 0.6 },
    found: 'over several finds from 1690 on', about: 'Young stars in the middle have blown a hole through the cloud, so it looks like a rose.' },
  { id: 'veil', name: 'Veil Nebula', alt: ['Cygnus Loop', 'NGC 6960', 'NGC 6992'], type: 'nebula', ra: 312.75, dec: 30.67, distPc: 735, radiusPc: 19, look: { shape: 'filaments', inner: [0.28, 0.72, 0.85], outer: [1, 0.34, 0.36] },
    found: '1784, by William Herschel', about: 'Thin glowing threads from a star that exploded 10,000 to 20,000 years ago, still spreading.' },
  { id: 'dumbbell', name: 'Dumbbell Nebula', alt: ['M27', 'NGC 6853'], type: 'nebula', ra: 299.9, dec: 22.721, distPc: 389, radiusPc: 0.43, look: { shape: 'bipolar', inner: TEAL, outer: RED },
    found: '1764, by Charles Messier', about: 'The first dying-star cloud ever noticed.' },
  { id: 'cats-eye', name: 'Cat’s Eye Nebula', alt: ["Cat's Eye Nebula", 'NGC 6543'], type: 'nebula', ra: 269.639, dec: 66.633, distPc: 1000, radiusPc: 0.1, look: { shape: 'shell', inner: [0.45, 0.95, 0.75], outer: [0.95, 0.45, 0.5] },
    found: '1786, by William Herschel', about: 'Shells inside shells: the star threw off gas again and again before it died.' },
  { id: 'butterfly', name: 'Butterfly Nebula', alt: ['NGC 6302', 'Bug Nebula'], type: 'nebula', ra: 258.435, dec: -37.103, distPc: 1040, radiusPc: 0.45, look: { shape: 'bipolar', inner: [0.95, 0.85, 0.8], outer: [1, 0.42, 0.24] },
    found: 'by 1888', about: 'Two wings of hot gas from one of the hottest dying stars known.' },
  { id: 'north-america', name: 'North America Nebula', alt: ['NGC 7000'], type: 'nebula', ra: 314.75, dec: 44.53, distPc: 795, radiusPc: 13, look: { shape: 'cloud', inner: PINK, outer: RED, dust: 1 },
    found: '1786, by William Herschel', about: 'From Earth its outline looks a lot like North America, down to the Gulf of Mexico.' },
  { id: 'tarantula', name: 'Tarantula Nebula', alt: ['30 Doradus', 'NGC 2070'], type: 'nebula', ra: 84.66, dec: -69.1, distPc: 49600, radiusPc: 100, look: { shape: 'cloud', inner: [0.75, 0.85, 1], outer: [1, 0.4, 0.5], dust: 0.6 },
    found: '1751, by Nicolas-Louis de Lacaille', about: 'Not in our galaxy at all, but in a small one next door, the Large Magellanic Cloud. If it were as near as the Orion Nebula, it would cast shadows on Earth.' },

  // star clusters
  { id: 'omega-cen', name: 'Omega Centauri', alt: ['NGC 5139', 'ω Cen'], type: 'globular', ra: 201.6912, dec: -47.4769, distPc: 5240, radiusPc: 25, mass: 'about 4 million',
    found: '1677, by Edmond Halley (as a cluster)', about: 'The biggest ball of stars in the Milky Way, about 10 million of them. It may be the core of a galaxy that ours swallowed.' },
  { id: '47-tuc', name: '47 Tucanae', alt: ['NGC 104'], type: 'globular', ra: 6.0238, dec: -72.0814, distPc: 4500, radiusPc: 18, mass: 'about 1 million',
    found: '1751, by Nicolas-Louis de Lacaille', about: 'A ball of old stars, visible without a telescope from the southern half of Earth.' },
  { id: 'm13', name: 'Hercules Cluster', alt: ['M13', 'NGC 6205'], type: 'globular', ra: 250.4235, dec: 36.4602, distPc: 7100, radiusPc: 20, mass: 'about 500,000',
    found: '1714, by Edmond Halley', about: 'In 1974 the Arecibo telescope sent a radio message to these stars. It will arrive in about 23,000 years.' },
  { id: 'm4', name: 'Messier 4', alt: ['M4', 'NGC 6121'], type: 'globular', ra: 245.8975, dec: -26.5255, distPc: 1850, radiusPc: 10, mass: 'about 90,000',
    found: '1745, by Jean-Philippe Loys de Chéseaux', about: 'One of the nearest globular clusters, a ball of stars about 12 billion years old.' },
  { id: 'm22', name: 'Messier 22', alt: ['M22', 'NGC 6656'], type: 'globular', ra: 279.1008, dec: -23.9034, distPc: 3300, radiusPc: 14, mass: 'about 400,000',
    found: '1665, by Abraham Ihle', about: 'One of the first globular clusters ever noticed.' },
  { id: 'pleiades', name: 'Pleiades', alt: ['M45', 'Seven Sisters', 'Subaru'], type: 'cluster', ra: 56.87, dec: 24.105, distPc: 136, radiusPc: 5,
    found: 'known since prehistory', about: 'Young blue stars born together about 100 million years ago. Every star you see here is a real one.' },
  { id: 'hyades', name: 'Hyades', alt: ['Caldwell 41'], type: 'cluster', ra: 66.75, dec: 15.87, distPc: 47, radiusPc: 6,
    found: 'known since prehistory', about: 'The nearest star cluster to the Sun. It makes the V-shaped face of Taurus the bull.' },
  { id: 'beehive', name: 'Beehive Cluster', alt: ['M44', 'Praesepe', 'NGC 2632'], type: 'cluster', ra: 130.09, dec: 19.67, distPc: 187, radiusPc: 6,
    found: 'known since ancient times', about: 'A loose swarm of about a thousand stars, one of the first things Galileo looked at with his telescope.' },
];

export const OBJECTS: readonly SkyObject[] = ROWS.map(({ ra, dec, alt, ...o }) => ({
  ...o,
  alt: alt ?? [],
  pos: o.id === 'sgr-a' ? [...GALACTIC_CENTER_SCENE] : equatorialToScene(ra, dec, o.distPc),
}));

const byId = new Map(OBJECTS.map((o) => [o.id, o]));
export const objectById = (id: string): SkyObject | undefined => byId.get(id);

export const OBJECT_KIND: Record<ObjectType, string> = {
  blackhole: 'Black hole',
  neutron: 'Neutron star',
  nebula: 'Nebula',
  globular: 'Ball of old stars',
  cluster: 'Star cluster',
};

/** Shown when the search box is opened empty. */
export const PLACES = ['sgr-a', 'cyg-x1', 'gaia-bh1', 'pillars', 'orion', 'horsehead', 'crab', 'veil', 'helix', 'carina', 'omega-cen', 'vela', 'sgr1806', 'pleiades'];

/** Objects with a close-up view of their own; nebulae and clusters are flown to instead. */
export const hasCloseUp = (o: SkyObject): boolean => o.type === 'blackhole' || o.type === 'neutron';

/** Where "Fly here" stops, pc from the middle. */
export const arrivalPc = (o: SkyObject): number => (o.radiusPc ? o.radiusPc * (o.type === 'nebula' ? 2.9 : 2.2) : 0.05);

/** Width of something `radiusPc` in radius, as text. */
export function widthText(radiusPc: number): string {
  const ly = 2 * radiusPc * LY_PER_PC;
  return `about ${Number(ly.toPrecision(ly < 10 ? 1 : 2)).toLocaleString('en-US')} light-years`;
}

/** "30 times a second" or "once every 7.1 seconds" */
export function spinText(s: number): string {
  return s < 0.5 ? `${Math.round(1 / s)} times a second` : `once every ${Number(s.toPrecision(2))} seconds`;
}
