import * as THREE from "three";
import { AIR, COMMON } from "./glsl";
import { OVER } from "./lights";
import type { Uniforms } from "./passes";
import type { V3 } from "./types";
import { INK, phrase, type WRITING } from "./writing";

/** Words that glow in the air or on a surface of the world. The light runs through them from left to right, bright where it has just arrived. */
const VERT = /* glsl */ `
in vec3 position;
uniform mat4 viewMatrix, projectionMatrix;
uniform vec3 uAt, uRight, uUp; uniform vec4 uSpan; uniform float uCap, uPower, uLength, uWhole;
out vec2 vInk; out vec3 vP; out float vIn;
void main() {
  vInk = mix(uSpan.xy, uSpan.zw, position.xy * .5 + .5);
  vP = uAt + (uRight * vInk.x + uUp * vInk.y) * uCap;
  // half a name at the edge of the picture is none
  vec4 a = projectionMatrix * viewMatrix * vec4(uAt, 1.), b = projectionMatrix * viewMatrix * vec4(uAt + uRight * uLength * uCap, 1.);
  vIn = 1. - uWhole * smoothstep(.95, .985, max(abs(a.x / a.w), abs(b.x / b.w)));
  gl_Position = uPower > .001 ? projectionMatrix * viewMatrix * vec4(vP, 1.) : vec4(2., 2., 2., 1.);
}
`;
const frag = (extra: string) => /* glsl */ `
${COMMON}
${AIR}
${INK}
in vec2 vInk; in vec3 vP; in float vIn;
layout(location = 0) out vec4 o;
uniform vec3 cameraPosition, uTint; uniform sampler2D uWords; uniform vec4 uBox; uniform vec3 uLine; uniform float uTime, uShown, uLength, uPower, uHalo;
${extra || "float part(vec2 p, vec3 at) { return 1.; }"}
void main() {
  float d = ink(uWords, uBox, uLine, vInk), w = max(fwidth(vInk.y) * .75, .004), run = uShown * (uLength + 1.8) - vInk.x;
  float body = smoothstep(-w, w, d), there = smoothstep(0., 1.6, run), tip = exp(-abs(run - .3) * 2.) * smoothstep(-.8, .3, run) * step(uShown, .995), have = part(vInk, vP);
  float live = .95 + .05 * noise(vec2(uTime * 2.1, uBox.x * 91. + uBox.y * 37.)), deep = smoothstep(.0, .13, d);
  vec3 hot = mix(uTint, vec3(dot(uTint, vec3(.38))), .30 * deep);
  vec3 c = hot * (1.5 + 2.4 * deep) * live * there + uTint * tip * 4.;
  // the air right next to a letter
  float halo = (exp(min(d, 0.) * 9.) * .20 * there + exp(-length(vec2(run - .3, vInk.y - .5)) * 2.6) * tip * .3) * uHalo, seen = clear(distance(vP, cameraPosition), .25), a = body * max(there, tip) * have;
  o = vec4((c * a + uTint * halo * (1. - a) * mix(.25, 1., have) * live) * uPower * seen * vIn, 0.);
}
`;

type Sheet = keyof typeof WRITING;

export class Sign {
  readonly mesh: THREE.Mesh;
  readonly uniforms: Uniforms;
  /** Length of the text in capital heights. */
  readonly length: number;

  /** `sheet` is the loaded picture `words-<sheet>.webp`. `part` can hide some of the letters: GLSL `float part(vec2 p, vec3 at)`, p in capital heights from the start of the baseline. `whole`: it is only there while all of it is in the picture. */
  constructor(sheet: THREE.Texture, name: Sheet, text: string, shared: Uniforms, { part = "", uniforms = {}, tint = [1, 0.5, 0.16] as V3, halo = 1, whole = false }: { part?: string; uniforms?: Uniforms; tint?: V3; halo?: number; whole?: boolean } = {}) {
    const p = phrase(name, text as never);
    this.length = p.length;
    this.uniforms = {
      ...shared, ...uniforms,
      uWords: { value: sheet }, uBox: { value: p.box }, uLine: { value: p.line }, uLength: { value: p.length }, uSpan: { value: new THREE.Vector4(-0.45, -0.75, p.length + 0.45, 1.5) },
      uAt: { value: new THREE.Vector3() }, uRight: { value: new THREE.Vector3(1, 0, 0) }, uUp: { value: new THREE.Vector3(0, 1, 0) }, uCap: { value: 1 },
      uTint: { value: new THREE.Vector3(...tint) }, uShown: { value: 1 }, uPower: { value: 0 }, uHalo: { value: halo }, uWhole: { value: whole ? 1 : 0 },
    };
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: frag(part), uniforms: this.uniforms, side: THREE.DoubleSide, ...OVER }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 16;
  }

  /** Where the text starts (or its middle), which way it runs and which way is up, and the height of its capitals in metres. */
  place(at: V3, right: V3, up: V3, cap: number, centred = false) {
    const u = this.uniforms, r = (u.uRight.value as THREE.Vector3).set(right[0], right[1], right[2]).normalize();
    (u.uUp.value as THREE.Vector3).set(up[0], up[1], up[2]).normalize();
    (u.uAt.value as THREE.Vector3).set(at[0], at[1], at[2]);
    if (centred) (u.uAt.value as THREE.Vector3).addScaledVector(r, (-this.length / 2) * cap);
    u.uCap.value = cap;
    return this;
  }

  /** `shown`: how much is written, 0 to 1. `power`: 0 is out, 1 a lamp, 2 dazzling. */
  show(shown: number, power: number) {
    this.uniforms.uShown.value = shown;
    this.uniforms.uPower.value = shown > 0 ? power : 0;
  }
}
