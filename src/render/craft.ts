import {
  BoxGeometry, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DirectionalLight, DoubleSide, Float32BufferAttribute, Group, HemisphereLight, IcosahedronGeometry, LatheGeometry, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, type Object3D, PCFShadowMap, PMREMGenerator, RepeatWrapping, Scene, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector2, Vector3, type Material, type Texture, type WebGLRenderer, Euler, Quaternion } from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SmallBody } from '../data/smallBodies';
import type { CraftModel } from '../data/spacecraft';
import { mulberry32 } from '../gen/rng';
import { AIM, blocks, hollow, plating, platingMaterial, rim, RIM_AT } from './battleStation';
import { onStrip, trimSheet, type Strip } from './trimSheet';

type P = [number, number, number];

/** What shiny things mirror: the real sky from here, a sun and a bright planet below. */
let mirrored: Texture | null = null;
export function mirrorSpace(r: WebGLRenderer, makeSky: () => Texture): void {
  r.shadowMap.enabled = true;
  r.shadowMap.type = PCFShadowMap;
  if (mirrored) return;
  const s = new Scene();
  const ball = (x: number, y: number, z: number, size: number, c: number, k: number): void => {
    const m = new Mesh(new SphereGeometry(size, 24, 16), new MeshBasicMaterial({ color: new Color(c).multiplyScalar(k) }));
    m.position.set(x, y, z);
    s.add(m);
  };
  s.background = makeSky();
  s.backgroundIntensity = 0.7;
  ball(-6, 4, 5, 1.6, 0xfff1dd, 6);
  ball(0, -11, 0, 8.2, 0x5f86b8, 0.55);
  ball(7, 3, -5, 2.6, 0x8fa4c8, 0.28);
  const gen = new PMREMGenerator(r);
  mirrored = gen.fromScene(s, 0.03).texture;
  gen.dispose();
}

function drawn(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture {
  const c = document.createElement('canvas');
  [c.width, c.height] = [w, h];
  draw(c.getContext('2d')!);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
const cells = (dark: string, line: string): CanvasTexture =>
  drawn(256, 256, (g) => {
    const r = mulberry32(5);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      g.fillStyle = dark;
      g.fillRect(x * 32, y * 32, 32, 32);
      g.fillStyle = `rgba(255,255,255,${0.02 + 0.07 * r()})`;
      g.fillRect(x * 32, y * 32, 32, 32);
      g.strokeStyle = line;
      g.lineWidth = 1.6;
      g.strokeRect(x * 32, y * 32, 32, 32);
      g.fillStyle = 'rgba(210,220,235,0.16)';
      g.fillRect(x * 32 + 10, y * 32, 1, 32);
      g.fillRect(x * 32 + 21, y * 32, 1, 32);
    }
  });
/** Wrinkled foil: light and dark creases. */
const creases = (): CanvasTexture =>
  drawn(256, 256, (g) => {
    const r = mulberry32(9);
    g.fillStyle = '#8080ff';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 260; i++) {
      const [x, y, a, b] = [r() * 256, r() * 256, (r() - 0.5) * 80, (r() - 0.5) * 80];
      g.fillStyle = `rgba(${90 + 80 * r()},${90 + 80 * r()},235,0.5)`;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + a, y + b);
      g.lineTo(x + b * 0.6, y - a * 0.5);
      g.fill();
    }
  });

/** The things a model is put together from. */
class Kit {
  readonly root = new Group();
  private readonly mats = new Map<string, Material>();
  private readonly textures: Texture[] = [];

