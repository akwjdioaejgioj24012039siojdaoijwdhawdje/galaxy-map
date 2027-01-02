import { BufferAttribute, BufferGeometry, Float32BufferAttribute, Group, Line, LineBasicMaterial, Points, ShaderMaterial, Vector3, type PerspectiveCamera } from 'three';
import { airborne, minuteOf, pointAt, WAY_DONE, wayDone, type Flights } from '../data/planes';

/** How far above the globe they are drawn: clear of the clouds' bumps, but close. */
const UP = 1.004;

const VERT = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 aFrom;
attribute vec3 aTo;
attribute vec4 aGo; // minutes since it left, minutes in all, size, angle of the whole way
uniform float uMinute;
uniform float uPixel;
uniform float uDim;
uniform vec2 uView;
uniform vec3 uSun;
varying vec4 vC;
varying vec2 vTurn;
varying float vPx;
${WAY_DONE}
vec3 along(float k) { return (aFrom * sin((1.0 - k) * aGo.w) + aTo * sin(k * aGo.w)) / sin(aGo.w); }
void main() {
  float since = aGo.x + uMinute;
  float k = clamp(wayDone(aGo.y, since), 0.0, 1.0);
  vec3 at = along(k) * ${UP};
  vec4 mv = modelViewMatrix * vec4(at, 1.0);
  gl_Position = projectionMatrix * mv;
  // which way its nose points on the screen
  vec4 next = projectionMatrix * modelViewMatrix * vec4(along(k + 0.002) * ${UP}, 1.0);
  vec2 go = (next.xy / next.w - gl_Position.xy / gl_Position.w) * uView;
  vTurn = length(go) > 1e-6 ? normalize(go) : vec2(0.0, 1.0);
  float px = clamp(7.5 / max(0.12, -mv.z), 2.6, 21.0) * (0.82 + 0.19 * aGo.z);
  px = min(px, 2.6 + 30.0 * max(0.0, 1.0 - 0.3 * -mv.z));
  vPx = px;
  // fades in after take-off and out before it lands
  float there = smoothstep(0.0, 3.0, since) * smoothstep(0.0, 3.0, aGo.y - since);
  float lit = smoothstep(-0.12, 0.1, dot(normalize(mat3(modelMatrix) * at), uSun));
  vC = vec4(mix(vec3(1.0, 0.86, 0.66), vec3(1.0), lit), there * uDim * mix(0.78, 1.0, lit));
  gl_PointSize = px * uPixel;
  if (since < 0.0 || since > aGo.y) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
  #include <logdepthbuf_vertex>
}
`;
const FRAG = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform float uPixel;
varying vec4 vC;
varying vec2 vTurn;
varying float vPx;
// how far a point is from a line with a round end
float rod(vec2 p, vec2 a, vec2 b, float r) { vec2 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0)) - r; }
void main() {
  vec2 q = vec2(gl_PointCoord.x * 2.0 - 1.0, 1.0 - gl_PointCoord.y * 2.0);
  float shape;
  if (vPx < 5.0) {
    shape = length(q) - 0.62;
  } else {
    vec2 p = vec2(abs(q.x * vTurn.y - q.y * vTurn.x), dot(q, vTurn));
    shape = min(rod(p, vec2(0.0, -0.7), vec2(0.0, 0.74), 0.105), min(rod(p, vec2(0.0, 0.16), vec2(0.8, -0.3), 0.085), rod(p, vec2(0.0, -0.62), vec2(0.32, -0.82), 0.06)));
  }
  float soft = 1.6 / (vPx * uPixel);
  float in_ = 1.0 - smoothstep(-soft, soft, shape);
  float edge = (1.0 - smoothstep(0.0, 0.2, shape)) * 0.5; // a dark rim, to be seen over clouds
  float a = max(in_, edge) * vC.a;
  if (a < 0.02) discard;
  gl_FragColor = vec4(vC.rgb * in_ / max(in_, edge), a);
  #include <logdepthbuf_fragment>
}
`;

