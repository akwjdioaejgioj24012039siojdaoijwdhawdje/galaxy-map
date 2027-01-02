import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, LineSegments, Points, ShaderMaterial, Vector3, type PerspectiveCamera } from 'three';

/** 0..1, slow at both ends. */
export const ease = (x: number): number => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};

export interface Tag {
  at: Vector3;
  text: string;
  /** a second, quieter part */
  more?: string;
  size?: number;
  /** 0..1 */
  show: number;
  ring?: boolean;
  color?: string;
  /** a dot of this many pixels at the spot */
  dot?: number;
  /** centred under the spot, not beside it */
  under?: boolean;
  /** the name of a land: written over the middle of it, and only while all of it fits on the ball */
  across?: boolean;
}

/** Names written over a show. Those earlier in the list win where two would cover each other. */
export class Tags {
  private readonly canvas = document.createElement('canvas');
  private readonly v = new Vector3();
  private shown = 0;
  list: Tag[] = [];
  /** how big the ball is that `across` names lie on, its middle at 0, 0, 0 */
  ball = 1;

  constructor() {
    this.canvas.className = 'sky-names';
    document.body.append(this.canvas);
  }

  add(text: string, at = new Vector3(), more: Omit<Partial<Tag>, 'at' | 'text'> = {}): Tag {
    const t: Tag = { at, text, show: 1, ...more };
    this.list.push(t);
    return t;
  }

  draw(camera: PerspectiveCamera): void {
    const [w, h] = [innerWidth, innerHeight];
    const k = Math.min(2, devicePixelRatio);
    const { canvas } = this;
    if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(h * k)) [canvas.width, canvas.height] = [Math.round(w * k), Math.round(h * k)];
    const c = canvas.getContext('2d')!;
    c.setTransform(k, 0, 0, k, 0, 0);
    c.clearRect(0, 0, w, h);
    c.textBaseline = 'middle';
    this.shown = Math.min(1, this.shown + 0.025); // comes in with the picture
    const taken: [number, number, number][] = [];
    const font = (px: number): string => `${px}px "Atkinson Hyperlegible Next Variable", "Atkinson Hyperlegible Next", sans-serif`;
    camera.updateMatrixWorld();
    const middle = this.v.set(0, 0, 0).project(camera);
    const [bx, by] = [(middle.x + 1) * 0.5 * w, (1 - middle.y) * 0.5 * h];
    const far = camera.position.length();
    const disc = far > this.ball ? (camera.projectionMatrix.elements[5] * h * 0.5 * this.ball) / Math.sqrt(far * far - this.ball ** 2) : Infinity;
    for (const t of this.list) {
      if (t.show < 0.03) continue;
      const p = this.v.copy(t.at).applyMatrix4(camera.matrixWorldInverse);
      if (p.z > -camera.near) continue;
      p.applyMatrix4(camera.projectionMatrix);
      const [x, y] = [(p.x + 1) * 0.5 * w, (1 - p.y) * 0.5 * h];
      if (x < -200 || x > w || y < 0 || y > h) continue;
      const size = t.size ?? 14;
      c.font = font(size);
      const first = c.measureText(t.text).width;
      c.font = font(size - 1);
      const long = first + (t.more ? 7 + c.measureText(t.more).width : 0);
      let [left, mid] = t.across ? [x - long / 2, y] : t.under ? [x - long / 2, y + 20] : [x + (t.ring ? 16 : 10), y];
      // whole at the right edge: it slides back over its dot
      const over = left + long + 6 - w;
      if (over > 0) [left, mid] = [Math.max(6, left - over), mid - (t.under ? 0 : Math.min(16, over))];
      const gone = t.more && x < 0 ? Math.max(0, 1 + x / 40) : 1;
      if (!gone) continue;
      if (t.across && Math.hypot(Math.abs(x - bx) + long / 2 + 4, Math.abs(y - by) + size / 2) > disc) continue;
      if (t.dot) {
        c.globalAlpha = t.show * this.shown;
        c.fillStyle = t.color ?? '#fff';
        c.beginPath();
        c.arc(x, y, t.dot, 0, 7);
        c.fill();
      }
      if (taken.some(([a, b, l]) => Math.abs(b - mid) < size + 4 && left < a + l + 10 && a < left + long + 10)) continue;
      taken.push([left, mid, long]);
      c.globalAlpha = t.show * this.shown * gone;
      // a dark edge, to be read over stars
      const write = (text: string, from: number): void => {
        c.strokeStyle = 'rgba(6, 8, 14, 0.75)';
        c.lineWidth = 4;
        c.lineJoin = 'round';
        c.strokeText(text, from, mid);
        c.fillText(text, from, mid);
      };
      if (t.ring) {
        c.strokeStyle = t.color ?? '#fff';
        c.lineWidth = 1.5;
        c.beginPath();
        c.arc(x, y, 9, 0, 7);
        c.stroke();
      }
      c.font = font(size);
      c.fillStyle = (!t.dot && t.color) || 'rgba(236, 238, 242, 0.95)';
      write(t.text, left);
      if (t.more) {
        c.font = font(size - 1);
        c.fillStyle = 'rgba(176, 182, 194, 0.95)';
        write(t.more, left + first + 7);
      }
    }
  }

  dispose(): void {
    this.canvas.remove();
  }
}

