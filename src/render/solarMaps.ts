import { LinearFilter, ImageLoader, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, Texture } from 'three';

/** Real maps of Solar System planets and moons (Solar System Scope and USGS; see pipeline/solar_maps.py). */
export interface SolarMap {
  surface: Texture;
  /** red = cloud cover, green = open water, blue = lights of cities at night (Earth only) */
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

/** Maps four times as fine, for who comes close. Where they can't be had, the others stay. */
const fine = import.meta.glob<string>('../assets/solar/fine/*.jpg', { eager: true, import: 'default', query: '?url' });
const closer = new Map<string, Promise<void>>();
export function loadFineMaps(name: string): Promise<void> {
  let job = closer.get(name);
  if (!job) closer.set(name, (job = bringFine(name)));
  return job;
}
async function bringFine(name: string): Promise<void> {
  const n = name.toLowerCase();
  const [a, b] = [`${n}.jpg`, `${n}_clouds_water.jpg`].map((f) => fine[`../assets/solar/fine/${f}`]);
  if (!a || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  await loadSolarMaps([name]);
  await jobs.get(name);
  const m = maps.get(name);
  if (!m) return;
  // one after the other, unpacked away from the drawing, so that no picture has to wait for it
  for (const [t, url] of [[m.surface, a], [m.cloudsWater, b]] as const) {
    if (!t || !url) continue;
    try {
      const r = await fetch(url);
      if (!r.ok) return;
      const bitmap = await createImageBitmap(await r.blob(), { imageOrientation: 'flipY', colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      t.flipY = false;
      replace(t, bitmap);
    } catch {
      closer.delete(name); // the next visit tries again
      return;
    }
  }
}

/** Tiny copies of the maps, part of the program itself: a slow or lost connection never turns the Earth into another planet. */
const small = import.meta.glob<string>('../assets/solar/small/*.jpg', { eager: true, import: 'default', query: '?inline' });

const maps = new Map<string, SolarMap>();
/** The map of a Solar System body, or undefined (it has none: the generated look is used). It may still be the small
 *  copy; the sharp picture takes its place in the same texture, so whatever shows it gets sharp by itself. */
export const solarMap = (name: string): SolarMap | undefined => maps.get(name);

const jobs = new Map<string, Promise<void>>();
/** Maps for these bodies (those that have one): the sharp ones, or after a short wait the small copies, with the sharp
 *  ones still on their way. They stay in memory. */
export async function loadSolarMaps(names: readonly string[]): Promise<void> {
  const had = names.filter((n) => urlsOf(n).surface);
  await Promise.all(had.map(showSmall));
  // in the order asked for, a few at a time: on a slow line the first ones are there sooner
  const sharp = Promise.all(had.map((n) => {
    let job = jobs.get(n);
    if (!job) jobs.set(n, (job = inTurn(() => sharpen(n))));
    return job;
  }));
  await Promise.race([sharp, new Promise((r) => setTimeout(r, PATIENCE_MS))]);
}

const PATIENCE_MS = 2500;
const AT_ONCE = 6;
let busy = 0;
const waiting: (() => void)[] = [];
async function inTurn(does: () => Promise<void>): Promise<void> {
  if (busy >= AT_ONCE) await new Promise<void>((go) => waiting.push(go));
  else busy++;
  try {
    await does();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else busy--;
  }
}

const pictures = new ImageLoader();
const RETRY_MS = [2000, 6000, 15000];
async function picture(url: string): Promise<HTMLImageElement> {
  for (const wait of RETRY_MS) {
    try {
      return await pictures.loadAsync(url);
    } catch {
      await new Promise((r) => setTimeout(r, wait));
    }
  }
  return pictures.loadAsync(url);
}

async function sharpen(name: string): Promise<void> {
  const u = urlsOf(name);
  try {
    const [surface, cloudsWater, ring] = await Promise.all([picture(u.surface!), u.cloudsWater ? picture(u.cloudsWater) : undefined, u.ring ? picture(u.ring) : undefined]);
    const m = maps.get(name);
    if (!m) {
      maps.set(name, { surface: texture(surface), cloudsWater: cloudsWater && texture(cloudsWater), ring: ring && texture(ring) });
      return;
    }
    replace(m.surface, surface);
    if (m.cloudsWater && cloudsWater) replace(m.cloudsWater, cloudsWater);
    if (m.ring && ring) replace(m.ring, ring);
  } catch (err) {
    jobs.delete(name); // the next visit tries again
    console.error(`map of ${name} failed to load`, err);
  }
}

async function showSmall(name: string): Promise<void> {
  if (maps.has(name)) return;
  const n = name.toLowerCase();
  try {
    const [surface, cloudsWater] = await Promise.all([unpack(`${n}.jpg`), unpack(`${n}_clouds_water.jpg`)]);
    if (surface && !maps.has(name)) maps.set(name, { surface: texture(surface), cloudsWater: cloudsWater && texture(cloudsWater), ring: urlsOf(name).ring ? texture(smallRing()) : undefined });
  } catch (err) {
    console.error(`small map of ${name} failed to open`, err);
  }
}

/** A picture that is part of the program. No image address is used: some pages may not show those. */
async function unpack(file: string): Promise<HTMLCanvasElement | undefined> {
  const data = small[`../assets/solar/small/${file}`];
  if (!data) return undefined;
  const bytes = Uint8Array.from(atob(data.slice(data.indexOf(',') + 1)), (c) => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
  const c = document.createElement('canvas');
  c.width = bitmap.width;
  c.height = bitmap.height;
  c.getContext('2d')!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return c;
}

/** Saturn's rings until their picture is here: C, B, the Cassini gap and A. */
function smallRing(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 1;
  const g = c.getContext('2d')!;
  for (const [from, to, alpha] of [[0, 0.27, 0.25], [0.27, 0.69, 0.9], [0.69, 0.75, 0.1], [0.75, 1, 0.65]]) {
    g.fillStyle = `rgba(205, 185, 155, ${alpha})`;
    g.fillRect(from * 128, 0, (to - from) * 128, 1);
  }
  return c;
}

/** Another picture in the same texture. Its size differs, so its place on the graphics card is given up first. */
function replace(t: Texture, image: HTMLImageElement | ImageBitmap): void {
  t.dispose();
  t.image = image;
  t.needsUpdate = true;
}

function texture(image: HTMLImageElement | HTMLCanvasElement): Texture {
  const t = new Texture(image);
  t.colorSpace = NoColorSpace; // the planet shaders work in display colours
  t.wrapS = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