  mat(color: number, metal = 0.2, rough = 0.55, more: Partial<MeshStandardMaterial> = {}): Material {
    const key = `${color},${metal},${rough},${Object.keys(more).join()}`;
    let m = this.mats.get(key);
    if (!m) {
      m = new MeshStandardMaterial({ color, metalness: metal, roughness: rough, envMap: mirrored, envMapIntensity: 1, ...more } as object);
      this.mats.set(key, m);
    }
    return m;
  }
  /** Plain metal skin: its plates, vents and rivets come from the sheet that everything here shares. */
  private skin(color: number, metal: number, rough: number): Material {
    const m = this.mat(color, metal, rough, { normalMap: trimSheet(), normalScale: new Vector2(1.3, 1.3) });
    m.userData.trim = true;
    // the sheet's fourth value is how bright the paint is: dark in seams, a little different from plate to plate
    m.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.rgb *= 0.3 + 0.8 * texture2D(normalMap, vNormalMapUv).a;');
    };
    m.customProgramCacheKey = () => 'trim';
    return m;
  }
  get white(): Material { return this.skin(0xd2d1cd, 0.05, 0.55); }
  get grey(): Material { return this.skin(0x85888e, 0.45, 0.5); }
  get dark(): Material { return this.skin(0x24262b, 0.35, 0.6); }
  get black(): Material { return this.mat(0x0c0d10, 0.2, 0.75); }
  private foil(color: number): Material {
    const key = `foil${color}`;
    let m = this.mats.get(key);
    if (!m) {
      const t = creases();
      t.colorSpace = '';
      this.textures.push(t);
      m = new MeshStandardMaterial({ color, metalness: 0.92, roughness: 0.32, normalMap: t, normalScale: new Vector2(0.55, 0.55), envMap: mirrored, envMapIntensity: 1.5 });
      this.mats.set(key, m);
    }
    return m;
  }
  get gold(): Material { return this.foil(0xe0a43a); }
  get blackFoil(): Material { return this.foil(0x2b2a2c); }
  get silver(): Material { return this.foil(0xc7ccd4); }
  /** the plating of the battle station; `bowl` for its hollow */
  plates(bowl = false): Material {
    const key = `plates${bowl}`;
    if (!this.mats.has(key)) this.mats.set(key, platingMaterial(mirrored, bowl));
    return this.mats.get(key)!;
  }
  /** sunlit cells on both sides */
  cells(color: 'blue' | 'gold' | 'black', u: number, v: number): Material {
    const key = `cells${color}${u}/${v}`;
    let m = this.mats.get(key);
    if (!m) {
      const t = color === 'blue' ? cells('#122a63', '#8fa3c9') : color === 'gold' ? cells('#7a4a1c', '#d9b27a') : cells('#11131d', '#5f6a80');
      t.repeat.set(u, v);
      this.textures.push(t);
      m = new MeshStandardMaterial({ map: t, metalness: 0.45, roughness: 0.34, envMap: mirrored, envMapIntensity: 1.1, side: DoubleSide });
      this.mats.set(key, m);
    }
    return m;
  }

  add(g: BufferGeometry, m: Material, at: P = [0, 0, 0], turn: P = [0, 0, 0], into: Group = this.root): Mesh {
    if (m.userData.trim) this.trim(g);
    const x = new Mesh(g, m);
    x.position.set(...at);
    x.rotation.set(...turn);
    into.add(x);
    return x;
  }
  /** Pick the strip that suits a part: plates for what is broad, vents for what is small and square, a riveted band for rods and rings. */
  private trim(g: BufferGeometry): void {
    const { parameters: q, type } = g as BufferGeometry & { parameters: Record<string, number> };
    let [strip, along]: [Strip, number] = ['plates', 1];
    if (type === 'BoxGeometry') {
      const [small, , big] = [q.width, q.height, q.depth].sort((a, b) => a - b);
      [strip, along] = big > 0.4 ? ['plates', big * 0.9] : small > 0.06 ? ['vents', 0.25] : ['small', Math.max(0.1, big)];
    } else if (type === 'CylinderGeometry') {
      const r = Math.max(q.radiusTop, q.radiusBottom);
      [strip, along] = r < 0.03 ? ['band', 0.25] : q.height > r ? ['plates', Math.max(1, Math.round(r * 5))] : ['small', 1];
    } else if (type === 'TorusGeometry') [strip, along] = ['band', 2];
    onStrip(g, strip, along, this.parts++ * 0.37);
  }
  private parts = 0;

  /** All parts of one material in one piece, so that a craft of hundreds of parts is drawn in a handful of goes. */
  weld(): void {
    this.root.updateMatrixWorld(true);
    const back = this.root.matrixWorld.clone().invert();
    const lots = new Map<Material, BufferGeometry[]>();
    this.root.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      const g = m.geometry.index ? m.geometry.clone() : mergeVertices(m.geometry);
      g.applyMatrix4(m.matrixWorld).applyMatrix4(back);
      if (m.matrixWorld.determinant() < 0) g.index!.array.reverse(); // mirrored parts would be inside out
      for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
      if (!g.getAttribute('uv')) g.setAttribute('uv', new Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
      const lot = lots.get(m.material as Material);
      if (lot) lot.push(g);
      else lots.set(m.material as Material, [g]);
      m.geometry.dispose();
    });
    this.root.clear();
    for (const [m, parts] of lots) {
      this.root.add(new Mesh(mergeGeometries(parts), m));
      for (const g of parts) g.dispose();
    }
  }

  box(s: P, m: Material, at?: P, turn?: P, into?: Group): Mesh { return this.add(new BoxGeometry(...s), m, at, turn, into); }
  tube(r: number, len: number, m: Material, at?: P, turn?: P, r2 = r, sides = 28, into?: Group): Mesh { return this.add(new CylinderGeometry(r2, r, len, sides), m, at, turn, into); }
  /** a rod between two points */
  rod(a: P, b: P, r: number, m: Material, into?: Group): Mesh {
    const [p, q] = [new Vector3(...a), new Vector3(...b)];
    const mesh = this.tube(r, p.distanceTo(q), m, [0, 0, 0], [0, 0, 0], r, 8, into);
    mesh.position.copy(p).lerp(q, 0.5);
    mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), q.sub(p).normalize());
    return mesh;
  }
  /** an open lattice between two points */
  truss(a: P, b: P, w: number, m: Material, bays: number, into?: Group): void {
    const [p, q] = [new Vector3(...a), new Vector3(...b)];
    const d = q.clone().sub(p).normalize();
    const u = Math.abs(d.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
    const s = new Vector3().crossVectors(d, u).normalize();
    u.crossVectors(s, d);
    const corner = (t: number, k: number): P => p.clone().lerp(q, t).addScaledVector(s, w * [1, 1, -1, -1][k % 4]).addScaledVector(u, w * [1, -1, -1, 1][k % 4]).toArray();
    const r = w * 0.09;
    for (let k = 0; k < 4; k++) {
      this.rod(corner(0, k), corner(1, k), r, m, into);
      for (let i = 0; i < bays; i++) this.rod(corner(i / bays, k), corner((i + 1) / bays, k + 1), r * 0.7, m, into);
    }
  }
  /** a bowl facing +z, `r` wide */
  dish(r: number, m: Material, at: P = [0, 0, 0], turn: P = [0, 0, 0], depth = 0.3): Group {
    const g = new Group();
    const bowl = this.mat(0xc9c8c4, 0.05, 0.6, { side: DoubleSide });
    const pts = Array.from({ length: 22 }, (_, i) => new Vector2(0.02 * r + (0.98 * r * i) / 21, depth * r * (i / 21) ** 2)).reverse(); // seen from the hollow side, or its shadow would fall on itself
    this.add(new LatheGeometry(pts, 64), bowl, [0, 0, 0], [Math.PI / 2, 0, 0], g);
    this.add(new TorusGeometry(r, r * 0.012, 8, 64), m, [0, 0, depth * r], [0, 0, 0], g);
    const back = [0, 1, 2].map((k) => (k / 3) * Math.PI * 2);
    for (const a of back) this.rod([0.72 * r * Math.cos(a), 0.72 * r * Math.sin(a), depth * r * 0.52], [0.1 * r * Math.cos(a), 0.1 * r * Math.sin(a), r * 0.78], r * 0.011, m, g);
    this.tube(0.13 * r, 0.09 * r, m, [0, 0, r * 0.8], [Math.PI / 2, 0, 0], 0.1 * r, 24, g);
    g.position.set(...at);
    g.rotation.set(...turn);
    this.root.add(g);
    return g;
  }
  dispose(): void {
    this.root.traverse((o) => (o as Mesh).geometry?.dispose());
    for (const m of this.mats.values()) m.dispose();
    for (const t of this.textures) t.dispose();
  }
}

