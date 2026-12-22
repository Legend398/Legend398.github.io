import * as THREE from "three";
import { AIR, COMMON, SKY } from "./glsl";
import { OVER } from "./lights";
import type { Uniforms } from "./passes";
import type { V3 } from "./types";

/** Steam, mist, spray, snow that comes down off a branch: soft bodies of air with light in them. One quad each, so a few dozen go a long way. */
const VERT = /* glsl */ `
in vec3 position; in vec4 aAt, aLook, aHeat;
uniform mat4 viewMatrix, projectionMatrix;
out vec2 vQ; out vec4 vLook; out vec4 vHeat; out vec3 vP; out float vFar; out float vSize; flat out vec3 vRight; flat out vec3 vUp;
void main() {
  vec4 c = viewMatrix * vec4(aAt.xyz, 1.); vec2 size = aAt.w * vec2(max(aLook.w, .01), 1.);
  vFar = length(c.xyz); vQ = position.xy; vLook = aLook; vHeat = aHeat; vSize = aAt.w;
  vRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]); vUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  c.xy += position.xy * size; vP = aAt.xyz + vRight * position.x * size.x + vUp * position.y * size.y;
  gl_Position = projectionMatrix * c;
  if (aLook.x <= .002 || aAt.w <= 0. || c.z > -.02) gl_Position = vec4(2., 2., 2., 1.);
}
`;
const FRAG = /* glsl */ `
${COMMON}
${SKY}
${AIR}
in vec2 vQ; in vec4 vLook; in vec4 vHeat; in vec3 vP; in float vFar; in float vSize; flat in vec3 vRight; flat in vec3 vUp;
layout(location = 0) out vec4 o;
uniform vec3 uAmbient, uLanternCol; uniform vec4 uLantern; uniform float uTime;
void main() {
  float r2 = dot(vQ, vQ); if (r2 > 1.) discard;
  float age = vLook.y, seed = vLook.z * 61.; vec2 roll = vec2(seed, seed * .7 - uTime * .12), q = vQ * vec2(max(vLook.w, 1.) * .6 + .4, 1.);
  // it billows while it is young and frays when it is old
  vec3 a = noised(q * 1.5 + roll), b = noised(R2 * q * 3.3 + roll * 1.7 + a.x), c = noised(q * 7.1 - roll);
  float body = a.x * .55 + b.x * .30 + c.x * .15, d = smoothstep(.0, mix(.38, .85, age), (1. - r2) * mix(1.25, .95, age) + (body - .52) * mix(1.1, 2.1, age) - .16);
  float thick = d * vLook.x * clear(vFar, vSize * .8) * smoothstep(.15, 1.2 + vSize * .3, vFar);
  if (thick <= .002) discard;
  vec2 bend = -(a.yz * .55 + b.yz * .25) * .5; vec3 back = cross(vRight, vUp);
  vec3 N = normalize(vRight * (vQ.x + bend.x) + vUp * (vQ.y + bend.y) + back * sqrt(max(1. - r2, .05)));
  float sun = sat((dot(N, uMoonDir) + .45) / 1.45), through = pow(sat(dot(-back, uMoonDir)), 4.) * (1. - d * .7);
  vec3 light = uMoonCol * (sun * .62 + through * .55) + mix(uHorizon * .8, uAmbient * 1.5, N.y * .5 + .5);
  if (uLantern.w > 0.) { vec3 l = uLantern.xyz - vP; float d2 = dot(l, l); light += uLanternCol * .30 / (1. + 5. * d2 / (uLantern.w * uLantern.w)) * (.5 + .5 * dot(N, l / sqrt(d2 + .01))); }
  // fire underneath, or a lamp inside
  light += vHeat.rgb * mix(1., sat(.55 - vQ.y * .6), step(.5, vHeat.a)) * (.55 + .7 * body);
  o = vec4(light * thick, thick);
}
`;

export type Puff = {
  at: V3;
  /** Radius upwards; `wide` times that sideways. */
  size: number;
  wide?: number;
  /** 0 to 1. Mist is 0.1 to 0.3, steam up to 0.9. */
  thick: number;
  /** 0 fresh and round, 1 torn and nearly gone. */
  age?: number;
  seed?: number;
  /** Light of its own, linear colour times power. `below` when it comes from a fire underneath. */
  heat?: V3;
  below?: boolean;
};

export class Puffs {
  readonly mesh: THREE.Mesh;
  readonly uniforms: Uniforms;
  private attributes: THREE.InstancedBufferAttribute[];
  private list: Puff[] = [];
  private order: number[] = [];
  private far: number[] = [];
  private eye = new THREE.Vector3();

  constructor(readonly count: number, shared: Uniforms) {
    const base = new THREE.PlaneGeometry(2, 2), g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute("position", base.getAttribute("position"));
    this.attributes = ["aAt", "aLook", "aHeat"].map((name) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    });
    this.uniforms = { ...shared };
    this.mesh = new THREE.Mesh(g, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms, ...OVER }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 14;
  }

  /** Everything that is in the air now, seen from `eye`: what is furthest away has to be drawn first. */
  draw(list: Puff[], eye: V3) {
    const { order, far, attributes: [at, look, heat] } = this, n = Math.min(list.length, this.count);
    this.list = list;
    this.eye.set(eye[0], eye[1], eye[2]);
    order.length = far.length = n;
    for (let i = 0; i < n; i++) { const p = list[i].at; order[i] = i; far[i] = (p[0] - eye[0]) ** 2 + (p[1] - eye[1]) ** 2 + (p[2] - eye[2]) ** 2; }
    order.sort((a, b) => far[b] - far[a]);
    for (let i = 0; i < n; i++) {
      const p = list[order[i]], h = p.heat;
      at.setXYZW(i, p.at[0], p.at[1], p.at[2], p.size);
      look.setXYZW(i, p.thick, p.age ?? 0.3, p.seed ?? order[i] * 0.37, p.wide ?? 1);
      heat.setXYZW(i, h?.[0] ?? 0, h?.[1] ?? 0, h?.[2] ?? 0, p.below ? 1 : 0);
    }
    at.needsUpdate = look.needsUpdate = heat.needsUpdate = true;
    (this.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount = n;
  }
}
