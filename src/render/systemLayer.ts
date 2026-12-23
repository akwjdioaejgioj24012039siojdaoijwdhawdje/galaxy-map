import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial, type Ray } from 'three';
import type { SystemRecord } from '../data/systems';
import { driftOf, storeSpeed } from '../core/time';
import { ConePick } from './pickCone';

/** Exoplanet hosts that are not HYG stars: faint ring markers, shown within VISIBLE_PC of the camera
 *  (fading out beyond 25% of that), and always for the selected one, so they can be seen, hovered and clicked. */
export const VISIBLE_PC = 200;

const vertexShader = /* glsl */ `
#include <common>
attribute float aSys;
uniform float uVisible;
uniform float uSelected;
uniform float uPixelRatio;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float d = length(mv.xyz);
  bool sel = abs(aSys - uSelected) < 0.5;
  vAlpha = sel ? 1.0 : 0.4 * (1.0 - smoothstep(uVisible * 0.25, uVisible, d));
  gl_PointSize = vAlpha > 0.0 ? 9.0 * uPixelRatio : 0.0;
  gl_Position = projectionMatrix * mv;
}
`;

const fragmentShader = /* glsl */ `
#include <common>
varying float vAlpha;
void main() {
  float r = length(gl_PointCoord * 2.0 - 1.0);
  float ring = smoothstep(0.6, 0.72, r) * (1.0 - smoothstep(0.86, 1.0, r));
  if (ring <= 0.0) discard;
  gl_FragColor = vec4(0.56, 0.71, 1.0, vAlpha * ring);
}
`;

/** Marker alpha at distance `d` from the camera (the vertex shader's fade, mirrored for picking). */
export function markerAlpha(d: number, selected = false): number {
  if (selected) return 1;
  const lo = VISIBLE_PC * 0.25;
  const t = Math.min(1, Math.max(0, (d - lo) / (VISIBLE_PC - lo)));
  return 0.4 * (1 - t * t * (3 - 2 * t));
}

/** Below this alpha a marker is invisible and must not be pickable. */
export const MIN_PICK_ALPHA = 0.02;

export class SystemLayer {
  readonly points: Points;
  private readonly material: ShaderMaterial;
  /** systems.json indices drawn here */
  private readonly ids: number[];
  private readonly pos: Float32Array;

  constructor(systems: readonly SystemRecord[], pixelRatio = 1) {
    this.ids = [];
    systems.forEach((s, i) => {
      if (s.hyg === null && i !== 0) this.ids.push(i);
    });
    const n = this.ids.length;
    this.pos = new Float32Array(n * 3);
    const sys = new Float32Array(n);
    this.ids.forEach((si, k) => {
      this.pos.set(systems[si].pos, k * 3);
      sys[k] = si;
    });
    const geom = new BufferGeometry();
    geom.setAttribute('position', new BufferAttribute(this.pos, 3));
    geom.setAttribute('aSys', new BufferAttribute(sys, 1));
    this.material = new ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: { uVisible: { value: VISIBLE_PC }, uSelected: { value: -1 }, uPixelRatio: { value: pixelRatio } },
      blending: AdditiveBlending,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.points = new Points(geom, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  /** Put the markers where their stars are at the chosen time. */
  moveTo(systems: readonly SystemRecord[]): void {
    this.ids.forEach((si, k) => {
      const { pos, v } = systems[si];
      const vel = v && Float32Array.from(v, storeSpeed);
      for (let c = 0; c < 3; c++) this.pos[k * 3 + c] = pos[c] + driftOf(vel, c);
    });
    this.points.geometry.attributes.position.needsUpdate = true;
  }

  get count(): number {
    return this.ids.length;
  }

  setPixelRatio(pr: number): void {
    this.material.uniforms.uPixelRatio.value = pr;
  }

  /** Always show this system's marker (systems.json index), or none with -1. */
  setSelected(systemIndex: number): void {
    this.material.uniforms.uSelected.value = systemIndex;
  }

  /** systems.json index of the shown marker in the cone around the ray (nearest the camera first), or -1. */
  pick(ray: Ray, maxAngle: number): number {
    const cone = new ConePick(ray, maxAngle);
    const sel = this.material.uniforms.uSelected.value as number;
    const o = ray.origin;
    let best = -1;
    for (let k = 0; k < this.ids.length; k++) {
      const x = this.pos[k * 3];
      const y = this.pos[k * 3 + 1];
      const z = this.pos[k * 3 + 2];
      const d2 = (x - o.x) ** 2 + (y - o.y) ** 2 + (z - o.z) ** 2;
      if (markerAlpha(Math.sqrt(d2), this.ids[k] === sel) < MIN_PICK_ALPHA) continue;
      // markers have no magnitude: rank as equally bright sources, so the nearest one wins
      if (cone.offer(x, y, z, 0, Infinity)) best = this.ids[k];
    }
    return best;
  }
}
