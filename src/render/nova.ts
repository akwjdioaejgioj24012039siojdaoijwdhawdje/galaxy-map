import { AdditiveBlending, Mesh, PlaneGeometry, ShaderMaterial, Vector3, type PerspectiveCamera } from 'three';
import { novaMag } from '../core/stellarFate';

const RISE_S = 3;
const LASTS_S = 60;

/** How strong an explosion shines `s` seconds after it was set off: up in a few seconds, then slowly down. */
export const novaLight = (s: number): number => (s < 0 || s > LASTS_S ? 0 : s < RISE_S ? (s / RISE_S) ** 2 : Math.exp(-(s - RISE_S) / 16) * (1 - (s / LASTS_S) ** 4));

/** An exploding star as it looks from far away in the galaxy: a point too bright to look at. */
export class Nova {
  readonly mesh: Mesh;
  private readonly at = new Vector3();
  private age = Infinity;
  private readonly u = { uPlace: { value: new Vector3() }, uSize: { value: 0 }, uAspect: { value: 1 }, uLight: { value: 0 } };

  constructor() {
    this.mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      uniforms: this.u, transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending,
      vertexShader: /* glsl */ `
uniform vec3 uPlace; // on screen
uniform float uSize, uAspect;
varying vec2 vP;
void main() {
  vP = position.xy;
  gl_Position = vec4(uPlace.xy + position.xy * uSize * vec2(1.0 / uAspect, 1.0), 0.0, 1.0);
}`,
      fragmentShader: /* glsl */ `
uniform float uLight;
varying vec2 vP;
void main() {
  float r = length(vP);
  float fade = max(0.0, 1.0 - r);
  float core = exp(-r * r * 900.0) * 3.0 + 0.012 / (r * r + 0.004);
  float rays = 0.0055 / (abs(vP.x) + 0.006) * exp(-abs(vP.y) * 5.0) + 0.0055 / (abs(vP.y) + 0.006) * exp(-abs(vP.x) * 5.0);
  vec3 tint = mix(vec3(0.62, 0.78, 1.0), vec3(1.0, 0.72, 0.45), (1.0 - smoothstep(0.1, 0.6, uLight)) * 0.7);
  float a = (core + rays * 0.5 + 0.22 * exp(-r * 5.0)) * fade * fade * uLight;
  gl_FragColor = vec4(mix(tint, vec3(1.0), min(1.0, a)) * a, 1.0);
}`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 6;
  }

  /** Set one off. */
  light(at: Vector3): void {
    this.at.copy(at);
    this.age = 0;
  }

  update(camera: PerspectiveCamera, dt: number): void {
    this.age += dt;
    const light = novaLight(this.age);
    this.mesh.visible = light > 0.003;
    if (!this.mesh.visible) return;
    const p = this.u.uPlace.value.copy(this.at).applyMatrix4(camera.matrixWorldInverse);
    if (p.z >= 0) {
      this.mesh.visible = false;
      return;
    }
    p.applyMatrix4(camera.projectionMatrix);
    this.u.uAspect.value = camera.aspect;
    this.u.uLight.value = light;
    this.u.uSize.value = Math.min(1.3, Math.max(0.12, 0.55 - 0.05 * novaMag(camera.position.distanceTo(this.at)))) * (0.4 + 0.6 * light);
  }
}
