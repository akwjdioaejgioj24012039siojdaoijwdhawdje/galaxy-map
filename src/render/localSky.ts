import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Mesh,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  SphereGeometry,
} from 'three';
import { bpRpToRGB } from '../core/starColor';
import { bpRpFromTeff } from '../gen/sectors';
import { mulberry32 } from '../gen/rng';
import { NOISE_GLSL } from './planetMaterial';

/** Display colour of a star of effective temperature `teff` (white when unknown); same ramp as the map. */
export function teffColor(teff: number | null): Color {
  const [r, g, b] = bpRpToRGB(teff !== null && Number.isFinite(teff) && teff > 0 ? bpRpFromTeff(teff) : null);
  return new Color(r, g, b);
}

/** Light colour for planets lit by that star: the star colour, softened toward white. */
export function lightColor(teff: number | null): Color {
  const c = teffColor(teff);
  return new Color(1, 1, 1).lerp(c, 0.65);
}

const HEAD_V = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_vertex>
`;
const HEAD_F = /* glsl */ `
#include <common>
#include <logdepthbuf_pars_fragment>
`;

const SKY_POINTS_V = /* glsl */ `
${HEAD_V}
attribute float size;
attribute vec3 color;
uniform float uPixelRatio;
varying vec3 vColor;
void main() {
  vColor = color;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = size * uPixelRatio;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;
const SKY_POINTS_F = /* glsl */ `
${HEAD_F}
varying vec3 vColor;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  gl_FragColor = vec4(vColor * exp(-r2 * 5.0), 1.0);
  #include <logdepthbuf_fragment>
}
`;

const BAND_V = /* glsl */ `
${HEAD_V}
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  #include <logdepthbuf_vertex>
}
`;
const BAND_F = /* glsl */ `
${HEAD_F}
varying vec3 vDir;
${NOISE_GLSL}
void main() {
  vec3 d = normalize(vDir);
  // scene axes: Y = galactic north, +X = toward the Galactic Centre
  float band = exp(-sq(d.y / (0.1 + 0.05 * (1.0 - d.x))));
  float n = fbm(d * 5.0, 5);
  float dust = smoothstep(-0.1, 0.4, fbm(d * 9.0 + 3.0, 4)) * exp(-sq(d.y / 0.04));
  float core = 0.6 + 0.8 * smoothstep(-0.2, 1.0, d.x);
  vec3 col = mix(vec3(0.55, 0.62, 0.85), vec3(1.0, 0.85, 0.65), smoothstep(0.3, 1.0, d.x));
  float a = band * core * (0.55 + 0.45 * n) * (1.0 - 0.7 * dust);
  gl_FragColor = vec4(col * a * 0.07, 1.0);
  #include <logdepthbuf_fragment>
}
`;

/** Background for local (system/planet) views: a deterministic star field concentrated along the
 *  galactic plane plus a faint Milky Way band. Purely decorative (not real stars). */
export function createLocalSky(radius: number, pixelRatio: number): Group {
  const g = new Group();
  const r = mulberry32(0x5ca1ab1e);
  const n = 7000;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const size = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let x: number, y: number, z: number;
    const u = r() * 2 - 1;
    const phi = r() * Math.PI * 2;
    if (r() < 0.55) {
      // near the galactic plane
      y = (r() + r() + r() - 1.5) * 0.18;
    } else {
      y = u;
    }
    const s = Math.sqrt(Math.max(0, 1 - y * y));
    x = s * Math.cos(phi);
    z = s * Math.sin(phi);
    pos.set([x * radius, y * radius, z * radius], i * 3);
    const m = r();
    const b = 0.18 + 0.8 * m ** 6;
    const [cr, cg, cb] = bpRpToRGB(-0.2 + r() * 2.6);
    col.set([cr * b, cg * b, cb * b], i * 3);
    size[i] = 1.2 + 3.2 * m ** 8;
  }
  const geom = new BufferGeometry();
  geom.setAttribute('position', new BufferAttribute(pos, 3));
  geom.setAttribute('color', new BufferAttribute(col, 3));
  geom.setAttribute('size', new BufferAttribute(size, 1));
  const pts = new Points(
    geom,
    new ShaderMaterial({
      vertexShader: SKY_POINTS_V,
      fragmentShader: SKY_POINTS_F,
      uniforms: { uPixelRatio: { value: pixelRatio } },
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
    }),
  );
  pts.frustumCulled = false;
  const band = new Mesh(
    new SphereGeometry(radius * 1.02, 48, 24),
    new ShaderMaterial({ vertexShader: BAND_V, fragmentShader: BAND_F, side: BackSide, depthWrite: false }),
  );
  band.renderOrder = -2;
  pts.renderOrder = -1;
  g.add(band, pts);
  return g;
}

