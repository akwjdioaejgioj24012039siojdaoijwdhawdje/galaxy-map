import { Color, Scene, Vector3 } from 'three';
import { dayText, julian, planetAt, rideAt, RIDE_PLANETS } from '../../core/ride';
import { hasTail, smallBody } from '../../data/smallBodies';
import { el } from '../../ui/plain';
import { StarGlow } from '../localSky';
import { CometTail, RockObject } from '../smallBodyObjects';
import type { MakeShow, ShowStage } from '../showView';
import { ease, Tags, type Tag } from './parts';

const SECONDS = 60;
/** how far off the Sun and the planets hang, in scene units */
const FAR = 400;
const COLORS: Record<string, string> = { Mercury: '#b9aea2', Venus: '#f0dcae', Earth: '#7db4ff', Mars: '#e8875c', Jupiter: '#e6c8a0', Saturn: '#ead9a4', Uranus: '#a8e2e6', Neptune: '#6d93ff' };

interface Ride {
  id: string;
  body: string;
  label: string;
  /** the day it is nearest to the Sun */
  near: string;
  /** days before and after that */
  span: number;
  /** days from then at which something is told */
  stages: [number, string, string][];
  note: string;
}
const RIDES: Ride[] = [
  {
    id: 'halley', body: 'Halley’s Comet', label: 'Halley’s Comet, 2061', near: '2061-07-28', span: 1000,
    stages: [
      [-1000, 'On board Halley’s Comet', 'A lump of ice and dust about 15 km long, darker than coal. It’s on its way back in from beyond Neptune, and it’s falling faster every day.'],
      [-420, 'It wakes up', 'The Sun warms the ice, which turns straight to gas and blows dust off with it. Inside Jupiter’s orbit the comet grows a tail.'],
      [-60, 'Falling past the planets', 'The tail always points away from the Sun, whichever way the comet is flying. There are two: blue gas blown straight back, and dust that lags behind.'],
      [-12, 'Closest to the Sun', 'On 28 July 2061 it races round the Sun at about 54 km a second, inside the orbit of Venus. It will be much easier to see from Earth than it was in 1986.'],
      [60, 'Out again, tail first', 'Now the tail flies ahead of it. Each visit costs Halley a few metres of its surface. It has enough left for a long time.'],
      [430, 'Back into the cold', 'The tail fades and the comet goes quiet. Next stop: beyond Neptune. It’ll be back around 2134.'],
    ],
    note: 'The path, speed and dates are the calculated ones. The surface and the shape of the tail are drawn, not photographed.',
  },
  {
    id: 'oumuamua', body: 'ʻOumuamua', label: 'ʻOumuamua, 2017', near: '2017-09-09', span: 260,
    stages: [
      [-260, 'A stranger comes in', 'It has been drifting between the stars for a very long time, probably hundreds of millions of years. Nobody on Earth knows it’s here.'],
      [-45, 'Diving past the Sun', 'It drops in from above the planets, nothing like the way they go round.'],
      [-6, 'Closest to the Sun', 'On 9 September 2017 it passes inside the orbit of Mercury at 87 km a second. Still no one has seen it.'],
      [31, 'Past the Earth', 'On 14 October it goes by at 60 times the distance of the Moon. Five days later a telescope in Hawaii finds it, on its way out.'],
      [70, 'Gone for good', 'It sped up a little as it left, with no tail to be seen. Gas we couldn’t see may have pushed it. Our telescopes could follow it for only a few months.'],
    ],
    note: 'The path, speed and dates are real. Nobody has seen its shape: a flat pancake or a long cigar would both fit how its light changed.',
  },
  {
    id: 'borisov', body: '2I/Borisov', label: '2I/Borisov, 2019', near: '2019-12-08', span: 420,
    stages: [
      [-420, 'A comet from another star', 'The second visitor we know of, and the first that looks like a proper comet.'],
      [-100, 'Found by an amateur', 'On 30 August 2019 Gennadiy Borisov spots it with a telescope he built himself.'],
      [-15, 'Closest to the Sun', 'On 8 December 2019 it’s twice as far from the Sun as we are, going 44 km a second. That’s as near as it gets.'],
      [90, 'Breaking up a little', 'In March 2020 a piece of it comes off. Its gas has far more carbon monoxide than our comets have, so it probably comes from somewhere very cold.'],
      [240, 'On to the next star', 'The Sun has bent its path a little, but can’t hold it.'],
    ],
    note: 'The path, speed and dates are the measured ones. The surface and the shape of the tail are drawn, not photographed.',
  },
  {
    id: 'atlas', body: '3I/ATLAS', label: '3I/ATLAS, 2025', near: '2025-10-29', span: 330,
    stages: [
      [-330, 'The fastest visitor yet', 'It comes in at 58 km a second, almost flat along the paths of the planets but the wrong way round.'],
      [-125, 'Found', 'A telescope in Chile, part of the ATLAS survey that looks for dangerous asteroids, sees it on 1 July 2025. It’s no danger to anyone.'],
      [-34, 'Past Mars', 'On 3 October it goes by Mars, and spacecraft there turn round to look at it.'],
      [-7, 'Closest to the Sun', 'On 29 October 2025 it passes just inside the orbit of Mars, hidden from Earth behind the Sun.'],
      [70, 'Leaving', 'In March 2026 it went past Jupiter. It may be older than the Solar System, and it won’t come back.'],
    ],
    note: 'The path, speed and dates are the measured ones. The surface and the shape of the tail are drawn, not photographed.',
  },
];
export const RIDE_IDS = RIDES.map((r) => r.id);

