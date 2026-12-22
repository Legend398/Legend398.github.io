import * as THREE from "three";
import { COMMON, SKY } from "./glsl";
import { ground } from "./land";
import type { Uniforms } from "./passes";
import { FOG } from "./terrain";

/** Snow-laden conifers. Mostly silhouettes at night, which is why the outline matters more than the needles. */
const VERT = /* glsl */ `
${COMMON}
in vec3 position; in vec3 normal; in float aTip;
in vec4 aTree;   // x, height of the ground, z, turn
in vec3 aBuild;  // height, width, seed
uniform mat4 viewMatrix, projectionMatrix;
uniform float uTime, uSway;
out vec3 vP; out vec3 vN; out vec3 vQ; out float vTip; out float vSeed;
void main() {
  float c = cos(aTree.w), s = sin(aTree.w); mat2 R = mat2(c, -s, s, c);
  vec3 q = position, n = normal;
  float lump = h11(floor(q.y * 9.) + aBuild.z * 37.);
  q.xz *= .86 + .28 * lump;
  q.xz = R * q.xz; n.xz = R * n.xz;
  vQ = q * aBuild.x; vTip = aTip; vSeed = aBuild.z;
  q *= vec3(aBuild.x * aBuild.y, aBuild.x, aBuild.x * aBuild.y);
  float sway = q.y * q.y * .0016 * uSway * sin(uTime * (.8 + .4 * aBuild.z) + aBuild.z * 30. + aTree.x * .2) + q.y * q.y * .0010 * uSway;
  q.x += sway; q.z += sway * .55;
  q.y += sin(uTime * 2.3 + aBuild.z * 50. + q.x * 3.) * .012 * uSway * aTip;
  vP = vec3(aTree.x, aTree.y - .06 * aBuild.x, aTree.z) + q; vN = normalize(n);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
}
`;

const FRAG = /* glsl */ `
${COMMON}
${SKY}
${FOG}
in vec3 vP; in vec3 vN; in vec3 vQ; in float vTip; in float vSeed;
layout(location = 0) out vec4 o;
uniform vec3 cameraPosition, uAmbient, uLanternCol;
uniform vec4 uLantern;
uniform float uLoad;
void main() {
  // the edge of a bough is a fringe, not a line
  float needle = noise(vec2(atan(vQ.z, vQ.x) * 46., vQ.y * 2.5 + vSeed * 40.)) * .6 + noise(vec2(atan(vQ.z, vQ.x) * 120., vQ.y * 5.)) * .4;
  if (vTip > .58 + .62 * needle) discard;
  vec3 toEye = cameraPosition - vP; float dist = length(toEye); vec3 V = toEye / dist, N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  vec3 r = vec3(noise(vP.xy * 7. + vSeed * 9.), noise(vP.zy * 7. + 4.), noise(vP.xz * 7.)) - .5;
  float grain = noise(vP.xy * 23. + vP.z * 11.);
  N = normalize(N + r * .55);
  // snow lies on top of each bough and slides off the tips
  float top = gl_FrontFacing ? 1. : 0.;
  float snow = top * smoothstep(.66 - .5 * uLoad, .92 - .5 * uLoad, N.y * .8 + r.x * 1.1 + (needle - .5) * .7 * vTip + .12 - .22 * vTip);
  vec3 needles = mix(vec3(.016, .026, .028), vec3(.040, .058, .052), grain);
  vec3 albedo = mix(needles, vec3(.86, .90, .96), snow);
  float ndl = dot(N, uMoonDir), inside = mix(.35, 1., vTip) * mix(.55, 1., smoothstep(0., .5, vQ.y));
  vec3 up = mix(uHorizon * .6, uAmbient * 1.15, sat(N.y * .5 + .5));
  vec3 c = albedo * (uMoonCol * sat((ndl + .25) / 1.25) * mix(.6, 1., vTip) + up * inside);
  // light comes through the frosted edges when the moon is behind
  float behind = pow(sat(dot(-V, uMoonDir)), 6.);
  c += uMoonCol * vec3(.80, .92, 1.) * behind * (.03 + .42 * smoothstep(.72, 1., vTip)) * (.4 + .6 * snow + .3 * grain);
  if (uLantern.w > 0.) {
    vec3 l = uLantern.xyz - vP; float d2 = dot(l, l); l /= sqrt(d2);
    c += albedo * uLanternCol * sat((dot(N, l) + .35) / 1.35) / (1. + 3.2 * d2 / (uLantern.w * uLantern.w)) * .5;
  }
  o = vec4(airlight(c, vP, cameraPosition), dist);
}
`;

