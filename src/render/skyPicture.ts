import { Matrix4, Mesh, NoBlending, OrthographicCamera, PerspectiveCamera, PlaneGeometry, Scene, ShaderMaterial, WebGLRenderTarget, type CubeTexture, type WebGLRenderer } from 'three';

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

  private readonly quad: Mesh;
  constructor() {
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  private readonly way = new Matrix4();
  private readonly eye = new PerspectiveCamera();
  private readonly ball = new ShaderMaterial({
    vertexShader: /* glsl */ `
uniform mat4 uWay;
varying vec3 vWay;
void main() {
  vec4 far = uWay * vec4(position.xy, 1.0, 1.0);
  vWay = far.xyz / far.w;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`,
    fragmentShader: /* glsl */ `
uniform samplerCube tSky;
uniform float uGain;
varying vec3 vWay;
void main() {
  // all dimmed alike, as over the ground: kept bright, the far stars of the Milky Way would turn into grey dots
  gl_FragColor = vec4(textureCube(tSky, vWay).rgb * uGain, 1.0);
}
`,
    uniforms: { tSky: { value: null }, uGain: { value: 1 }, uWay: { value: this.way } },
    blending: NoBlending,
    depthTest: false,
    depthWrite: false,
  });
  /** Fill what is being drawn with a piece of a sky that goes all the way round. */
  round(r: WebGLRenderer, sky: CubeTexture, camera: PerspectiveCamera, gain = 1): void {
    // near a plane one length away: far ones would lose their last digits
    const eye = this.eye.copy(camera, false);
    [eye.near, eye.far] = [0.1, 10];
    eye.updateProjectionMatrix();
    this.way.copy(eye.projectionMatrix).invert().premultiply(new Matrix4().makeRotationFromQuaternion(camera.quaternion));
    Object.assign(this.ball.uniforms.tSky, { value: sky });
    this.ball.uniforms.uGain.value = gain;
    this.quad.material = this.ball;
    const clear = r.autoClear;
    r.autoClear = false;
    r.render(this.scene, this.camera);
    r.autoClear = clear;
    this.quad.material = this.material;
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