/** Straight lines between pairs of points; brightness can differ from end to end. */
export function lines(points: ArrayLike<number>, color: Color, bright?: ArrayLike<number>): LineSegments<BufferGeometry, ShaderMaterial> {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(Float32Array.from(points), 3));
  g.setAttribute('aBright', new BufferAttribute(bright ? Float32Array.from(bright) : new Float32Array(points.length / 3).fill(1), 1));
  const l = new LineSegments(g, new ShaderMaterial({
    vertexShader: /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute float aBright;
varying float vB;
void main() {
  vB = aBright;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}`,
    fragmentShader: /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
uniform vec3 uColor;
uniform float uShow;
varying float vB;
void main() {
  gl_FragColor = vec4(uColor * uShow * vB, 1.0);
  #include <logdepthbuf_fragment>
}`,
    uniforms: { uColor: { value: color }, uShow: { value: 1 } }, transparent: true, depthWrite: false, blending: AdditiveBlending,
  }));
  l.frustumCulled = false;
  return l;
}

/** Real stars, each as bright as it looks from where the camera is. Positions in pc, scaled by the group they are in. */
export function starPoints(pos: Float32Array, color: Float32Array, mag: Float32Array): Points<BufferGeometry, ShaderMaterial> {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('aColor', new BufferAttribute(color, 3));
  g.setAttribute('aMag', new BufferAttribute(mag, 1));
  const p = new Points(g, new ShaderMaterial({
    vertexShader: /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec3 aColor;
attribute float aMag;
uniform float uPc;    // scene units in a parsec
uniform float uPx;
uniform float uFloor; // no star gets fainter than this
uniform float uGain;
uniform float uReach; // stars within this many pc are lit, the others dim; 0: all lit
varying vec3 vC;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float pc = max(length(mv.xyz) / uPc, 0.01);
  float m = aMag + 5.0 * (log2(pc) * 0.30103 - 1.0);
  float b = max(pow(10.0, -0.2 * (m - 2.2)), uFloor);
  float lit = 1.0;
  float d = length(position);
  if (uReach > 0.0) {
    lit = 1.0 - smoothstep(uReach - 0.05, uReach + 0.05, d);
    float fresh = lit * exp(-max(uReach - d, 0.0) * 0.6);
    b = mix(b * 0.4, b * 1.1 + 0.1 + fresh * 1.1, lit);
  }
  gl_PointSize = clamp(1.7 + 3.1 * sqrt(b), 1.7, 15.0) * uPx;
  vC = mix(aColor, vec3(1.0), 0.15) * min(1.0, 0.25 + b * 0.75) * uGain * mix(0.6, 1.0, lit);
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}`,
    fragmentShader: /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec3 vC;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = dot(q, q);
  if (r > 1.0) discard;
  gl_FragColor = vec4(vC * exp(-r * 4.0) * 1.25, 1.0);
  #include <logdepthbuf_fragment>
}`,
    uniforms: { uPc: { value: 1 }, uPx: { value: Math.min(2, devicePixelRatio) }, uFloor: { value: 0 }, uGain: { value: 1 }, uReach: { value: 0 } },
    transparent: true, depthWrite: false, blending: AdditiveBlending,
  }));
  p.frustumCulled = false;
  return p;
}
