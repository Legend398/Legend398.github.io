import * as THREE from "three";
import { AIR, COMMON } from "./glsl";
import type { Uniforms } from "./passes";

/**
 * The one warm light. In the name it is the dot of the i; after that it goes where it is needed.
 * Drawn as a bright core plus the glow it makes in cold air.
 */
const VERT = /* glsl */ `
in vec3 position;
uniform mat4 viewMatrix, projectionMatrix;
uniform vec4 uLantern;
uniform float uSize;
out vec2 vQ; out float vFar;
void main() {
  vQ = position.xy;
  vec4 c = viewMatrix * vec4(uLantern.xyz, 1.);
  c.xyz *= 1. - min(.25, .13 / max(length(c.xyz), .01));   // just in front of the glass
  vFar = length(c.xyz) - .02;
  c.xy += position.xy * uSize * 9.;
  gl_Position = projectionMatrix * c;
}
`;

const FRAG = /* glsl */ `
${COMMON}
${AIR}
in vec2 vQ; in float vFar;
layout(location = 0) out vec4 o;
uniform vec3 uLanternCol;
uniform float uTime, uCore;
void main() {
  float r = length(vQ) * 9.;                       // 1 at the edge of the core
  if (r > 9.) discard;
  float near = hidden(vFar) ? 0. : 1.;
  float fw = fwidth(r);
  float core = smoothstep(1. + fw, 1. - fw * 1.5, r) * near;
  // hotter towards the middle, orange at the rim
  vec3 fire = mix(vec3(1.0, .40, .09), vec3(1.0, .80, .48), smoothstep(1.05, .15, r));
  float air = .030 / (.10 + r * r * .55) * smoothstep(9., 2., r);
  vec3 c = fire * core * uCore * 7. + uLanternCol * air * mix(.14, 1.1, near);
  o = vec4(c, core * min(uCore, 1.));
}
`;

export class Lantern {
  readonly mesh: THREE.Mesh;
  readonly uniforms: Uniforms;
  constructor(shared: Uniforms) {
    this.uniforms = { ...shared, uSize: { value: 0.5 }, uCore: { value: 1 } };
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms,
        transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 18;
  }
  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
