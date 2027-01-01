import { Mesh, PlaneGeometry, Vector3, type ShaderMaterial } from 'three';

/** The Death Star low in the sky over the Earth: one flat square, on which a ball is drawn. It is there for fun, so it is drawn larger than it
 *  would look from its place 40,000 km away. */

/** towards it, from north, clockwise */
export const STATION_AT = (-38 * Math.PI) / 180;
const HIGH = (8 * Math.PI) / 180;
const SIZE = Math.tan((4.6 * Math.PI) / 180); // its radius

export const STATION_V = /* glsl */ `
varying vec2 vAt;
void main() {
  vAt = position.xy * 2.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
/** needs `uSun`, the way to the sun, x east, y up, z south */
export const STATION_F = /* glsl */ `
uniform vec3 uSun, uRight, uBack;
uniform float uHigh; // 1: above the air
varying vec2 vAt;
float die(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  float r = length(vAt), e = fwidth(r) * 1.2;
  float cover = 1.0 - smoothstep(1.0 - e, 1.0, r);
  if (cover <= 0.0) discard;
  vec3 n = vec3(vAt, sqrt(max(0.0, 1.0 - r * r)));
  // rows of plates, in two sizes; too small to see, they run together
  vec2 at = vec2(atan(n.x, n.z), asin(clamp(n.y, -1.0, 1.0)));
  float fine = clamp(0.012 / max(e, 1e-4), 0.0, 1.0);
  vec2 a = floor(at * vec2(9.0, 14.0)), b = floor(at * vec2(34.0, 46.0) + die(a) * 7.0);
  vec3 col = vec3(0.47, 0.49, 0.52) * (0.86 + 0.2 * die(a) + 0.26 * fine * (die(b) - 0.5));
  // the trench round the middle
  float trench = 1.0 - smoothstep(0.018, 0.018 + e, abs(n.y));
  col *= 1.0 - 0.72 * trench;
  // the hollow
  vec3 aim = normalize(vec3(-0.34, 0.46, 0.82));
  float off = acos(clamp(dot(n, aim), -1.0, 1.0));
  float hollow = 1.0 - smoothstep(0.36 - e, 0.36, off);
  vec3 face = normalize(mix(n, normalize(aim * 2.2 - n * 1.5), hollow));
  col *= 1.0 - 0.22 * hollow + 0.5 * hollow * (1.0 - smoothstep(0.02, 0.05, off)) - 0.35 * (smoothstep(0.35, 0.37, off) - smoothstep(0.37, 0.39, off));
  vec3 up = cross(uBack, uRight);
  vec3 sun = vec3(dot(uSun, uRight), dot(uSun, up), dot(uSun, uBack));
  float lit = smoothstep(-0.04, 0.22, dot(face, sun)) * max(0.25, dot(face, sun) * 1.1);
  float day = smoothstep(-0.16, 0.12, uSun.y);
  vec3 c = col * (lit * vec3(1.5, 1.42, 1.3) + vec3(0.012, 0.014, 0.018));
  // windows on the side in the dark
  c += vec3(1.0, 0.86, 0.6) * step(0.93, die(b + 3.0)) * (0.25 + 0.75 * fine) * (1.0 - smoothstep(0.0, 0.2, lit)) * 0.5 * (1.0 - hollow);
  // by day the blue of the air lies over it
  float air = day * (0.58 - 0.12 * n.y) * (1.0 - uHigh);
  c = mix(c, vec3(0.33, 0.5, 0.72), air);
  gl_FragColor = vec4(pow(c, vec3(1.0 / 2.2)), cover);
}
`;

export const stationDir = (): Vector3 => new Vector3(Math.sin(STATION_AT) * Math.cos(HIGH), Math.sin(HIGH), -Math.cos(STATION_AT) * Math.cos(HIGH));

export function stationInSky(mat: ShaderMaterial): Mesh {
  const m = new Mesh(new PlaneGeometry(1, 1), mat);
  const d = stationDir();
  m.position.copy(d).multiplyScalar(600);
  m.scale.setScalar(1200 * SIZE);
  m.lookAt(0, 0, 0);
  m.updateMatrixWorld();
  m.matrixWorld.extractBasis(mat.uniforms.uRight.value as Vector3, new Vector3(), mat.uniforms.uBack.value as Vector3);
  (mat.uniforms.uRight.value as Vector3).normalize();
  (mat.uniforms.uBack.value as Vector3).normalize();
  m.renderOrder = 11; // over the air, which would hide it by day
  return m;
}
