import { Color, GLSL3, Matrix4, Mesh, PlaneGeometry, ShaderMaterial, Vector3, type CubeTexture, type IUniform, type PerspectiveCamera } from 'three';
import { teffColor } from './localSky';
import { noiseVolume } from './noiseTexture';

export const FULLSCREEN_V = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Light rays traced backward from the camera past a black hole of radius 1 (Schwarzschild), through a disc of hot
 *  gas, out to the sky and the companion star. */
const HOLE_F = /* glsl */ `
#include <common>
precision highp sampler3D;
uniform sampler3D uNoise;
uniform mat4 uInvProj;
uniform mat4 uCamWorld;
uniform vec3 uCamPos;
uniform vec3 uStarDir;    // toward the companion star
uniform vec3 uStarColor;
uniform float uStarSize;  // its apparent radius (rad), 0: none
uniform float uDisc;      // 0: none, else brightness
uniform vec3 uHot, uCool;
uniform float uTime;
uniform samplerCube uSky;
uniform float uJet;       // beams of matter shot out along the axis
in vec2 vUv;
out vec4 fragColor;

const float R_IN = 3.0;
const float R_OUT = 13.0;

// the real sky around the hole
vec3 sky(vec3 d) {
  vec3 c = textureLod(uSky, d, 0.0).rgb;
  return c * 1.15;
}

vec3 companion(vec3 d) {
  if (uStarSize <= 0.0) return vec3(0.0);
  float a = acos(clamp(dot(d, uStarDir), -1.0, 1.0)) / uStarSize;
  float body = 1.0 - smoothstep(0.96, 1.02, a);
  float limb = sqrt(max(0.0, 1.0 - a * a));
  vec3 c = mix(uStarColor, vec3(1.0), 0.6 * limb) * (0.65 + 0.35 * limb) * body;
  return c * 1.3 + uStarColor * (0.5 * exp(-max(a - 1.0, 0.0) * 1.6) + 0.1 / (1.0 + a * a * 0.4)) * (1.0 - body);
}

// gas crossing the disc plane at p, seen along v
vec4 disc(vec3 p, vec3 v) {
  float r = length(p.xz);
  float a = atan(p.z, p.x);
  float omega = 2.4 * pow(r, -1.5);
  float glow = 0.0;
  // two copies of the swirl fade in and out in turn, so that it never winds up
  for (int k = 0; k < 2; k++) {
    float ph = fract(uTime * 0.045 + 0.5 * float(k));
    float turn = a - omega * (ph - 0.5) * 22.0;
    vec3 q = vec3(cos(turn) * 0.3, sin(turn) * 0.3, r * 0.24 + float(k) * 0.37);
    float s = texture(uNoise, q).r * 0.6 + texture(uNoise, vec3(q.xy * 0.8, r * 0.9)).g * 0.4;
    glow += (1.0 - abs(2.0 * ph - 1.0)) * smoothstep(0.22, 0.95, s);
  }
  float inner = smoothstep(R_IN, R_IN + 0.5, r);
  float outer = 1.0 - smoothstep(R_OUT * 0.55, R_OUT, r);
  float heat = pow(R_IN / r, 1.6);
  // brighter where the gas comes toward us, dimmer where it moves away
  float beta = sqrt(0.5 / max(r - 1.0, 0.5));
  vec3 flow = normalize(vec3(-p.z, 0.0, p.x));
  float g = sqrt(max(0.05, 1.0 - 1.5 / r)) / (1.0 + beta * dot(flow, v));
  float shine = g * g * g;
  vec3 c = mix(uCool, uHot, clamp(heat * g * 1.25, 0.0, 1.0));
  float dens = inner * outer * (0.18 + 1.25 * glow);
  return vec4(c * dens * heat * shine * 3.4 * uDisc, clamp(dens * 0.95, 0.0, 0.96) * min(1.0, uDisc * 1.5));
}

void main() {
  vec4 e = uInvProj * vec4(vUv, 1.0, 1.0);
  vec3 v = normalize(mat3(uCamWorld) * (e.xyz / e.w));
  vec3 p = uCamPos;
  // someone hovering here sees space squeezed: close to the edge the whole sky shrinks to a disc overhead
  float r0 = length(p);
  float hold = sqrt(max(1e-4, 1.0 - 1.0 / r0)); // how much slower time runs here
  vec3 up = p / r0;
  float rad = dot(v, up);
  v = normalize(up * rad + (v - up * rad) / hold);
  // far away space is flat: jump to where it matters
  float far = 34.0;
  float b = dot(p, v);
  float c0 = dot(p, p) - far * far;
  vec3 col = vec3(0.0);
  float clear = 1.0;
  bool lost = false;
  bool near = true;
  if (c0 > 0.0) {
    float q = b * b - c0;
    if (q <= 0.0 || b > 0.0) near = false;
    else p += v * (-b - sqrt(q));
  }
  if (near) {
    vec3 L = cross(p, v);
    float h2 = dot(L, L);
    for (int i = 0; i < 190; i++) {
      float r2 = dot(p, p);
      float r = sqrt(r2);
      if (r < 1.0) { lost = true; break; }
      if (r > far * 1.01 && dot(p, v) > 0.0) break;
      float dt = clamp((r - 0.9) * 0.13, 0.025, 2.2);
      // land on the disc rather than step over its thin inner edge
      vec3 a1 = -1.5 * h2 * p / (r2 * r2 * r);
      vec3 vm = v + a1 * dt * 0.5;
      vec3 pn = p + vm * dt;
      float rn2 = dot(pn, pn);
      v = vm - 1.5 * h2 * pn / (rn2 * rn2 * sqrt(rn2)) * dt * 0.5;
      if (uDisc > 0.0 && p.y * pn.y < 0.0) {
        vec3 hit = mix(p, pn, p.y / (p.y - pn.y));
        float rh = length(hit);
        if (rh > R_IN && rh < R_OUT) {
          vec4 g = disc(hit, normalize(vm));
          col += clear * g.rgb;
          clear *= 1.0 - g.a;
          if (clear < 0.02) break;
        }
      }
      if (uJet > 0.0) {
        vec3 m = 0.5 * (p + pn);
        float y = abs(m.y);
        float w = 0.16 + 0.085 * y;
        float d2 = dot(m.xz, m.xz) / (w * w);
        if (d2 < 9.0 && y > 1.0) {
          float knots = 0.7 + 0.45 * sin(y * 1.3 - uTime * 6.0) * sin(y * 0.47 - uTime * 2.1);
          col += clear * vec3(0.5, 0.66, 1.0) * (uJet * 0.42 * exp(-d2) * exp(-y * 0.085) * knots * dt * smoothstep(1.0, 2.2, y) / (0.6 + 0.25 * y));
        }
      }
      p = pn;
    }
  }
  if (!lost) {
    v = normalize(v);
    vec3 s = companion(v);
    col += clear * (s + sky(v) * min(2.5, 1.0 / hold) * (1.0 - clamp(max(s.r, s.b), 0.0, 1.0)));
  }
  col = col / (1.0 + 0.35 * max(col.r, max(col.g, col.b)));
  fragColor = vec4(min(col * 1.18, vec3(1.0)), 1.0);
}
`;

