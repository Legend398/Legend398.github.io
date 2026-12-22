import * as THREE from "three";
import { PATCH } from "./field";
import { AIR, COMMON } from "./glsl";
import { Pass, target, type Uniforms } from "./passes";

/**
 * Spindrift. Every grain is simulated on the GPU: the wind carries it, the land steers it, gravity brings it back,
 * and when it touches the snow it creeps, hops and settles. Grains collide with whatever relief is there right now.
 */
const SIMULATE = /* glsl */ `
${COMMON}
in vec2 vUv;
layout(location = 0) out vec4 oPos; // xyz, life
layout(location = 1) out vec4 oVel; // xyz, kind
uniform sampler2D uPos, uVel, uField;
uniform float uDt, uTime, uPatch, uWind;
uniform vec2 uWindDir;
uniform sampler2D uHit;  // where the hand is and was
uniform vec2 uHand;      // radius, strength
uniform vec4 uSource;   // x, z, radius, share of grains born here
uniform vec4 uFlow;     // slope pull, lift, drag, height of birth
float n3(vec3 p) { float i = floor(p.y); float f = fract(p.y); f = f * f * (3. - 2. * f); return mix(noise(p.xz + i * 17.13), noise(p.xz + (i + 1.) * 17.13), f); }
vec3 swirl(vec3 p) {
  float e = .35;
  float a = n3(p + vec3(0, 0, e)) - n3(p - vec3(0, 0, e)), b = n3(p + vec3(e, 0, 0)) - n3(p - vec3(e, 0, 0));
  float c = n3(p.zyx + 31. + vec3(0, 0, e)) - n3(p.zyx + 31. - vec3(0, 0, e)), d = n3(p.yxz + 57. + vec3(e, 0, 0)) - n3(p.yxz + 57. - vec3(e, 0, 0));
  return vec3(a - c * .5, d * .8, -b + c * .5) / (2. * e);
}
void main() {
  ivec2 id = ivec2(gl_FragCoord.xy);
  vec4 P = texelFetch(uPos, id, 0), Q = texelFetch(uVel, id, 0);
  float seed = h21(vec2(id) + .5);
  vec3 p = P.xyz, v = Q.xyz; float life = P.w - uDt / mix(3.5, 11., seed);
  vec2 along = uWindDir;
  vec4 land = textureLod(uField, p.xz / uPatch + .5, 0.);
  float up = p.y - land.r;

  vec3 w = vec3(along.x, 0., along.y) * uWind * (.22 + .78 * smoothstep(0., 1.3, up));
  w += swirl(p * .30 + vec3(uTime * .05, uTime * .10, 0.)) * uWind * .85;
  w.y += dot(w.xz, land.yz) * exp(-max(up, 0.) * 1.3);
  w.y += uFlow.y * exp(-max(up, 0.) * .8);
  w.xz -= land.yz * uFlow.x;                         // grains can also run downhill
  if (uHand.y > 0.) {
    vec4 hit = texelFetch(uHit, ivec2(0), 0);
    vec2 h = p.xz - hit.xy, push = (hit.xy - hit.zw) / max(uDt, .004); float speed = length(push), hd = dot(h, h);
    push *= min(1., 11. / max(speed, 1e-3)) * .6;
    w += vec3(push.x, min(speed, 11.) * .24, push.y) * uHand.y * exp(-hd / (uHand.x * uHand.x));
  }

  v += (w - v) * (1. - exp(-uDt * uFlow.z));
  v.y -= uDt * mix(1.1, 3.2, seed);
  p += v * uDt;
  land = textureLod(uField, p.xz / uPatch + .5, 0.);
  if (p.y < land.r + .015) {
    p.y = land.r + .015;
    float r = h21(vec2(id) + fract(uTime) * 91.7);
    v.y = r > .965 ? 1.1 + 1.6 * seed : max(0., -v.y * .22);   // a hop now and then
    v.xz *= .90;
  }
  bool out_ = max(abs(p.x), abs(p.z)) > uPatch * .495;
  if (life <= 0. || out_ || P.w <= -1.) {
    vec3 r = h32(vec2(id) + vec2(fract(uTime * .37) * 173.1, fract(uTime * .11) * 91.3));
    vec2 q = (r.xy - .5) * uPatch * .97;
    if (r.z < uSource.w) { float a = r.x * 6.2831853; q = uSource.xy + vec2(cos(a), sin(a)) * sqrt(r.y) * uSource.z; }
    q = clamp(q, vec2(-uPatch * .49), vec2(uPatch * .49));
    p = vec3(q.x, textureLod(uField, q / uPatch + .5, 0.).r + .02 + uFlow.w * h21(r.xy), q.y);
    v = vec3(0.); life = P.w <= -1. ? r.y : 1.;
  }
  oPos = vec4(p, life); oVel = vec4(v, seed);
}
`;

