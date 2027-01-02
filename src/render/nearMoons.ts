import { Group, Quaternion, Scene, Vector3, type Color, type Object3D } from 'three';
import { moonsOf, type MoonOrbit } from '../data/moons';
import { el } from '../ui/plain';
import { planetSeed } from '../core/planetClass';
import { PlanetObject } from './planetMaterial';

const NORTH = new Vector3(0, 1, 0);
interface Near { o: MoonOrbit; obj: PlanetObject; size: number; label: HTMLElement; screen: { x: number; y: number; r: number; front: boolean } }

/** The moons of the one planet that the camera is close to in the system view: real maps, lit by the Sun, with their
 *  names. The other planets' moons are plain dots. */
export class NearMoons {
  readonly group = new Group();
  /** the planet whose moons these are, or '' */
  planet = '';
  private wanted = '';
  private light: Color | null = null;
  private moons: Near[] = [];

  constructor(private readonly labels: HTMLElement) {}

  /** Get this planet's moons ready, out of sight; they show once `warm` is done with them. */
  async show(planet: string, orbits: readonly MoonOrbit[], light: Color, load: (names: string[]) => Promise<void>, warm: (o: Scene) => Promise<void>): Promise<void> {
    if (this.wanted === planet) return;
    this.clear();
    this.wanted = planet;
    this.light = light;
    await load(moonsOf(planet).map((m) => m.name));
    if (this.wanted !== planet) return;
    const made = orbits.map((o): Near => {
      const obj = new PlanetObject('unknown-rocky', planetSeed(o.moon.name), { solarName: o.moon.name, segments: 32, detail: 0, moon: true });
      if (o.moon.shape) obj.body.scale.set(...o.moon.shape);
      obj.setLight(new Vector3(1, 0, 0), light);
      return { o, obj, size: 0, label: hiddenLabel(o.moon.name === 'Moon' ? 'The Moon' : o.moon.name), screen: { x: 0, y: 0, r: 0, front: false } };
    });
    const aside = new Scene();
    for (const m of made) aside.add(m.obj.group);
    await warm(aside);
    if (this.wanted !== planet) {
      for (const m of made) m.obj.dispose();
      return;
    }
    this.moons = made;
    this.group.add(...made.map((m) => m.obj.group as Object3D));
    for (const m of made) this.labels.append(m.label);
    this.planet = planet;
  }

  /** For whoever flies among them. */
  get all(): { name: string; obj: PlanetObject; size: number }[] {
    return this.moons.map((m) => ({ name: m.o.moon.name, obj: m.obj, size: m.size }));
  }

  clear(): void {
    this.wanted = this.planet = '';
    for (const m of this.moons) {
      m.obj.dispose();
      m.label.remove();
    }
    this.moons = [];
    this.group.clear();
  }

  /** `way`: where it is on its path (rad). A moon keeps one face, the middle of its map, to its planet. */
  place(i: number, at: Vector3, size: number, real: number, tilt: Quaternion, way: number, dt: number, time: number): void {
    const m = this.moons[i];
    if (!m) return;
    m.obj.group.position.copy(at);
    m.obj.group.scale.setScalar(size);
    m.size = real;
    m.obj.group.quaternion.setFromAxisAngle(NORTH, Math.PI - way).premultiply(tilt);
    m.obj.setLight(this.toStar.copy(at).negate(), this.light!);
    m.obj.update(dt, time, 0);
  }
  private readonly toStar = new Vector3();

  /** Put the names beside them. `project`: where something is on screen, and how big. */
  name(project: (at: Vector3, size: number) => Near['screen'], hidden: (s: Near['screen']) => boolean, hovered: string, side: (s: Near['screen'], name: string) => 'left' | 'right' | null): void {
    for (const m of this.moons) {
      m.screen = project(m.obj.group.position, m.obj.group.scale.x);
      const show = m.screen.front && !hidden(m.screen);
      if (!show) m.screen.front = false;
      const name = m.o.moon.name;
      const on = show ? side(m.screen, name) ?? (name === hovered ? 'right' : null) : null;
      m.label.style.display = on ? '' : 'none';
      if (on) m.label.style.transform = on === 'right' ? `translate(${m.screen.x + m.screen.r + 6}px, ${m.screen.y - 8}px)` : `translate(${m.screen.x - m.screen.r - 6}px, ${m.screen.y - 8}px) translateX(-100%)`;
      m.label.classList.toggle('hover', m.o.moon.name === hovered);
    }
  }

  /** Where they are on screen, those that are more than a dot. */
  get discs(): { x: number; y: number; r: number }[] {
    return this.moons.filter((m) => m.screen.front && m.screen.r > 5).map((m) => m.screen);
  }

  /** The moon at this place on screen, or ''. */
  at(x: number, y: number): string {
    const m = this.moons.find((q) => q.screen.front && Math.hypot(q.screen.x - x, q.screen.y - y) < Math.max(12, q.screen.r + 4));
    return m ? m.o.moon.name : '';
  }
}

/** a name that only shows once its place is known */
function hiddenLabel(text: string): HTMLElement {
  const l = el('div', 'sys-label small', text);
  l.style.display = 'none';
  return l;
}
