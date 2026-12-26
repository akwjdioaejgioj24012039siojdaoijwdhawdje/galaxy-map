/** Things to watch: they are not places, so they have a list of their own. */
export interface ShowEntry {
  id: string;
  name: string;
  about: string;
  /** other words people search for */
  alt: string[];
}

export const SHOWS: readonly ShowEntry[] = [
  { id: 'bigbang', name: 'The Big Bang to today', about: 'How everything began and grew into what you see on this map. Two minutes.', alt: ['Big Bang', 'Beginning of the universe', 'Birth of the universe', 'Cosmic web', 'First stars', 'Dark ages'] },
  { id: 'holes', name: 'Black holes colliding', about: 'Real collisions, with the sound of space shaking. Half a minute each.', alt: ['Colliding black holes', 'Black hole collision', 'Black hole merger', 'Gravitational waves', 'GW150914', 'GW231123', 'GW250114', 'LIGO'] },
  { id: 'torn', name: 'A star torn apart', about: 'The black hole in the middle of our galaxy gets fed.', alt: ['Star torn apart', 'Tidal disruption event', 'Black hole feeding', 'Feeding black hole', 'Spaghettification'] },
  { id: 'kilonova', name: 'Neutron stars merging', about: 'The crash that makes gold.', alt: ['Kilonova', 'Neutron star collision', 'GW170817'] },
  { id: 'satellites', name: 'Satellites around the Earth', about: 'Almost 20,000 of them, each where it really is right now.', alt: ['Satellites', 'Space junk', 'Space debris', 'Low Earth orbit', 'Man-made objects'] },
];
export const showById = (id: string): ShowEntry | undefined => SHOWS.find((s) => s.id === id.split(':')[0]);
