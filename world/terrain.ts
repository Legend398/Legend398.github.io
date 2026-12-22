import * as THREE from "three";
import type { Field } from "./field";
import { PATCH } from "./field";
import { COMMON, LAND, SKY } from "./glsl";
import type { Uniforms } from "./passes";
import { PRINTS } from "./trail";

/** Snow shading, shared by anything made of snow. */
export const SNOW = /* glsl */ `
uniform vec3 uAmbient;
uniform vec3 uLanternCol;
uniform vec4 uLantern;

/** Ice facets that flash as the moon or the camera moves. Cell size follows the pixel footprint so they never shimmer. */
float glints(vec2 p, vec3 V, vec3 L, mat2 toPx, float px) {
  float sum = 0.;
  vec3 H = normalize(V + L);
  float lod = log2(max(px * 210., 1.));
  float base = floor(lod);
  for (int k = 0; k < 2; k++) {
    float level = base + float(k);
    float weight = k == 0 ? 1. - fract(lod) : fract(lod);
    float cells = 42. / exp2(level);
    vec2 g = p * cells + level * 13.7;
    vec2 id = floor(g);
    vec3 r = h32(id);
    vec2 c = (fract(g) - (.15 + .7 * h22(id + 5.))) / cells;
    vec2 s = toPx * c;                                   // offset in pixels
    float dotShape = exp(-dot(s, s) * 1.15);
    vec2 tilt = (r.xy - .5) * 1.9;
    vec3 n = normalize(vec3(tilt.x, 1., tilt.y));
    float hit = pow(max(dot(n, H), 0.), 420.);
    sum += weight * dotShape * hit * (.35 + 5. * r.z * r.z * r.z);
  }
  return sum;
}

vec3 shadeSnow(vec3 P, vec3 N, vec3 V, float shadow, float ao, float lamp, vec4 matter, mat2 toPx, float px) {
  vec3 L = uMoonDir;
  float ndl = dot(N, L);
  float diff = sat((ndl + .18) / 1.18);
  // light leaks through snow, so shadow edges turn blue before they turn dark
  vec3 sh = pow(vec3(shadow), vec3(1.55, 1.12, .78));
  vec3 albedo = mix(vec3(.90, .93, .97), vec3(.42, .66, .86), matter.x * .75);
  // skylight is brighter on the moon's side of the sky, which is what gives shape to the shadows
  vec3 side = normalize(vec3(L.x * .8, .75, L.z * .8 + .55));
  vec3 up = mix(uHorizon * .55, uAmbient, sat(N.y * .5 + .5)) * (.52 + .62 * sat(dot(N, side)));
  vec3 bounce = uMoonCol * .045 * sat(1. - N.y) * ao;
  vec3 c = albedo * (uMoonCol * diff * sh + up * mix(.30, 1., ao) + bounce);

  // snow brightens towards the light at a low angle
  float graze = pow(1. - sat(dot(N, V)), 3.);
  float toward = pow(sat(dot(normalize(vec3(-V.x, 0., -V.z) + 1e-5), normalize(vec3(L.x, 0., L.z) + 1e-5))), 5.);
  vec3 warm = uMoonCol * vec3(1.22, 1.04, .80);
  c += warm * graze * toward * .62 * sh;

  // wind crust: a broad sheen, tight on ice
  vec3 H = normalize(V + L);
  float gloss = mix(34., 420., matter.x);
  float spec = pow(sat(dot(N, H)), gloss) * (gloss + 8.) / 25.;
  float f = .025 + .975 * pow(1. - sat(dot(H, V)), 5.);
  c += warm * spec * f * mix(.75, 1.6, matter.x) * shadow * step(0., ndl);

  // facets
  // from high up they would look like stars, so there are fewer of them
  c += uMoonCol * glints(P.xz, V, L, toPx, px) * 5.5 * mix(.30, 1., smoothstep(.030, .007, px)) * shadow * (1. - matter.x);

  // lantern
  if (uLantern.w > 0.) {
    vec3 l = uLantern.xyz - P; float d2 = dot(l, l); float d = sqrt(d2); l /= max(d, 1e-3);
    float fall = 1. / (1. + 3.2 * d2 / (uLantern.w * uLantern.w)) * smoothstep(uLantern.w * 3.2, uLantern.w * .6, d);
    float nl = sat((dot(N, l) + .25) / 1.25);
    c += albedo * uLanternCol * fall * nl * (.12 + .88 * lamp) * .40;
    c += uLanternCol * glints(P.xz + 3., V, l, toPx, px) * fall * 3. * lamp;
  }
  // light held inside the snow
  c += uLanternCol * matter.y;
  return c;
}
`;

