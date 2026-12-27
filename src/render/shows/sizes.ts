import { Color, Scene, Vector3 } from 'three';
import { planetSeed, type PlanetClass } from '../../core/planetClass';
import { StarGlow, teffColor } from '../localSky';
import { PlanetObject } from '../planetMaterial';
import type { MakeShow } from '../showView';
import { ease, Tags } from './parts';

/** Radii in km. */
const SUN = 695_700;
interface Item {
  name: string;
  km: number;
  about?: boolean;
  cls?: PlanetClass;
  teff?: number;
  title: string;
  text: string;
}
export const LINE_UP: readonly Item[] = [
  { name: 'The Moon', km: 1737.4, cls: 'unknown-rocky', title: 'The Moon', text: 'Start small. The Moon is 3,474 km across, a little less than Australia is wide.' },
  { name: 'Earth', km: 6371, cls: 'temperate-rocky', title: 'Home', text: 'The Earth is nearly four Moons across. A plane needs about two days to fly round it.' },
  { name: 'Jupiter', km: 69_911, cls: 'gas-giant', title: 'Jupiter', text: 'Eleven Earths side by side. All the other planets would fit inside it together.' },
  { name: 'Proxima Centauri', km: 0.154 * SUN, teff: 2990, title: 'The nearest star', text: 'Proxima is a red dwarf, like most stars. It’s only one and a half times as wide as Jupiter, but more than 120 times as heavy.' },
  { name: 'The Sun', km: SUN, teff: 5772, title: 'The Sun', text: '109 Earths across. More than a million Earths would fit inside.' },
  { name: 'Sirius', km: 1.71 * SUN, teff: 9900, title: 'Sirius', text: 'The brightest star in our night sky is less than twice as wide as the Sun, but gives off 25 times as much light.' },
  { name: 'Arcturus', km: 25.4 * SUN, teff: 4290, title: 'Arcturus', text: 'This is what the Sun has ahead of it. In about five billion years it will swell up into a red giant like this.' },
  { name: 'Rigel', km: 75 * SUN, about: true, teff: 12_100, title: 'Rigel', text: 'Orion’s blue foot is about 75 Suns wide, and shines over 60,000 times as brightly as ours.' },
  { name: 'Betelgeuse', km: 750 * SUN, about: true, teff: 3600, title: 'Betelgeuse', text: 'Orion’s red shoulder. In the Sun’s place it would swallow Mercury, Venus, Earth and Mars. One day soon, in a star’s sense of soon, it’ll explode.' },
  { name: 'VY Canis Majoris', km: 1420 * SUN, about: true, teff: 3490, title: 'One of the biggest there are', text: 'About 1,420 Suns wide. A plane would need almost 800 years to fly round it, and light needs nearly six hours. The Sun is one of those dots you can no longer see.' },
];
const EACH = 6;
/** Middles of them all in a row, in km. */
export const PLACES: readonly number[] = LINE_UP.reduce<number[]>((all, o, i) => [...all, i ? all[i - 1] + LINE_UP[i - 1].km * 1.12 + o.km * 1.12 : 0], []);

/** What the camera is on, `t` seconds in: the size it is set for and the spot in the row (km). */
export function lookingAt(t: number): { km: number; x: number } {
  const last = LINE_UP.length - 1;
  const n = Math.min(last, Math.floor(t / EACH));
  const m = Math.min(last, n + 1);
  const k = ease((t / EACH - n - 0.52) / 0.48);
  const [a, b] = [LINE_UP[n].km, LINE_UP[m].km];
  const km = a * (b / a) ** k;
  // the way there goes with the size, so that nothing jumps off to the side
  const far = b === a ? 0 : (km - a) / (b - a);
  return { km, x: PLACES[n] + (PLACES[m] - PLACES[n]) * far };
}

/** From the Moon to the biggest stars, all to the same scale. */
export const sizesShow: MakeShow = (sky, renderer, camera) => {
  const scene = new Scene();
  scene.background = sky;
  scene.backgroundIntensity = 0.16;
  const things = LINE_UP.map((o) => {
    const color = teffColor(o.teff ?? null);
    const star = o.teff ? new StarGlow(color, 1, 1.5) : null;
    const planet = star ? null : new PlanetObject(o.cls!, planetSeed(o.name.replace('The ', '')), { solarName: o.name.replace('The ', ''), segments: 128, detail: 1, moon: o.name === 'The Moon' });
    planet?.setLight(new Vector3(-0.55, 0.35, 0.8), new Color(1, 0.98, 0.95));
    scene.add((star ?? planet!).group);
    return { o, color, star, planet };
  });
  const tags = new Tags();
  const names = LINE_UP.map((o) => tags.add(o.name, new Vector3(), { size: 15, under: true }));
  const width = (o: Item): string => (o.teff && o.name !== 'The Sun' ? `${o.about ? 'about ' : ''}${(o.km / SUN).toLocaleString('en-US', { maximumSignificantDigits: 3 })} Suns wide` : `${(Math.round((o.km * 2) / 10) * 10).toLocaleString('en-US')} km wide`);
  return {
    name: 'How big things are', seconds: LINE_UP.length * EACH, scene, from: new Vector3(0.1, -0.1, -1),
    distance: () => (innerWidth < 760 ? 5.6 : 4),
    reach: [0.4, 40],
    clock: (t) => {
      const o = LINE_UP[Math.min(LINE_UP.length - 1, Math.floor(t / EACH + 0.24))];
      return `${o.name}, ${width(o)}`;
    },
    stages: LINE_UP.map((o, i) => ({ at: Math.max(0, i * EACH - EACH * 0.24), title: o.title, text: o.text })),
    notes: ['Everything is drawn to the same scale. Zoom out to see how the ones before compare. The sizes of the biggest stars are only roughly known: their edges are fuzzy, and they swell and shrink.'],
    frame(t, time, dt) {
      const { km, x } = lookingAt(t);
      const d = camera.position.length();
      things.forEach(({ o, color, star, planet }, i) => {
        const r = o.km / km;
        const at = (PLACES[i] - x) / km;
        const group = (star ?? planet!).group;
        // specks and things beyond the edge aren't worth drawing
        group.visible = r > d * 0.0004 && at - r < 1500 + d * 3;
        group.position.set(at, 0, 0);
        if (star) {
          star.set(color, r, r * (1.02 + 0.5 * (1 - ease((r - 1.1) / 0.9))) + 0.02, 0.16);
          star.update(time);
        } else {
          planet!.group.scale.setScalar(r);
          planet!.update(dt, time, 0.12);
        }
        names[i].at.set(at, -r * 1.08, 0);
        names[i].show = group.visible ? Math.min(1, Math.max(0, (r / d) * 60 - 0.25)) * (r < d * 3 ? 1 : 0) : 0;
      });
      renderer.render(scene, camera);
      tags.draw(camera);
    },
    dispose() {
      tags.dispose();
      for (const s of things) (s.star ?? s.planet!).dispose();
      scene.clear();
    },
  };
};
