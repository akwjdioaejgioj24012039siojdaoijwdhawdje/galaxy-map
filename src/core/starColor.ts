export type RGB = [number, number, number];

// Gaia BP-RP colour -> display RGB (0..1). The colours of glowing gas at each temperature as the eye sees them, a little
// stronger, because a small point of light looks paler than it is.
const STOPS: [number, RGB][] = [
  [-0.5, [0.55, 0.67, 1.0]],
  [-0.3, [0.59, 0.71, 1.0]], // blue (O/B)
  [0.0, [0.71, 0.81, 1.0]], // A
  [0.4, [0.92, 0.95, 1.0]], // F
  [0.8, [1.0, 0.95, 0.86]], // yellowish white (G)
  [1.2, [1.0, 0.85, 0.65]], // K
  [1.6, [1.0, 0.76, 0.5]],
  [2.5, [1.0, 0.63, 0.36]], // orange (late K / early M)
  [4.0, [1.0, 0.48, 0.28]], // deep orange (M)
  [4.5, [1.0, 0.44, 0.26]],
];

const WHITE: RGB = [1, 1, 1];

export function bpRpToRGB(bpRp: number | null): RGB {
  if (bpRp === null || !Number.isFinite(bpRp)) return [...WHITE];
  if (bpRp <= STOPS[0][0]) return [...STOPS[0][1]];
  for (let i = 1; i < STOPS.length; i++) {
    const [x1, c1] = STOPS[i];
    if (bpRp <= x1) {
      const [x0, c0] = STOPS[i - 1];
      const t = (bpRp - x0) / (x1 - x0);
      return [c0[0] + (c1[0] - c0[0]) * t, c0[1] + (c1[1] - c0[1]) * t, c0[2] + (c1[2] - c0[2]) * t];
    }
  }
  return [...STOPS[STOPS.length - 1][1]];
}
