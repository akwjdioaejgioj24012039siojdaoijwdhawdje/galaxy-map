import { Color, Group, Matrix4, Scene, Vector3, type PerspectiveCamera } from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { JourneyClock } from '../../core/journeyClock';
import { planetSeed, type PlanetClass } from '../../core/planetClass';
import { dayText } from '../../core/ride';
import { AU_KM, far, jdOf, planetPlace, RADIUS_KM, voyage, VOYAGE_PLANETS, type P3, type Voyager } from '../../core/voyage';
import { smallBody } from '../../data/smallBodies';
import { el } from '../../ui/plain';
import { CraftObject, mirrorSpace } from '../craft';
import { StarGlow } from '../localSky';
import { PlanetObject } from '../planetMaterial';
import type { MakeShow, Show, ShowStage } from '../showView';
import { ease, lines, Tags, type Tag } from './parts';

/** Planets with a map to load first. */
export const VOYAGE_MAPS = ['Earth', 'Jupiter', 'Saturn', 'Uranus', 'Neptune'];
const COLORS: Record<string, string> = { Mercury: '#b9aea2', Venus: '#f0dcae', Earth: '#7db4ff', Mars: '#e8875c', Jupiter: '#e6c8a0', Saturn: '#ead9a4', Uranus: '#a8e2e6', Neptune: '#6d93ff' };
const KINDS: Record<string, PlanetClass> = { Earth: 'temperate-rocky', Jupiter: 'gas-giant', Saturn: 'gas-giant', Uranus: 'ice-giant', Neptune: 'ice-giant' };
/** the camera hangs this many units from the middle; everything else is scaled to it */
const EYE = 10;
/** nothing is put farther off than this: from there on only its direction matters */
const MOST = 1500;
const YELLOW: P3 = [1, 0.68, 0.16];

interface Stop {
  title: string;
  /** in the list of stops */
  place: string;
  day: string;
  text: string;
  planet?: string;
}
const STOPS: Record<Voyager, Stop[]> = {
  'Voyager 1': [
    { place: 'Earth', title: 'Leaving Earth', day: '1977-09-05T12:56:00Z', text: 'It left 16 days after Voyager 2 but took a quicker way. In December 1977, among the asteroids, it overtook its twin.' },
    { place: 'Jupiter', title: 'Past Jupiter', day: '1979-03-05T12:05:00Z', planet: 'Jupiter', text: 'It found volcanoes erupting on the moon Io, the first seen anywhere but on Earth. Jupiter’s pull swung it round and threw it on, much faster than it came.' },
    { place: 'Saturn', title: 'Past Saturn', day: '1980-11-12T23:46:00Z', planet: 'Saturn', text: 'First it went close by the big moon Titan. That way led under Saturn and then up, out of the plane of the planets, so there were no more planets to visit.' },
    { place: 'The pale blue dot', title: 'One look back', day: '1990-02-14T04:48:00Z', text: 'Six billion kilometres from home it turned its camera round and took a last picture of the planets. In it the Earth is a pale blue dot.' },
    { place: 'Out of the Sun’s wind', title: 'Between the stars', day: '2012-08-25T12:00:00Z', text: 'Here the wind from the Sun stops, and the thin gas between the stars begins. Nothing people have made had ever got this far.' },
    { place: 'Where it is now', title: 'Where it is now', day: '2026-12-26T00:00:00Z', text: 'It’s still calling home. A radio message takes a whole day to get here. In about 40,000 years it will drift past the star Gliese 445.' },
  ],
  'Voyager 2': [
    { place: 'Earth', title: 'Leaving Earth', day: '1977-08-20T14:29:00Z', text: 'The four giant planets were lined up so that each could throw it on to the next. That happens only about once in 175 years.' },
    { place: 'Jupiter', title: 'Past Jupiter', day: '1979-07-09T22:29:00Z', planet: 'Jupiter', text: 'Four months behind its twin. It took a close look at the moon Europa, and saw a smooth shell of ice full of cracks.' },
    { place: 'Saturn', title: 'Past Saturn', day: '1981-08-26T03:24:00Z', planet: 'Saturn', text: 'It went closer than Voyager 1 and saw that the rings are thousands of thin ringlets. Then Saturn’s pull sent it on to Uranus.' },
    { place: 'Uranus', title: 'Past Uranus', day: '1986-01-24T17:59:00Z', planet: 'Uranus', text: 'The only visit Uranus has ever had. Voyager 2 found ten new moons there, and two new rings.' },
    { place: 'Neptune', title: 'Past Neptune', day: '1989-08-25T03:56:00Z', planet: 'Neptune', text: 'It skimmed over the north pole, about 5,000 km above the clouds, the closest it came to any planet. That bent its path steeply down.' },
    { place: 'Out of the Sun’s wind', title: 'Between the stars', day: '2018-11-05T00:00:00Z', text: 'Six years after its twin, and on the other side of the planets’ plane, it left the wind from the Sun behind too.' },
    { place: 'Where it is now', title: 'Where it is now', day: '2026-12-26T00:00:00Z', text: 'It still sends back what it measures out there. In about 40,000 years it will pass the star Ross 248.' },
  ],
};
/** seconds to each next planet, and from the last one to today */
const LEGS: Record<Voyager, number[]> = { 'Voyager 1': [22, 21, 26], 'Voyager 2': [22, 21, 23, 24, 26] };
const NAMES: Voyager[] = ['Voyager 1', 'Voyager 2'];

