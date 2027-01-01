import { AdditiveBlending, BufferAttribute, BufferGeometry, Float32BufferAttribute, Group, LineBasicMaterial, LineLoop, Points, ShaderMaterial, Vector3, type PerspectiveCamera } from 'three';
import { CRAFT_WAY, craftWay } from '../core/scale';
import { EARTH_KM, elementsAt, GROUPS, placeOn, semiMajorKm, type Satellites } from '../data/satellites';

const VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 aPath;  // tilt, node, eccentricity, low point
attribute vec4 aGo;    // mean anomaly, turns (rad a day), size (Earth radii), group
uniform float uDays;
uniform float uSize;
uniform float uDim;
uniform float uShown[${GROUPS.length}];
uniform vec3 uColours[${GROUPS.length}];
uniform vec3 uSun;
varying vec3 vC;
${CRAFT_WAY}
void main() {
  float m = aGo.x + aGo.y * uDays;
  float ec = aPath.z;
  float E = m;
  for (int i = 0; i < 6; i++) E -= (E - ec * sin(E) - m) / (1.0 - ec * cos(E));
  vec2 p = aGo.z * vec2(cos(E) - ec, sqrt(1.0 - ec * ec) * sin(E));
  float cw = cos(aPath.w), sw = sin(aPath.w), cn = cos(aPath.y), sn = sin(aPath.y);
  vec2 q = vec2(p.x * cw - p.y * sw, p.x * sw + p.y * cw);
  float c = q.y * cos(aPath.x);
  vec3 at = vec3(q.x * cn - c * sn, q.y * sin(aPath.x), -(q.x * sn + c * cn));
  at *= craftWay(length(at)) / length(at);
  int g = int(aGo.w + 0.5);
  // dim in the shadow of the Earth
  float along = dot(at, uSun);
  float lit = along > 0.0 ? 1.0 : smoothstep(0.97, 1.02, length(at - uSun * along));
  vec4 mv = modelViewMatrix * vec4(at, 1.0);
  float near = clamp(2.4 / max(0.05, -mv.z), 0.0, 3.0);
  bool big = g == 5 || g == 2;
  gl_PointSize = uSize * (big ? 2.6 : 1.55) * (0.75 + near);
  vC = uColours[g] * uDim * mix(0.3, 0.95, lit) * clamp(0.5 + near, 0.55, 1.0);
  gl_Position = uShown[g] > 0.5 ? projectionMatrix * mv : vec4(0.0, 0.0, 2.0, 1.0);
  #include <logdepthbuf_vertex>
}
`;
const FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vC;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = dot(p, p);
  if (r > 1.0) discard;
  gl_FragColor = vec4(vC * (1.0 - r * r), 1.0);
  #include <logdepthbuf_fragment>
}
`;

const drawn = (v: Vector3): Vector3 => v.setLength(craftWay(v.length()));

/** Thousands of satellites, each on its own path. Units: Earth radii, y north, x toward the sky's zero. */
export class SatelliteLayer {
  readonly group = new Group();
  readonly shown = GROUPS.map(() => true);
  /** the one picked out, or -1 */
  selected = -1;
  private readonly material: ShaderMaterial;
  private readonly path: BufferAttribute;
  private readonly go: BufferAttribute;
  private readonly orbit = new LineLoop(new BufferGeometry(), new LineBasicMaterial({ color: 0xffc65c, transparent: true, opacity: 1, depthWrite: false }));
  /** days since the epoch that the numbers on the graphics card are for */
  private base = NaN;
  private days = 0;
  private readonly points: Points;
  private readonly v = new Vector3();

