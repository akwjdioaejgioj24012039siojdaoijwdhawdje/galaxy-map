import { BackSide, CustomBlending, GLSL3, Mesh, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, SphereGeometry, Vector3, type PerspectiveCamera } from 'three';
import type { NebulaLook, SkyObject } from '../data/objects';
import { noiseVolume } from './noiseTexture';

/** Volume is drawn out to this many radii. */
const REACH = 1.35;

const vertexShader = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
out vec3 vP;
void main() {
  vP = position * ${REACH};
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}
`;

const fragmentShader = /* glsl */ `
#include <common>
precision highp sampler3D;
uniform sampler3D uNoise;
uniform vec3 uCam;      // camera, in nebula radii from its middle
uniform vec3 uInner, uOuter, uSeed;
uniform float uDust;
uniform float uCover; // how much it hides what is behind it
uniform int uShape;
in vec3 vP;
out vec4 fragColor;

float sq(float x) { return x * x; }

// density of glowing gas (x), of dust (y), and how far out the colour is (z)
vec3 gas(vec3 p) {
  float r = length(p);
  vec3 w = texture(uNoise, p * 0.23 + uSeed).rba - 0.5;
  vec3 q = p + w * 0.55;
  vec4 n = texture(uNoise, q * 0.42 + uSeed.yzx);
  float fine = texture(uNoise, q * 1.3 + uSeed.zxy).r - 0.5;
  float d = 0.0, out_ = r;
  if (uShape == 0) {
    d = max(0.0, (1.0 - smoothstep(0.25, 1.15, r + w.x * 0.9)) * 1.1 + (n.r - 0.5) * 1.9 + fine * 0.5 - 0.42);
    d *= 1.0 + 2.5 * exp(-r * r * 9.0);
  } else if (uShape == 1) {
    float s = r + w.y * 0.22;
    d = exp(-sq((s - 0.62) / 0.12)) * (0.15 + 1.9 * n.g * n.r) * (1.0 - 0.72 * sq(clamp(p.y / 0.75, -1.0, 1.0)));
    d += 0.35 * exp(-sq((s - 0.98) / 0.1)) * n.g * n.g + 0.05 * (1.0 - smoothstep(0.4, 0.66, r));
    out_ = (s - 0.45) * 2.2;
  } else if (uShape == 2) {
    float s = r + w.z * 0.35;
    float a = texture(uNoise, q * vec3(0.55, 0.3, 0.55) + uSeed).g;
    float c = texture(uNoise, q * 1.1 + 0.3).g;
    float patchy = smoothstep(0.35, 0.68, texture(uNoise, p * 0.3 + uSeed.yxz).b);
    float thread = (pow(max(a, 0.0), 11.0) * 9.0 + pow(max(c, 0.0), 12.0) * 6.0) * (0.12 + 1.3 * patchy);
    d = thread * smoothstep(0.35, 0.8, s) * (1.0 - smoothstep(0.92, 1.1, s)) + 0.14 * (1.0 - smoothstep(0.1, 0.8, s)) * n.r * n.r;
    out_ = smoothstep(0.05, 0.6, thread);
  } else if (uShape == 3) {
    float axis = abs(p.y) + 0.001;
    float wing = 0.16 + 0.75 * sqrt(axis);
    float side = length(p.xz) / wing;
    d = (exp(-sq((side - 0.62) / 0.3)) + 0.25 * exp(-side * side * 3.0)) * (0.35 + 1.2 * n.r) * (1.0 - smoothstep(0.55, 1.1, axis + w.x * 0.4));
    d += 1.4 * exp(-r * r * 30.0);
    out_ = axis * 1.2;
  } else {
    float s = r + w.x * 0.8;
    d = smoothstep(0.18, 0.55, s) * max(0.0, (1.0 - smoothstep(0.5, 1.15, s)) * 1.2 + (n.r - 0.5) * 1.9 + fine * 0.5 - 0.35);
    d += 0.1 * (1.0 - smoothstep(0.0, 0.5, s));
  }
  float edge = 1.0 - smoothstep(1.1, ${REACH.toFixed(2)}, r);
  float dust = uDust * smoothstep(0.52, 0.8, texture(uNoise, q * 0.6 + uSeed.zyx + 0.5).b + 0.12 * fine) * (1.0 - smoothstep(0.7, 1.2, r));
  return vec3(d * edge, dust, clamp(out_ + fine * 0.5, 0.0, 1.0));
}

void main() {
  vec3 dir = normalize(vP - uCam);
  float b = dot(uCam, dir);
  float disc = b * b - dot(uCam, uCam) + ${(REACH * REACH).toFixed(4)};
  if (disc <= 0.0) discard;
  float t0 = max(0.0, -b - sqrt(disc));
  float t1 = -b + sqrt(disc);
  const int STEPS = 40;
  float dt = (t1 - t0) / float(STEPS);
  float t = t0 + dt * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 col = vec3(0.0);
  float clear = 1.0;
  for (int i = 0; i < STEPS; i++) {
    vec3 g = gas(uCam + dir * t);
    vec3 c = mix(uInner, uOuter, smoothstep(0.1, 0.85, g.z));
    col += clear * c * g.x * dt * 0.62;
    clear *= exp(-(g.x * 0.35 + g.y * 5.5) * dt);
    t += dt;
  }
  // bright gas keeps its colour instead of going white
  float most = max(max(col.r, col.g), max(col.b, 1e-4));
  col = mix(1.0 - exp(-col * 1.5), col * (1.0 - exp(-most * 1.5)) / most, 0.75);
  fragColor = vec4(col, (1.0 - clear) * uCover);
}
`;

const SHAPES: Record<NebulaLook['shape'], number> = { cloud: 0, shell: 1, filaments: 2, bipolar: 3, hollow: 4 };

/** A nebula as a glowing volume at its true place and size, which can be flown around and into. Its detail is invented. */
export class Nebula {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  private readonly radius: number;

  constructor(o: SkyObject, index: number) {
    const look = o.look!;
    this.radius = o.radiusPc!;
    this.material = new ShaderMaterial({
      glslVersion: GLSL3,
      vertexShader,
      fragmentShader,
      uniforms: {
        uNoise: { value: noiseVolume() },
        uCam: { value: new Vector3() },
        uInner: { value: new Vector3(...look.inner) },
        uOuter: { value: new Vector3(...look.outer) },
        uSeed: { value: new Vector3(index * 0.137, index * 0.311, index * 0.523) },
        uDust: { value: look.dust ?? 0 },
        uCover: { value: 1 },
        uShape: { value: SHAPES[look.shape] },
      },
      side: BackSide,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
    });
    this.mesh = new Mesh(new SphereGeometry(1, 32, 16), this.material);
    this.mesh.position.set(...o.pos);
    this.mesh.scale.setScalar(this.radius * REACH);
    this.mesh.renderOrder = 4;
  }

  update(camera: PerspectiveCamera, height: number): void {
    const d = camera.position.distanceTo(this.mesh.position);
    // under about 2 pixels there is nothing to see
    this.mesh.visible = (this.radius / Math.max(d, 1e-9)) * height > 1.5;
    // from far away its dust would look like a hole in the Milky Way, so there it only adds light
    const t = Math.min(1, Math.max(0, (this.radius / Math.max(d, 1e-9) - 0.03) / 0.12));
    this.material.uniforms.uCover.value = 0.15 + 0.85 * t * t * (3 - 2 * t);
    (this.material.uniforms.uCam.value as Vector3).copy(camera.position).sub(this.mesh.position).divideScalar(this.radius);
  }
}
