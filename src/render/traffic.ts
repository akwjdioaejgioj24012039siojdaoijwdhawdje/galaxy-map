import { AdditiveBlending, BufferAttribute, BufferGeometry, CustomBlending, DynamicDrawUsage, Euler, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor, Points, Quaternion, Vector3, type IUniform, type PerspectiveCamera, type ShaderMaterial } from 'three';
import { coarse } from './coarse';
import type { Patch } from '../data/earth';
import { airborne, flightName, flightWay, geoOf, heightAt, minuteOf, pointAt, WIDE, wayDone, type Flights } from '../data/planes';
import { el } from '../ui/plain';
import { airliner, lightsOf, PLANE_F, PLANE_V, SHAPES } from './airliner';
import { HEAD_F, HEAD_V } from './surfaceShaders';

/** How many are drawn at once, and how far off, m. */
const MOST = 26;
const FAR = 150000;
const LABELS = 4;
/** Points along a contrail, and how many seconds it stays. */
const [STEPS, STAYS] = [14, 95];

const TRAIL_V = /* glsl */ `
${HEAD_V}
attribute vec3 aDir;
attribute vec4 aTrail; // side, age in s, strength, how far apart the engines are
varying float vSide;
varying vec3 vTrail;
varying vec3 vP;
varying float vThin;
void main() {
  vP = position;
  vec3 across = cross(aDir, position - uEye);
  float l = length(across);
  float dist = distance(position, uEye);
  float wide = aTrail.w * 1.25 + 1.0 + 0.4 * aTrail.y;
  float least = dist * 0.0008;
  vThin = min(1.0, wide / least);
  vec3 p = position + (l > 1e-4 ? across / l : vec3(0.0)) * aTrail.x * max(wide, least);
  vSide = aTrail.x;
  vTrail = vec3(aTrail.y, aTrail.z, aTrail.w * 1.25 / wide);
  gl_Position = projectionMatrix * viewMatrix * vec4(bent(p), 1.0);
  #include <logdepthbuf_vertex>
}
`;
const TRAIL_F = /* glsl */ `
${HEAD_F}
varying float vSide;
varying vec3 vTrail;
varying vec3 vP;
varying float vThin;
void main() {
  // two lines, one behind each side, that melt into one
  float mix_ = smoothstep(4.0, 30.0, vTrail.x);
  float core = mix(0.2, 0.7, mix_);
  float two = exp(-sq((abs(vSide) - 0.62 * vTrail.z * (1.0 - 0.6 * mix_)) / core));
  float edge = 1.0 - sq(vSide * vSide);
  float puff = texture(uNoise, vP * vec3(0.006)).r * 0.6 + texture(uNoise, vP * 0.021).r * 0.4;
  float fade = smoothstep(0.35, 1.6, vTrail.x) * (1.0 - smoothstep(${(STAYS * 0.4).toFixed(1)}, ${STAYS.toFixed(1)}, vTrail.x));
  float a = two * edge * fade * vTrail.y * vThin * mix(1.0, 0.35 + 1.2 * puff, smoothstep(2.0, 20.0, vTrail.x)) * 1.15;
  float d = length(vP - uEye);
  a *= (1.0 - smoothstep(90000.0, ${FAR.toFixed(1)}, d)) * smoothstep(6.0, 40.0, d);
  vec3 c = (uSunColor * 0.8 * smoothstep(-0.03, 0.12, uSun.y) + mix(uHorizon, uZenith, 0.4) * 0.5) * dayLight() + 0.02;
  a = min(a, 0.94);
  gl_FragColor = vec4(shoulder(c) * a, a);
  #include <logdepthbuf_fragment>
}
`;
const LAMP_V = /* glsl */ `
${HEAD_V}
attribute vec4 aLamp; // colour, when it flashes (-1: always on)
uniform float uTime, uPixels;
varying vec3 vC;
void main() {
  float d = distance(position, uEye);
  float beat = fract(uTime * 0.82 + aLamp.w);
  float on = aLamp.w < 0.0 ? 0.55 : max(1.0 - smoothstep(0.02, 0.05, beat), 0.8 * smoothstep(0.1, 0.11, beat) * (1.0 - smoothstep(0.12, 0.15, beat)));
  vC = aLamp.rgb * on / (1.0 + d / 60000.0) * (1.0 - smoothstep(90000.0, ${FAR.toFixed(1)}, d));
  gl_Position = projectionMatrix * viewMatrix * vec4(bent(position), 1.0);
  gl_PointSize = clamp(uPixels * 2.2 / max(d, 1.0), 3.5, 26.0) * (aLamp.w < 0.0 ? 1.0 : 1.5);
  #include <logdepthbuf_vertex>
}
`;
const LAMP_F = /* glsl */ `
${HEAD_F}
varying vec3 vC;
void main() {
  float r = length(gl_PointCoord * 2.0 - 1.0);
  float a = exp(-r * r * 5.0) + 0.9 * (1.0 - smoothstep(0.1, 0.3, r));
  gl_FragColor = vec4(vC * a * (0.3 + 0.7 * (1.0 - dayLight())), 1.0);
  #include <logdepthbuf_fragment>
}
`;

