import { GALACTIC_CENTER_SCENE } from '../core/coords';
import { fetchBinary } from './binary';
import { decodeNode, NODE_STAR_BYTES, type DecodedStars } from './decode';

/** Real galaxies that can be visited (pipeline/galaxies.py). The first one is ours. */
export type GalaxyKind = 'spiral' | 'barred' | 'lenticular' | 'elliptical' | 'irregular';
export const KINDS: GalaxyKind[] = ['spiral', 'barred', 'lenticular', 'elliptical', 'irregular'];

export interface Galaxy {
  id: string;
  name: string;
  alt: string[];
  /** scene position, pc */
  pos: [number, number, number];
  radiusPc: number;
  /** short width through long width as we see it */
  q: number;
  /** which way its axis points */
  pole: [number, number, number];
  kind: GalaxyKind;
  absMag: number;
  /** the distance was worked out from how fast it moves away */
  rough: boolean;
  hubble: string;
  /** its shape: from a real picture, modelled on how it looks, or taken from a real one of the same kind; without this, invented */
  shape?: 'picture' | 'model' | 'borrowed';
}

type Row = [string, string, number, number, number, number, number, number, number, number, number, number, number, string];

export const MILKY_WAY: Galaxy = {
  id: 'milky-way', name: 'Milky Way', alt: [], pos: [...GALACTIC_CENTER_SCENE], radiusPc: 16000, q: 1, pole: [0, 1, 0], kind: 'barred', absMag: -20.9, rough: false, hubble: 'SBbc',
};

export const galaxyId = (name: string): string =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function decodeGalaxies(rows: Row[]): Galaxy[] {
  const all = [
    MILKY_WAY,
    ...rows.map((r): Galaxy => ({
      id: galaxyId(r[0]), name: r[0], alt: r[1] ? r[1].split('; ') : [], pos: [r[2] * 1000, r[3] * 1000, r[4] * 1000], radiusPc: r[5] * 1000, q: r[6],
      pole: [r[7], r[8], r[9]], kind: KINDS[r[10]], absMag: r[11], rough: !!r[12], hubble: r[13],
    })),
  ];
  // two that collide can share a name
  const used = new Set<string>();
  for (const g of all) {
    while (used.has(g.id)) g.id += '-2';
    used.add(g.id);
  }
  return all;
}

export async function loadGalaxies(): Promise<Galaxy[]> {
  const res = await fetch('data/galaxies.json');
  if (!res.ok) throw new Error(`galaxies.json: HTTP ${res.status}`);
  return decodeGalaxies((await res.json()) as Row[]);
}

/** Half-size (pc) of the cube that holds the far galaxies. */
const COSMOS_HALF = 1e10;
/** 600,000 far galaxies and quasars, each only a point. `bpRpQ` is 0 for blue to 254 for red, 255 for a quasar; `absMagQ`
 *  is 20 to a magnitude, up from -26. */
export async function loadCosmos(): Promise<DecodedStars> {
  const buf = await fetchBinary('data/cosmos.bin');
  return decodeNode(buf, 0, buf.byteLength / NODE_STAR_BYTES, [0, 0, 0], COSMOS_HALF);
}

export const KIND_WORDS: Record<GalaxyKind, string> = {
  spiral: 'Spiral galaxy',
  barred: 'Spiral galaxy with a bar across its middle',
  lenticular: 'Smooth disc galaxy without arms',
  elliptical: 'Round galaxy of old stars',
  irregular: 'Galaxy without a clear shape',
};

/** What makes some of them worth a visit. */
export const ABOUT: Record<string, string> = {
  'milky-way': 'Our own galaxy, with 100 to 400 billion stars. All the stars you can select are in it.',
  'andromeda-galaxy': 'The nearest big galaxy, and the farthest thing most people can see without a telescope. It and the Milky Way may merge billions of years from now.',
  'triangulum-galaxy': 'The third-largest galaxy of our group, after Andromeda and the Milky Way. It’s busy making new stars.',
  'large-magellanic-cloud': 'A small companion of the Milky Way, easy to see from the south of Earth. A star exploded here in 1987, the nearest such blast in centuries.',
  'small-magellanic-cloud': 'A small companion of the Milky Way. In 1908 Henrietta Leavitt found in its stars the way to measure distances to other galaxies.',
  'whirlpool-galaxy': 'The first galaxy in which spiral arms were seen, in 1845. A smaller galaxy is passing close by it.',
  'bode-s-galaxy': 'A neat, bright spiral not far from our own group. It tugs at the Cigar Galaxy next to it.',
  'cigar-galaxy': 'It makes stars about ten times as fast as the Milky Way, and the blasts drive gas out of its middle.',
  'pinwheel-galaxy': 'A huge spiral that we see almost exactly from above.',
  'southern-pinwheel-galaxy': 'A nearby barred spiral, in which several stars have been seen to explode in the last hundred years.',
  'sombrero-galaxy': 'Named after the hat it looks like: a broad bright middle with a sharp ring of dust.',
  'messier-87': 'A giant in the middle of the Virgo cluster. Its black hole, 6.5 billion times as heavy as the Sun, was the first ever photographed, in 2019.',
  'centaurus-a': 'Two galaxies that merged. Its black hole shoots out jets much longer than the galaxy itself.',
  'sculptor-galaxy': 'One of the brightest galaxies outside our group, seen almost from the side and full of new stars.',
  'needle-galaxy': 'A big spiral that we see exactly from the side.',
  'black-eye-galaxy': 'A dark band of dust around its middle gave it its name. Its outer gas turns the opposite way from its stars.',
  'antennae-galaxies': 'Two spirals in the middle of a crash. New stars are lighting up all through them.',
  'sunflower-galaxy': 'A spiral with many short, patchy arms, like the seeds of a sunflower.',
  'perseus-a': 'The giant in the middle of the Perseus cluster. Its black hole sends sound waves through the hot gas around it.',
  'fornax-a': 'A giant that grew by swallowing smaller galaxies, and one of the strongest sources of radio waves in the sky.',
  'great-barred-spiral-galaxy': 'A giant barred spiral in the Fornax cluster, about as wide as Andromeda.',
  'leo-i': 'A tiny galaxy that belongs to the Milky Way.',
  'fireworks-galaxy': 'Ten stars have been seen to explode here in a hundred years, more than in almost any other galaxy.',
  'messier-106': 'Gas whirling around its black hole let astronomers measure its distance unusually well.',
  'circinus-galaxy': 'It’s close by, but hidden behind the Milky Way’s dust, so it was only noticed in the 1970s.',
  'whale-galaxy': 'A spiral seen from the side. A smaller galaxy close by has pulled it out of shape.',
};

/** Named when the search box is opened empty. */
export const FAMOUS = ['Andromeda Galaxy', 'Whirlpool Galaxy', 'Large Magellanic Cloud', 'Sombrero Galaxy', 'Messier 87'];