const VERT = /* glsl */ `
${COMMON}
in vec3 position;
uniform mat4 viewMatrix, projectionMatrix;
uniform vec3 cameraPosition;
uniform sampler2D uPos, uVel, uField, uLight;
uniform float uPatch, uScale, uGrainSize, uGrains;
uniform vec3 uMoonDir, uMoonCol, uAmbient, uLanternCol;
uniform vec4 uLantern;
uniform int uSide;
out vec4 vCol; out float vFar;
void main() {
  ivec2 id = ivec2(gl_VertexID % uSide, gl_VertexID / uSide);
  vec4 P = texelFetch(uPos, id, 0); vec4 Q = texelFetch(uVel, id, 0);
  vec3 v = cameraPosition - P.xyz; float dist = length(v); v /= dist; vFar = dist - .05;
  // follow the light down to the snow to find out whether this grain is in shadow
  float h = textureLod(uField, P.xz / uPatch + .5, 0.).r;
  float up = max(P.y - h, 0.);
  vec2 foot = P.xz - uMoonDir.xz * up / max(uMoonDir.y, .08);
  float lit = textureLod(uLight, foot / uPatch + .5, 0.).r;
  float forward = pow(max(dot(-v, uMoonDir), 0.), 5.);
  vec3 c = uMoonCol * lit * (.34 + 2.1 * forward) + uAmbient * .9;
  if (uLantern.w > 0.) { vec3 l = uLantern.xyz - P.xyz; float d2 = dot(l, l); c += uLanternCol * 1.3 / (1. + 3.2 * d2 / (uLantern.w * uLantern.w)) * exp(-d2 / (uLantern.w * uLantern.w * 3.)); }
  float age = smoothstep(0., .12, P.w) * smoothstep(1., .90, P.w);
  float size = uScale * uGrainSize * (.55 + .9 * Q.w) / dist;
  float minPx = 1.1;
  float a = age * smoothstep(.4, 1.6, dist) * min(1., size * size / (minPx * minPx));
  a *= mix(.32, 1., smoothstep(.02, .35, up)) * uGrains;
  vCol = vec4(c, a);
  gl_Position = projectionMatrix * viewMatrix * vec4(P.xyz, 1.);
  gl_PointSize = clamp(size, minPx, 14.);
  if (a < .004) gl_Position = vec4(2., 2., 2., 1.);
}
`;

const FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;
${AIR}
in vec4 vCol; in float vFar; layout(location = 0) out vec4 o;
void main() {
  vec2 q = gl_PointCoord * 2. - 1.; float r = dot(q, q); if (r > 1. || hidden(vFar)) discard;
  float a = vCol.a * exp(-r * 2.4);
  o = vec4(vCol.rgb * a, a);
}
`;

export class Grains {
  readonly points: THREE.Points;
  readonly sim: Pass;
  readonly uniforms: Uniforms;
  private a: THREE.WebGLRenderTarget;
  private b: THREE.WebGLRenderTarget;
  private seeded = false;

  constructor(readonly side: number, field: THREE.Texture, light: THREE.Texture, shared: Uniforms, windDir: THREE.Vector2, hit: THREE.IUniform) {
    const options: THREE.RenderTargetOptions = { count: 2, type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
    this.a = target(side, side, options);
    this.b = target(side, side, options);
    this.sim = new Pass(SIMULATE, {
      uPos: { value: null }, uVel: { value: null }, uField: { value: field },
      uDt: { value: 0 }, uTime: shared.uTime, uPatch: { value: PATCH }, uWind: { value: 1.6 }, uWindDir: { value: windDir },
      uHit: hit, uHand: { value: new THREE.Vector2(2.4, 0) },
      uSource: { value: new THREE.Vector4(0, 0, 1, 0) }, uFlow: { value: new THREE.Vector4(0, 0, 2.6, 0) },
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(side * side * 3), 3));
    this.uniforms = {
      ...shared,
      uPos: { value: null }, uVel: { value: null }, uField: { value: field }, uLight: { value: light },
      uPatch: { value: PATCH }, uScale: { value: 900 }, uGrainSize: { value: 0.022 }, uGrains: { value: 0.55 }, uSide: { value: side },
    };
    this.points = new THREE.Points(geometry, new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms,
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 15;
  }

  setLight(texture: THREE.Texture) {
    this.uniforms.uLight.value = texture;
  }

  step(renderer: THREE.WebGLRenderer, dt: number) {
    if (!this.seeded) {
      const color = new THREE.Color();
      const alpha = renderer.getClearAlpha();
      renderer.getClearColor(color);
      renderer.setClearColor(0x000000, 0);
      for (const t of [this.a, this.b]) {
        renderer.setRenderTarget(t);
        renderer.clear(true, false, false);
      }
      renderer.setClearColor(color, alpha);
      this.seeded = true;
    }
    this.sim.uniforms.uPos.value = this.a.textures[0];
    this.sim.uniforms.uVel.value = this.a.textures[1];
    this.sim.uniforms.uDt.value = dt;
    this.sim.render(renderer, this.b);
    [this.a, this.b] = [this.b, this.a];
    this.uniforms.uPos.value = this.a.textures[0];
    this.uniforms.uVel.value = this.a.textures[1];
  }

  dispose() {
    this.a.dispose();
    this.b.dispose();
    this.sim.dispose();
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}
