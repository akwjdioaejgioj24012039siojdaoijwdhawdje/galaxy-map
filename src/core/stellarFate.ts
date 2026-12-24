/** How a star ends, from what is known about it today. */
export interface Fate {
  kind: 'supernova' | 'quiet';
  /** in Suns, roughly */
  mass: number;
  leaves: 'neutron' | 'blackhole' | 'dwarf';
  /** a red or orange giant already */
  giant: boolean;
  /** "within about 100,000 years" */
  when: string;
}

export interface StarFacts {
  absMag: number | null;
  teff: number | null;
  mass?: number | null;
}

/** Stars from about 8 Suns explode; from about 25 a black hole is left. */
const EXPLODES = 8;
const COLLAPSES = 25;
/** Lighter than this, a star outlives everything there is to compare it with. */
const LASTS = 0.45;

/** Mass (Suns) from how much light a star gives off. */
export function massFromLight(absMag: number, teff: number): number {
  // much of the light of hot and of very cool stars can't be seen
  const unseen = teff > 8000 ? 5 * Math.log10(teff / 8000) : teff < 4500 ? Math.min(2, (4500 - teff) / 600) : 0;
  const light = 10 ** (0.4 * (4.74 - absMag + unseen));
  return light ** (isGiant(absMag, teff) || absMag < -5.5 ? 1 / 4 : 1 / 3.5);
}

const isGiant = (absMag: number, teff: number): boolean => absMag < 2.5 && teff < 5600;

export function fateOf(s: StarFacts): Fate | null {
  if (s.absMag === null || s.teff === null || !Number.isFinite(s.absMag) || !Number.isFinite(s.teff)) return null;
  if (s.absMag > 9 && s.teff > 5500) return null; // a white dwarf: it has already happened
  const giant = isGiant(s.absMag, s.teff);
  const mass = s.mass ?? massFromLight(s.absMag, s.teff);
  if (mass < LASTS && !giant) return null;
  if (mass >= EXPLODES) {
    return { kind: 'supernova', mass, leaves: mass >= COLLAPSES ? 'blackhole' : 'neutron', giant, when: s.teff < 5000 ? 'within about a million years' : 'in a few million years' };
  }
  const years = 1e10 * mass ** -2.5;
  const n = (v: number): string => Number(v.toPrecision(1)).toLocaleString('en-US');
  const when = giant ? 'in some hundred million years' : years / 2 >= 1e9 ? `in about ${n(years / 2e9)} billion years` : `in about ${n(years / 2e6)} million years`;
  return { kind: 'quiet', mass, leaves: 'dwarf', giant, when };
}

/** Brightest an exploding heavy star gets (absolute magnitude). */
const PEAK = -17;

/** How bright its explosion looks from Earth, `pc` away. */
export const novaMag = (pc: number): number => PEAK + 5 * Math.log10(Math.max(pc, 1e-4) / 10);

export function novaWords(pc: number): string {
  const m = novaMag(pc);
  if (m < -14) return 'far brighter than the full Moon, and close enough to be dangerous';
  if (m < -12) return 'about as bright as the full Moon';
  if (m < -8) return 'brighter than anything but the Sun and Moon, and easy to see by day';
  if (m < -4.5) return 'brighter than Venus, and visible by day';
  if (m < -1) return 'brighter than any other star in the night sky';
  if (m < 5) return 'a new star that you could see without a telescope';
  return 'only visible through a telescope';
}

// --- the show --------------------------------------------------------------------------------------

export interface Stage {
  /** seconds into the show */
  at: number;
  title: string;
  text: string;
}

export const SHOW_S = 38;

export function stagesOf(f: Fate, name: string, pc: number): Stage[] {
  if (f.kind === 'quiet') {
    const sun = pc < 1e-3;
    return [
      { at: 0, title: 'Today', text: f.giant ? `${name} has already swollen up. It is near its end.` : `${name} shines steadily, burning hydrogen in its middle.` },
      { at: 5, title: f.giant ? 'Its last fuel' : 'The fuel runs low', text: sun ? 'It swells into a red giant and swallows Mercury and Venus, and maybe Earth.' : 'It swells into a giant, a hundred times as wide or more.' },
      { at: 14, title: 'It sheds its skin', text: 'The outer layers drift off into space, lit up by the hot core left behind.' },
      { at: 24, title: 'A glowing shell', text: 'For about 20,000 years the gas glows like the Ring Nebula.' },
      { at: 32, title: 'What is left', text: 'A white dwarf: about as big as Earth, but as heavy as a star. It cools down slowly, for ever.' },
    ];
  }
  return [
    { at: 0, title: 'The last days', text: `${name} is ${f.giant ? 'a red supergiant' : 'a hot, heavy star'}, running out of things to burn.` },
    { at: 6, title: 'The core gives way', text: 'In less than a second, its middle falls in on itself.' },
    { at: 7.4, title: 'It explodes', text: 'For a few weeks it outshines billions of stars.' },
    { at: 15, title: 'Months later', text: 'The wreck flies apart at thousands of kilometres a second, cooling as it goes.' },
    { at: 23, title: 'A thousand years later', text: 'Threads of glowing gas, like the Crab Nebula. The iron and oxygen in them can end up in new planets.' },
    { at: 31, title: 'What is left', text: f.leaves === 'blackhole' ? 'A black hole. Its middle was so heavy that nothing could stop it falling in.' : 'A neutron star: heavier than the Sun, but only about 20 km wide.' },
  ];
}

/** What there is to draw at `t` seconds. Sizes in units of the star's size today. */
export interface Look {
  /** the star: size, 0..1 how far it has turned from its own colour to the end's, how strong it shines */
  star: number;
  turned: number;
  shine: number;
  /** 0..1 */
  flash: number;
  /** the cloud: size, 0..1 how old it looks, how strong it glows */
  cloud: number;
  age: number;
  glow: number;
  /** good distance to watch from */
  from: number;
}

const ramp = (a: number, b: number, t: number): number => {
  const x = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return x * x * (3 - 2 * x);
};

export function lookAt(kind: Fate['kind'], t: number): Look {
  if (kind === 'quiet') {
    const big = 1 + 2.6 * ramp(5, 13, t);
    const bare = ramp(14, 21, t);
    return {
      star: big * (1 - bare) + 0.13 * bare, turned: ramp(5, 11, t) * (1 - bare), shine: 1 - 0.35 * bare, flash: 0,
      cloud: 3.4 + 9.6 * ramp(13, 36, t), age: bare, glow: ramp(14, 19, t) * (1 - 0.72 * ramp(31, 38, t)), from: 7 + 9 * ramp(5, 13, t) + 20 * ramp(14, 26, t),
    };
  }
  const gone = t >= 7.2;
  const since = Math.max(0, t - 7.2);
  return {
    star: gone ? 0.09 : (1 + 0.035 * Math.sin(t * 2.4) * ramp(0, 2, t)) * (1 - 0.45 * ramp(6.2, 7.2, t) ** 2), turned: gone ? 1 : 0, shine: gone ? 0.9 : 1 - 0.55 * ramp(6.1, 6.9, t),
    flash: t < 7 ? 0 : ramp(7, 7.25, t) * Math.exp(-since * 1.5),
    // fast at first, then slowed by the gas it runs into
    cloud: gone ? 1 + 4.6 * since ** 0.42 : 1, age: ramp(9, 25, t), glow: gone ? 1 - 0.5 * ramp(27, 38, t) : 0, from: 7 + 17 * ramp(7.2, 11, t) + 26 * ramp(11, 30, t),
  };
}