/** Every plane in the air, on the globe. Units: Earth radii, turning with the Earth. */
export class PlaneLayer {
  readonly group = new Group();
  selected = -1;
  /** minutes after midnight */
  minute = 0;
  /** those in the buffer */
  private readonly ids: number[] = [];
  private count = 0;
  private from = new BufferAttribute(new Float32Array(0), 3);
  private to = this.from;
  private go = this.from;
  private readonly geometry = new BufferGeometry();
  private readonly points: Points;
  private readonly material: ShaderMaterial;
  private readonly path = new Line(new BufferGeometry(), new LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
  private base = NaN;
  private readonly v = new Vector3();

  constructor(readonly data: Flights, pixelRatio: number) {
    this.material = new ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      uniforms: { uMinute: { value: 0 }, uPixel: { value: pixelRatio }, uDim: { value: 1 }, uView: { value: { x: 1, y: 1 } }, uSun: { value: new Vector3(1, 0, 0) } },
    });
    this.points = new Points(this.geometry, this.material);
    this.points.frustumCulled = this.path.frustumCulled = false;
    this.points.renderOrder = 6;
    this.path.renderOrder = 5;
    this.path.visible = false;
    this.group.add(this.points, this.path);
  }

  /** `speed`: times faster than life, so that those that leave soon are there in time. */
  update(ms: number, speed: number, sun: Vector3, view: { x: number; y: number }): void {
    this.minute = minuteOf(ms);
    const ahead = Math.max(10, speed / 60);
    const gone = (this.minute - this.base + 1440) % 1440;
    if (!(gone < ahead)) this.fill(ahead * 1.2);
    const u = this.material.uniforms;
    u.uMinute.value = (this.minute - this.base + 1440) % 1440;
    u.uView.value.x = view.x;
    u.uView.value.y = view.y;
    (u.uSun.value as Vector3).copy(sun).normalize();
  }

  private fill(ahead: number): void {
    const { data } = this;
    this.base = this.minute;
    this.ids.length = 0;
    const since: number[] = [];
    for (let i = 0; i < data.count; i++) {
      const s = airborne(data, i, this.minute);
      const soon = s < 0 ? airborne(data, i, (this.minute + ahead) % 1440) : 0;
      if (s >= 0) since.push(s);
      else if (soon >= 0) since.push(soon - ahead);
      else continue;
      this.ids.push(i);
    }
    const n = this.ids.length;
    if (n > this.from.count) {
      const room = Math.ceil(n * 1.25);
      this.geometry.dispose();
      this.geometry.setAttribute('position', new BufferAttribute(new Float32Array(room * 3), 3));
      this.geometry.setAttribute('aFrom', (this.from = new BufferAttribute(new Float32Array(room * 3), 3)));
      this.geometry.setAttribute('aTo', (this.to = new BufferAttribute(new Float32Array(room * 3), 3)));
      this.geometry.setAttribute('aGo', (this.go = new BufferAttribute(new Float32Array(room * 4), 4)));
    }
    this.ids.forEach((i, k) => {
      (this.from.array as Float32Array).set(data.airports[data.from[i]].at, k * 3);
      (this.to.array as Float32Array).set(data.airports[data.to[i]].at, k * 3);
      (this.go.array as Float32Array).set([since[k], data.lasts[i], data.size[i], data.km[i] / 6371], k * 4);
    });
    this.from.needsUpdate = this.to.needsUpdate = this.go.needsUpdate = true;
    this.geometry.setDrawRange(0, n);
    this.count = since.filter((s) => s >= 0).length;
  }

  /** How many are in the air. */
  get flying(): number {
    return this.count;
  }

  /** Where flight `i` is now on the globe; null when it isn't in the air. */
  at(i: number, out: Vector3): Vector3 | null {
    const since = airborne(this.data, i, this.minute);
    if (since < 0) return null;
    return this.put(i, wayDone(this.data.lasts[i], since), out);
  }
  private readonly p = [0, 0, 0];
  private put(i: number, k: number, out: Vector3): Vector3 {
    pointAt(this.data, i, k, this.p);
    return out.set(this.p[0], this.p[1], this.p[2]).multiplyScalar(UP);
  }
  /** Where its airport of departure or arrival is. */
  end(i: number, arrival: boolean, out: Vector3): Vector3 {
    return this.put(i, arrival ? 1 : 0, out);
  }

  select(i: number): void {
    this.selected = i;
    this.path.visible = i >= 0;
    this.material.uniforms.uDim.value = i >= 0 ? 0.55 : 1;
    if (i < 0) return;
    const N = 128;
    const pts = Array.from({ length: N + 1 }, (_, k) => this.put(i, k / N, this.v).toArray()).flat();
    this.path.geometry.dispose();
    this.path.geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(pts, 3)).setAttribute('color', new Float32BufferAttribute(new Float32Array((N + 1) * 3), 3));
    this.shade();
  }
  /** The part it has flown is bright. */
  shade(): void {
    if (this.selected < 0) return;
    const since = airborne(this.data, this.selected, this.minute);
    const k = since < 0 ? 0 : wayDone(this.data.lasts[this.selected], since);
    const c = this.path.geometry.attributes.color;
    for (let n = 0; n < c.count; n++) {
      const b = n / (c.count - 1) <= k ? 1 : 0.42;
      c.setXYZ(n, b, b * 0.776, b * 0.36);
    }
    c.needsUpdate = true;
  }

  /** The plane nearest to a place on screen, or -1. */
  pick(x: number, y: number, w: number, h: number, camera: PerspectiveCamera, reach = 10): number {
    const eye = camera.position;
    let [best, least] = [-1, reach];
    for (const i of this.ids) {
      const v = this.at(i, this.v)?.applyMatrix4(this.group.matrixWorld);
      // on this side of the globe?
      if (!v || v.dot(eye) < 1) continue;
      v.project(camera);
      const d = Math.hypot((v.x * 0.5 + 0.5) * w - x, (-v.y * 0.5 + 0.5) * h - y);
      if (d < least) [best, least] = [i, d];
    }
    return best;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.path.geometry.dispose();
    (this.path.material as LineBasicMaterial).dispose();
  }
}
