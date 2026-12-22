import { LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, TextureLoader, type Texture } from 'three';

/** Real maps of Solar System planets and moons (Solar System Scope and USGS; see pipeline/solar_maps.py). */
export interface SolarMap {
  surface: Texture;
  /** red = cloud cover, green = open water (Earth only) */
  cloudsWater?: Texture;
  /** one line of RGBA from the inner to the outer ring edge (Saturn only) */
  ring?: Texture;
}

const files = import.meta.glob<string>('../assets/solar/*.{jpg,png}', { eager: true, import: 'default', query: '?url' });
const url = (file: string): string | undefined => files[`../assets/solar/${file}`];

const urlsOf = (name: string) => {
  const n = name.toLowerCase();
  return { surface: url(`${n}.jpg`), cloudsWater: url(`${n}_clouds_water.jpg`), ring: url(`${n}_ring.png`) };
};

const loaded = new Map<string, SolarMap>();
/** The loaded map of a Solar System planet, or undefined (none, or not loaded: the generated look is used). */
export const solarMap = (name: string): SolarMap | undefined => loaded.get(name);

/** Loads the maps of these bodies (those that have one). They stay in memory; a failed one is tried again next time. */
export async function loadSolarMaps(names: readonly string[]): Promise<void> {
  await Promise.all(
    names.map(async (name) => {
      const u = urlsOf(name);
      if (loaded.has(name) || !u.surface) return;
      try {
        const [surface, cloudsWater, ring] = await Promise.all([
          load(u.surface),
          u.cloudsWater ? load(u.cloudsWater) : undefined,
          u.ring ? load(u.ring) : undefined,
        ]);
        loaded.set(name, { surface, cloudsWater, ring });
      } catch (err) {
        console.error(`map of ${name} failed to load`, err);
      }
    }),
  );
}

const loader = new TextureLoader();
async function load(url: string): Promise<Texture> {
  const t = await loader.loadAsync(url);
  t.colorSpace = NoColorSpace; // the planet shaders work in display colours
  t.wrapS = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 8;
  return t;
}
