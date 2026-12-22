import * as THREE from "three";
import { AIR, COMMON } from "./glsl";
import type { Uniforms } from "./passes";
import { HALO } from "./sky";

/**
 * Airborne ice crystals ("diamond dust"). Each one only flashes when it happens to sit at the angle where
 * hexagonal ice bends light, about 22° from the moon. Nobody draws the ring: it appears because of where the crystals are.
 */
const VERT = /* glsl */ `
${COMMON}
${HALO}
in vec4 aSeed;
uniform mat4 viewMatrix, projectionMatrix;
uniform vec3 cameraPosition;
uniform vec3 uMoonDir, uMoonCol, uAmbient;
uniform vec3 uWind;
uniform float uTime, uDust, uScale, uHaloGain;
uniform vec3 uBox;
out vec3 vCol; out float vSoft; out float vFar;
void main() {
  float s1 = aSeed.w;
  vec3 p = aSeed.xyz * uBox;
  p += uWind * uTime * (.55 + .9 * s1);
  p.y -= uTime * (.10 + .22 * fract(s1 * 7.3));
  p += vec3(sin(uTime * .31 + s1 * 60.), sin(uTime * .23 + s1 * 91.), cos(uTime * .27 + s1 * 37.)) * .35;
  vec3 origin = cameraPosition + vec3(0., uBox.y * .18, 0.);
  p = mod(p - origin + uBox * .5, uBox) - uBox * .5 + origin;
  vec3 v = p - cameraPosition; float dist = length(v); v /= dist;
  vFar = dist;
  float deg = degrees(acos(clamp(dot(v, uMoonDir), -1., 1.)));
  vec3 ring = halo22(deg);
  float corona = exp(-deg / 7.);
  // tumbling plates: brief flashes, much more often inside the ring
  float ph = uTime * (.6 + 2.4 * fract(s1 * 13.7)) + s1 * 311.;
  float flash = pow(.5 + .5 * sin(ph), 26.);
  float steady = .10 + .22 * pow(.5 + .5 * sin(ph * .37), 6.);
  vec3 c = uMoonCol * (ring * (flash * 5.5 + steady) * uHaloGain + corona * (.10 + flash * .55) + flash * .018) + uAmbient * .05;
  float edge = smoothstep(.5, .36, max(abs(p.x - origin.x) / uBox.x, max(abs(p.y - origin.y) / uBox.y, abs(p.z - origin.z) / uBox.z)));
  float nearFade = smoothstep(.35, 1.6, dist);
  vec4 clip = projectionMatrix * viewMatrix * vec4(p, 1.);
  gl_Position = clip;
  float blur = smoothstep(4., .6, dist);
  float size = uScale * (.017 + .017 * s1 + ring.g * flash * .022 + blur * .035) / dist;
  float minPx = 1.25;
  vSoft = blur;
  vCol = c * edge * nearFade * uDust * min(1., size * size / (minPx * minPx)) * mix(1., .045, blur);
  gl_PointSize = clamp(size, minPx, 46.);
  if (max(vCol.r, vCol.b) < .0008) gl_Position = vec4(2., 2., 2., 1.);
}
`;

const FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;
${AIR}
in vec3 vCol; in float vSoft; in float vFar;
layout(location = 0) out vec4 o;
void main() {
  vec2 q = gl_PointCoord * 2. - 1.; float r = dot(q, q);
  if (r > 1. || hidden(vFar)) discard;
  float a = mix(exp(-r * 3.2), smoothstep(1., .55, r) * .8, vSoft);
  o = vec4(vCol * a, 0.);
}
`;

export class Dust {
  readonly points: THREE.Points;
  readonly uniforms: Uniforms;
  constructor(count: number, shared: Uniforms) {
    const seeds = new Float32Array(count * 4);
    let s = 1234567;
    const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < seeds.length; i++) seeds[i] = rand();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    this.uniforms = {
      ...shared,
      uDust: { value: 1 },
      uHaloGain: { value: 1 },
      uScale: { value: 900 },
      uBox: { value: new THREE.Vector3(46, 30, 46) },
      uWind: { value: new THREE.Vector3(0.5, 0, 0.25) },
    };
    this.points = new THREE.Points(
      geometry,
      new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      }),
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 20;
  }
}