// Each is built about 2 units across, from drawings and photos of the real thing; small parts are simplified.
const BUILD: Record<CraftModel, (k: Kit) => void> = {
  voyager(k) {
    k.dish(0.56, k.white, [0, 0, 0.16]);
    k.add(new CylinderGeometry(0.27, 0.27, 0.15, 10), k.blackFoil, [0, 0, 0.07], [Math.PI / 2, 0, 0]);
    k.tube(0.1, 0.03, k.mat(0xe7b04a, 1, 0.22), [0.2, -0.17, 0.05], [0, 0, 2.28], 0.1, 40); // the golden record
    // camera boom
    k.truss([-0.24, 0, 0.02], [-0.78, 0.06, -0.02], 0.025, k.grey, 6);
    k.box([0.14, 0.11, 0.16], k.blackFoil, [-0.86, 0.07, -0.02]);
    k.tube(0.045, 0.26, k.white, [-0.87, 0.17, 0.05], [Math.PI / 2, 0, 0]);
    k.tube(0.03, 0.16, k.white, [-0.8, 0.17, 0.05], [Math.PI / 2, 0, 0]);
    k.tube(0.07, 0.1, k.silver, [-0.93, 0.02, 0.06], [Math.PI / 2, 0, 0], 0.09);
    // power, on the other side
    k.rod([0.24, 0, 0], [0.5, -0.1, -0.06], 0.014, k.grey);
    for (let i = 0; i < 3; i++) {
      k.tube(0.062, 0.16, k.dark, [0.58 + i * 0.17, -0.13 - i * 0.06, -0.08], [0, 0, 1.23]);
      for (let f = 0; f < 6; f++) k.box([0.15, 0.17, 0.006], k.dark, [0.58 + i * 0.17, -0.13 - i * 0.06, -0.08], [(f * Math.PI) / 6, 0, -0.34]);
    }
    k.truss([0.1, 0.2, -0.02], [1.5, 1.25, -0.25], 0.018, k.mat(0xc9b48a, 0.4, 0.5), 34); // magnetometer, 13 m
    for (const s of [-1, 1]) k.rod([0.05 * s, -0.22, -0.02], [0.75 * s, -1.05, -0.35], 0.006, k.grey);
  },
  pioneer(k) {
    k.dish(0.68, k.white, [0, 0, 0.1], [0, 0, 0], 0.26);
    k.add(new CylinderGeometry(0.33, 0.33, 0.17, 6), k.silver, [0, 0, -0.02], [Math.PI / 2, 0, 0]);
    k.box([0.24, 0.2, 0.1], k.gold, [0, -0.34, -0.03]);
    k.box([0.12, 0.08, 0.004], k.mat(0xe7b04a, 1, 0.25), [0.17, 0.27, -0.12], [0.3, 0, -0.5]); // the plaque
    for (const a of [0.5, 2.6]) {
      const [c, s] = [Math.cos(a), Math.sin(a)];
      k.truss([0.3 * c, 0.3 * s, -0.04], [0.98 * c, 0.98 * s, -0.04], 0.022, k.grey, 9);
      for (const d of [1.03, 1.17]) {
        k.tube(0.05, 0.11, k.dark, [d * c, d * s, -0.04], [0, 0, a - Math.PI / 2]);
        for (let f = 0; f < 3; f++) k.box([0.2, 0.11, 0.006], k.dark, [d * c, d * s, -0.04], [0, 0, a - Math.PI / 2]).rotateY((f * Math.PI) / 3);
      }
    }
    k.rod([0, -0.4, -0.04], [0, -1.55, -0.04], 0.01, k.grey);
    k.box([0.05, 0.08, 0.05], k.white, [0, -1.57, -0.04]);
  },
  horizons(k) {
    const g = k.gold;
    // three-cornered box
    k.add(new CylinderGeometry(0.62, 0.62, 0.3, 3), g, [0, 0, -0.1], [Math.PI / 2, 0, 0]).scale.set(1, 1, 0.85);
    k.box([0.7, 0.34, 0.3], g, [0, -0.12, -0.1]);
    k.dish(0.52, k.white, [0, 0, 0.1], [0, 0, 0], 0.24);
    k.tube(0.1, 0.52, k.dark, [0.78, -0.22, -0.1], [0, 0, 1.4]);
    for (let f = 0; f < 4; f++) k.box([0.34, 0.5, 0.008], k.dark, [0.78, -0.22, -0.1], [0, 0, 1.4]).rotateY((f * Math.PI) / 4);
    k.tube(0.06, 0.2, k.silver, [-0.42, 0.13, -0.1], [0, 0, 1.2]);
    k.tube(0.05, 0.14, k.white, [-0.2, 0.36, -0.12], [0.2, 0, 0.6]);
    k.box([0.14, 0.1, 0.12], k.silver, [0.08, -0.36, -0.1]);
  },
  parker(k) {
    k.tube(0.6, 0.06, k.mat(0xf6f4ef, 0, 0.9), [0, 0.72, 0], [0, 0, 0], 0.6, 48);
    k.tube(0.6, 0.05, k.black, [0, 0.665, 0], [0, 0, 0], 0.6, 48);
    for (let i = 0; i < 6; i++) k.rod([0.45 * Math.cos(i * 1.047), 0.64, 0.45 * Math.sin(i * 1.047)], [0.24 * Math.cos(i * 1.047), 0.26, 0.24 * Math.sin(i * 1.047)], 0.014, k.grey);
    k.tube(0.43, 0.2, k.black, [0, 0.43, 0], [0, 0, 0], 0.3, 32);
    k.tube(0.26, 0.62, k.gold, [0, -0.06, 0], [0, 0, 0], 0.26, 6);
    for (const s of [-1, 1]) k.box([0.5, 0.012, 0.2], k.cells('black', 3, 1), [0.44 * s, 0.06, 0], [0, 0, 0.75 * s]);
    for (let i = 0; i < 4; i++) k.rod([0.4 * Math.cos(0.78 + i * 1.571), 0.6, 0.4 * Math.sin(0.78 + i * 1.571)], [1.15 * Math.cos(0.78 + i * 1.571), 0.42, 1.15 * Math.sin(0.78 + i * 1.571)], 0.009, k.grey);
    k.rod([0, -0.36, 0], [0, -1.2, 0], 0.013, k.grey);
    for (const y of [-0.7, -0.95, -1.18]) k.box([0.06, 0.05, 0.06], k.silver, [0, y, 0]);
    k.dish(0.17, k.white, [0, -0.08, 0.27]);
  },
  webb(k) {
    const gold = k.mat(0xffc04a, 0.95, 0.16, { emissive: new Color(0x4a2e06) });
    const mirror = new Group();
    k.root.add(mirror);
    // eighteen six-sided mirrors
    const R = 0.128;
    for (let q = -2; q <= 2; q++) for (let r = -2; r <= 2; r++) {
      const s = -q - r;
      if (Math.max(Math.abs(q), Math.abs(r), Math.abs(s)) > 2 || (!q && !r)) continue;
      const [x, y] = [R * 1.5 * q, R * Math.sqrt(3) * (r + q / 2)];
      const bend = 0.16 * (x * x + y * y);
      k.add(new CylinderGeometry(R * 0.965, R * 0.965, 0.02, 6), gold, [x, y, bend], [Math.PI / 2 - y * 0.32, 0, 0], mirror).rotateY(Math.PI / 6 + Math.PI / 6).rotateZ(x * 0.32);
    }
    k.box([0.5, 0.5, 0.16], k.blackFoil, [0, 0, -0.12], [0, 0, 0], mirror);
    k.tube(0.05, 0.2, k.black, [0, 0, 0.12], [Math.PI / 2, 0, 0], 0.08, 24, mirror);
    for (const [x, y] of [[0, 0.55], [-0.45, -0.38], [0.45, -0.38]]) k.rod([x, y, 0.05], [0, 0, 0.92], 0.011, k.black, mirror);
    k.tube(0.075, 0.03, gold, [0, 0, 0.92], [Math.PI / 2, 0, 0], 0.075, 24, mirror);
    mirror.position.set(0, 0.36, -0.05);
    // five sheets of sunshade, kite-shaped
    const pts: [number, number][] = [[0, 1.2], [0.62, 0.62], [0.62, -0.5], [0, -1.12], [-0.62, -0.5], [-0.62, 0.62]];
    for (let i = 0; i < 5; i++) {
      const g = new BufferGeometry();
      const f = 1 - i * 0.03;
      const v: number[] = [];
      for (let j = 0; j < 6; j++) {
        const [a, b] = [pts[j], pts[(j + 1) % 6]];
        v.push(0, 0.05, 0, b[0] * f, 0, b[1] * f, a[0] * f, 0, a[1] * f);
      }
      g.setAttribute('position', new Float32BufferAttribute(v, 3));
      g.computeVertexNormals();
      k.add(g, k.mat(i === 0 ? 0xb9a7c4 : 0xc9c3d2, 0.85, 0.24, { side: DoubleSide }), [0, -0.34 + i * 0.022, 0]);
    }
    k.box([0.3, 0.16, 0.3], k.silver, [0, -0.45, 0]);
    k.box([0.34, 0.01, 0.6], k.cells('black', 2, 3), [0, -0.5, -0.5], [0.2, 0, 0]);
    k.dish(0.07, k.white, [0, -0.56, 0.1], [1.57, 0, 0]);
  },
  roadster(k) {
    const red = k.mat(0xa81020, 0.35, 0.22);
    const slices: [number, number, number, number][] = [[-1, 0.3, 0.06, 0.12], [-0.93, 0.4, 0.0, 0.2], [-0.62, 0.44, -0.02, 0.27], [-0.2, 0.44, -0.03, 0.24], [0.3, 0.44, -0.03, 0.25], [0.65, 0.43, -0.02, 0.21], [0.92, 0.36, 0, 0.12], [1, 0.25, 0.04, 0.07]];
    const n = 14;
    const v: number[] = [];
    const ring = ([x, w, lo, hi]: [number, number, number, number]): P[] => Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      return [x, (lo + hi) / 2 + ((hi - lo) / 2) * Math.sign(s) * Math.abs(s) ** 0.6, w * Math.sign(c) * Math.abs(c) ** 0.45];
    });
    const rings = slices.map(ring);
    for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < n; j++) {
      const [a, b, c, d] = [rings[i][j], rings[i + 1][j], rings[i + 1][(j + 1) % n], rings[i][(j + 1) % n]];
      v.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
    for (const [r, flip] of [[rings[0], 0], [rings[rings.length - 1], 1]] as const) for (let j = 1; j < n - 1; j++) v.push(...r[0], ...(flip ? r[j + 1] : r[j]), ...(flip ? r[j] : r[j + 1]));
    const g = mergeVertices(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(v, 3)), 1e-4);
    g.computeVertexNormals();
    k.add(g, k.mat(0xa81020, 0.35, 0.22, { side: DoubleSide }));
    k.box([0.66, 0.1, 0.62], k.black, [-0.16, 0.205, 0]); // the open cabin
    for (const z of [-0.17, 0.17]) {
      k.box([0.24, 0.06, 0.24], k.dark, [-0.14, 0.23, z]);
      k.box([0.07, 0.24, 0.23], k.dark, [-0.3, 0.33, z], [0, 0, 0.2]);
    }
    k.box([0.02, 0.2, 0.66], k.mat(0x9fb6c8, 0.2, 0.05, { transparent: true, opacity: 0.3 }), [0.24, 0.33, 0], [0, 0, 0.75]);
    k.rod([0.17, 0.41, -0.33], [0.17, 0.41, 0.33], 0.009, k.black);
    k.box([0.2, 0.05, 0.6], red, [-0.42, 0.27, 0]);
    for (const x of [-0.62, 0.63]) for (const z of [-0.4, 0.4]) {
      k.tube(0.165, 0.12, k.black, [x, 0.02, z], [Math.PI / 2, 0, 0], 0.165, 36);
      k.tube(0.105, 0.125, k.grey, [x, 0.02, z], [Math.PI / 2, 0, 0], 0.105, 10);
    }
    for (const z of [-0.29, 0.29]) k.add(new SphereGeometry(0.05, 16, 10), k.mat(0xf4f6ff, 0.1, 0.1), [0.86, 0.13, z]).scale.set(1.6, 0.5, 1);
    // Starman, one arm on the door
    const suit = k.white;
    k.add(new SphereGeometry(0.085, 24, 16), suit, [-0.18, 0.55, -0.17]);
    k.add(new SphereGeometry(0.066, 20, 14), k.mat(0x07080a, 0.9, 0.08), [-0.143, 0.555, -0.17]);
    k.tube(0.1, 0.24, suit, [-0.2, 0.37, -0.17], [0, 0, 0.15], 0.075);
    k.rod([-0.17, 0.44, -0.25], [0.0, 0.33, -0.36], 0.033, suit);
    k.rod([0.0, 0.33, -0.36], [0.12, 0.34, -0.38], 0.028, suit);
    k.rod([-0.16, 0.44, -0.09], [0.12, 0.36, -0.12], 0.032, suit);
    k.rod([-0.12, 0.27, -0.2], [0.14, 0.28, -0.2], 0.045, suit);
    k.rod([-0.12, 0.27, -0.13], [0.14, 0.28, -0.13], 0.045, suit);
    k.add(new TorusGeometry(0.07, 0.009, 8, 24), k.black, [0.13, 0.37, -0.17], [0, 1.3, 0]);
  },
  iss(k) {
    const alu = k.mat(0xc9cbce, 0.45, 0.45);
    k.truss([-1, 0, 0], [1, 0, 0], 0.028, alu, 40);
    for (let i = -8; i <= 8; i++) k.box([0.05, 0.035, 0.035], i % 3 ? k.white : k.gold, [i * 0.085, (i % 2) * 0.012, 0.01]);
    // eight pairs of golden wings
    for (const x of [-0.95, -0.68, 0.68, 0.95]) for (const s of [-1, 1]) {
      const wing = new Group();
      wing.position.set(x, 0, 0);
      wing.rotation.x = 0.5;
      for (const d of [-0.052, 0.052]) k.box([0.09, 0.006, 0.62], k.cells('gold', 1, 7), [d, 0, s * 0.385], [0, 0, 0], wing);
      k.rod([0, 0, s * 0.03], [0, 0, s * 0.7], 0.006, k.grey, wing);
      k.root.add(wing);
    }
    // white radiators
    for (const x of [-0.24, 0.24]) for (const d of [-0.075, 0, 0.075]) k.box([0.066, 0.34, 0.006], k.white, [x + d, -0.2, -0.05], [0.35, 0, 0]);
    // where people live, one tube behind the other
    const z = [Math.PI / 2, 0, 0] as P;
    const mod = (r: number, l: number, at: P, m = k.white, turn: P = z): void => {
      k.tube(r, l, m, at, turn);
      k.tube(r * 1.02, l * 0.05, k.grey, at, turn);
      const d = new Vector3(0, 1, 0).applyEuler(k.root.rotation.clone().set(...turn));
      for (const s of [-1, 1]) k.tube(s > 0 ? r : r * 0.7, 0.02, k.grey, [at[0] + s * d.x * (l / 2 + 0.01), at[1] + s * d.y * (l / 2 + 0.01), at[2] + s * d.z * (l / 2 + 0.01)], turn, s > 0 ? r * 0.7 : r);
    };
    mod(0.042, 0.16, [0, -0.06, 0.1]);
    mod(0.045, 0.1, [0, -0.06, 0.25]);
    mod(0.043, 0.2, [-0.15, -0.06, 0.3], k.white, [0, 0, Math.PI / 2]);
    mod(0.043, 0.13, [0.13, -0.06, 0.3], k.white, [0, 0, Math.PI / 2]);
    mod(0.036, 0.1, [0, -0.06, -0.04]);
    mod(0.04, 0.22, [0, -0.06, -0.21]);
    mod(0.04, 0.24, [0, -0.06, -0.46]);
    mod(0.038, 0.2, [0, -0.2, -0.42], k.white, [0, 0, 0]);
    mod(0.036, 0.11, [0.1, -0.06, 0.07], k.white, [0, 0, Math.PI / 2]);
    mod(0.034, 0.09, [-0.1, -0.06, 0.07], k.white, [0, 0, Math.PI / 2]);
    k.box([0.1, 0.05, 0.1], k.mat(0x44484f, 0.4, 0.5), [-0.15, 0.015, 0.33]);
    for (const s of [-1, 1]) k.box([0.34, 0.004, 0.07], k.cells('blue', 4, 1), [s * 0.23, -0.06, -0.5]);
    k.tube(0.026, 0.09, k.white, [0, -0.06, 0.37], z, 0.02); // a visiting ship
    k.tube(0.024, 0.1, k.mat(0x6b7a5c, 0.1, 0.7), [0, -0.33, -0.42], [0, 0, 0]);
    k.rod([0.05, 0.05, 0.02], [0.2, 0.17, 0.1], 0.006, k.white);
    k.rod([0.2, 0.17, 0.1], [0.36, 0.06, 0.16], 0.006, k.white);
    k.root.rotation.x = 0;
  },
  tiangong(k) {
    const mod = (r: number, l: number, at: P, turn: P): void => {
      k.tube(r, l, k.white, at, turn, r, 36);
      for (const t of [-0.32, 0.05, 0.4]) {
        const m = k.tube(r * 1.015, l * 0.03, k.grey, at, turn, r * 1.015, 36);
        m.translateY(l * t);
      }
    };
    const x: P = [0, 0, Math.PI / 2];
    const z: P = [Math.PI / 2, 0, 0];
    mod(0.085, 0.3, [0, 0, -0.42], z);
    mod(0.062, 0.24, [0, 0, -0.16], z);
    k.add(new SphereGeometry(0.075, 24, 16), k.white, [0, 0, 0]);
    for (const s of [-1, 1]) {
      mod(0.075, 0.38, [s * 0.28, 0, 0], x);
      mod(0.06, 0.18, [s * 0.56, 0, 0], x);
      k.truss([s * 0.64, 0, 0], [s * 0.84, 0, 0], 0.018, k.grey, 5);
      for (const u of [-1, 1]) k.box([0.13, 0.62, 0.006], k.cells('gold', 1, 6), [s * 0.8, u * 0.37, 0], [0, 0.5, 0]);
      k.box([0.36, 0.09, 0.005], k.cells('blue', 4, 1), [s * 0.28, 0.0, -0.3]);
      k.rod([s * 0.08, 0, -0.3], [s * 0.46, 0, -0.3], 0.006, k.grey);
    }
    mod(0.06, 0.24, [0, 0, 0.22], z);
    k.tube(0.06, 0.06, k.grey, [0, 0, 0.37], z, 0.045);
    for (const s of [-1, 1]) k.box([0.22, 0.05, 0.005], k.cells('blue', 3, 1), [s * 0.18, 0, 0.32]);
    mod(0.07, 0.26, [0, 0, -0.72], z);
    for (const s of [-1, 1]) k.box([0.26, 0.06, 0.005], k.cells('blue', 3, 1), [s * 0.21, 0, -0.74]);
    mod(0.05, 0.2, [0, -0.17, 0], [0, 0, 0]);
    k.rod([0.2, 0.08, 0.02], [0.05, 0.22, 0.1], 0.008, k.white);
    k.rod([0.05, 0.22, 0.1], [-0.14, 0.12, 0.14], 0.008, k.white);
  },
  hubble(k) {
    k.tube(0.26, 0.95, k.silver, [0, 0.32, 0], [0, 0, 0], 0.26, 48);
    k.tube(0.36, 0.55, k.silver, [0, -0.42, 0], [0, 0, 0], 0.36, 48);
    k.tube(0.36, 0.06, k.grey, [0, -0.12, 0], [0, 0, 0], 0.27, 48);
    for (const y of [-0.62, -0.32, 0.1, 0.45, 0.78]) k.tube(y < 0 ? 0.365 : 0.265, 0.012, k.grey, [0, y, 0], [0, 0, 0], y < 0 ? 0.365 : 0.265, 48);
    k.tube(0.235, 0.02, k.black, [0, 0.796, 0], [0, 0, 0], 0.235, 48);
    k.tube(0.26, 0.025, k.silver, [0, 0.99, -0.27], [1.1, 0, 0], 0.26, 48); // the lid
    for (const s of [-1, 1]) {
      k.rod([s * 0.25, 0.12, 0], [s * 0.42, 0.12, 0], 0.018, k.grey);
      k.box([0.34, 0.96, 0.012], k.cells('gold', 2, 6), [s * 0.62, 0.12, 0], [0, 0.35, 0]);
      k.rod([0, 0.1, s * 0.25], [0, 0.2, s * 0.66], 0.01, k.grey);
      k.dish(0.09, k.white, [0, 0.2, s * 0.68], [0, s > 0 ? 0 : Math.PI, 0]);
    }
    for (let i = 0; i < 6; i++) k.box([0.12, 0.2, 0.012], k.mat(0xdfe2e6, 0.3, 0.5), [0.361 * Math.sin(i * 1.047 + 0.4), -0.44, 0.361 * Math.cos(i * 1.047 + 0.4)], [0, i * 1.047 + 0.4, 0]);
  },
  starlink(k) {
    k.box([0.66, 0.035, 0.42], k.mat(0xcfd2d6, 0.4, 0.4), [0, 0, 0]);
    k.box([0.6, 0.012, 0.36], k.white, [0, -0.024, 0]);
    for (const [x, z] of [[-0.2, -0.09], [0.0, -0.09], [0.2, -0.09], [-0.2, 0.1], [0.2, 0.1]]) k.box([0.15, 0.006, 0.15], k.mat(0xb9bdc4, 0.2, 0.6), [x, -0.033, z]);
    for (const x of [-0.24, 0.24]) k.dish(0.06, k.white, [x, -0.05, 0.16], [Math.PI / 2, 0, 0]);
    k.tube(0.03, 0.06, k.black, [0.28, 0.04, -0.15]);
    for (const s of [-1, 1]) {
      k.rod([s * 0.33, 0.01, 0], [s * 0.42, 0.05, 0], 0.012, k.grey);
      for (let i = 0; i < 5; i++) k.box([0.138, 0.006, 0.4], k.cells('black', 1, 3), [s * (0.49 + i * 0.142), 0.055 + (i % 2) * 0.012, 0], [0, 0, (i % 2 ? -1 : 1) * 0.08]);
    }
  },
  vanguard(k) {
    k.add(new SphereGeometry(0.5, 64, 40), k.mat(0xd9dce0, 1, 0.12));
    k.tube(0.505, 0.012, k.grey, [0, 0, 0], [0, 0, 0], 0.505, 64);
    for (let i = 0; i < 6; i++) {
      const d = new Vector3(...([[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]] as P[])[i]);
      const p = d.clone().multiplyScalar(0.49);
      const t = d.clone().multiplyScalar(1.15);
      k.rod(p.toArray(), t.toArray(), 0.011, k.grey);
    }
    for (const [a, b] of [[0.8, 0.6], [2.4, -0.6], [4, 0.6], [5.5, -0.6], [1.6, -0.1], [3.2, 0.3]]) {
      const d = new Vector3(Math.cos(b) * Math.cos(a), Math.sin(b), Math.cos(b) * Math.sin(a));
      const m = k.box([0.17, 0.17, 0.012], k.cells('blue', 0.5, 0.5), d.clone().multiplyScalar(0.492).toArray());
      m.lookAt(d.multiplyScalar(5));
    }
  },
  // the next ones stand for their kind: satellites of one sort look alike, but not exactly so
  gps(k) {
    k.box([0.3, 0.36, 0.3], k.gold);
    k.box([0.31, 0.02, 0.31], k.silver, [0, 0.19, 0]);
    k.box([0.31, 0.02, 0.31], k.dark, [0, -0.19, 0]);
    // the face toward the Earth: a dozen spiral aerials that send the time
    for (const [n, r] of [[4, 0.05], [8, 0.115]] as const) for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + 0.3;
      k.tube(0.018, 0.13, k.white, [r * Math.cos(a), -0.26, r * Math.sin(a)], [0, 0, 0], 0.013, 16);
      k.tube(0.022, 0.014, k.grey, [r * Math.cos(a), -0.2, r * Math.sin(a)], [0, 0, 0], 0.022, 16);
    }
    k.tube(0.012, 0.3, k.grey, [0.11, 0.33, 0.1], [0.2, 0, -0.1]);
    k.tube(0.045, 0.06, k.white, [-0.08, 0.23, -0.06]);
    k.tube(0.05, 0.1, k.black, [0, 0.24, 0.05], [0, 0, 0], 0.03); // the small engine
    for (const z of [-0.155, 0.155]) k.box([0.2, 0.24, 0.008], k.mat(0xe4e6ea, 0.1, 0.5), [0, 0, z]); // lets out the heat
    for (const s of [-1, 1]) {
      k.rod([s * 0.15, 0, 0], [s * 0.3, 0, 0], 0.014, k.grey);
      k.rod([s * 0.3, 0, -0.13], [s * 0.3, 0, 0.13], 0.01, k.grey);
      for (let i = 0; i < 3; i++) {
        k.box([0.215, 0.008, 0.34], k.cells('blue', 4, 6), [s * (0.415 + i * 0.228), 0, 0]);
        k.rod([s * (0.3 + i * 0.228), 0.008, 0], [s * (0.528 + i * 0.228), 0.008, 0], 0.006, k.grey);
      }
    }
  },
  comsat(k) {
    k.box([0.17, 0.24, 0.17], k.gold);
    for (const z of [-0.09, 0.09]) k.box([0.13, 0.2, 0.01], k.mat(0xe4e6ea, 0.1, 0.5), [0, 0, z]);
    k.box([0.172, 0.014, 0.172], k.dark, [0, -0.125, 0]);
    // big bowls folded out on both sides, and their feeds on the deck that looks at the Earth
    for (const s of [-1, 1]) {
      k.rod([0, -0.1, s * 0.09], [0, -0.06, s * 0.2], 0.008, k.grey);
      k.dish(0.135, k.white, [0, -0.03, s * 0.24], [Math.PI / 2 + s * 0.35, 0, 0], 0.2);
      k.add(new CylinderGeometry(0.03, 0.012, 0.06, 20), k.grey, [0.03, -0.16, s * 0.05], [0, 0, 0]);
    }
    k.dish(0.07, k.white, [0, -0.15, 0], [Math.PI / 2, 0, 0], 0.25);
    k.tube(0.02, 0.07, k.black, [0, 0.15, 0], [0, 0, 0], 0.03);
    for (const [x, z] of [[-0.07, -0.07], [0.07, 0.07]]) k.tube(0.006, 0.12, k.white, [x, -0.18, z]);
    for (const s of [-1, 1]) {
      k.rod([s * 0.085, 0, 0], [s * 0.2, 0, 0], 0.007, k.grey);
      for (let i = 0; i < 5; i++) {
        k.box([0.152, 0.005, 0.2], k.cells('blue', 4, 5), [s * (0.28 + i * 0.158), (i % 2) * 0.004, 0]);
        k.rod([s * (0.204 + i * 0.158), 0, -0.098], [s * (0.204 + i * 0.158), 0, 0.098], 0.004, k.grey);
      }
    }
  },
  watcher(k) {
    // long body, the cameras and radar below, one wing of cells to the side
    k.tube(0.17, 0.9, k.gold, [0, 0, 0], [Math.PI / 2, 0, 0], 0.17, 6);
    k.tube(0.175, 0.05, k.grey, [0, 0, 0.3], [Math.PI / 2, 0, 0], 0.175, 6);
    k.tube(0.175, 0.05, k.grey, [0, 0, -0.25], [Math.PI / 2, 0, 0], 0.175, 6);
    k.tube(0.12, 0.08, k.silver, [0, 0, -0.49], [Math.PI / 2, 0, 0], 0.17, 6);
    k.box([0.2, 0.014, 1.15], k.white, [-0.02, -0.25, 0.02], [0, 0, 0.1]);
    for (let i = -4; i <= 4; i++) k.box([0.19, 0.01, 0.1], k.mat(0xb9bdc4, 0.2, 0.6), [-0.02, -0.262, 0.02 + i * 0.124], [0, 0, 0.1]);
    for (const z of [-0.4, 0.42]) k.rod([0, -0.14, z * 0.8], [0, -0.25, z], 0.01, k.grey);
    k.tube(0.075, 0.2, k.black, [0.13, -0.16, 0.27], [0, 0, 0], 0.075, 32);
    k.tube(0.055, 0.02, k.mat(0x1b2c4c, 0.6, 0.08), [0.13, -0.262, 0.27], [0, 0, 0], 0.055, 32);
    k.tube(0.045, 0.13, k.white, [0.14, -0.15, 0.05]);
    k.box([0.12, 0.1, 0.16], k.silver, [0.08, 0.17, 0.2]);
    k.dish(0.1, k.white, [0.02, -0.17, 0.66], [Math.PI / 2, 0, 0], 0.25);
    k.rod([0, -0.02, 0.45], [0.02, -0.15, 0.65], 0.01, k.grey);
    k.tube(0.006, 0.34, k.white, [-0.1, 0.28, -0.3], [0.3, 0, 0.2]);
    k.rod([0.14, 0.04, -0.3], [0.3, 0.09, -0.3], 0.014, k.grey);
    for (let i = 0; i < 4; i++) k.box([0.2, 0.008, 0.56], k.cells('black', 3, 8), [0.4 + i * 0.207, 0.12 + (i % 2) * 0.006, -0.3], [0, 0, 0.1]);
    k.rod([0.3, 0.085, -0.3], [1.1, 0.15, -0.3], 0.009, k.grey);
  },
  relay(k) {
    k.box([0.5, 0.34, 0.4], k.silver);
    k.box([0.51, 0.03, 0.41], k.dark, [0, 0.12, 0]);
    k.box([0.36, 0.2, 0.012], k.mat(0xe4e6ea, 0.1, 0.5), [0, -0.02, 0.205]);
    k.box([0.3, 0.18, 0.012], k.gold, [0.02, -0.02, -0.205]);
    // flat aerials on the side of the Earth
    for (const x of [-0.13, 0.13]) for (const z of [-0.1, 0.1]) {
      k.box([0.2, 0.02, 0.16], k.white, [x, -0.185, z]);
      k.box([0.17, 0.008, 0.13], k.mat(0xc08a4a, 0.3, 0.5), [x, -0.198, z]);
    }
    k.tube(0.05, 0.1, k.black, [0.15, 0.2, 0.08], [0.4, 0, 0], 0.065, 28);
    k.tube(0.035, 0.07, k.black, [0.02, 0.2, 0.1], [0.4, 0, 0], 0.045, 28);
    k.tube(0.007, 0.5, k.white, [-0.2, 0.4, -0.15], [0.1, 0, 0.15]);
    k.tube(0.007, 0.4, k.white, [-0.2, 0.34, 0.15], [-0.3, 0, 0.2]);
    k.tube(0.03, 0.05, k.grey, [0.27, -0.02, 0], [0, 0, 1.57], 0.05);
    for (const s of [-1, 1]) {
      k.rod([s * 0.25, 0.08, 0], [s * 0.37, 0.1, 0], 0.016, k.grey);
      for (let i = 0; i < 2; i++) k.box([0.28, 0.012, 0.42], k.cells(i ? 'blue' : 'blue', 4, 6), [s * (0.52 + i * 0.295), 0.1, 0]);
      for (const z of [-0.16, 0.16]) k.rod([s * 0.37, 0.088, z], [s * 0.95, 0.088, z], 0.008, k.grey);
    }
  },
  stage(k) {
    // the empty upper stage of a rocket
    k.tube(0.28, 1.0, k.white, [0, 0.08, 0], [0, 0, 0], 0.28, 48);
    k.add(new SphereGeometry(0.28, 48, 20, 0, Math.PI * 2, 0, Math.PI / 2), k.silver, [0, 0.58, 0]).scale.set(1, 0.42, 1);
    k.tube(0.284, 0.05, k.dark, [0, 0.46, 0], [0, 0, 0], 0.284, 48);
    k.tube(0.284, 0.03, k.grey, [0, -0.1, 0], [0, 0, 0], 0.284, 48);
    k.tube(0.285, 0.1, k.dark, [0, -0.37, 0], [0, 0, 0], 0.285, 48);
    k.tube(0.2, 0.16, k.grey, [0, 0.72, 0], [0, 0, 0], 0.16, 32);
    k.tube(0.165, 0.02, k.black, [0, 0.805, 0], [0, 0, 0], 0.165, 32);
    k.add(new SphereGeometry(0.25, 40, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), k.grey, [0, -0.42, 0]).scale.set(1, 0.45, 1);
    // the bell, seen from inside as well
    const bell = Array.from({ length: 18 }, (_, i) => new Vector2(0.05 + 0.17 * (i / 17) ** 0.62, -0.52 - 0.42 * (i / 17)));
    k.add(new LatheGeometry(bell, 56), k.mat(0x3c3836, 0.85, 0.42, { side: DoubleSide }));
    k.add(new TorusGeometry(0.218, 0.007, 8, 56), k.grey, [0, -0.935, 0], [Math.PI / 2, 0, 0]);
    k.tube(0.05, 0.14, k.silver, [0, -0.5, 0]);
    for (let i = 0; i < 4; i++) {
      const a = i * 1.571 + 0.5;
      k.rod([0.2 * Math.cos(a), -0.44, 0.2 * Math.sin(a)], [0.1 * Math.cos(a), -0.63, 0.1 * Math.sin(a)], 0.009, k.grey);
      k.add(new SphereGeometry(0.06, 24, 16), k.gold, [0.19 * Math.cos(a + 0.8), -0.52, 0.19 * Math.sin(a + 0.8)]);
    }
    k.box([0.05, 0.9, 0.05], k.grey, [0.285, 0.05, 0]);
    k.box([0.045, 0.7, 0.03], k.grey, [-0.2, 0.05, -0.2], [0, 0.78, 0]);
  },
  capsule(k) {
    // a round ship with a nose, its trunk, and two wings of cells
    k.tube(0.2, 0.05, k.dark, [0, 0.06, 0], [0, 0, 0], 0.25, 48);
    k.add(new CylinderGeometry(0.13, 0.25, 0.36, 48), k.white, [0, 0.26, 0]);
    k.add(new SphereGeometry(0.13, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), k.white, [0, 0.44, 0]).scale.set(1, 0.6, 1);
    k.tube(0.07, 0.03, k.grey, [0, 0.52, 0], [0, 0, 0], 0.05, 32);
    for (let i = 0; i < 4; i++) {
      const a = i * 1.571 + 0.78;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      k.box([0.07, 0.09, 0.02], k.mat(0x10131a, 0.5, 0.08), [0.197 * c, 0.3, 0.197 * s], [0, Math.PI / 2 - a, 0]).rotateX(-0.32); // windows
      k.tube(0.022, 0.03, k.black, [0.255 * Math.cos(a + 0.78), 0.14, 0.255 * Math.sin(a + 0.78)], [0, 0, 0], 0.03, 16);
    }
    k.tube(0.245, 0.4, k.white, [0, -0.17, 0], [0, 0, 0], 0.245, 48);
    k.tube(0.248, 0.02, k.grey, [0, 0.02, 0], [0, 0, 0], 0.248, 48);
    k.tube(0.248, 0.03, k.grey, [0, -0.36, 0], [0, 0, 0], 0.248, 48);
    k.tube(0.1, 0.1, k.black, [0, -0.41, 0], [0, 0, 0], 0.07, 32);
    k.box([0.16, 0.22, 0.01], k.gold, [0, -0.17, 0.245]);
    k.rod([0.02, -0.1, -0.24], [0.06, -0.05, -0.4], 0.008, k.grey);
    k.dish(0.07, k.white, [0.06, -0.05, -0.42], [0, Math.PI, 0]);
    for (const s of [-1, 1]) {
      k.rod([s * 0.24, -0.2, 0], [s * 0.34, -0.2, 0], 0.014, k.grey);
      for (let i = 0; i < 3; i++) k.box([0.2, 0.2, 0.01], k.cells('blue', 4, 4), [s * (0.44 + i * 0.208), -0.2, (i % 2) * 0.006]);
    }
  },
  shard(k) {
    // torn off something bigger: a bent plate, wrinkled foil and a stump of a truss
    const g = new SphereGeometry(0.8, 26, 14, 0.2, 1.5, 0.9, 0.9);
    const p = g.getAttribute('position');
    const r = mulberry32(17);
    const edge = Array.from({ length: 27 }, () => 0.82 + 0.3 * r());
    for (let i = 0; i < p.count; i++) {
      const [x, y] = [i % 27, Math.floor(i / 27)];
      const out = y === 0 || y === 14 || x === 0 || x === 26 ? edge[(x * 7 + y) % 27] : 1;
      p.setXYZ(i, p.getX(i) * out + 0.05 * Math.sin(y * 1.1), p.getY(i) * out + 0.04 * Math.sin(x * 0.8), p.getZ(i) * (0.97 + 0.06 * Math.sin(x * 0.9 + y)));
    }
    g.computeVertexNormals();
    g.translate(-0.25, -0.1, -0.5);
    k.add(g, k.mat(0xa9acb2, 0.8, 0.42, { side: DoubleSide }));
    for (let i = 0; i < 3; i++) k.rod([-0.45 + i * 0.3, -0.35, 0.02], [-0.3 + i * 0.27, 0.42, -0.08 - i * 0.05], 0.02, k.grey);
    k.truss([-0.1, 0, -0.1], [0.55, 0.15, -0.5], 0.05, k.grey, 4);
    const foil = new SphereGeometry(0.3, 20, 12);
    const q = foil.getAttribute('position');
    for (let i = 0; i < q.count; i++) {
      const w = 0.6 + 0.4 * Math.sin(q.getX(i) * 31) * Math.sin(q.getY(i) * 27 + 1) + 0.25 * Math.sin(q.getZ(i) * 41);
      q.setXYZ(i, q.getX(i) * w * 1.5, q.getY(i) * w, q.getZ(i) * w * 0.7);
    }
    foil.computeVertexNormals();
    k.add(foil, k.gold, [-0.35, -0.3, -0.2]);
    k.rod([0.5, 0.14, -0.48], [0.75, -0.3, -0.5], 0.008, k.black);
    k.rod([0.5, 0.1, -0.5], [0.66, 0.5, -0.66], 0.008, k.mat(0x8a2a20, 0.1, 0.6));
  },
  station(k) {
    k.add(plating(), k.plates());
    k.add(blocks(), k.plates());
    const g = new Group();
    g.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), AIM);
    k.root.add(g);
    k.add(hollow(), k.plates(true), [0, 0, 0], [0, 0, 0], g);
    k.add(rim(), k.grey, [0, RIM_AT, 0], [Math.PI / 2, 0, 0], g);
    k.tube(0.03, 0.02, k.dark, [0, RIM_AT - 0.125, 0], [0, 0, 0], 0.024, 32, g);
    const fire = k.mat(0x0b2a12, 0, 0.4, { emissive: new Color(0x35ff6a), emissiveIntensity: 1.3 });
    k.tube(0.013, 0.004, fire, [0, RIM_AT - 0.113, 0], [0, 0, 0], 0.013, 24, g);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      k.tube(0.014, 0.014, k.dark, [0.27 * Math.cos(a), RIM_AT - 0.045, 0.27 * Math.sin(a)], [0, 0, 0], 0.011, 20, g);
      k.tube(0.006, 0.003, fire, [0.27 * Math.cos(a), RIM_AT - 0.037, 0.27 * Math.sin(a)], [0, 0, 0], 0.006, 12, g);
    }
  },
};