/** About the colour of their tails, for airlines that many people know. */
const TAILS: Record<string, string> = {
  BAW: '1c2f66', RYR: '10266b', EZY: 'f26a1b', EJU: 'f26a1b', EZS: 'f26a1b', DLH: '0d2148', AFR: '15265c', KLM: '2aa4de', KLC: '2aa4de', UAL: '14459c', DAL: '9c1630', AAL: '3c5f92', SWA: '2b4ab4', JBU: '1b4ba0', ASA: '0d5a7d', NKS: 'f2d324', FFT: '1f7a4a', ACA: '171a1e',
  UAE: 'b3202a', QTR: '5c1235', ETD: 'b99a5b', THY: 'c8102e', PGT: 'f4b41c', IGO: '20348f', AIC: '9d1d2c', AXB: 'e2572b', SIA: '14285a', TGW: 'f3cf2b', MAS: '1f4796', AXM: 'd8232a', AIQ: 'd8232a', CPA: '0d5f5c', KAL: '5bb4dc', AAR: '9a3a3a', JAL: 'd3d4d6', ANA: '17458f', QFA: 'd0161f', JST: 'f2692a', VOZ: 'c41f2e', ANZ: '15171a',
  CES: '1d3c86', CSN: '2673b8', CCA: 'c02634', CHH: 'bf2030', IBE: 'd0252c', VLG: 'f5cb2b', TAP: '2c8a4c', SAS: '1a2b6b', NOZ: 'd2232e', FIN: '1b3c8c', AUA: 'd0202c', SWR: 'd3202a', WZZ: 'b71f7f', WMT: 'b71f7f', EWG: '7a1f4c', CFG: 'e8b53a', EIN: '12715a', LOT: '22417f', AFL: '1c479a', TAM: '28317f', LAN: '28317f', GLO: 'f2702a', AZU: '1a4480', AVA: 'cf2230', CMP: '1b4a90', AMX: '1a3a72', VOI: '4b2a79', ETH: '2f8a48', MSR: '1d3f7a', SVA: '1a6a5a', VJC: 'd3222b', HVN: '14657a', FDX: '4a2a80', UPS: '5a3a1e', GEC: '0d2148', THA: '5a2a82', GIA: '157a86', LNI: 'c8202e', CEB: 'f0b92a', PAL: '1f3f8f',
};
const TINTS = ['1f4a8f', 'b8262e', '1d6f63', 'd9772a', '2a8ec0', '5d2f78', 'd6b12d', '30353d', '2f7d3f', '8c2040'];
const colourOf = (icao: string): [number, number, number] => {
  let k = 7;
  for (const c of icao) k = (k * 31 + c.charCodeAt(0)) >>> 0;
  const v = parseInt(TAILS[icao] ?? TINTS[k % TINTS.length], 16);
  return [v >> 16, (v >> 8) & 255, v & 255].map((x) => (x / 255) ** 1.5) as [number, number, number];
};

interface Plane {
  i: number;
  at: Vector3;
  /** before the world bends away */
  dir: Vector3;
  yaw: number;
  pitch: number;
  /** m/s */
  speed: number;
  far: number;
  since: number;
}
/** What the traffic has to know about the land it flies over. */
export interface Below {
  patch: Patch;
  /** height of the land's own zero above the sea, m */
  level: number;
  floor(x: number, z: number): number;
}

/** The planes of the sky round you, as they fly there at that time: models, contrails, lights and names. */
export class Traffic {
  readonly group = new Group();
  /** the one you fly beside, or -1 */
  beside = -1;
  /** how far you are still from your place beside it, 1..0 */
  private closing = 0;
  private readonly from = new Vector3();
  private planes: Plane[] = [];
  private scanned = -1;
  private readonly bodies: InstancedMesh[];
  private readonly tails: InstancedBufferAttribute[];
  private readonly trail: Mesh;
  private readonly lamps: Points;
  private readonly names = Array.from({ length: LABELS }, () => el('button', 'sys-label plane-name'));
  private readonly named = new Map<HTMLElement, number>();
  private readonly pixels = { value: 800 };
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly e = new Euler(0, 0, 0, 'YXZ');
  private readonly v = new Vector3();
  private readonly one = new Vector3(1, 1, 1);