/** A thick line whose points are moved every frame. */
class Route {
  readonly line: Line2;
  private readonly at: Float32Array;
  private readonly col: Float32Array;
  private readonly g = new LineGeometry();

  constructor(readonly n: number, width: number) {
    this.g.setPositions(new Float32Array(n * 3));
    this.g.setColors(new Float32Array(n * 3));
    type Parts = { data: { array: Float32Array } };
    this.at = (this.g.attributes.instanceStart as unknown as Parts).data.array;
    this.col = (this.g.attributes.instanceColorStart as unknown as Parts).data.array;
    this.line = new Line2(this.g, new LineMaterial({ linewidth: width, vertexColors: true, transparent: true, depthWrite: false }));
    this.line.frustumCulled = false;
    this.line.renderOrder = 2;
  }

  /** Point `i`, its colour, and how bright the line is on the way there and on the way on. */
  set(i: number, p: Vector3, c: readonly number[], before: number, after: number): void {
    if (i < this.n - 1) {
      this.at.set([p.x, p.y, p.z], i * 6);
      this.col.set([c[0] * after, c[1] * after, c[2] * after], i * 6);
    }
    if (i) {
      this.at.set([p.x, p.y, p.z], i * 6 - 3);
      this.col.set([c[0] * before, c[1] * before, c[2] * before], i * 6 - 3);
    }
  }

  done(): void {
    for (const k of ['instanceStart', 'instanceColorStart']) (this.g.attributes[k] as unknown as { data: { needsUpdate: boolean } }).data.needsUpdate = true;
  }

  dispose(): void {
    this.g.dispose();
    this.line.material.dispose();
  }
}

/** The way a Voyager went, from the Earth to where it is now. It opens on the whole route; from there you ride along,
 *  the way ahead always up the screen, or drag the spacecraft along the line. */
