import * as THREE from "three";
import { AIR, COMMON } from "./glsl";
import type { Uniforms } from "./passes";
import type { V3 } from "./types";

/** How everything in a stage's `floats` is laid over the world: colour already multiplied by coverage, coverage in alpha. */
export const OVER = { transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor } as const;

const instanced = (count: number, names: readonly string[], base: THREE.BufferGeometry) => {
  const g = new THREE.InstancedBufferGeometry();
  g.index = base.index;
  g.setAttribute("position", base.getAttribute("position"));
  const out = names.map((name) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute(name, a);
    return a;
  });
  g.instanceCount = count;
  return { geometry: g, attributes: out };
};

// ---- lamps ---------------------------------------------------------------------------------------------------------

const GLOW_VERT = /* glsl */ `
${COMMON}
uniform sampler2D uWorld;
in vec3 position; in vec4 aAt, aTint;
uniform mat4 viewMatrix, projectionMatrix;
out vec2 vQ; out vec3 vTint; out float vSize; out float vSeen;
void main() {
  vec4 c = viewMatrix * vec4(aAt.xyz, 1.); float far = length(c.xyz);
  // five looks at the lamp itself: its glow in the air goes out slowly as it slips behind something
  vec4 at = projectionMatrix * c; vec2 uv = at.xy / at.w * .5 + .5, r = vec2(projectionMatrix[0][0], projectionMatrix[1][1]) * aAt.w * .7 / max(at.w, .01) * .5;
  float seen = 0.;
  for (int i = 0; i < 5; i++) { vec2 k = i == 0 ? vec2(0) : vec2(i < 3 ? (i == 1 ? 1. : -1.) : 0., i < 3 ? 0. : (i == 3 ? 1. : -1.)), p = clamp(uv + k * r, .002, .998); seen += step(far - aAt.w * 2.2 - .05, textureLod(uWorld, p, 0.).a); }
  vSeen = seen / 5.; vTint = aTint.rgb; vQ = position.xy;
  float wide = max(aTint.a, 1.5); vSize = wide;
  c.xyz *= 1. - min(.2, aAt.w * 1.5 / max(far, .01));
  c.xy += position.xy * aAt.w * wide;
  gl_Position = projectionMatrix * c;
  if (aAt.w <= 0. || max(aTint.r, max(aTint.g, aTint.b)) <= .0005 || c.z > -.05) gl_Position = vec4(2., 2., 2., 1.);
}
`;
const GLOW_FRAG = /* glsl */ `
${COMMON}
in vec2 vQ; in vec3 vTint; in float vSize; in float vSeen;
layout(location = 0) out vec4 o;
void main() {
  float r = length(vQ) * vSize; if (r > vSize || vSeen <= 0.) discard;
  float fw = fwidth(r), core = smoothstep(1. + fw, 1. - fw * 1.5, r) * step(.3, vSeen), edge = smoothstep(vSize, vSize * .15, r);
  vec3 hot = mix(vTint, vec3(dot(vTint, vec3(.4))), .35 * smoothstep(1., .1, r));
  o = vec4(hot * core * 5. + vTint * .055 / (.10 + r * r * .42) * edge * vSeen, core * .9);
}
`;

/** Any number of small lamps: a bright core and the glow round it in cold air. */
export class Glows {
  readonly mesh: THREE.Mesh;
  readonly uniforms: Uniforms;
  private at: THREE.InstancedBufferAttribute;
  private tint: THREE.InstancedBufferAttribute;
  constructor(readonly count: number, shared: Uniforms) {
    const { geometry, attributes } = instanced(count, ["aAt", "aTint"], new THREE.PlaneGeometry(2, 2));
    [this.at, this.tint] = attributes;
    this.uniforms = { ...shared };
    this.mesh = new THREE.Mesh(geometry, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, uniforms: this.uniforms, ...OVER }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 17;
  }
  /** `size`: radius of the core. `color`: linear, times power; about 1 for a lamp that is on. `wide`: how many radii the glow reaches. */
  set(i: number, at: V3, size: number, color: V3, wide = 12) {
    this.at.setXYZW(i, at[0], at[1], at[2], size);
    this.tint.setXYZW(i, color[0], color[1], color[2], wide);
    this.at.needsUpdate = this.tint.needsUpdate = true;
  }
}

// ---- beams ---------------------------------------------------------------------------------------------------------

