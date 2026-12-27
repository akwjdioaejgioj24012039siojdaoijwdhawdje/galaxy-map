/** How much of the Sun's disc the Moon hides: `apart` between their middles, `sun` and `moon` their radii (same unit). */
export function covered(apart: number, sun: number, moon: number): number {
  const d = Math.abs(apart);
  if (d >= sun + moon) return 0;
  if (d <= moon - sun) return 1;
  if (d <= sun - moon) return (moon / sun) ** 2;
  const a = Math.acos((d * d + sun * sun - moon * moon) / (2 * d * sun));
  const b = Math.acos((d * d + moon * moon - sun * sun) / (2 * d * moon));
  const kite = 0.5 * Math.sqrt((-d + sun + moon) * (d + sun - moon) * (d - sun + moon) * (d + sun + moon));
  return (sun * sun * a + moon * moon * b - kite) / (Math.PI * sun * sun);
}

/** The Moon against the Sun, for the long eclipse of 2 August 2027. */
export const MOON_SIZE = 1.079;
/** Seconds of the show, and of the part when the Sun is gone. */
export const ECLIPSE_S = 74;
const [IN, OUT] = [32, 50];

/** Where the Moon is `t` seconds into it, in Sun radii: along its path, and a little to the side of the Sun's middle. */
export function moonPath(t: number): { x: number; y: number } {
  const edge = Math.sqrt((MOON_SIZE - 1) ** 2 - 0.02 ** 2);
  const x = t < IN ? -edge - (2.3 * (IN - t)) / IN : t > OUT ? edge + (2.3 * (t - OUT)) / (ECLIPSE_S - OUT) : -edge + (2 * edge * (t - IN)) / (OUT - IN);
  return { x, y: 0.02 };
}

export const ECLIPSE_STAGES: readonly { at: number; text: string }[] = [
  { at: 0, text: 'The Moon starts to slide in front of the Sun. For real, this first part takes over an hour.' },
  { at: 14, text: 'More than half the Sun is gone, but you’d hardly notice without looking up. Then it gets dark faster and faster.' },
  { at: 26, text: 'The Moon’s shadow is racing toward you at over 2,000 km/h. Look at the horizon.' },
  { at: IN, text: 'Totality. The Sun is hidden, and you can see its corona: gas at more than a million degrees that is normally lost in the glare. Stars come out, and there’s a sunset all the way round.' },
  { at: OUT, text: 'The first bead of sunlight comes through a valley on the edge of the Moon. People call it the diamond ring.' },
  { at: 58, text: 'It’s day again. The longest one this century you can still catch is on 2 August 2027: over 6 minutes of darkness near Luxor in Egypt.' },
];
