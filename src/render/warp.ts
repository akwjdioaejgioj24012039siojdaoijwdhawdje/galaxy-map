import { AdditiveBlending, BufferAttribute, BufferGeometry, LineSegments, ShaderMaterial, type PerspectiveCamera } from 'three';
import { mulberry32 } from '../gen/rng';

const COUNT = 1100;
/** Length of the tunnel of streaks around the camera, in its own units (it is drawn on top of everything). */
const DEPTH = 40;

const vertexShader = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
attribute vec4 seed; // angle, radius, place along the tunnel, brightness
attribute float end; // 0: front of the streak, 1: its tail
uniform float uAmount;
uniform float uTravel;
varying vec4 vColor;
void main() {
  float along = fract(seed.z + uTravel * (0.7 + 0.6 * seed.w));
  float z = -${DEPTH.toFixed(1)} * (1.0 - along);
  float len = 0.05 + 9.0 * uAmount * uAmount * (0.4 + seed.w);
  float r = 0.9 + 11.0 * seed.y * seed.y;
  vec3 p = vec3(cos(seed.x) * r, sin(seed.x) * r, min(z - end * len, -0.05));
  vec3 tint = seed.w > 0.75 ? vec3(1.0, 0.84, 0.66) : mix(vec3(0.55, 0.72, 1.0), vec3(1.0), seed.w);
  float a = uAmount * (0.25 + 0.75 * seed.w) * smoothstep(0.0, 0.25, along) * (1.0 - end);
  vColor = vec4(tint, a);
  gl_Position = projectionMatrix * vec4(p, 1.0);
  #include <logdepthbuf_vertex>
}
`;
const fragmentShader = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
varying vec4 vColor;
void main() {
  gl_FragColor = vColor;
  #include <logdepthbuf_fragment>
}
`;

/** Streaks of light that rush past during a jump between stars. */
export class Warp {
  readonly lines: LineSegments;
  private readonly material: ShaderMaterial;
  private travel = 0;

  constructor() {
    const rand = mulberry32(0x3a7b);
    const seed = new Float32Array(COUNT * 8);
    const end = new Float32Array(COUNT * 2);
    for (let i = 0; i < COUNT; i++) {
      const s = [rand() * Math.PI * 2, rand(), rand(), rand()];
      seed.set(s, i * 8);
      seed.set(s, i * 8 + 4);
      end[i * 2 + 1] = 1;
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(COUNT * 6), 3));
    g.setAttribute('seed', new BufferAttribute(seed, 4));
    g.setAttribute('end', new BufferAttribute(end, 1));
    this.material = new ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: { uAmount: { value: 0 }, uTravel: { value: 0 } },
      blending: AdditiveBlending,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.lines = new LineSegments(g, this.material);
    this.lines.frustumCulled = false; // the shader places the streaks in front of the camera
    this.lines.visible = false;
    this.lines.renderOrder = 10;
  }

  /** `amount`: 0 none .. 1 full speed. The view also widens with it. */
  update(camera: PerspectiveCamera, baseFov: number, amount: number, dt: number): void {
    this.lines.visible = amount > 0.01;
    this.travel += Math.min(dt, 0.1) * (0.15 + 1.5 * amount);
    this.material.uniforms.uAmount.value = amount;
    this.material.uniforms.uTravel.value = this.travel;
    const fov = baseFov + 24 * amount;
    if (Math.abs(camera.fov - fov) > 0.001) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }
}