/** How it is held when you arrive, so that its best side shows. */
const POSE: Partial<Record<CraftModel, P>> = {
  voyager: [0.15, -0.5, 0.1], pioneer: [0.1, -0.6, 0.15], horizons: [-0.25, -0.55, 0], parker: [0, 0.3, 0.12], webb: [0.25, -0.5, 0], roadster: [0.12, 0.6, 0.06], hubble: [0.5, 0.3, 0.75], iss: [0.15, 0.35, 0], tiangong: [0.3, 0.4, 0], starlink: [0.35, 0.5, 0.1],
  gps: [0.3, 0.5, 0.1], comsat: [0.3, 0.45, 0.1], watcher: [0.2, 0.9, 0.1], relay: [0.3, 0.6, 0.1], stage: [0.5, 0, 1.0], capsule: [0.5, 0.3, 0.7], shard: [0.3, 0.4, 0.2],
};

/** A spacecraft; same handling as PlanetObject. From far away it is only a dot. */
export class CraftObject {
  readonly group = new Group();
  readonly body = new Mesh();
  readonly look = { rings: null, tilt: 0 };
  readonly mapped = false;
  private kit: Kit | null = null;
  private readonly sun = new DirectionalLight(0xffffff, 2.4);
  private readonly dot: Mesh<BufferGeometry, MeshBasicMaterial> | null = null;
  /** how far it has turned by itself */
  spin = 0;
  private readonly pose: P;

