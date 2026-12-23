import { DataTexture, FloatType, NearestFilter, RedFormat, RepeatWrapping } from 'three';
import type { HeightField } from './terrain';

/** Side of the window, in cells of 1 m. */
export const HEIGHT_N = 160;

/** Ground heights around you as a texture, so that shaders can put grass on the ground and foam on the shore. It repeats:
 *  walking only replaces the rows that come into view. */
export class HeightMap {
  readonly texture: DataTexture;
  private readonly data = new Float32Array(HEIGHT_N * HEIGHT_N);
  private readonly atX = new Int32Array(HEIGHT_N * HEIGHT_N).fill(1 << 30);
  private readonly atZ = new Int32Array(HEIGHT_N * HEIGHT_N).fill(1 << 30);
  private cx = NaN;
  private cz = NaN;

  constructor(private readonly field: HeightField) {
    this.texture = new DataTexture(this.data, HEIGHT_N, HEIGHT_N, RedFormat, FloatType);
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
        this.data[k] = this.field.height(i, j);
      }
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}

/** GLSL: ground height at world x, z; right within about 75 m of you. */
export const HEIGHT_GLSL = /* glsl */ `
uniform sampler2D uHeights;
float cellHeight(ivec2 c) { return texelFetch(uHeights, (c % ${HEIGHT_N} + ${HEIGHT_N}) % ${HEIGHT_N}, 0).r; }
float groundAt(vec2 p) {
  vec2 f = floor(p);
  vec2 t = p - f;
  ivec2 c = ivec2(f);
  return mix(mix(cellHeight(c), cellHeight(c + ivec2(1, 0)), t.x), mix(cellHeight(c + ivec2(0, 1)), cellHeight(c + ivec2(1, 1)), t.x), t.y);
}
`;
