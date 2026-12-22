import * as THREE from "three";
import { COMMON, SKY } from "./glsl";
import type { Uniforms } from "./passes";

/** Brightness of a 22° halo at a given angle from the moon: sharp and slightly red inside, soft and blue outside. */
export const HALO = /* glsl */ `
vec3 halo22(float deg) {
  vec3 edge = vec3(21.6, 21.9, 22.25);
  vec3 x = vec3(deg) - edge;
  vec3 inner = smoothstep(vec3(-1.1), vec3(.55), x);
  vec3 outer = .62 * exp(-max(x, 0.) / 1.7) + .38 * exp(-max(x, 0.) / 6.5);
  return inner * outer;
}
`;

const VERT = /* glsl */ `
in vec3 position;
uniform mat4 uInvViewProj;
uniform vec3 cameraPosition;
out vec3 vDir;
void main() {
  gl_Position = vec4(position.xy, 1., 1.);
  vec4 w = uInvViewProj * vec4(position.xy, 1., 1.);
  vDir = w.xyz / w.w - cameraPosition;
}
`;

const FRAG = /* glsl */ `
${COMMON}
${SKY}
${HALO}
in vec3 vDir;
layout(location = 0) out vec4 o;
uniform sampler2D uMoonMap;
uniform vec4 uMoon;      // angular radius (rad), phase angle, side, brightness
uniform vec2 uFog;
uniform float uHalo;
uniform float uStars;
uniform float uClouds;
uniform float uTime;
uniform float uPx;       // radians per pixel

vec3 moonDisc(vec3 d, out float cover) {
  vec3 M = uMoonAt;
  vec3 X = normalize(cross(vec3(0, 1, 0), M)), Y = cross(M, X);
  // tilt the face a little, the way it sits over India at night
  float c = cos(.5), s = sin(.5);
  vec2 q = vec2(dot(d, X), dot(d, Y)) / uMoon.x * vec2(-1., 1.);
  float r2 = dot(q, q);
  float w = uPx / uMoon.x;
  cover = dot(d, M) > 0. ? smoothstep(1. + w, 1. - w, sqrt(r2)) : 0.;
  if (cover <= 0.) return vec3(0.);
  vec3 n = vec3(q, sqrt(max(1. - r2, 0.)));
  vec2 uv = mat2(c, -s, s, c) * q * .5 + .5;
  float a = texture(uMoonMap, uv).r;
  vec3 sun = normalize(vec3(sin(uMoon.y) * uMoon.z, .12, cos(uMoon.y)));
  // a moon as large as a face is always full
  float lit = mix(smoothstep(-.02, .42, dot(n, sun)), 1., smoothstep(.07, .13, uMoon.x));
  // thick weather dims it, most of all close to the ground
  lit *= exp(-uFog.x * 6.); cover *= mix(1., smoothstep(.0, .12, d.y), sat(uFog.x * 22.));
  vec3 day = mix(vec3(.30, .325, .38), vec3(1.0, .97, .89), smoothstep(.10, .86, a));
  return day * lit * uMoon.w * uMoonCol * mix(.86, 1., n.z);
}

void main() {
  vec3 d = normalize(vDir);
  vec3 c = skyBase(d);
  float ang = degrees(acos(clamp(dot(d, uMoonAt), -1., 1.)));

  // thin ice cloud: gives the halo something uneven to live in
  vec2 cp = d.xz / max(d.y + .12, .05);
  float veil = fbm(cp * vec2(1.1, 2.6) + vec2(uTime * .006, 0.));
  veil = smoothstep(.28, .78, veil) * smoothstep(0., .16, d.y);
  c += uMoonCol * halo22(ang) * uHalo * (.25 + .75 * veil);
  c += uMoonCol * veil * .010 * exp(-ang / 24.);

  // stars, dimmed by the moon the way they really are
  if (uStars > 0. && d.y > 0.) {
    vec2 g = vec2(atan(d.x, -d.z), asin(d.y)) * 74.;
    vec2 id = floor(g); vec3 r = h32(id);
    if (r.z > .86) {
      vec2 f = fract(g) - (.2 + .6 * r.xy);
      float mag = pow((r.z - .86) / .14, 5.);
      float s = exp(-dot(f, f) * mix(1400., 420., mag)) * (.10 + 1.6 * mag);
      s *= .8 + .2 * sin(uTime * (2. + r.x * 5.) + r.y * 40.);
      c += vec3(.86, .92, 1.) * s * uStars * smoothstep(.02, .25, d.y) * smoothstep(4., 26., ang);
    }
  }
  // broken cloud, blown slowly across: dark in the middle, bright where it thins out in front of the moon
  float over = 0.;
  if (uClouds > 0. && d.y > 0.) {
    vec2 q = d.xz / (d.y + .16) * 1.15 + uTime * vec2(.0062, .0040);
    float bend = fbm(q * .55 + 7.), thick = fbm(q * vec2(.9, 1.35) + bend * 1.5) + (noise(q * 7.) - .5) * .07;
    over = smoothstep(.62 - .30 * uClouds, .88 - .26 * uClouds, thick) * smoothstep(.0, .10, d.y);
    vec2 to = normalize(uMoonAt.xz / (uMoonAt.y + .16) - d.xz / (d.y + .16) + 1e-4);
    float lee = sat(.5 + (thick - fbm((q + to * .16) * vec2(.9, 1.35) + bend * 1.5)) * 3.4), rim = over * (1. - over) * 4.;
    float close = exp(-ang / 15.), near = exp(-ang / 5.);
    vec3 cloud = mix(uHorizon * .55 + uZenith * .5, uHorizon * 1.05, lee) + uMoonCol * (lee * (.035 + .20 * close) + rim * (.02 + .62 * close + 1.5 * near) + near * .5) * uGlow;
    c = mix(c, cloud, over * mix(.94, .80, near));
  }
  float cover; vec3 m = moonDisc(d, cover);
  cover *= 1. - .93 * over;
  // the air in front of the moon is still there, so the dark limb is never darker than the sky
  if (cover > 0.) c += m * cover;
  o = vec4(c, 900.);
}
`;

export class Sky {
  readonly mesh: THREE.Mesh;
  readonly uniforms: Uniforms;
  private inv = new THREE.Matrix4();
  constructor(moonMap: THREE.Texture, shared: Uniforms) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.uniforms = {
      ...shared,
      uMoonMap: { value: moonMap },
      uMoon: { value: new THREE.Vector4(0.03, 0.42, 1, 1.55) },
      uHalo: { value: 0.03 },
      uStars: { value: 1 },
      uClouds: { value: 0 },
      uPx: { value: 0.001 },
      uInvViewProj: { value: this.inv },
    };
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: VERT,
        fragmentShader: FRAG,
        uniforms: this.uniforms,
        depthWrite: false,
        depthFunc: THREE.LessEqualDepth,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }
  update(camera: THREE.PerspectiveCamera, heightPx: number) {
    this.inv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).invert();
    this.uniforms.uPx.value = THREE.MathUtils.degToRad(camera.fov) / heightPx;
  }
}