/** A black hole of radius 1 at the origin, drawn over the whole picture. */
export class HoleMesh {
  readonly mesh: Mesh;
  readonly uniforms: Record<string, IUniform>;

  constructor(sky: CubeTexture, opts: { giant?: boolean; disc?: number; companionK?: number } = {}) {
    const { giant, companionK } = opts;
    this.uniforms = {
      uNoise: { value: noiseVolume() },
      uInvProj: { value: new Matrix4() },
      uCamWorld: { value: new Matrix4() },
      uCamPos: { value: new Vector3() },
      uStarDir: { value: new Vector3(0, 0, -1) },
      uStarColor: { value: teffColor(companionK ?? null) },
      uStarSize: { value: companionK ? (companionK > 20000 ? 0.16 : 0.1) : 0 },
      uDisc: { value: opts.disc ?? 0 },
      uJet: { value: 0 },
      uHot: { value: giant ? new Color(1, 0.82, 0.5) : new Color(0.92, 0.95, 1) },
      uCool: { value: giant ? new Color(0.85, 0.24, 0.05) : new Color(1, 0.4, 0.12) },
      uTime: { value: 0 },
      uSky: { value: sky },
    };
    this.mesh = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({ glslVersion: GLSL3, vertexShader: FULLSCREEN_V, fragmentShader: HOLE_F, depthTest: false, depthWrite: false, uniforms: this.uniforms }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
  }

  update(cam: PerspectiveCamera, time: number): void {
    seeFrom(this.uniforms, cam);
    this.uniforms.uTime.value = time;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}

/** Tell a ray tracer where the camera is. */
export function seeFrom(u: Record<string, IUniform>, cam: PerspectiveCamera): void {
  cam.updateMatrixWorld();
  (u.uInvProj.value as Matrix4).copy(cam.projectionMatrixInverse);
  (u.uCamWorld.value as Matrix4).copy(cam.matrixWorld);
  (u.uCamPos.value as Vector3).copy(cam.position);
}
