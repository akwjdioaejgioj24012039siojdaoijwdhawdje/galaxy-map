import { fetchBinary } from './binary';
import { decodeHyg, type DecodedStars } from './decode';

export const HYG_FLAG_PROPER_NAME = 1;
export const HYG_FLAG_HAS_PLANETS = 2;

export interface HygNameEntry {
  name: string;
  altNames: string;
  spect: string;
}

export async function loadHygStars(signal?: AbortSignal): Promise<DecodedStars> {
  return decodeHyg(await fetchBinary('data/hyg_stars.bin', signal));
}

/** Velocities of the same stars (see core/time.ts). */
export async function loadHygMotion(): Promise<Int16Array> {
  return new Int16Array(await fetchBinary('data/hyg_motion.bin'));
}

/** Loads hyg_meta.json (large, load after first render). Returns index -> names. */
export async function loadHygNames(signal?: AbortSignal): Promise<Map<number, HygNameEntry>> {
  const res = await fetch('data/hyg_meta.json', { signal });
  if (!res.ok) throw new Error(`hyg_meta.json: HTTP ${res.status}`);
  const meta = (await res.json()) as { names: [number, string, string, string][] };
  const map = new Map<number, HygNameEntry>();
  for (const [i, name, altNames, spect] of meta.names) map.set(i, { name, altNames, spect });
  return map;
}
