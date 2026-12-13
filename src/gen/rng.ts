/** Small deterministic PRNG + hashes for the generated galaxy. Everything generated must be a pure
 *  function of these seeds so the same sector/planet always looks the same. */

/** mulberry32: fast 32-bit PRNG, returns floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Integer lattice hash (uint32) for sector indices; negative indices are fine. */
export function hash3(ix: number, iy: number, iz: number): number {
  let h = 0x9e3779b9;
  h = fmix(h ^ Math.imul(ix | 0, 0xcc9e2d51));
  h = fmix(h ^ Math.imul(iy | 0, 0x1b873593));
  h = fmix(h ^ Math.imul(iz | 0, 0xe6546b64));
  return h >>> 0;
}

/** murmur3 32-bit finalizer (a bijection on uint32). */
function fmix(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h;
}

/** FNV-1a 32-bit string hash (uint32). */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Standard normal via Box-Muller. */
export function gaussian(rand: () => number): number {
  const u = 1 - rand(); // (0, 1]
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

/** Poisson sample: Knuth for lambda < 30, rounded normal approximation above. */
export function poisson(rand: () => number, lambda: number): number {
  if (!(lambda > 0)) return 0;
  if (lambda < 30) {
    const l = Math.exp(-lambda);
    let k = 0;
    let p = rand();
    while (p > l) {
      k++;
      p *= rand();
    }
    return k;
  }
  return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * gaussian(rand)));
}