  constructor(private readonly b: SmallBody, near: boolean) {
    const { model } = b.craft!;
    this.pose = POSE[model] ?? [0, 0, 0];
    this.group.add(this.body);
    if (!near) {
      this.dot = new Mesh(new IcosahedronGeometry(0.7, 1), new MeshBasicMaterial({ color: 0xe8eefc }));
      this.body.add(this.dot);
      return;
    }
    this.build();
    this.body.add(this.kit!.root);
    // one part throws a soft shadow on the next
    this.kit!.root.traverse((m) => (m.castShadow = m.receiveShadow = true));
    this.sun.castShadow = true;
    const { shadow } = this.sun;
    shadow.mapSize.set(2048, 2048);
    Object.assign(shadow.camera, { left: -2.6, right: 2.6, top: 2.6, bottom: -2.6, near: 5, far: 15 });
    shadow.radius = 3;
    shadow.normalBias = 0.012;
    shadow.bias = -0.0006;
    this.group.add(this.sun, this.sun.target, this.fill());
    this.pointing();
  }

  private build(): void {
    this.kit = new Kit();
    BUILD[this.b.craft!.model](this.kit);
    this.kit.weld();
  }
  private fill(): HemisphereLight {
    const { nearEarthKm, invented } = this.b.craft!;
    if (invented) return new HemisphereLight(0x8b93a3, 0x4a4d54, 0.5);
    return new HemisphereLight(0x8fa9d6, 0x46525f, nearEarthKm && nearEarthKm < 1e5 ? 0.75 : 0.6);
  }

