/** Where a stop is, and what there is to see. */
export type TourPlace =
  | { kind: 'body'; name: string }
  | { kind: 'system' }
  | { kind: 'star'; name: string }
  | { kind: 'object'; id: string }
  | { kind: 'close'; id: string }
  | { kind: 'through'; id: string }
  /** a galaxy from `radii` away, looking along `dir` (default: as you come) */
  | { kind: 'galaxy'; id: string; radii?: number; dir?: [number, number, number] }
  | { kind: 'end'; star: string };

export interface TourStop {
  title: string;
  text: string;
  place: TourPlace;
}

export interface Tour {
  id: string;
  name: string;
  about: string;
  stops: TourStop[];
}

export const TOURS: readonly Tour[] = [
  {
    id: 'edge', name: 'From Earth to the edge', about: 'Everything we’ve mapped, from home outwards.',
    stops: [
      { title: 'Earth', text: 'Everyone who has ever lived was born here. Take a last look, we’re leaving.', place: { kind: 'body', name: 'Earth' } },
      { title: 'Saturn', text: 'Sunlight needs more than an hour to get this far. The rings are mostly pieces of ice, from dust to the size of a house.', place: { kind: 'body', name: 'Saturn' } },
      { title: 'The Solar System', text: 'Eight planets around one ordinary star. From here on, distances are counted in years of travelling at the speed of light.', place: { kind: 'system' } },
      { title: 'Proxima Centauri', text: 'The nearest star to the Sun, 4.2 light-years away. The Voyager 1 spacecraft would need about 75,000 years to cover that distance.', place: { kind: 'star', name: 'Proxima Centauri' } },
      { title: 'Pillars of Creation', text: 'Towers of dust about 4 light-years high, where new stars are forming. We’re going in between them.', place: { kind: 'through', id: 'pillars' } },
      { title: 'Omega Centauri', text: 'The biggest ball of stars in the Milky Way, about 10 million of them. It may be the core of a galaxy that ours swallowed.', place: { kind: 'object', id: 'omega-cen' } },
      { title: 'Sagittarius A*', text: 'The black hole that the whole galaxy turns around, as heavy as 4 million Suns. Its gravity bends the light of the stars behind it.', place: { kind: 'close', id: 'sgr-a' } },
      { title: 'The Milky Way', text: 'Our whole galaxy, more than 100 billion stars. The Sun takes about 230 million years to go round once.', place: { kind: 'galaxy', id: 'milky-way', radii: 3.1, dir: [0.45, -0.85, -0.25] } },
      { title: 'Andromeda', text: 'The nearest big galaxy, 2.5 million light-years away. The light we see from it set off before there were modern humans.', place: { kind: 'galaxy', id: 'andromeda-galaxy' } },
      { title: 'The Whirlpool Galaxy', text: 'About 30 million light-years from home. The small galaxy at the end of its arm is flying past, and its pull helps to draw the spiral.', place: { kind: 'galaxy', id: 'whirlpool-galaxy' } },
      { title: 'The cosmic web', text: 'Each dot is a galaxy that someone has measured, 600,000 in all. They line up in walls and threads with great empty gaps in between.', place: { kind: 'galaxy', id: 'milky-way', radii: 160_000, dir: [0.2, -0.5, 0.6] } },
      { title: 'The edge of the map', text: 'The farthest dots are quasars. Their light has been on its way for about 12 billion years. Past them, there’s more, but nobody has mapped it yet.', place: { kind: 'galaxy', id: 'milky-way', radii: 800_000, dir: [0.2, -0.5, 0.6] } },
    ],
  },
  {
    id: 'wild', name: 'The most violent places', about: 'Black holes, dead stars and one that explodes.',
    stops: [
      { title: 'Vela Pulsar', text: 'The core of an exploded star. It is about 20 km wide and turns 11 times a second, sweeping its beams round like a lighthouse.', place: { kind: 'close', id: 'vela' } },
      { title: 'SGR 1806-20', text: 'A magnetar, with one of the strongest magnetic fields known. In 2004 its flare reached Earth from across the galaxy.', place: { kind: 'close', id: 'sgr1806' } },
      { title: 'Gaia BH1', text: 'The nearest black hole we know of. Nothing falls into it, so you can only tell it’s there by the way it bends the stars behind it.', place: { kind: 'close', id: 'gaia-bh1' } },
      { title: 'Cygnus X-1', text: 'This black hole is stripping gas off the blue star beside it. The gas heats up to millions of degrees before it disappears.', place: { kind: 'close', id: 'cyg-x1' } },
      { title: 'Betelgeuse', text: 'A red supergiant that will explode, probably within 100,000 years or so. Here, it happens now.', place: { kind: 'end', star: 'Betelgeuse' } },
    ],
  },
  {
    id: 'clouds', name: 'Through the clouds', about: 'Flights through the best-known nebulae.',
    stops: [
      { title: 'Orion Nebula', text: 'The nearest big star factory, which you can see from Earth without a telescope.', place: { kind: 'through', id: 'orion' } },
      { title: 'Horsehead Nebula', text: 'A cloud of cold, dark dust. We only see it because gas glows red behind it.', place: { kind: 'through', id: 'horsehead' } },
      { title: 'Trifid Nebula', text: 'Pink where the gas glows by itself, blue where dust reflects the light of stars.', place: { kind: 'through', id: 'trifid' } },
      { title: 'Crab Nebula', text: 'A star exploded here in 1054, and people in China wrote it down. The threads are still flying apart.', place: { kind: 'through', id: 'crab' } },
      { title: 'Helix Nebula', text: 'The last breath of a star like the Sun. Ours should look something like this in about 5 billion years.', place: { kind: 'object', id: 'helix' } },
      { title: 'Pillars of Creation', text: 'Three towers of dust inside the Eagle Nebula. New stars are forming in their tips.', place: { kind: 'through', id: 'pillars' } },
    ],
  },
];

/** Seconds to stay once there: enough to read and to look. */
export const stay = (s: TourStop): number => 5 + s.text.split(' ').length * 0.28 + (s.place.kind === 'end' ? 38 : s.place.kind === 'through' ? -3 : 0);
