import * as THREE from "three";
import { COMMON, SKY } from "./glsl";
import { PATCH } from "./field";
import type { Uniforms } from "./passes";
import { FOG } from "./terrain";

/**
 * Things cut from the same snow and ice: blocks, rods, cairns. One instanced mesh per kind.
 * Per instance: aPlace (x, y of the underside, z, turn), aSize (width, height, depth, bevel), aState (light inside 0-1, ice 0-1, fill level 0-1, fade 0-1).
 * `fill` lights the inside only up to that fraction of the height, which turns a rod into a gauge.
 */
const VERT = /* glsl */ `
in vec3 position; in vec3 normal;
in vec4 aPlace, aSize, aState;
uniform mat4 viewMatrix, projectionMatrix;
out vec3 vP; out vec3 vN; out vec3 vQ; out vec4 vState; out vec3 vHalf;
void main() {
  float c = cos(aPlace.w), s = sin(aPlace.w); mat2 R = mat2(c, -s, s, c);
  vec3 q = position * aSize.xyz; q.y += aSize.y * .5;
  vec3 n = normalize(normal / aSize.xyz);
  q.xz = R * q.xz; n.xz = R * n.xz;
  vP = aPlace.xyz + q; vN = n; vQ = position; vState = aState; vHalf = aSize.xyz * .5;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
  if (aState.w <= .001) gl_Position = vec4(2., 2., 2., 1.);
}
`;

const FRAG = /* glsl */ `
${COMMON}
${SKY}
${FOG}
in vec3 vP; in vec3 vN; in vec3 vQ; in vec4 vState; in vec3 vHalf;
layout(location = 0) out vec4 o;
uniform vec3 cameraPosition, uAmbient, uLanternCol;
uniform vec4 uLantern;
uniform sampler2D uField, uLight;
uniform float uPatch;
void main() {
  // fade by dithering, so nothing has to be sorted
  if (vState.w < .999 && ign(gl_FragCoord.xy) > vState.w) discard;
  vec3 V = normalize(cameraPosition - vP), N = normalize(vN);
  vec2 rough = vec2(noise(vP.xz * 5. + vP.y * 7.), noise(vP.zy * 5. + 3.)) - .5;
  N = normalize(N + vec3(rough.x, rough.y * .5, rough.x * .7) * mix(.16, .05, vState.y));
  float ground = textureLod(uField, vP.xz / uPatch + .5, 0.).r;
  float up = max(vP.y - ground, 0.);
  // follow the light down to the snow to see whether something is in the way
  vec2 foot = vP.xz - uMoonDir.xz * up / max(uMoonDir.y, .08);
  float open = smoothstep(.1, 1.2, up);
  float lit = sunlit(vP) * mix(1., textureLod(uLight, foot / uPatch + .5, 0.).r, .0 + .55 * (1. - open));
  float ndl = dot(N, uMoonDir);
  float diff = sat((ndl + .22) / 1.22);
  float ao = mix(.45, 1., smoothstep(0., .9, up)) * mix(.75, 1., sat(N.y * .5 + .5));
  vec3 snow = vec3(.90, .93, .97), ice = vec3(.30, .52, .74);
  vec3 albedo = mix(snow, ice, vState.y);
  vec3 sky = mix(uHorizon * .7, uAmbient * 1.15, sat(N.y * .5 + .5));
  vec3 c = albedo * (uMoonCol * diff * lit + sky * ao);
  // moonlight passing through ice: brightest where we look towards the moon
  float back = pow(sat(dot(-V, normalize(uMoonDir + N * .25))), 3.);
  c += uMoonCol * vec3(.42, .72, 1.) * back * .55 * vState.y * lit;
  vec3 H = normalize(V + uMoonDir);
  float f = .04 + .96 * pow(1. - sat(dot(N, V)), 5.);
  c += uMoonCol * pow(sat(dot(N, H)), mix(40., 260., vState.y)) * mix(.4, 7., vState.y) * step(0., ndl);
  c += skyBase(reflect(-V, N) * vec3(1., 1., 1.) + vec3(0., .02, 0.)) * f * vState.y * 1.4;
  // light held inside: warm, deepest in the middle, stopping at the fill line
  if (vState.x > 0.) {
    float level = smoothstep(vState.z + .02, vState.z - .02, vQ.y + .5);
    float core = .42 + .58 * pow(sat(dot(N, V)), 1.4);
    float grain = .82 + .36 * noise(vP.xy * 3.1 + vP.z * 2.3);
    c += vec3(3.2, 1.35, .42) * vState.x * level * core * grain * .62;
    c += vec3(3.2, 1.75, .8) * vState.x * smoothstep(.035, .0, abs(vQ.y + .5 - vState.z)) * step(vState.z, .995) * .8;
  }
  if (uLantern.w > 0.) {
    vec3 l = uLantern.xyz - vP; float d2 = dot(l, l); l /= sqrt(d2);
    c += albedo * uLanternCol * sat((dot(N, l) + .3) / 1.3) / (1. + 3.2 * d2 / (uLantern.w * uLantern.w));
  }
  o = vec4(airlight(c, vP, cameraPosition), distance(vP, cameraPosition));
}
`;

