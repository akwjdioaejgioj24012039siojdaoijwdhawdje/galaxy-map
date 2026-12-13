export type RGB = [number, number, number];

// Gaia BP-RP colour -> display RGB (0..1). Blackbody-ish ramp, slightly saturated for legibility.
const STOPS: [number, RGB][] = [
  [-0.5, [0.6, 0.7, 1.0]],
  [-0.3, [0.66, 0.75, 1.0]], // blue-white (O/B)
  [0.0, [0.8, 0.85, 1.0]], // A
  [0.4, [0.96, 0.96, 1.0]], // F
  [0.8, [1.0, 0.95, 0.84]], // white-yellow (G)
  [1.2, [1.0, 0.85, 0.65]], // K
  [1.6, [1.0, 0.76, 0.5]],
  [2.5, [1.0, 0.6, 0.3]], // orange (late K / early M)
  [4.0, [1.0, 0.38, 0.18]], // deep red (M)
  [4.5, [1.0, 0.32, 0.15]],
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