export const voyageShow = (version?: string): MakeShow => (sky, renderer, camera) => {
  const name: Voyager = version === '2' ? 'Voyager 2' : 'Voyager 1';
  const way = voyage(name);
  const twin = voyage(NAMES.find((n) => n !== name)!);
  const stops = STOPS[name];
  const v = new Vector3();
  const up = new Vector3(0, 1, 0);

  // --- time: slow past the planets ---
  const clock = new JourneyClock([
    { jd: way.start + 0.05, pace: 0.025, stay: 1.5 },
    ...way.passes.map((p) => ({ jd: p.jd, pace: (1.15 * p.km) / (way.speed(p.jd) * 86_400), stay: 2.4 })),
    { jd: way.end, pace: 90, stay: 0 },
  ], LEGS[name]);
  const stopAt = stops.map((s, i) => (i ? clock.second(jdOf(s.day)) : 0));
  const stages: ShowStage[] = stops.map((s, i) => ({ at: i ? Math.max(0, stopAt[i] - (s.planet ? 3.5 : 0.4)) : 0, title: s.title, text: s.text }));
  stages[stages.length - 1].at = clock.seconds - 1.5;

  // --- the routes ---
  const moments = way.moments();
  const track = moments.map((jd) => way.at(jd));
  const seconds = moments.map((jd) => clock.second(jd));
  const twinTrack = twin.moments().map((jd) => twin.at(jd));
  /** Far places are drawn in when the whole route is shown (`w` 1), or the planets would be a dot at one end. */
  const drawIn = (p: P3, w: number): P3 => {
    if (w < 1e-9) return p;
    const k = far(p) ** (-0.55 * w);
    return [p[0] * k, p[1] * k, p[2] * k];
  };
  // the whole route runs up the screen on a phone, and up to the right on a wide one
  const lastWay = new Vector3(...drawIn(way.last, 1));
  const wholeTurn = Math.atan2(lastWay.x, -lastWay.z) - (innerWidth < 760 ? 0.35 : 0.95);
  // how much of the screen it takes, seen from where the camera starts
  const upright = new Matrix4().lookAt(LOOK.clone().negate(), new Vector3(), up).transpose().multiply(new Matrix4().makeRotationY(wholeTurn));
  const [low, high] = [new Vector3(Infinity, Infinity, Infinity), new Vector3(-Infinity, -Infinity, -Infinity)];
  for (const p of [...track, ...twinTrack]) {
    v.set(...drawIn(p, 1)).applyMatrix4(upright);
    low.min(v);
    high.max(v);
  }
  const middle = low.clone().add(high).multiplyScalar(0.5).applyMatrix4(upright.clone().transpose());
  const size = high.sub(low).multiplyScalar(0.5);

  // --- things ---
  mirrorSpace(renderer, () => sky);
  const scene = new Scene();
  const realSky = { turn: 0 };
  const route = new Route(track.length + 1, 3.4);
  const other = new Route(twinTrack.length, 1.6);
  const craft = new CraftObject(smallBody(name)!, true);
  const holder = new Group();
  holder.add(craft.group);
  const sun = new StarGlow(new Color(1, 0.95, 0.84), 1, 4);
  const HALF = 84; // points of an orbit on each side of the planet, close together near it
  const onward = (i: number): number => (i < 36 ? 0.03 * 3e-4 ** (1 - i / 36) : 0.03 + (0.97 * (i - 36)) / (HALF - 36));
  const rings = lines(new Float32Array(VOYAGE_PLANETS.length * HALF * 4 * 3), new Color(0.5, 0.58, 0.72));
  rings.material.uniforms.uShow.value = 0.42;
  const planets = VOYAGE_PLANETS.map((n) => {
    const ball = KINDS[n] && (n === 'Earth' || way.passes.some((p) => p.planet === n)) ? new PlanetObject(KINDS[n], planetSeed(n), { solarName: n, segments: 96, detail: 1 }) : null;
    if (ball) scene.add(ball.group);
    return { name: n, ball, r: (RADIUS_KM[n] ?? 0) / AU_KM, at: [0, 0, 0] as P3, days: 365.25 * far(planetPlace(n, way.start)) ** 1.5 };
  });
  scene.add(other.line, route.line, rings, sun.group, holder);
  const tags = new Tags();
  const meTag = tags.add(name, new Vector3(), { size: 15, dot: 6, color: '#ffffff' });
  const stopTags = stops.map((s, i) => tags.add(s.place, new Vector3(), { ring: true, color: '#ffc65c', size: 14, more: i && i < stops.length - 1 ? s.day.slice(0, 4) : undefined }));
  const sunTag = tags.add('The Sun', new Vector3(), { size: 13, under: true });
  const planetTags: Tag[] = planets.map((p) => tags.add(p.name, new Vector3(), { dot: 2.5, color: COLORS[p.name], size: 13 }));
  const twinTag = tags.add(NAMES.find((n) => n !== name)!, new Vector3(), { size: 13, dot: 2.5, color: '#aab4c4' });

  // --- whole route or riding along ---
  let whole = true;
  let q = 1;
  let turn = 0;
  let turned = false;
  let lastTime = -1;
  let now = 0;
  let arrived = false;
  const overview = el('button', '', 'Whole route') as HTMLButtonElement;
  const list = el('ol', 'route-stops');
  const rows = stops.map((s, i) => {
    const b = el('button');
    b.append(el('span', 'place', s.place), el('span', 'type', dayText(jdOf(s.day))));
    b.addEventListener('click', () => {
      show.onSeek?.(i === stops.length - 1 ? clock.seconds : stopAt[i]);
      ride(true);
    });
    const li = el('li');
    li.append(b);
    list.append(li);
    return li;
  });
  const ride = (on: boolean): void => {
    if (whole !== on) return;
    whole = !on;
    overview.textContent = whole ? 'Ride along' : 'Whole route';
    show.settle = 1.6;
  };
  overview.addEventListener('click', () => ride(whole));
  overview.textContent = 'Ride along';
  const extra = el('div');
  extra.append(el('p', 'hint', 'On the whole route you can drag the white dot along the line. Pick a stop to go there.'), el('h3', '', 'The route'), list);

  // --- drag the spacecraft along the line ---
  const canvas = renderer.domElement;
  const onScreen = new Float32Array((track.length + 1) * 3);
  const secondOf = new Float32Array(track.length + 1);
  const flat = new Matrix4();
  /** The second of the show whose place on the line is nearest to that spot, and how near (px). */
  const nearest = (x: number, y: number, from?: number): [number, number] => {
    let [best, least, px] = [now, Infinity, Infinity];
    for (let i = 0; i < track.length; i++) {
      const [ax, ay, af, bx, by, bf] = onScreen.subarray(i * 3, i * 3 + 6);
      if (!af || !bf) continue;
      const [dx, dy] = [bx - ax, by - ay];
      const k = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / Math.max(1e-6, dx * dx + dy * dy)));
      const s = secondOf[i] + (secondOf[i + 1] - secondOf[i]) * k;
      const d = Math.hypot(ax + dx * k - x, ay + dy * k - y);
      // while dragging, stay on this part of the line where it crosses itself
      const cost = d + (from === undefined ? 0 : 1.5 * Math.abs(s - from));
      if (cost < least) [best, least, px] = [s, cost, d];
    }
    return [best, px];
  };
  const spot = (e: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  let dragging = -1;
  const off = new AbortController();
  const listen = { capture: true, signal: off.signal };
  addEventListener('pointerdown', (e) => {
    if (e.target !== canvas || !whole || q < 0.98 || dragging >= 0 || e.button) return;
    const [s, px] = nearest(...spot(e));
    if (px > (e.pointerType === 'touch' ? 30 : 16)) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    dragging = e.pointerId;
    canvas.style.cursor = 'grabbing';
    show.onSeek?.(s);
  }, listen);
  addEventListener('pointermove', (e) => {
    if (dragging < 0) {
      if (e.pointerType === 'mouse' && !e.buttons) canvas.style.cursor = e.target === canvas && whole && nearest(...spot(e))[1] < 16 ? 'grab' : '';
      return;
    }
    if (e.pointerId !== dragging) return;
    e.stopImmediatePropagation();
    show.onSeek?.(nearest(...spot(e), now)[0]);
  }, listen);
  const letGo = (e: PointerEvent): void => {
    if (e.pointerId !== dragging) return;
    e.stopImmediatePropagation();
    dragging = -1;
    canvas.style.cursor = '';
  };
  addEventListener('pointerup', letGo, listen);
  addEventListener('pointercancel', letGo, listen);

  const [toPlanet, heading, to, at] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  const white = new Color(1, 0.97, 0.92);

  const show: Show = {
    name: 'The way they went', seconds: clock.seconds, scene, realSky, stages, extra,
    actions: [overview],
    waits: 'Start',
    onStart: () => ride(true),
    from: LOOK,
    distance: () => EYE,
    reach: [0.14, 30],
    clock: (t) => {
      const jd = clock.when(t);
      const au = far(way.at(jd));
      return `${dayText(jd)}. ${au < 1.5 ? `${Math.round(au * 149.6)} million km` : `${au.toFixed(1)} times as far as the Earth`} from the Sun, ${way.speed(jd).toFixed(0)} km a second`;
    },
    facts: [
      { label: 'On the way for', value: '49 years', gen: false },
      { label: 'Farthest from the Sun', value: `${(far(way.last) * 0.1496).toFixed(1)} billion km`, gen: false },
      { label: 'Speed now', value: `${(Math.round((way.lastSpeed * 3600) / 1000) * 1000).toLocaleString('en-US')} km/h`, gen: false },
    ],
    notes: [
      'The route is worked out from the days it passed each planet, how close it came, and where it is today. While you ride along, distances and planets are to scale. Only the spacecraft is drawn far too big.',
      'On the whole route, far distances are drawn shorter, or the planets would all be one dot.',
    ],
    choices: NAMES.map((n) => ({ id: `voyager:${n.slice(-1)}`, label: n, on: n === name })),
    frame(t, time) {
      const dt = lastTime < 0 ? 0 : Math.min(0.1, time - lastTime);
      lastTime = time;
      now = t;
      overview.hidden = whole && t === 0;
      // there: step back and see how far it has come
      if (t < clock.seconds) arrived = false;
      else if (!arrived) {
        arrived = true;
        ride(false);
      }
      q = whole ? Math.min(1, q + dt / 2) : Math.max(0, q - dt / 2);
      const jd = clock.when(t);
      const me = way.at(jd);

      // how wide a stretch is shown: wider the farther the next planet is
      let close = 0;
      let nearestPlanet = planets[2];
      let least = Infinity;
      for (const p of planets) {
        p.at = planetPlace(p.name, jd);
        if (!p.ball) continue;
        const d = far([p.at[0] - me[0], p.at[1] - me[1], p.at[2] - me[2]]);
        close += Math.hypot(d, 1.6 * p.r) ** -4;
        if (d < least) [least, nearestPlanet] = [d, p];
      }
      // the way ahead goes up the screen
      const next = way.at(Math.min(way.end, jd + Math.max(0.001, least / 60)));
      const prev = way.at(Math.max(way.start, jd - Math.max(0.001, least / 60)));
      heading.set(next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]).normalize();
      toPlanet.set(nearestPlanet.at[0] - me[0], nearestPlanet.at[1] - me[1], nearestPlanet.at[2] - me[2]).normalize();
      // a planet that has been passed stays in the picture a little longer
      const wide = (1.75 - 0.25 * heading.dot(toPlanet)) * close ** -0.25 * (innerWidth < 760 ? 1.25 : 1);
      const tan = Math.tan((camera.fov * Math.PI) / 360);
      const [w0, h0] = innerWidth < 760 ? [innerWidth * 0.8, innerHeight * 0.5] : [innerWidth - 340, innerHeight - 60];
      const all = ((1.25 * innerHeight) / tan) * Math.max(size.x / w0, size.y / h0);
      const reach = Math.exp(Math.log(wide) + (Math.log(all) - Math.log(wide)) * ease(q));
      const w = q >= 1 ? 1 : q <= 0 ? 0 : Math.min(1, Math.max(0, (reach - wide) / (all - wide)));
      const scale = EYE / reach;
      const here = drawIn(me, w);
      const c: P3 = [here[0] + (middle.x - here[0]) * w, here[1] + (middle.y - here[1]) * w, here[2] + (middle.z - here[2]) * w];

      // turned a little toward the planet that is being passed
      const by = nearestPlanet.r / least; // 1: touching it
      heading.addScaledVector(toPlanet, 0.6 * Math.min(1, by * 9)).normalize();
      const along = Math.atan2(heading.x, -heading.z);
      const want = along + shortest(wholeTurn - along) * ease(q);
      if (!turned) turn = want;
      turned = true;
      turn += shortest(want - turn) * (1 - Math.exp(-dt * 3));
      realSky.turn = turn;

      const put = (p: P3, out: Vector3): Vector3 => {
        const s = drawIn(p, w);
        out.set((s[0] - c[0]) * scale, (s[1] - c[1]) * scale, (s[2] - c[2]) * scale);
        const l = out.length();
        if (l > MOST) out.multiplyScalar(MOST / l);
        return out.applyAxisAngle(up, turn);
      };

      // near a planet the line is drawn as the planet sees it, since that moves on too
      const pass = way.bends.find((b) => Math.abs(b.jd - jd) < 9);
      const held = pass ? ease((9 - Math.abs(pass.jd - jd)) / 5) : 0;
      const there = pass && planetPlace(pass.planet, jd);
      flat.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      const [W, H] = [canvas.clientWidth, canvas.clientHeight];
      let k = 0;
      // riding along, only this part of the route is lit: the rest would cross the sky as loose ends
      const lit = (): number => w + (1 - w) * (1 - ease((at.length() - 40) / 160));
      const point = (p: P3, s: number, before: number, after: number): void => {
        put(p, at);
        const b = lit();
        route.set(k, at, YELLOW, b * before, b * after);
        v.copy(at).applyMatrix4(flat);
        onScreen.set([(v.x * 0.5 + 0.5) * W, (0.5 - v.y * 0.5) * H, v.z < 1 ? 1 : 0], k * 3);
        secondOf[k++] = s;
      };
      const shifted: P3 = [0, 0, 0];
      let mine = false;
      for (let i = 0; i < track.length; i++) {
        if (!mine && moments[i] > jd) {
          point(me, t, GONE, 1);
          mine = true;
        }
        let p = track[i];
        const d = pass ? Math.abs(moments[i] - pass.jd) : 99;
        if (pass && there && d < 9) {
          const was = planetPlace(pass.planet, moments[i]);
          const share = held * ease((9 - d) / 5);
          for (const j of [0, 1, 2]) shifted[j] = p[j] + (there[j] - was[j]) * share;
          p = shifted;
        }
        point(p, seconds[i], mine ? 1 : GONE, mine ? 1 : GONE);
      }
      if (!mine) point(me, t, GONE, GONE);
      route.done();
      twinTrack.forEach((p, i) => {
        put(p, at);
        other.set(i, at, GREY, lit(), lit());
      });
      other.done();

      // orbits, with their points closest together where the planet is
      const pos = rings.geometry.attributes.position;
      let o = 0;
      for (const p of planets)
        for (const side of [-1, 1]) {
          put(p.at, to);
          for (let i = 1; i <= HALF; i++) {
            const at2 = put(planetPlace(p.name, jd + side * (p.days / 2) * onward(i)), at);
            pos.setXYZ(o++, to.x, to.y, to.z);
            pos.setXYZ(o++, at2.x, at2.y, at2.z);
            to.copy(at2);
          }
        }
      pos.needsUpdate = true;

      // the Sun, no smaller than a bright star
      put([0, 0, 0], sun.group.position);
      const off0 = sun.group.position.distanceTo(camera.position);
      const true0 = (0.00465 / Math.max(0.3, far(me))) * off0;
      sun.set(white, Math.max(true0, 0.0016 * off0), Math.max(true0, 0.0016 * off0) * 5 + 0.055 * off0);
      sun.update(time);
      sunTag.at.copy(sun.group.position);

      planets.forEach((p, i) => {
        put(p.at, at);
        const tag = planetTags[i];
        tag.at.copy(at);
        const wideness = p.ball ? (p.r * scale) / at.distanceTo(camera.position) : 0;
        if (p.ball) {
          p.ball.group.visible = w < 0.4 && wideness > 0.0012;
          if (p.ball.group.visible) {
            p.ball.group.position.copy(at);
            p.ball.group.scale.setScalar(p.r * scale);
            p.ball.setLight(to.copy(sun.group.position).sub(at).normalize(), white);
            p.ball.update(dt, time, 0.04);
          }
        }
        tag.dot = wideness > 0.004 ? 0 : 2.5;
        // on the whole route the stops say which planet is which
        tag.text = q > 0.4 && (p.ball || i < 4) ? '' : p.name;
        tag.show = wideness > 0.12 ? 0 : 1 - 0.25 * w;
        tag.at.y -= wideness > 0.004 ? p.r * scale : 0;
        tag.under = wideness > 0.004;
      });

      put(me, holder.position);
      const shown = Math.max(0, 1 - q * 2.5);
      holder.visible = shown > 0.01;
      holder.scale.setScalar(shown * Math.min(0.95, 0.55 * (least - nearestPlanet.r) * scale));
      craft.setLight(to.copy(sun.group.position).sub(holder.position).normalize(), white);
      // the dish points home
      craft.group.rotation.y = Math.atan2(to.x, to.z);
      craft.body.rotation.set(0, 0, 0);
      meTag.at.copy(holder.position);
      meTag.show = q > 0.4 ? 1 : 0;
      stops.forEach((s, i) => {
        const tag = stopTags[i];
        put(way.at(jdOf(s.day)), tag.at);
        tag.show = q > 0.4 && i < stops.length - 1 ? 1 : 0;
      });
      put(twin.last, twinTag.at);
      twinTag.show = q > 0.4 ? 0.8 : 0;

      let on = 0;
      while (on + 1 < stages.length && stages[on + 1].at <= t) on++;
      rows.forEach((r, i) => {
        r.classList.toggle('gone', i < on);
        r.classList.toggle('here', i === on);
      });
      renderer.render(scene, camera as PerspectiveCamera);
      tags.draw(camera);
    },
    dispose() {
      off.abort();
      canvas.style.cursor = '';
      tags.dispose();
      route.dispose();
      other.dispose();
      craft.dispose();
      sun.dispose();
      rings.geometry.dispose();
      rings.material.dispose();
      for (const p of planets) p.ball?.dispose();
      scene.clear();
    },
  };
  return show;
};
/** which way the camera looks at first */
const LOOK = new Vector3(0, -0.45, -1);
const GREY = [0.3, 0.34, 0.4];
/** how bright the line still is where it has been */
const GONE = 0.36;
const shortest = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
