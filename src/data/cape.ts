import { LinearFilter, LinearMipmapLinearFilter, NoColorSpace, Texture, TextureLoader } from 'three';

let maps: Promise<Texture[]> | null = null;
/** Three pictures of the coast round launch pad 39A, each wider than the last (see pipeline/cape.py). */
export function loadCape(): Promise<Texture[]> {
  const loader = new TextureLoader();
  maps ??= Promise.all([0, 1, 2].map(async (i) => {
    const t = await loader.loadAsync(`data/rocket/cape-${i}.webp`);
    t.colorSpace = NoColorSpace;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.anisotropy = 8;
    return t;
  }));
  maps.catch(() => (maps = null)); // the next visit tries again
  return maps;
}