/** A little map of the inner Solar System from above. */
function rideMap(): { root: HTMLElement; draw(ride: Ride, days: number, edge: number): void } {
  const root = el('figure', 'ride-map');
  const canvas = document.createElement('canvas');
  root.append(canvas, el('figcaption', '', 'Where you are, from above. The dot in the middle is the Sun.'));
  return {
    root,
    draw(ride, days, edge) {
      const w = canvas.clientWidth;
      if (!w) return;
      const k = Math.min(2, devicePixelRatio);
      const h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(h * k)) [canvas.width, canvas.height] = [Math.round(w * k), Math.round(h * k)];
      const c = canvas.getContext('2d')!;
      c.setTransform(k, 0, 0, k, 0, 0);
      c.clearRect(0, 0, w, h);
      const s = h / 2 / edge;
      const X = (p: readonly number[]): number => w / 2 + p[0] * s;
      const Y = (p: readonly number[]): number => h / 2 + p[2] * s;
      const jd = julian(ride.near) + days;
      c.lineWidth = 1;
      for (const n of RIDE_PLANETS) {
        const p = planetAt(n, jd);
        const r = Math.hypot(p[0], p[2]) * s;
        if (r > h * 0.6) continue;
        c.strokeStyle = 'rgba(255, 255, 255, 0.14)';
        c.beginPath();
        c.arc(w / 2, h / 2, r, 0, 7);
        c.stroke();
        c.fillStyle = COLORS[n];
        c.beginPath();
        c.arc(X(p), Y(p), 2.5, 0, 7);
        c.fill();
      }
      c.fillStyle = '#ffe9b8';
      c.beginPath();
      c.arc(w / 2, h / 2, 3.5, 0, 7);
      c.fill();
      const b = smallBody(ride.body)!;
      c.strokeStyle = 'rgba(255, 255, 255, 0.6)';
      c.beginPath();
      for (let i = 0; i <= 160; i++) {
        const u = i / 80 - 1;
        const { at } = rideAt(b, ride.span * Math.sign(u) * u * u);
        if (i) c.lineTo(X(at), Y(at));
        else c.moveTo(X(at), Y(at));
      }
      c.stroke();
      const { at } = rideAt(b, days);
      c.fillStyle = '#fff';
      c.beginPath();
      c.arc(X(at), Y(at), 4, 0, 7);
      c.fill();
    },
  };
}