export const FOG = /* glsl */ `
uniform float uTime;
uniform vec2 uFog;     // density, height falloff
uniform float uBank;   // the mist in front of the mountains, 0 where there are none
vec3 airlight(vec3 c, vec3 P, vec3 cam) {
  vec3 v = P - cam; float d = length(v); vec3 dir = v / d;
  float a = 1. - exp(-pow(d * uFog.x, 1.45) * exp(-max(P.y, 0.) * uFog.y));
  vec3 air = skyBase(normalize(vec3(dir.x, max(dir.y, .012), dir.z)));
  c = mix(c, air, a);
  // valley mist: a low bank between the plain and the range. The plain dissolves into it and the range stands up out of it.
  float r = length(P.xz);
  float drift = noise(vec2(P.x * .017 + uTime * .010, P.z * .010)) * .65 + noise(vec2(P.x * .052 - uTime * .013, P.y * .12)) * .35;
  float depth = smoothstep(34., 118., r);
  float bank = 1. - exp(-depth * depth * (2.2 + 3.4 * drift) * exp(-max(P.y + .5, 0.) * mix(.34, .15, drift)));
  float toMoon = sat(dot(normalize(vec3(dir.x, 0., dir.z)), normalize(vec3(uMoonAt.x, 0., uMoonAt.z))));
  vec3 mist = uHorizon * 1.25 + uMoonCol * (.020 + .17 * pow(toMoon, 7.) + .22 * pow(toMoon, 60.)) * uGlow;
  return mix(c, mist, bank * uBank);
}
`;

const VERT = /* glsl */ `
${COMMON}
${LAND}
in vec3 position;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform sampler2D uField;
uniform float uPatch;
out vec3 vP;
out vec2 vUv;
out float vIn;
void main() {
  vec2 g = position.xy;
  vec2 a = abs(g), s = sign(g);
  vec2 inner = a / .74 * (uPatch * .5);
  vec2 t = max((a - .74) / .26, 0.);
  vec2 p = s * mix(inner, uPatch * .5 + pow(t, vec2(2.3)) * 330., step(.74, a));
  vUv = p / uPatch + .5;
  vec2 e = smoothstep(vec2(.5), vec2(.455), abs(vUv - .5));
  vIn = e.x * e.y;
  float far = drifts(p).x;
  float h = vIn > 0. ? mix(far, textureLod(uField, vUv, 0.).r, vIn) : far;
  vP = vec3(p.x, h, p.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
}
`;