  private upClose: Group | null = null;
  private asked = false;
  /** For one that is only a dot so far. `px`: how big it is on screen, as a radius. A dot stays a small dot; when there is
   *  enough room for the real thing, that is built out of sight, and shows once `warm` is done with it. */
  fit(px: number, mirror: () => void, warm: (o: Scene) => Promise<void>): void {
    if (!this.dot) return;
    if (px > 7 && !this.asked) {
      this.asked = true;
      mirror();
      this.build();
      const g = new Group().add(this.kit!.root, this.sun, this.sun.target, this.fill());
      const aside = new Scene().add(g);
      void warm(aside as Scene).then(() => {
        if (!this.kit) return;
        this.upClose = g;
        g.visible = false;
        this.body.add(this.kit.root);
        this.group.add(g);
      });
    }
    const real = !!this.upClose && px > 5;
    if (this.upClose) this.upClose.visible = this.kit!.root.visible = real;
    this.dot.visible = !real;
    this.dot.scale.setScalar(Math.min(1, 2.4 / (0.7 * Math.max(px, 1e-3))));
  }

  showMapCentre(): void {}

  /** Turn its best side to someone looking along `viewDir`. */
  face(viewDir: Vector3): void {
    this.group.rotation.y = Math.atan2(-viewDir.x, -viewDir.z);
    this.aimSun();
  }