export type Tree = { x: number; z: number; height: number; width?: number; turn?: number; y?: number };

/** One tree, one unit tall: skirts of drooping boughs, wide at the bottom. */
function conifer(layers: number, boughs: number) {
  const pos: number[] = [], nor: number[] = [], tip: number[] = [], index: number[] = [];
  let s = 90210;
  const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  let under = 0;
  for (let i = 0; i < layers; i++) {
    const k = i / (layers - 1), y = 0.10 + 0.86 * Math.pow(k, 0.92), reach = 0.215 * Math.pow(1 - k, 0.85) + 0.012, drop = 0.10 * (1 - k) + 0.035;
    const turn = rand() * Math.PI * 2, first = pos.length / 3, n = Math.max(5, Math.round(boughs * (0.55 + 0.45 * (1 - k)))) * 2;
    for (let j = 0; j <= n; j++) {
      const a = turn + ((j % n) / n) * Math.PI * 2, out = j % 2 === 0, jitter = out ? 0.80 + 0.34 * ((Math.sin((j % n) * 12.9 + i * 78.2) * 43758.5) % 1 + 1) % 1 : 0.52;
      const c = Math.cos(a), d = Math.sin(a), R = reach * jitter;
      // the last one is the leader: a thin point that grows out of the bough below it
      const ring: [number, number, number][] = i === layers - 1
        ? [[0.0006, 1, 0.3], [0.0065, (1 + under) / 2, 0.3], [0.013, under - 0.02, 0.3]]
        : [[0.012, y + drop * 0.72, 0], [R * 0.55, y + drop * (out ? 0.34 : 0.22), 0.5], [R, y - drop * (out ? 0.42 : 0.10), 1]];
      for (const [r, h, t] of ring) {
        pos.push(c * r, h, d * r);
        const l = Math.hypot(0.55, 0.84);
        nor.push((c * 0.55) / l, 0.84 / l, (d * 0.55) / l);
        tip.push(t);
      }
      if (j < n) {
        const o = first + j * 3;
        index.push(o, o + 3, o + 1, o + 3, o + 4, o + 1, o + 1, o + 4, o + 2, o + 4, o + 5, o + 2);
      }
    }
    under = y + drop * 0.72;
  }
  const base = pos.length / 3;
  for (let j = 0; j <= 6; j++) {
    const a = (j / 6) * Math.PI * 2;
    for (const [r, h] of [[0.021, -0.02], [0.012, 0.3]]) { pos.push(Math.cos(a) * r, h, Math.sin(a) * r); nor.push(Math.cos(a), 0, Math.sin(a)); tip.push(0); }
    if (j < 6) index.push(base + j * 2, base + j * 2 + 1, base + j * 2 + 2, base + j * 2 + 2, base + j * 2 + 1, base + j * 2 + 3);
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("aTip", new THREE.Float32BufferAttribute(tip, 1));
  g.setIndex(index);
  return g;
}

export class Trees {
  readonly mesh: THREE.Mesh;
  readonly uniforms: Uniforms;
  constructor(trees: readonly Tree[], shared: Uniforms, detail: "full" | "light" = "full") {
    const g = detail === "full" ? conifer(13, 9) : conifer(8, 7);
    const place = new Float32Array(trees.length * 4), build = new Float32Array(trees.length * 3);
    trees.forEach((t, i) => {
      place.set([t.x, t.y ?? ground(t.x, t.z), t.z, t.turn ?? i * 2.4], i * 4);
      build.set([t.height, t.width ?? 1, (i * 0.618) % 1], i * 3);
    });
    g.setAttribute("aTree", new THREE.InstancedBufferAttribute(place, 4));
    g.setAttribute("aBuild", new THREE.InstancedBufferAttribute(build, 3));
    g.instanceCount = trees.length;
    this.uniforms = { ...shared, uSway: { value: 1 }, uLoad: { value: 0.75 } };
    this.mesh = new THREE.Mesh(g, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
  }
  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** GLSL for a relief's fourth channel, so these trees throw moon shadows: `float trees(vec2 p)`. */
export const treeShadows = (trees: readonly Tree[]) => /* glsl */ `
float trees(vec2 p) {
  float h = 0.;
${trees.filter((t) => Math.max(Math.abs(t.x), Math.abs(t.z)) < 24).map((t) => `  h = max(h, ${t.height.toFixed(3)} * (1. - length(p - vec2(${t.x.toFixed(3)}, ${t.z.toFixed(3)})) / ${(t.height * 0.19 * (t.width ?? 1)).toFixed(3)}));`).join("\n")}
  return max(h, 0.);
}
`;