const FRAG = /* glsl */ `
${COMMON}
${LAND}
${SKY}
${SNOW}
${FOG}
in vec3 vP; in vec2 vUv; in float vIn;
layout(location = 0) out vec4 o;
uniform vec3 cameraPosition;
uniform sampler2D uField;
uniform sampler2D uMatter;
uniform sampler2D uLight;
uniform float uPatch;
${PRINTS}
void main() {
  vec3 V = cameraPosition - vP; float dist = length(V); V /= dist;
  vec2 jx = dFdx(vP.xz), jy = dFdy(vP.xz);
  float px = max(length(jx), length(jy));
  mat2 toPx = inverse(mat2(jx, jy) + mat2(1e-6, 0., 0., 1e-6));
  vec2 slope = drifts(vP.xz).yz;
  vec4 matter = vec4(0.);
  vec3 light = vec3(1., 1., 0.);
  if (vIn > 0.) {
    vec4 f = texture(uField, vUv);
    slope = mix(slope, f.yz, vIn);
    matter = texture(uMatter, vUv) * vIn;
    light = mix(light, texture(uLight, vUv).rgb, vIn);
  }
  // grain the eye can almost feel, faded out before it can alias
  float near = smoothstep(.055, .008, px);
  if (near > 0.) {
    vec3 n1 = noised(vP.xz * 9.), n2 = noised(R2 * vP.xz * 31.);
    slope += (n1.yz * 9. * .0042 + n2.yz * 31. * .0011) * near * (1. - matter.x);
  }
  // boot prints
  if (uTrod.z > 0. && vIn > .5) {
    vec4 k = track(vP.xz);
    if (abs(k.y) < .5 && k.x > uTrod.x - 1. && k.x < uTrod.y + 1.) {
      float e = max(.006, px * .7), h = printAt(k.x, k.y);
      vec2 g = vec2(printAt(k.x + e, k.y) - h, printAt(k.x, k.y + e) - h) / e;
      vec2 T = normalize(k.zw), R = vec2(-T.y, T.x);
      float seen = uTrod.z * smoothstep(.10, .03, px);
      slope += (g.x * T + g.y * R) * seen;
      // the wall of a print shades its floor; with the moon this low, nearly all of it
      float moonClimb = .22 * uMoonDir.y / max(length(uMoonDir.xz), .05), dark = uTrod.z * smoothstep(.16, .05, px);
      light.r *= 1. - .92 * smoothstep(moonClimb * .55, moonClimb * 1.25, -h) * dark;
      light.g *= 1. + 4.5 * min(h, 0.) * uTrod.z * smoothstep(.22, .05, px);
      if (uLantern.w > 0.) { float lampClimb = .22 * (uLantern.y - vP.y) / max(length(uLantern.xz - vP.xz), .1); light.b *= 1. - .85 * smoothstep(lampClimb * .55, lampClimb * 1.25, -h) * dark; }
    }
  }
  vec3 N = normalize(vec3(-slope.x, 1., -slope.y));
  light.r *= sunlit(vP);
  // thin cloud drifts over the plain, so the light lies in pools; the middle, where things happen, stays clear
  float pool = smoothstep(.34, .66, noise(vP.xz * .030 + vec2(uTime * .012, 4.)) * .7 + noise(vP.xz * .071 + 9.) * .3);
  light.r *= mix(1., mix(.36, 1., pool), smoothstep(13., 34., length(vP.xz * vec2(.82, 1.))));
  vec3 c = shadeSnow(vP, N, V, light.r, light.g, light.b, matter, toPx, px);
  o = vec4(airlight(c, vP, cameraPosition), dist);
}
`;

export class Terrain {
  readonly mesh: THREE.Mesh;
  constructor(field: Field, segments: number, shared: Uniforms) {
    const geometry = new THREE.PlaneGeometry(2, 2, segments, segments);
    const material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: THREE.DoubleSide,
      uniforms: {
        ...shared,
        uPatch: { value: PATCH },
        uField: { value: field.field.textures[0] },
        uMatter: { value: field.field.textures[1] },
        uLight: { value: field.light.texture },
        uTrack: { value: null },
        uTrod: { value: new THREE.Vector4(0, 0, 0, 0) },
      },
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.frustumCulled = false;
  }
  /** The path walked in the current scene, and how much of it has been walked. */
  tread(track: THREE.Texture | null, from: number, to: number, strength: number) {
    const u = (this.mesh.material as THREE.RawShaderMaterial).uniforms;
    u.uTrack.value = track;
    (u.uTrod.value as THREE.Vector4).set(from, to, track ? strength : 0, 0);
  }
  setLight(texture: THREE.Texture) {
    (this.mesh.material as THREE.RawShaderMaterial).uniforms.uLight.value = texture;
  }
  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