const BEAM_VERT = /* glsl */ `
${COMMON}
in vec3 position; in vec4 aFrom, aTo, aTint;
uniform mat4 viewMatrix, projectionMatrix;
uniform vec3 cameraPosition;
out vec3 vP; out vec2 vQ; out vec3 vTint; out float vSoft; out float vFace; out float vR; out float vLong;
void main() {
  vec3 axis = aTo.xyz - aFrom.xyz; float len = max(length(axis), 1e-3); axis /= len;
  float u = position.y * .5 + .5, r = mix(aFrom.w, aTo.w, u);
  vec3 p = aFrom.xyz + axis * len * u, eye = p - cameraPosition; float far = length(eye); eye /= max(far, 1e-3);
  vec3 side = cross(axis, eye); float across = length(side); side /= max(across, 1e-3);
  vP = p + side * position.x * r * 1.02;
  vQ = vec2(position.x, u); vTint = aTint.rgb; vSoft = aTint.a; vR = r; vLong = len;
  // looking along it the light adds up, and it is brightest when it comes towards you
  float toward = dot(axis, -eye); vFace = min(1. / max(across, .16), 5.) * (.55 + 1.9 * pow(sat(toward * .5 + .5), 5.)) * smoothstep(.02, .22, across);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
  if (max(aTint.r, max(aTint.g, aTint.b)) <= .0005) gl_Position = vec4(2., 2., 2., 1.);
}
`;
const beamFrag = (extra: string) => /* glsl */ `
${COMMON}
${AIR}
in vec3 vP; in vec2 vQ; in vec3 vTint; in float vSoft; in float vFace; in float vR; in float vLong;
layout(location = 0) out vec4 o;
uniform vec3 cameraPosition; uniform float uTime;
${extra || "float mist(vec3 p) { vec3 q = p * .16 + vec3(uTime * .05, -uTime * .012, uTime * .03); return .35 + 1.3 * (noise(q.xy + q.z * .7) * .6 + noise(q.zy * 2.7 + q.x * 1.9 + 9.) * .4); }"}
void main() {
  float far = distance(vP, cameraPosition), x = abs(vQ.x);
  // a round shaft of light is thickest in the middle, and its edge is only as sharp as the lamp behind it
  float shaft = mix(sqrt(max(1. - x * x, 0.)), exp(-x * x * 3.4) * smoothstep(1., .75, x), vSoft);
  float a = shaft * vFace * mist(vP) * pow(1. - vQ.y, 1.7) * smoothstep(0., .012, vQ.y) / (1. + vR * .55) * clear(far, max(vR * 1.2, .4)) * smoothstep(.2, 2.5, far);
  o = vec4(vTint * a * .55, 0.);
}
`;

/** Shafts of light in misty air. `mist` can be replaced by the density of the air of a place: GLSL `float mist(vec3 p)`, 1 on average. */
export class Beams {
  readonly mesh: THREE.Mesh;
  readonly uniforms: Uniforms;
  private from: THREE.InstancedBufferAttribute;
  private to: THREE.InstancedBufferAttribute;
  private tint: THREE.InstancedBufferAttribute;
  constructor(readonly count: number, shared: Uniforms, { mist = "", uniforms = {} }: { mist?: string; uniforms?: Uniforms } = {}) {
    const { geometry, attributes } = instanced(count, ["aFrom", "aTo", "aTint"], new THREE.PlaneGeometry(2, 2, 1, 24));
    [this.from, this.to, this.tint] = attributes;
    this.uniforms = { ...shared, ...uniforms };
    this.mesh = new THREE.Mesh(geometry, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: BEAM_VERT, fragmentShader: beamFrag(mist), uniforms: this.uniforms, side: THREE.DoubleSide, ...OVER }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 15;
  }
  /** From a lamp to where the light is spent, with the radius at both ends. `soft`: 0 for a crisp shaft, 1 for a hazy one. */
  set(i: number, from: V3, to: V3, r0: number, r1: number, color: V3, soft = 0.7) {
    this.from.setXYZW(i, from[0], from[1], from[2], r0);
    this.to.setXYZW(i, to[0], to[1], to[2], r1);
    this.tint.setXYZW(i, color[0], color[1], color[2], soft);
    this.from.needsUpdate = this.to.needsUpdate = this.tint.needsUpdate = true;
  }
}
