/** public/data/systems.json: known planetary systems (index 0 = Solar System). */
export interface SystemPlanet {
  name: string;
  massE: number | null;
  radiusE: number | null;
  aAU: number | null;
  periodD: number | null;
  ecc: number | null;
  teqK: number | null;
  method: string | null;
  year: number | null;
  /** fields that were estimated, not measured */
  est: string[];
}

export interface SystemRecord {
  name: string;
  alt: string[];
  /** scene position, pc */
  pos: [number, number, number];
  /** velocity, km/s, where Gaia has measured it */
  v?: [number, number, number];
  /** linked HYG star index, or null when the host is only in this file (drawn as its own marker) */
  hyg: number | null;
  star: { spect: string | null; teff: number | null; mass: number | null; radius: number | null };
  planets: SystemPlanet[];
}

export async function loadSystems(signal?: AbortSignal): Promise<SystemRecord[]> {
  const res = await fetch('data/systems.json', { signal });
  if (!res.ok) throw new Error(`systems.json: HTTP ${res.status}`);
  return (await res.json()) as SystemRecord[];
}