export type Solid = {
  /** x, height of the underside, z, turn in radians */
  place: readonly [number, number, number, number];
  /** width, height, depth */
  size: readonly [number, number, number];
  /** light inside 0-1 */
  glow?: number;
  /** 0 snow, 1 ice */
  ice?: number;
  /** light only reaches this fraction of the height */
  fill?: number;
  /** 0 hidden, 1 solid */
  fade?: number;
};

export class Solids {
  readonly mesh: THREE.Mesh;
  private place: THREE.InstancedBufferAttribute;
  private size: THREE.InstancedBufferAttribute;
  private state: THREE.InstancedBufferAttribute;
  private geometry = new THREE.InstancedBufferGeometry();
  private uniforms: Uniforms;

  constructor(kind: "block" | "rod", readonly count: number, shared: Uniforms, field: () => { height: THREE.Texture; light: THREE.Texture }) {
    const base = kind === "rod" ? new THREE.CylinderGeometry(0.5, 0.5, 1, 18, 1) : roundedBlock();
    this.geometry.index = base.index;
    this.geometry.setAttribute("position", base.getAttribute("position"));
    this.geometry.setAttribute("normal", base.getAttribute("normal"));
    const attribute = () => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.place = attribute();
    this.size = attribute();
    this.state = attribute();
    this.geometry.setAttribute("aPlace", this.place);
    this.geometry.setAttribute("aSize", this.size);
    this.geometry.setAttribute("aState", this.state);
    this.geometry.instanceCount = count;
    this.uniforms = { ...shared, uPatch: { value: PATCH }, uField: { value: field().height }, uLight: { value: field().light } };
    this.mesh = new THREE.Mesh(this.geometry, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms }));
    this.mesh.frustumCulled = false;
    this.mesh.onBeforeRender = () => {
      this.uniforms.uLight.value = field().light;
    };
  }

  set(index: number, solid: Solid) {
    const [x, y, z, turn] = solid.place, [w, h, d] = solid.size;
    this.place.setXYZW(index, x, y, z, turn);
    this.size.setXYZW(index, w, h, d, 0);
    this.state.setXYZW(index, solid.glow ?? 0, solid.ice ?? 0, solid.fill ?? 1, solid.fade ?? 1);
    this.place.needsUpdate = this.size.needsUpdate = this.state.needsUpdate = true;
  }

  dispose() {
    this.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** A unit cube with slightly softened edges, so moonlight catches the corners. */
function roundedBlock() {
  const n = 6, r = 0.06;
  const g = new THREE.BoxGeometry(1, 1, 1, n, n, n);
  const p = g.getAttribute("position") as THREE.BufferAttribute, m = g.getAttribute("normal") as THREE.BufferAttribute;
  const v = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // push the outer ring of vertices onto a rounded edge
    const snap = (x: number) => (Math.abs(x) > 0.49 ? Math.sign(x) * 0.5 : Math.abs(x) > 0.3 ? Math.sign(x) * (0.5 - r) : x);
    v.set(snap(v.x), snap(v.y), snap(v.z));
    c.set(THREE.MathUtils.clamp(v.x, -0.5 + r, 0.5 - r), THREE.MathUtils.clamp(v.y, -0.5 + r, 0.5 - r), THREE.MathUtils.clamp(v.z, -0.5 + r, 0.5 - r));
    v.sub(c);
    if (v.lengthSq() > 0) v.normalize();
    else v.fromBufferAttribute(m, i);
    m.setXYZ(i, v.x, v.y, v.z);
    v.multiplyScalar(r).add(c);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}