  /** Stand just like this; the Death Star turns its hollow a little to the left of whoever looks along q's -z, as in the sky over the ground. */
  stand(q: Quaternion): void {
    const d = AIM.clone().applyEuler(new Euler(...this.pose));
    this.group.quaternion.copy(q).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(-0.34, 0.82) - Math.atan2(d.x, d.z) - this.spin));
    this.aimSun();
  }

  private readonly toSun = new Vector3(0, 0, 1);
  /** the lamp hangs on the craft, and turns with it */
  private aimSun(): void {
    this.sun.position.copy(this.toSun).applyQuaternion(this.group.quaternion.clone().invert()).multiplyScalar(10);
  }

  setLight(dir: Vector3, color: Color): void {
    this.toSun.copy(dir).normalize();
    this.aimSun();
    this.sun.color.copy(color).lerp(new Color(1, 1, 1), 0.5);
  }

  /** How much of the sun's light gets here: none of it behind a world. */
  shade(light: number): void {
    this.sun.intensity = 2.4 * light;
  }
  /** What it is built of, to be made ready out of sight. */
  get parts(): Object3D {
    return this.group;
  }

  private pointing(): void {
    const [x, y, z] = this.pose;
    this.body.rotation.set(x + 0.05 * Math.sin(this.spin * 0.7), y + this.spin, z);
  }

  update(dt: number): void {
    this.spin += dt * (this.b.craft!.invented ? 0.008 : 0.045);
    if (this.kit) this.pointing();
  }

  dispose(): void {
    this.kit?.dispose();
    this.kit = null;
    this.dot?.geometry.dispose();
    this.dot?.material.dispose();
    this.sun.dispose();
  }
}
