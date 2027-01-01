import { ShaderChunk } from 'three';

/** Depth is kept as a logarithm, so that a telescope of 20 m and the orbit of Neptune fit in one picture. three.js counts from one unit on, which
 *  is finer than needed far away and too coarse for anything small; this counts from a millionth of a unit. */
const FINE = '1e6';

/** needs `logDepthBufFC`, which three.js sets from how far the camera sees */
const SCALE = `(2.0 / log2(1.0 + ${FINE} * (exp2(2.0 / logDepthBufFC) - 1.0)))`;
/** ...and declared once, whether by three.js's own parts or by ours */
export const LOG_FC = `#ifndef LOG_FC
#define LOG_FC
uniform float logDepthBufFC;
#endif`;
/** for vertex shaders that work it out themselves, `w`: how far away */
export const logZ = (w: string): string => `(log2(max(1e-6, 1.0 + ${FINE} * (${w}))) * ${SCALE} - 1.0)`;
/** the way back, from what the depth texture holds */
export const depthBack = (d: string, far: string): string => `((exp2(${d} * log2(${FINE} * ${far} + 1.0)) - 1.0) / ${FINE})`;

ShaderChunk.logdepthbuf_pars_vertex = `#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
${LOG_FC}
varying float vFragDepth;
varying float vIsPerspective;
#endif`;
ShaderChunk.logdepthbuf_vertex = `#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
vFragDepth = 1.0 + ${FINE} * gl_Position.w;
vIsPerspective = isPerspectiveMatrix(projectionMatrix) ? ${SCALE} : 0.0;
#endif`;
ShaderChunk.logdepthbuf_fragment = `#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
gl_FragDepth = vIsPerspective == 0.0 ? gl_FragCoord.z : log2(vFragDepth) * vIsPerspective * 0.5;
#endif`;
ShaderChunk.logdepthbuf_pars_fragment = `#ifdef USE_LOGARITHMIC_DEPTH_BUFFER
varying float vFragDepth;
varying float vIsPerspective;
#endif`;