/** Ride along with a comet or a visitor from another star. */
export const cometShow = (version?: string): MakeShow => (sky, renderer, camera) => {
  const ride = RIDES.find((r) => r.id === version) ?? RIDES[0];
  const body = smallBody(ride.body)!;
  const scene = new Scene();
  scene.background = sky;
  scene.backgroundIntensity = 0.4;
  const rock = new RockObject(body, 160);
  const tail = hasTail(body) ? new CometTail(46, 2.6, 0.024, 700) : null;
  const sun = new StarGlow(new Color(1, 0.95, 0.84), 1.5, 14);
  scene.add(rock.group, sun.group, ...(tail ? [tail.points] : []));
  const tags = new Tags();
  const sunTag = tags.add('The Sun', new Vector3(), { size: 15, under: true });
  const planets: Tag[] = RIDE_PLANETS.map((n) => tags.add(n, new Vector3(), { dot: 2.5, color: COLORS[n] }));
  const map = rideMap();
  // slow near the Sun, where most of it happens
  const daysAt = (t: number): number => {
    const u = (t / SECONDS) * 2 - 1;
    return ride.span * Math.sign(u) * u * u;
  };
  const whenAt = (d: number): number => ((Math.sign(d) * Math.sqrt(Math.abs(d) / ride.span) + 1) / 2) * SECONDS;
  const stages: ShowStage[] = ride.stages.map(([d, title, text]) => ({ at: whenAt(d), title, text }));
  const edge = Math.min(6.2, Math.max(2.4, rideAt(body, ride.span * 0.5).au));
  // The view turns with the comet as it whips round the Sun, so the Sun and the tail stay in the picture:
  // lit from the side at first, against the light when the tail is out.
  const up = new Vector3(0, 1, 0);
  const out = (t: number): number => ease((t / SECONDS - 0.18) / 0.2) * (1 - ease((t / SECONDS - 0.68) / 0.2));
  const sunYaw = (t: number): number => (1.75 - (tail ? 1.4 : 0.75) * out(t)) * (innerWidth < 760 ? 1 - 0.45 * out(t) : 1);
  const grey = (body.colour[0] + body.colour[1] + body.colour[2]) / 3;
  const [v, away, back, to] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  const light = new Color(1, 0.97, 0.92);
  return {
    name: 'Riding along', seconds: SECONDS, scene, stages, from: new Vector3(0, -0.24, -1), extra: map.root,
    distance: (t) => (innerWidth < 760 ? 1.4 : 1) * (4.6 + (tail ? 5.4 : 0.6) * out(t)),
    reach: [0.42, 14],
    clock: (t) => {
      const { au, kmS } = rideAt(body, daysAt(t));
      return `${dayText(julian(ride.near) + daysAt(t))}. ${(au * 149.6).toFixed(0)} million km from the Sun, ${kmS.toFixed(0)} km a second`;
    },
    facts: [
      { label: 'Size', value: body.size, gen: false },
      { label: 'First seen', value: body.found, gen: false },
    ],
    notes: [ride.note, 'The Sun is drawn as large as it looks from there.'],
    choices: RIDES.map((r) => ({ id: `comet:${r.id}`, label: r.label, on: r === ride })),
    frame(t, time, dt) {
      const days = daysAt(t);
      const { at, au } = rideAt(body, days);
      const later = rideAt(body, days + 0.02).at;
      away.set(...at).normalize();
      back.set(at[0] - later[0], at[1] - later[1], at[2] - later[2]).normalize();
      // the Sun goes to the left of straight ahead (-z)
      const turn = Math.atan2(-away.x, away.z) + sunYaw(t);
      scene.backgroundRotation.set(0, turn, 0);
      away.applyAxisAngle(up, turn);
      back.applyAxisAngle(up, turn);
      sun.group.position.copy(away).multiplyScalar(-FAR);
      const size = (FAR * 0.00465) / au;
      sun.set(light, size, size * 5 + 26);
      sun.update(time);
      rock.setLight(v.copy(away).negate(), v2.setRGB(1, 0.97, 0.92).multiplyScalar((0.34 / grey) * Math.min(1.25, 0.6 + 0.5 / Math.sqrt(au))));
      rock.update(dt, time, 0.09);
      tail?.update(away, back, au, time, renderer.domElement.height / 2 / Math.tan((camera.fov * Math.PI) / 360));
      const jd = julian(ride.near) + days;
      // nothing is written on the comet itself
      const eye = camera.position;
      const clear = (p: Vector3): number => {
        to.copy(p).sub(eye).normalize();
        const mid = -eye.dot(to);
        return mid > 0 && Math.sqrt(Math.max(0, eye.lengthSq() - mid * mid)) < 1.5 ? 0 : 1;
      };
      sunTag.at.copy(sun.group.position);
      sunTag.show = clear(sunTag.at);
      RIDE_PLANETS.forEach((n, i) => {
        const p = planetAt(n, jd);
        v.set(p[0] - at[0], p[1] - at[1], p[2] - at[2]);
        const far = v.length();
        v.applyAxisAngle(up, turn);
        const tag = planets[i];
        tag.at.copy(v).multiplyScalar(FAR / far);
        tag.dot = 2 + 1.6 / (0.5 + far);
        tag.more = far < 0.5 ? `${Math.round(far * 149.6)} million km` : undefined;
        tag.show = 0.9 * clear(tag.at);
      });
      map.draw(ride, days, edge);
      renderer.render(scene, camera);
      tags.draw(camera);
    },
    dispose() {
      tags.dispose();
      rock.dispose();
      tail?.dispose();
      sun.dispose();
      scene.clear();
    },
  };
};
const v2 = new Color();