const STAR_CORE_F = /* glsl */ `
${HEAD_F}
uniform vec3 uColor;
uniform float uTime;
uniform float uPale; // how white its middle is
varying vec3 vObj;
varying vec3 vNormalW;
varying vec3 vPosW;
${NOISE_GLSL}
void main() {
  vec3 V = normalize(cameraPosition - vPosW);
  float mu = max(dot(normalize(vNormalW), V), 0.0);
  float gran = fbm(vObj * 9.0 + vec3(0.0, uTime * 0.03, 0.0), 4);
  float spots = smoothstep(0.35, 0.6, fbm(vObj * 2.5 + 11.0 + uTime * 0.005, 3));
  vec3 c = mix(uColor, vec3(1.0), uPale * mu) * (0.85 + 0.3 * gran) * (1.0 - 0.35 * spots);
  c *= 0.55 + 0.45 * pow(mu, 0.5); // limb darkening
  gl_FragColor = vec4(min(c * 1.25, vec3(1.0)), 1.0);
  #include <logdepthbuf_fragment>
}
`;
const STAR_CORE_V = /* glsl */ `
${HEAD_V}
varying vec3 vObj;
varying vec3 vNormalW;
varying vec3 vPosW;
void main() {
  vObj = normalize(position);
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vPosW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
  #include <logdepthbuf_vertex>
}
`;
const CORONA_V = /* glsl */ `
${HEAD_V}
uniform float uSize;
varying vec2 vP;
void main() {
  vP = position.xy;
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += position.xy * uSize;
  gl_Position = projectionMatrix * mv;
  #include <logdepthbuf_vertex>
}
`;
const CORONA_F = /* glsl */ `
${HEAD_F}
uniform vec3 uColor;
uniform float uTime;
uniform float uCore; // core radius as a fraction of the quad half-size
varying vec2 vP;
${NOISE_GLSL}
void main() {
  float r = length(vP);
  if (r > 1.0) discard;
  float a = atan(vP.y, vP.x);
  float x = max(r - uCore, 0.0) / (1.0 - uCore);
  float glow = exp(-x * 7.0) * 0.9 + exp(-x * 2.2) * 0.25;
  float rays = snoise(vec3(cos(a) * 3.0, sin(a) * 3.0, uTime * 0.04)) * 0.5 + 0.5;
  rays = pow(max(rays, 0.0), 3.0) * exp(-x * 3.0) * 0.6;
  float fade = (1.0 - smoothstep(0.7, 1.0, r));
  vec3 c = mix(uColor, vec3(1.0), exp(-x * 10.0) * 0.6) * (glow + rays) * fade;
  gl_FragColor = vec4(c, 1.0);
  #include <logdepthbuf_fragment>
}
`;

/** A star: limb-darkened granulated sphere plus a camera-facing corona glow. */
export class StarGlow {
  readonly group = new Group();
  private readonly uniforms = { uColor: { value: new Color() }, uTime: { value: 0 }, uPale: { value: 0.55 } };
  private readonly core: Mesh;
  private readonly corona: Mesh;

  constructor(color: Color, coreRadius: number, coronaRadius: number, withCore = true) {
    this.uniforms.uColor.value.copy(color);
    this.core = new Mesh(
      new SphereGeometry(1, 48, 24),
      new ShaderMaterial({ vertexShader: STAR_CORE_V, fragmentShader: STAR_CORE_F, uniforms: this.uniforms }),
    );
    this.core.scale.setScalar(coreRadius);
    this.core.visible = withCore;
    this.corona = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        vertexShader: CORONA_V,
        fragmentShader: CORONA_F,
        uniforms: { ...this.uniforms, uSize: { value: coronaRadius }, uCore: { value: (coreRadius / coronaRadius) * 0.9 } },
        blending: AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.corona.frustumCulled = false;
    this.corona.renderOrder = 1;
    this.group.add(this.core, this.corona);
  }

  update(time: number): void {
    this.uniforms.uTime.value = time;
  }

  /** Change its colour and size. */
  set(color: Color, coreRadius: number, coronaRadius: number, pale = 0.55): void {
    this.uniforms.uPale.value = pale;
    this.uniforms.uColor.value.copy(color);
    this.core.scale.setScalar(coreRadius);
    const u = (this.corona.material as ShaderMaterial).uniforms;
    u.uSize.value = coronaRadius;
    u.uCore.value = (coreRadius / coronaRadius) * 0.9;
  }

  dispose(): void {
    for (const m of [this.core, this.corona]) {
      m.geometry.dispose();
      (m.material as ShaderMaterial).dispose();
    }
  }
}

/** Dispose every geometry/material under `root`. */
export function disposeTree(root: Group): void {
  root.traverse((o) => {
    const m = o as Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as ShaderMaterial | ShaderMaterial[] | undefined;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else mat?.dispose();
  });
}
