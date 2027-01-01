import { Mesh, NoBlending, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, WebGLRenderTarget, type WebGLRenderer } from 'three';

/** The stars behind a planet, kept as a picture of exactly the size of the screen, so that every star stays a sharp point. */
export class SkyPicture {
  private target: WebGLRenderTarget | null = null;
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly material = new ShaderMaterial({
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
uniform sampler2D tMap;
uniform float uGain;
void main() {
  vec3 c = texelFetch(tMap, ivec2(gl_FragCoord.xy), 0).rgb;
  // dimmed, the brightest stars keep some of their sparkle
  gl_FragColor = vec4(c * mix(uGain, 1.0, 0.4 * smoothstep(0.8, 1.0, min(c.r, min(c.g, c.b)))), 1.0);
}
`,
    uniforms: { tMap: { value: null }, uGain: { value: 1 } },
    blending: NoBlending,
    depthTest: false,
    depthWrite: false,
  });

  constructor() {
    const quad = new Mesh(new PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  get width(): number {
    return this.target?.width ?? 0;
  }
  get height(): number {
    return this.target?.height ?? 0;
  }

  /** What to draw the sky into. */
  sized(w: number, h: number): WebGLRenderTarget {
    if (this.width !== w || this.height !== h) {
      this.target?.dispose();
      this.target = new WebGLRenderTarget(w, h, { depthBuffer: false });
      this.material.uniforms.tMap.value = this.target.texture;
    }
    return this.target!;
  }

  /** Fill what is being drawn with it, `gain` times as bright. */
  draw(r: WebGLRenderer, gain = 1): void {
    this.material.uniforms.uGain.value = gain;
    const clear = r.autoClear;
    r.autoClear = false;
    r.render(this.scene, this.camera);
    r.autoClear = clear;
  }
}