  constructor(private readonly data: Flights, private readonly land: Below, u: Record<string, IUniform>, mat: (v: string, f: string, extra?: object) => ShaderMaterial, private readonly host: HTMLElement, public ms: number, private readonly onPick: (flight: number) => void) {
    const skin = mat(PLANE_V, PLANE_F);
    shapes ??= ((fine) => [...fine, ...fine.map((g, k) => coarse(g, SHAPES[k].r * 0.8))])(SHAPES.map(airliner)); // near ones, then far ones
    this.tails = shapes.map(() => new InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(DynamicDrawUsage));
    this.bodies = shapes.map((g, k) => {
      const own = new BufferGeometry();
      own.copy(g);
      own.setAttribute('aTail', this.tails[k]);
      const b = new InstancedMesh(own, skin, MOST);
      b.instanceMatrix.setUsage(DynamicDrawUsage);
      return b;
    });
    const n = MOST * (STEPS + 1) * 2;
    const t = new BufferGeometry();
    for (const [name, size] of [['position', 3], ['aDir', 3], ['aTrail', 4]] as const) t.setAttribute(name, new BufferAttribute(new Float32Array(n * size), size).setUsage(DynamicDrawUsage));
    t.setIndex(Array.from({ length: MOST * STEPS }, (_, k) => {
      const a = (k + Math.floor(k / STEPS)) * 2;
      return [a, a + 1, a + 2, a + 1, a + 3, a + 2];
    }).flat());
    this.trail = new Mesh(t, mat(TRAIL_V, TRAIL_F, { transparent: true, depthWrite: false, side: 2, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor }));
    this.trail.renderOrder = 5;
    const l = new BufferGeometry();
    l.setAttribute('position', new BufferAttribute(new Float32Array(MOST * 12), 3).setUsage(DynamicDrawUsage));
    l.setAttribute('aLamp', new BufferAttribute(new Float32Array(MOST * 16), 4).setUsage(DynamicDrawUsage));
    this.lamps = new Points(l, mat(LAMP_V, LAMP_F, { transparent: true, depthWrite: false, blending: AdditiveBlending, uniforms: { ...u, uPixels: this.pixels } }));
    this.lamps.renderOrder = 6;
    for (const o of [...this.bodies, this.trail, this.lamps]) {
      o.frustumCulled = false;
      o.layers.set(1); // they throw no shadow on the ground
      this.group.add(o);
    }
    for (const b of this.names) {
      b.hidden = true;
      b.addEventListener('click', () => this.named.has(b) && this.onPick(this.named.get(b)!));
      host.append(b);
    }
  }

  /** Go on from the traffic over other land. */
  resume(o: Traffic): void {
    this.ms = o.ms;
    this.beside = o.beside;
    this.closing = 0;
    this.scanned = -1;
  }

  /** Where a plane is over this land after `since` minutes. */
  private place(i: number, since: number, out: Vector3): Vector3 {
    const { data, land } = this;
    const g = geoOf(pointAt(data, i, wayDone(data.lasts[i], Math.max(0, Math.min(data.lasts[i], since))), this.p));
    const [x, z] = land.patch.local(g);
    return out.set(x, heightAt(data, i, since) - land.level, z);
  }
  private readonly p = [0, 0, 0];

