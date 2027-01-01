import { DataTexture, FloatType, NearestFilter, RepeatWrapping, RGFormat } from 'three';
import type { HeightField } from './terrain';

/** Side of the window, in cells of 1 m. */
export const HEIGHT_N = 160;
/** How far around a cell the land is looked at for the shade in hollows, in cells: a small and a wide ring. */
const [SMALL, WIDE] = [2, 6];

/** Ground heights around you as a texture, so that shaders can put grass on the ground and foam on the shore. Its second number is light baked into the
 *  ground: how far the land round about rises over the place, so hollows get less light from the sky. It repeats:
 *  walking only replaces the rows that come into view. */
export class HeightMap {
  readonly texture: DataTexture;
  private readonly data = new Float32Array(HEIGHT_N * HEIGHT_N * 2);
  private readonly atX = new Int32Array(HEIGHT_N * HEIGHT_N).fill(1 << 30);
  private readonly atZ = new Int32Array(HEIGHT_N * HEIGHT_N).fill(1 << 30);
  private cx = NaN;
  private cz = NaN;

  constructor(private readonly field: HeightField) {
    this.texture = new DataTexture(this.data, HEIGHT_N, HEIGHT_N, RGFormat, FloatType);
    this.texture.minFilter = this.texture.magFilter = NearestFilter;
    this.texture.wrapS = this.texture.wrapT = RepeatWrapping;
  }

  update(x: number, z: number): void {
    // in steps, so that most frames have nothing to do
    const [cx, cz] = [Math.round(x / 4) * 4, Math.round(z / 4) * 4];
    if (cx === this.cx && cz === this.cz) return;
    [this.cx, this.cz] = [cx, cz];
    const h = HEIGHT_N / 2;
    for (let j = cz - h; j < cz + h; j++)
      for (let i = cx - h; i < cx + h; i++) {
        const k = (((j % HEIGHT_N) + HEIGHT_N) % HEIGHT_N) * HEIGHT_N + (((i % HEIGHT_N) + HEIGHT_N) % HEIGHT_N);
        if (this.atX[k] === i && this.atZ[k] === j) continue;
        this.atX[k] = i;
        this.atZ[k] = j;
        this.data[2 * k] = this.field.height(i, j);
      }
    this.bake();
    this.texture.needsUpdate = true;
  }

  /** The land has changed. */
  again(): void {
    this.atX.fill(1 << 30);
    this.cx = NaN;
  }

  /** Cells near the edge of the window look across it; nothing that far out is shown. */
  private bake(): void {
    const { data } = this;
    const n = HEIGHT_N;
    for (let j = 0; j < n; j++) {
      const row = (r: number): number => ((j + r + n) % n) * n;
      const [here, a, b, c, d] = [row(0), row(-SMALL), row(SMALL), row(-WIDE), row(WIDE)];
      for (let i = 0; i < n; i++) {
        const four = 4 * data[2 * (here + i)];
        const near = data[2 * (a + i)] + data[2 * (b + i)] + data[2 * (here + ((i + SMALL) % n))] + data[2 * (here + ((i + n - SMALL) % n))];
        const wide = data[2 * (c + i)] + data[2 * (d + i)] + data[2 * (here + ((i + WIDE) % n))] + data[2 * (here + ((i + n - WIDE) % n))];
        data[2 * (here + i) + 1] = ((near - four) / SMALL) * 0.4 + ((wide - four) / WIDE) * 0.325;
      }
    }
  }

  dispose(): void {
    this.texture.dispose();
  }
}

/** GLSL: ground height at world x, z; right within about 75 m of you. */
export const HEIGHT_GLSL = /* glsl */ `
uniform sampler2D uHeights;
vec2 landCell(ivec2 c) { return texelFetch(uHeights, (c % ${HEIGHT_N} + ${HEIGHT_N}) % ${HEIGHT_N}, 0).rg; }
// height, and how hollow the place is
vec2 landAt(vec2 p) {
  vec2 f = floor(p);
  vec2 t = p - f;
  ivec2 c = ivec2(f);
  return mix(mix(landCell(c), landCell(c + ivec2(1, 0)), t.x), mix(landCell(c + ivec2(0, 1)), landCell(c + ivec2(1, 1)), t.x), t.y);
}
float groundAt(vec2 p) { return landAt(p).x; }
`;
