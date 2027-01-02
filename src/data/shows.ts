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
  { id: 'ages', name: 'The Earth through time', about: 'From bare rock to Pangaea, the dinosaurs’ asteroid, the ice age and today. See where your city was.', alt: ['Earth through time', 'Pangaea', 'Dinosaurs', 'Dinosaur asteroid', 'Ice age', 'Continental drift', 'Plate tectonics', 'Chicxulub', 'Gondwana'] },
  { id: 'rocket', name: 'Ride a Saturn V', about: 'From the launch pad to orbit with Apollo 11: fire, falling stages and a sky that turns black. Three minutes.', alt: ['Rocket', 'Rocket launch', 'Apollo 11 launch', 'Saturn V', 'Saturn 5', 'Cape Canaveral', 'Kennedy Space Center', 'Launch', 'Moon rocket'] },
  { id: 'dive', name: 'Dive into the deep sea', about: 'Down to the bottom of the Mariana Trench, or to the wreck of the Titanic. Three minutes each.', alt: ['Ocean', 'Oceans', 'Deep sea', 'Mariana Trench', 'Challenger Deep', 'Submarine', 'Submersible', 'Diving', 'Sea floor', 'Giant squid'] },
  { id: 'dive:titanic', name: 'The wreck of the Titanic', about: 'Dive 3,800 metres to the ship and fly round it.', alt: ['Titanic', 'RMS Titanic', 'Shipwreck'] },
  { id: 'jupiter', name: 'Fall into Jupiter', about: 'Through clouds and thunderstorms, until your ship is crushed, and on to the middle. Four minutes.', alt: ['Jupiter', 'Inside Jupiter', 'Jupiter storm', 'Galileo probe', 'Lightning on Jupiter', 'Crushed', 'Gas giant', 'Metallic hydrogen', 'Juno'] },
  { id: 'holes', name: 'Black holes colliding', about: 'Real collisions, with the sound of space shaking. Half a minute each.', alt: ['Colliding black holes', 'Black hole collision', 'Black hole merger', 'Gravitational waves', 'GW150914', 'GW231123', 'GW250114', 'LIGO'] },
  { id: 'torn', name: 'A star torn apart', about: 'The black hole in the middle of our galaxy gets fed.', alt: ['Star torn apart', 'Tidal disruption event', 'Black hole feeding', 'Feeding black hole', 'Spaghettification'] },
  { id: 'kilonova', name: 'Neutron stars merging', about: 'The crash that makes gold.', alt: ['Kilonova', 'Neutron star collision', 'GW170817'] },
  { id: 'eclipse', name: 'A total eclipse', about: 'Stand on Earth while the Moon’s shadow sweeps over you.', alt: ['Eclipse', 'Solar eclipse', 'Total eclipse', 'Moon’s shadow'] },
  { id: 'nightsky', name: 'The night sky from another world', about: 'Stand on TRAPPIST-1 e and find our Sun among the stars. The button is on every world you land on.', alt: ['Night sky', 'Stargazing', 'Our Sun from another planet'] },
  { id: 'constellation', name: 'Constellations fall apart', about: 'See Orion from Earth, then fly round it and watch the shape go.', alt: ['Orion from the side', 'Big Dipper', 'Great Bear', 'Cassiopeia', 'Leo', 'Southern Cross', 'Constellation in 3D'] },
  { id: 'andromeda', name: 'Milky Way meets Andromeda', about: 'The crash that may come in about four billion years.', alt: ['Andromeda collision', 'Milkomeda', 'Galaxy collision', 'Galaxies colliding'] },
  { id: 'comet', name: 'Ride a comet', about: 'Go along with Halley’s Comet or a visitor from another star.', alt: ['Ride along with a comet', 'Halley’s Comet in 2061', 'Interstellar visitors', 'Oumuamua’s visit'] },
  { id: 'radio', name: 'Our radio bubble', about: 'How far our broadcasts have travelled, and which stars they’ve reached.', alt: ['Radio waves', 'Aliens hearing us', 'Arecibo message', 'First radio broadcast'] },
  { id: 'sizes', name: 'How big things are', about: 'From the Moon to the biggest stars, side by side.', alt: ['Size comparison', 'Size line-up', 'Biggest star', 'Largest star'] },
  { id: 'light', name: 'Ride at light speed', about: 'Leave the Sun with its light and feel how slow light is.', alt: ['Speed of light', 'Light speed', 'How long light takes'] },
  { id: 'voyager', name: 'The way the Voyagers went', about: 'From the Earth past the giant planets to where they are now. Ride along, or drag them along their route.', alt: ['Voyager route', 'Voyager path', 'Voyager trajectory', 'Path of Voyager 1', 'Path of Voyager 2', 'Grand Tour'] },
  { id: 'satellites', name: 'Satellites around the Earth', about: 'Almost 20,000 of them, each where it really is right now.', alt: ['Satellites', 'Space junk', 'Space debris', 'Low Earth orbit', 'Man-made objects'] },
  { id: 'planes', name: 'Planes in the sky', about: 'Thousands at once, on real routes. Find a flight and fly beside it.', alt: ['Planes', 'Airplanes', 'Aeroplanes', 'Flights', 'Flight tracker', 'Airliners', 'Air traffic'] },
];
export const showById = (id: string): ShowEntry | undefined => SHOWS.find((s) => s.id === id.split(':')[0]);
