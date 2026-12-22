import * as THREE from "three";
import { AIR, COMMON } from "./glsl";
import type { Uniforms } from "./passes";

/** Falling snow around the camera. In still air flakes are soft dots; in a storm each one is drawn out along its own flight. */
const VERT = /* glsl */ `
${COMMON}
in vec3 position; in vec4 aSeed;
uniform mat4 viewMatrix, projectionMatrix;
uniform vec3 cameraPosition, uMoonDir, uMoonCol, uAmbient, uLanternCol, uFlight;
uniform vec4 uLantern;
uniform vec3 uBox, uTravelled;
uniform float uTime, uSnow, uRadius, uShutter;
out vec2 vQ; out vec4 vCol; out float vSoft; out float vFar;
void main() {
  vQ = position.xy;
  float s = aSeed.w;
  if (s > uSnow) { gl_Position = vec4(2., 2., 2., 1.); return; }
  float pace = .65 + .7 * fract(s * 17.3);
  vec3 p = aSeed.xyz * uBox + uTravelled * pace;
  p += vec3(sin(uTime * .9 + s * 71.), 0., cos(uTime * .8 + s * 53.)) * .16;
  vec3 o = cameraPosition; p = mod(p - o + uBox * .5, uBox) - uBox * .5 + o;
  vec3 v = p - cameraPosition; float d = length(v); vFar = d;
  vec3 c = uAmbient * 1.1 + uMoonCol * (.10 + .55 * pow(sat(dot(v / d, uMoonDir)), 6.));
  if (uLantern.w > 0.) { vec3 l = uLantern.xyz - p; float q = dot(l, l); c += uLanternCol * (.42 / (.22 + q)) * smoothstep(uLantern.w * 2.2, .3, sqrt(q)); }
  // flakes near the lens are out of focus: larger, fainter
  float blur = smoothstep(3.2, .5, d); vSoft = blur;
  float r = uRadius * (.6 + .8 * fract(s * 31.7)) * (1. + blur * 3.);
  vec4 a = viewMatrix * vec4(p, 1.), b = viewMatrix * vec4(p - uFlight * pace * uShutter, 1.);
  vec2 along = a.xy - b.xy; float len = length(along) * (1. - .7 * blur); along = len > 1e-4 ? along / len : vec2(0., 1.);
  vec2 across = vec2(-along.y, along.x);
  a.xy += along * position.y * (r + len * .5) + across * position.x * r;
  float fade = smoothstep(.9, 2.2, d) * smoothstep(uBox.x * .5, uBox.x * .30, d);
  vCol = vec4(c, fade * mix(.85, .10, blur) / (1. + len * .35 / r * .25));
  gl_Position = projectionMatrix * a;
}
`;

const FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;
${AIR}
in vec2 vQ; in vec4 vCol; in float vSoft; in float vFar;
layout(location = 0) out vec4 o;
void main() {
  float r = dot(vQ, vQ); if (r > 1. || hidden(vFar)) discard;
  float a = vCol.a * mix(exp(-r * 2.6), smoothstep(1., .25, r), vSoft);
  // mostly they add light: a flake that is darker than the snow behind it looks like dirt on the lens
  o = vec4(vCol.rgb * a, a * mix(.70, .22, vSoft));
}
`;

export class Flakes {
  readonly mesh: THREE.Mesh;
  readonly uniforms: Uniforms;
  private travelled = new THREE.Vector3();

  constructor(count: number, shared: Uniforms) {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const seeds = new Float32Array(count * 4);
    let s = 7654321;
    for (let i = 0; i < seeds.length; i++) seeds[i] = (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    geometry.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 4));
    geometry.instanceCount = count;
    this.uniforms = {
      ...shared, uSnow: { value: 0 }, uRadius: { value: 0.017 }, uShutter: { value: 1 / 40 },
      uBox: { value: new THREE.Vector3(26, 16, 26) }, uFlight: { value: new THREE.Vector3() }, uTravelled: { value: this.travelled },
    };
    this.mesh = new THREE.Mesh(geometry, new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms, transparent: true, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 22;
  }

  /** `amount` 0 to 1; `wind` in units a second. */
  step(dt: number, amount: number, windDir: THREE.Vector2, wind: number) {
    const flight = this.uniforms.uFlight.value as THREE.Vector3;
    flight.set(windDir.x * wind, -0.55 - wind * 0.10, windDir.y * wind);
    this.travelled.addScaledVector(flight, dt);
    this.uniforms.uSnow.value = amount;
    this.mesh.visible = amount > 0.002;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