  constructor(readonly data: Satellites, private readonly pixelRatio: number) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(data.count * 3), 3));
    g.setAttribute('aPath', (this.path = new BufferAttribute(new Float32Array(data.count * 4), 4)));
    g.setAttribute('aGo', (this.go = new BufferAttribute(new Float32Array(data.count * 4), 4)));
    this.material = new ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: AdditiveBlending,
      uniforms: { uDays: { value: 0 }, uSize: { value: pixelRatio }, uDim: { value: 1 }, uShown: { value: GROUPS.map(() => 1) }, uColours: { value: GROUPS.map((x) => new Vector3(...x.colour)) }, uSun: { value: new Vector3(1, 0, 0) } },
    });
    this.points = new Points(g, this.material);
    this.points.frustumCulled = this.orbit.frustumCulled = false;
    this.orbit.visible = false;
    this.orbit.renderOrder = 5;
    this.group.add(this.points, this.orbit);
  }

  show(group: number, on: boolean): void {
    this.shown[group] = on;
    (this.material.uniforms.uShown.value as number[])[group] = on ? 1 : 0;
  }

  /** Finer and fainter, for when they only go with the Earth. */
  set quiet(on: boolean) {
    this.soft = on;
    this.shine();
  }
  private soft = false;
  private chosen = false;
  private shine(): void {
    const u = this.material.uniforms;
    u.uDim.value = this.chosen ? 0.42 : this.soft ? 0.5 : 1;
    u.uSize.value = this.pixelRatio * (this.soft ? 0.72 : 1);
  }

  update(ms: number, sun: Vector3): void {
    this.days = (ms - this.data.epoch) / 86_400_000;
    if (!(Math.abs(this.days - this.base) < 0.25)) this.rebase();
    this.material.uniforms.uDays.value = this.days - this.base;
    (this.material.uniforms.uSun.value as Vector3).copy(sun);
  }

  /** Bring the paths up to date: big numbers of turns would be too coarse for the graphics card. */
  private rebase(): void {
    this.base = this.days;
    const e = new Float64Array(6) as unknown as number[];
    const [p, g] = [this.path.array as Float32Array, this.go.array as Float32Array];
    for (let i = 0; i < this.data.count; i++) {
      elementsAt(this.data, i, this.base, e);
      p.set([e[0], e[1], e[2], e[3]], i * 4);
      g.set([e[4], e[5], semiMajorKm(e[5]) / EARTH_KM, this.data.group[i]], i * 4);
    }
    this.path.needsUpdate = this.go.needsUpdate = true;
    if (this.selected >= 0) this.drawOrbit();
  }

  /** Where satellite `i` is now, in the axes of the layer. */
  at(i: number, out: Vector3): Vector3 {
    const e = elementsAt(this.data, i, this.days);
    return drawn(out.set(...placeOn(e, e[4])));
  }

  /** Height above the ground (km) and speed (km/s) now. */
  now(i: number): { km: number; kmS: number } {
    const e = elementsAt(this.data, i, this.days);
    const r = Math.hypot(...placeOn(e, e[4])) * EARTH_KM;
    return { km: r - 6371, kmS: Math.sqrt(398600.4418 * (2 / r - 1 / semiMajorKm(e[5]))) };
  }

  select(i: number): void {
    this.selected = i;
    this.orbit.visible = i >= 0;
    this.chosen = i >= 0;
    this.shine();
    if (i >= 0) this.drawOrbit();
  }

  private drawOrbit(): void {
    const e = elementsAt(this.data, this.selected, this.days);
    const pts = Array.from({ length: 256 }, (_, k) => drawn(new Vector3(...placeOn(e, (k / 256) * Math.PI * 2))).toArray()).flat();
    this.orbit.geometry.dispose();
    this.orbit.geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(pts, 3));
  }

  /** The satellite nearest to a place on screen, or -1. */
  pick(x: number, y: number, w: number, h: number, camera: PerspectiveCamera, reach = 9): number {
    let best = -1;
    let least = reach;
    const { v } = this;
    const eye = camera.position;
    for (let i = 0; i < this.data.count; i++) {
      if (!this.shown[this.data.group[i]]) continue;
      this.at(i, v).applyMatrix4(this.group.matrixWorld);
      // behind the Earth?
      const d2 = v.distanceToSquared(eye);
      const t = eye.dot(v) - eye.lengthSq();
      if (t < 0 && -t < d2 && eye.lengthSq() - (t * t) / d2 < 1) continue;
      v.project(camera);
      if (v.z > 1 || v.z < -1) continue;
      const d = Math.hypot((v.x * 0.5 + 0.5) * w - x, (-v.y * 0.5 + 0.5) * h - y);
      if (d < least) [best, least] = [i, d];
    }
    return best;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.material.dispose();
    this.orbit.geometry.dispose();
    (this.orbit.material as LineBasicMaterial).dispose();
  }
}