  private scan(x: number, z: number, minute: number): void {
    const { data, land } = this;
    const here = land.patch.geo(x, z);
    const [la, lo] = [(here.lat * Math.PI) / 180, (here.lon * Math.PI) / 180];
    const at = [Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo)];
    const near = Math.cos((FAR * 1.15) / 6371000);
    const found: [number, number][] = [];
    for (let i = 0; i < data.count; i++) {
      const since = airborne(data, i, minute);
      if (since < 0) continue;
      pointAt(data, i, wayDone(data.lasts[i], since), this.p);
      const c = this.p[0] * at[0] + this.p[1] * at[1] + this.p[2] * at[2];
      if (c > near || i === this.beside) found.push([i, i === this.beside ? 2 : c]);
    }
    const keep = new Map(this.planes.map((p) => [p.i, p]));
    this.planes = found.sort((a, b) => b[1] - a[1]).slice(0, MOST).map(([i]) => keep.get(i) ?? { i, at: new Vector3(), dir: new Vector3(), yaw: 0, pitch: 0, speed: 0, far: 0, since: 0 });
  }

  private move(p: Plane, minute: number): void {
    const since = airborne(this.data, p.i, minute);
    p.since = since < 0 ? this.data.lasts[p.i] : since;
    const step = 1 / 30; // two seconds
    const before = p.since > this.data.lasts[p.i] - step * 2;
    this.place(p.i, p.since, p.at);
    this.place(p.i, p.since + (before ? -step : step), this.v);
    p.dir.copy(this.v).sub(p.at);
    if (before) p.dir.negate();
    const d = p.dir.length() || 1;
    p.speed = d / 2;
    p.dir.divideScalar(d);
    p.yaw = Math.atan2(-p.dir.x, -p.dir.z);
    // nose a little up, more so while it is slow
    p.pitch = Math.asin(p.dir.y) + 0.035 + 0.05 * Math.max(0, 1 - p.speed / 180);
    if (p.at.y < 4000) p.at.y = Math.max(p.at.y, this.land.floor(p.at.x, p.at.z) + SHAPES[this.data.size[p.i]].r * 2.2);
  }

  /** The place beside it where your ship flies: behind its wing, to the right. */
  private post(p: Plane, out: Vector3): Vector3 {
    const s = SHAPES[this.data.size[p.i]];
    const right = this.v.set(-p.dir.z, 0, p.dir.x).normalize();
    return out.copy(p.at).addScaledVector(p.dir, -s.long * 0.95 - 12).addScaledVector(right, s.span * 0.62 + 12).setY(p.at.y + s.r * 1.3 - p.dir.y * s.long);
  }

  /** Start to fly beside flight `i`, from where the ship is; `there`: already in place. */
  join(i: number, ship: Vector3, there = false): void {
    this.beside = i;
    this.scanned = -1;
    this.closing = there ? 0 : 1;
    this.from.copy(ship);
  }

  /** Time goes on; where your ship belongs, if it flies beside one. */
  step(dt: number, ship: { x: number; y: number; z: number }): { at: Vector3; yaw: number; speed: number; closing: boolean; /** just got there */ there: boolean } | null {
    this.ms += dt * 1000;
    const minute = minuteOf(this.ms);
    const now = Math.floor(this.ms / 1500);
    if (now !== this.scanned) {
      this.scanned = now;
      this.scan(ship.x, ship.z, minute);
    }
    for (const p of this.planes) this.move(p, minute);
    const p = this.beside < 0 ? undefined : this.planes.find((q) => q.i === this.beside);
    if (!p) return null;
    const at = this.post(p, new Vector3());
    const closing = this.closing > 0;
    if (this.closing > 0) {
      this.from.addScaledVector(p.dir, p.speed * dt);
      this.closing = Math.max(0, this.closing - dt / 4);
      const k = this.closing;
      at.lerp(this.from, k * k * (3 - 2 * k));
    }
    return { at, yaw: p.yaw, speed: p.speed, closing, there: closing && !this.closing };
  }

  nameOf(i: number): string {
    return flightName(this.data, i);
  }
  /** The city it flies to. */
  goal(i: number): string {
    return this.data.airports[this.data.to[i]].city;
  }

  /** Is it nearly down? */
  landing(i: number): boolean {
    return this.data.lasts[i] - airborne(this.data, i, minuteOf(this.ms)) < 1.2;
  }

  /** Draw them as seen from `camera`; `names`: with their names. */
  draw(camera: PerspectiveCamera, bend: number, w: number, h: number, pixels: number, names: boolean, left: number): void {
    const { data, planes } = this;
    const eye = camera.position;
    this.pixels.value = pixels;
    const counts = [0, 0, 0, 0, 0, 0];
    const [tp, td, ta] = ['position', 'aDir', 'aTrail'].map((n) => this.trail.geometry.attributes[n] as BufferAttribute);
    const [lp, lc] = ['position', 'aLamp'].map((n) => this.lamps.geometry.attributes[n] as BufferAttribute);
    const tell: { p: Plane; x: number; y: number }[] = [];
    let [trails, lamps] = [0, 0];
    for (const p of planes) {
      const { i } = p;
      const s = data.size[i];
      const shape = SHAPES[s];
      p.far = p.at.distanceTo(eye);
      const gone = airborne(data, i, minuteOf(this.ms)) < 0;
      if (gone || p.far > FAR) continue;
      // far off they are drawn larger than life, so that there is something to see
      const small = (p.far * 9) / (pixels * shape.long);
      const big = Math.max(1, Math.min(9, small));
      this.q.setFromEuler(this.e.set(p.pitch, p.yaw, 0));
      const body = s + (small > 0.22 ? SHAPES.length : 0);
      const k = counts[body]++;
      this.m.compose(p.at, this.q, this.v.copy(this.one).multiplyScalar(big));
      this.bodies[body].setMatrixAt(k, this.m);
      const c = colourOf(data.airlines[data.airline[i]].icao);
      this.tails[body].setXYZW(k, c[0], c[1], c[2], (data.airline[i] * 0.618) % 1);
      lightsOf(shape).forEach((l, n) => {
        this.v.set(...l).applyMatrix4(this.m);
        lp.setXYZ(lamps, this.v.x, this.v.y, this.v.z);
        if (n < 2) lc.setXYZW(lamps, n ? 0.1 : 1, n ? 1 : 0.07, n ? 0.25 : 0.05, -1);
        else lc.setXYZW(lamps, 1, n === 2 ? 0.16 : 1, n === 2 ? 0.1 : 1, (i * 0.377 + n * 0.5) % 1);
        lamps++;
      });
      // contrails need thin, cold air: above about 8 km, and not in every stretch of it
      const strength = smooth(7600, 9000, p.at.y + this.land.level) * ((i * 0.7321) % 1 < 0.72 ? 1 : 0) * (s === 0 ? 0 : 1);
      if (strength > 0) {
        const apart = shape.engine.x;
        for (let n = 0; n <= STEPS; n++) {
          const age = STAYS * (n / STEPS) ** 2;
          this.place(i, p.since - age / 60, this.v);
          for (const side of [-1, 1]) {
            const at = (trails * (STEPS + 1) + n) * 2 + (side > 0 ? 1 : 0);
            tp.setXYZ(at, this.v.x - p.dir.x * shape.long * 0.12, this.v.y - 1, this.v.z - p.dir.z * shape.long * 0.12);
            td.setXYZ(at, p.dir.x, p.dir.y, p.dir.z);
            ta.setXYZW(at, side, age, strength * (s === WIDE ? 1 : 0.85), apart);
          }
        }
        trails++;
      }
      if (names && p.far < 70000) {
        const d2 = (p.at.x - eye.x) ** 2 + (p.at.z - eye.z) ** 2;
        this.v.copy(p.at).setY(p.at.y - d2 * bend + shape.r * 2 * big).project(camera);
        if (this.v.z < 1 && Math.abs(this.v.x) < 0.94 && Math.abs(this.v.y) < 0.9) tell.push({ p, x: (this.v.x * 0.5 + 0.5) * w, y: (0.5 - this.v.y * 0.5) * h });
      }
    }
    this.bodies.forEach((b, s) => {
      b.count = counts[s];
      b.visible = counts[s] > 0;
      b.instanceMatrix.needsUpdate = this.tails[s].needsUpdate = true;
    });
    tp.needsUpdate = td.needsUpdate = ta.needsUpdate = lp.needsUpdate = lc.needsUpdate = true;
    this.trail.geometry.setDrawRange(0, trails * STEPS * 6);
    this.trail.visible = trails > 0;
    this.lamps.geometry.setDrawRange(0, lamps);
    this.lamps.visible = lamps > 0;
    // names of the nearest, none on top of another
    const shown: typeof tell = [];
    for (const t of tell.sort((a, b) => a.p.far - b.p.far)) {
      if (shown.length === LABELS) break;
      if (t.p.i === this.beside) t.x = Math.min(t.x, w - this.room(t.p.i) - 1);
      if (t.x > left + 4 && t.x < w - this.room(t.p.i) && shown.every((o) => Math.abs(o.y - t.y) > 40 || Math.abs(o.x - t.x) > 210)) shown.push(t);
    }
    this.named.clear();
    this.names.forEach((b, n) => {
      const t = shown[n];
      b.hidden = !t;
      if (!t) return;
      const { i } = t.p;
      this.named.set(b, i);
      const text = `${flightName(data, i)}\n${flightWay(data, i)}`;
      if (b.dataset.text !== text) {
        b.dataset.text = text;
        b.replaceChildren(el('b', '', flightName(data, i)), el('span', '', flightWay(data, i)));
        b.title = 'Fly beside it';
      }
      b.classList.toggle('selected', i === this.beside);
      b.style.transform = `translate(${Math.round(t.x + 12)}px, ${Math.round(t.y - 30)}px)`;
    });
  }

  /** How much room a name takes, px. */
  private room(i: number): number {
    return Math.min(232, 24 + 6.6 * Math.max(flightWay(this.data, i).length, 7));
  }

  dispose(): void {
    for (const b of this.bodies) {
      b.geometry.dispose();
      b.dispose();
    }
    this.trail.geometry.dispose();
    this.lamps.geometry.dispose();
    for (const b of this.names) b.remove();
  }
}
let shapes: BufferGeometry[] | null = null;
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
