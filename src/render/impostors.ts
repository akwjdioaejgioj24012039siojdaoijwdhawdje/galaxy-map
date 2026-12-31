import { BufferAttribute, BufferGeometry, DoubleSide, LinearFilter, LinearMipmapLinearFilter, Mesh, NoBlending, OrthographicCamera, Scene, ShaderMaterial, WebGLRenderTarget, type Texture, type WebGLRenderer } from 'three';
import { leafSheet } from './leaves';

/** Sides from which each plant is drawn. */
export const SIDES = 8;
const [CELL_W, CELL_H] = [128, 256];

const BAKE_V = /* glsl */ `
attribute vec4 aColor;
attribute vec4 aLeaf;
varying vec3 vLeaf;
varying vec3 vN;
varying vec4 vColor;
void main() {
  vN = normal;
  vColor = aColor;
  vLeaf = aLeaf.xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const BAKE_F = /* glsl */ `
uniform vec3 uToward;
uniform float uNormals;
varying vec3 vN;
varying vec4 vColor;
varying vec3 vLeaf;
uniform sampler2D uLeaf;
void main() {
  vec4 leaf = vLeaf.z > 0.5 ? texture2D(uLeaf, vLeaf.xy) : vec4(1.0);
  if (leaf.a < 0.3) discard;
  vec3 n = normalize(vN);
  if (dot(n, uToward) < 0.0) n = -n;
  gl_FragColor = uNormals > 0.5 ? vec4(n * 0.5 + 0.5, vColor.a) : vec4(sqrt(vColor.rgb * leaf.rgb), 1.0);
}
`;

/** Pictures of plants from all sides, for those far away: a flat card with the picture on it instead of thousands of triangles.
 *  One sheet holds their colours, another which way each spot faces, so that the cards take the light of the hour like the real thing. */
export class Impostors {
  readonly colour: Texture;
  readonly facing: Texture;
  private readonly sheets: WebGLRenderTarget[];
  /** half the width, lowest and highest point of each shape, m */
  readonly sizes: { half: number; low: number; high: number }[];

  constructor(r: WebGLRenderer, shapes: BufferGeometry[]) {
    const scene = new Scene();
    const camera = new OrthographicCamera();
    const m = new ShaderMaterial({ vertexShader: BAKE_V, fragmentShader: BAKE_F, side: DoubleSide, blending: NoBlending, uniforms: { uToward: { value: camera.position }, uNormals: { value: 0 }, uLeaf: { value: leafSheet() } } });
    const mesh = new Mesh<BufferGeometry, ShaderMaterial>(undefined, m);
    mesh.frustumCulled = false;
    scene.add(mesh);
    this.sizes = shapes.map((g) => {
      const p = g.getAttribute('position');
      let [half, low, high] = [0, Infinity, -Infinity];
      for (let i = 0; i < p.count; i++) {
        half = Math.max(half, Math.hypot(p.getX(i), p.getZ(i)));
        low = Math.min(low, p.getY(i));
        high = Math.max(high, p.getY(i));
      }
      return { half: half * 1.03, low: low - 0.05, high: high + 0.05 };
    });
    const into = r.getRenderTarget();
    const alpha = r.getClearAlpha();
    const auto = r.autoClear;
    r.setClearAlpha(0);
    r.autoClear = false;
    this.sheets = [0, 1].map((normals) => {
      const t = new WebGLRenderTarget(CELL_W * SIDES, CELL_H * shapes.length, { minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, generateMipmaps: true, anisotropy: 4 });
      m.uniforms.uNormals.value = normals;
      r.setRenderTarget(t);
      r.clear();
      shapes.forEach((g, k) => {
        mesh.geometry = g;
        const { half, low, high } = this.sizes[k];
        Object.assign(camera, { left: -half, right: half, bottom: low, top: high, near: 0, far: 200 });
        camera.updateProjectionMatrix();
        for (let s = 0; s < SIDES; s++) {
          const a = (s / SIDES) * Math.PI * 2;
          camera.position.set(Math.cos(a), 0, Math.sin(a));
          camera.lookAt(0, 0, 0);
          camera.position.multiplyScalar(100);
          t.viewport.set(s * CELL_W, k * CELL_H, CELL_W, CELL_H);
          r.setRenderTarget(t);
          r.render(scene, camera);
        }
      });
      return t;
    });
    r.setRenderTarget(into);
    r.setClearAlpha(alpha);
    r.autoClear = auto;
    [this.colour, this.facing] = this.sheets.map((t) => t.texture);
    m.dispose();
  }

  /** A card for shape k: x -1..1 across, y the height; z and w: its row on the sheet. */
  card(k: number): BufferGeometry {
    const { half, low, high } = this.sizes[k];
    const n = this.sizes.length;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-half, low, 0, half, low, 0, -half, high, 0, half, high, 0]), 3));
    // on the sheet: across the picture, and up all of them; a little inside, so that neighbours don't show
    g.setAttribute('aSheet', new BufferAttribute(new Float32Array([0, k / n, 1, k / n, 0, (k + 1) / n, 1, (k + 1) / n]), 2));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    return g;
  }

  dispose(): void {
    for (const s of this.sheets) s.dispose();
  }
}
