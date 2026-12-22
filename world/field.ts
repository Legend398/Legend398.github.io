import * as THREE from "three";
import { COMMON, LAND } from "./glsl";
import { Pass, target, type Uniforms } from "./passes";

/** Width of the simulated square of snow, in world units. */
export const PATCH = 44;

const BASE = /* glsl */ `
${COMMON}
${LAND}
in vec2 vUv; out vec4 o;
uniform float uPatch;
uniform vec2 uWindDir;

/** One train of wind ripples: long on the windward side, short and steep in the lee. */
float train(float x) { x = fract(x); return x < .76 ? smoothstep(0., .76, x) : smoothstep(1., .76, x); }
/** Ripples lie across the wind and come and go in patches; low tongues of harder snow run along it. */
float ripples(vec2 p) {
  vec2 w = uWindDir, x = vec2(-w.y, w.x);
  vec2 q = vec2(dot(p, w), dot(p, x));
  float bend = (noise(p * .075 + 9.) - .5) * 7. + (noise(p * .23 + 3.) - .5) * 1.7 + (noise(vec2(q.x * .5, q.y * 1.1)) - .5) * .34;
  float s = q.x + bend;
  float here = smoothstep(.40, .78, noise(p * .115 + 30.));
  float fine = train(s * 1.18) * .0135 * here * (.45 + 1.1 * noise(p * .6 + 5.));
  float tongue = 1. - abs(2. * noise(vec2(q.x * .15 + 4., (q.y + bend * .4) * .62)) - 1.);
  float edge = 1. - abs(2. * noise(vec2(q.x * .34 + 14., (q.y + bend * .3) * 1.6)) - 1.);
  // the pattern thins out towards the edge of the patch, unevenly, so the patch itself is never visible
  float r = length(p) + (noise(p * .16 + 70.) - .5) * 13.;
  return (fine + (tongue * tongue * tongue * .050 + edge * edge * edge * .012) * (1. - .6 * here)) * smoothstep(20.5, 8., r);
}
float H(vec2 p) { return drifts(p).x + ripples(p); }
void main() {
  vec2 p = (vUv - .5) * uPatch;
  float e = .03;
  float h = H(p);
  vec2 g = vec2(H(p + vec2(e, 0)) - H(p - vec2(e, 0)), H(p + vec2(0, e)) - H(p - vec2(0, e))) / (2. * e);
  o = vec4(h, g, 1.);
}
`;

/** The bare snow, what the place adds to it, and what the visitor has pressed into it. */
const COMPOSE = /* glsl */ `
${COMMON}
in vec2 vUv;
layout(location = 0) out vec4 oField;  // height, dh/dx, dh/dz, height including whatever stands on it
layout(location = 1) out vec4 oMatter; // ice, light held inside, spare, spare
uniform sampler2D uBase, uTrail, uRelief;
uniform float uPatch, uTexel;
float shape(vec2 uv) {
  float t = texture(uTrail, uv).r;
  return texture(uRelief, uv).r - .34 * smoothstep(.05, 1., t) + .34 * t * (1. - t) * smoothstep(0., .25, t);
}
void main() {
  vec2 e = vec2(uTexel, 0.);
  vec4 base = texture(uBase, vUv), own = texture(uRelief, vUv);
  float h = shape(vUv);
  vec2 g = vec2(shape(vUv + e.xy) - shape(vUv - e.xy), shape(vUv + e.yx) - shape(vUv - e.yx)) / (2. * uTexel * uPatch);
  oField = vec4(base.x + h, base.yz + g, base.x + (own.a > .001 ? max(h, own.a) : h));
  oMatter = vec4(own.gba, 1.);
}
`;

const LIGHT = /* glsl */ `
${COMMON}
in vec2 vUv; out vec4 o;
uniform sampler2D uField;
uniform vec3 uMoonDir;
uniform vec4 uLantern;       // xyz, reach
uniform float uPatch;
uniform float uSoft;
uniform vec4 uWalker;        // x, z, size, there or not
uniform vec4 uPosts[10];     // x, z, radius, height
uniform int uPostCount;
uniform sampler2D uBefore;
uniform vec2 uBlend;   // keep, frame
uniform float uTall;   // how high the relief goes
/** Half width of the walker at a height above the ground: boots, coat, shoulders, hood. The hood sits on the shoulders, so even a long low shadow is a person's. */
float figure(float h) {
  float coat = mix(.27, .23, sat((h - .5) / .85));
  float w = mix(.15, coat, smoothstep(.34, .56, h));
  w = mix(w, .145, smoothstep(1.30, 1.48, h));
  float hood = .165 * .165 - (h - 1.59) * (h - 1.59);
  return h > 1.48 ? (hood > 0. ? sqrt(hood) : 0.) : w;
}
/** How much light comes between the legs. */
float stride(float h, float across, float pen) {
  return smoothstep(.045 + pen, .045 - pen, across) * smoothstep(.40, .28, h) * smoothstep(.10, .03, pen);
}
void main() {
  float h0 = textureLod(uField, vUv, 0.).r;
  float j = fract(ign(gl_FragCoord.xy) + uBlend.y * .61803);
  // moon: march the height field along the light, widening the penumbra with distance
  vec2 dir = uMoonDir.xz; float len = max(length(dir), 1e-4); dir /= len;
  float rise = uMoonDir.y / len;
  float s = 1.;
  float reach = min(uTall / max(rise, .05), 30.);
  for (int i = 0; i < STEPS; i++) {
    float f = (float(i) + .35 + .65 * j) / float(STEPS);
    float t = f * f * reach + .05;
    vec2 q = vUv + dir * t / uPatch;
    if (q.x < 0. || q.y < 0. || q.x > 1. || q.y > 1.) break;
    float d = h0 + .012 + rise * t - textureLod(uField, q, 0.).a;
    s = min(s, .5 + d / (uSoft * t + .02));
    if (s <= 0.) break;
  }
  // thin things are too narrow to march; their shadows are simple enough to write down
  vec2 here = (vUv - .5) * uPatch;
  for (int i = 0; i < uPostCount; i++) {
    vec4 post = uPosts[i]; vec2 v = here - post.xy; float along = dot(v, -dir);
    if (along < -post.z || along > 34.) continue;
    float pen = uSoft * max(along, 0.) * .5 + .035;
    float across = abs(dot(v, vec2(-dir.y, dir.x)));
    if (across > post.z + pen) continue;
    // how high above the foot of the post this point's ray to the moon passes
    float over = h0 + max(along, 0.) * rise - textureLod(uField, post.xy / uPatch + .5, 0.).r;
    float dark = smoothstep(post.z + pen, post.z - pen, across) * min(1., post.z / pen) * smoothstep(post.w + pen * .6, post.w - pen * .6, over);
    s = min(s, 1. - dark);
  }
  // the land's own long swells do not throw hard-edged shadows of their own
  s = mix(s, 1., smoothstep(.72, .98, length(here * vec2(.74, 1.)) / 20.));
  if (uWalker.w > 0.) {
    vec2 v = here - uWalker.xy; float along = dot(v, -dir);
    float over = h0 + max(along, 0.) * rise - textureLod(uField, uWalker.xy / uPatch + .5, 0.).r;
    if (along > -.3 && over < 2. * uWalker.z) {
      float pen = uSoft * max(along, 0.) * .32 + .02, across = abs(dot(v, vec2(-dir.y, dir.x)));
      float up = max(over, 0.) / uWalker.z, w = figure(up) * uWalker.z;
      s = min(s, 1. - uWalker.w * smoothstep(w + pen, w - pen, across) * step(.001, w) * (1. - stride(up, across / uWalker.z, pen)));
    }
  }
  s = sat(s); s = s * s * (3. - 2. * s);
  // open sky: compare with blurred copies of the same field
  float ao = 1.;
  ao -= .55 * smoothstep(0., .34, textureLod(uField, vUv, 3.5).r - h0);
  ao -= .45 * smoothstep(0., .80, textureLod(uField, vUv, 5.2).r - h0);
  // lantern
  float l = 0.;
  if (uLantern.w > 0.) {
    vec2 lp = uLantern.xz / uPatch + .5;
    vec2 v = lp - vUv; float dist = length(v) * uPatch;
    if (dist < uLantern.w * 3.2) {
      l = 1.;
      for (int i = 1; i < LSTEPS; i++) {
        float f = (float(i) - .5 + j * .8) / float(LSTEPS);
        float ray = mix(h0 + .02, uLantern.y, f);
        float d = ray - textureLod(uField, vUv + v * f, 0.).a;
        l = min(l, .5 + d / (.16 * f + .02));
        if (l <= 0.) break;
      }
      l = sat(l);
      // whoever holds the lantern stands in its light
      if (uWalker.w > 0.) {
        vec2 a = uLantern.xz, ab = here - a; float k = dot(uWalker.xy - a, ab) / max(dot(ab, ab), 1e-4);
        if (k > 0. && k < 1.) {
          float d = length(uWalker.xy - a - ab * k), pen = .05 + .16 * (1. / k - 1.) * .5, wide = .21 * uWalker.z;
          // once its soft edge is wider than they are, a shadow only gets paler
          l *= 1. - .92 * uWalker.w * min(1., wide / pen) * smoothstep(wide + pen, wide - pen, d) * smoothstep(1., .9, k);
        }
      }
    }
  }
  o = mix(vec4(s, sat(ao), l, 1.), texture(uBefore, vUv), uBlend.x);
}
`;

/** Fades the drawn trail and stamps the newest stroke. */
const TRAIL = /* glsl */ `
${COMMON}
in vec2 vUv; out vec4 o;
uniform sampler2D uPrev;
uniform sampler2D uHit;   // where the hand is and was, in world units
uniform vec3 uBrush;      // radius uv, strength, keep
uniform float uPatch;
void main() {
  float prev = texture(uPrev, vUv).r * uBrush.z;
  vec4 hand = texelFetch(uHit, ivec2(0), 0) / uPatch + .5;
  vec2 a = hand.zw, b = hand.xy, ab = b - a;
  float t = sat(dot(vUv - a, ab) / max(dot(ab, ab), 1e-9));
  float d = length(vUv - a - ab * t) / uBrush.x;
  float press = uBrush.y * smoothstep(1., .15, d);
  o = vec4(max(prev, press), 0., 0., 1.);
}
`;

/** March the pointer's ray into the height field. One pixel: (x, z, was x, was z). No read-back needed. */
const HIT = /* glsl */ `
${COMMON}
in vec2 vUv; out vec4 o;
uniform sampler2D uField, uWas;
uniform vec3 uFrom, uRay;
uniform float uPatch, uFresh, uTall;
void main() {
  float top = uTall + .6, low = -2.5;
  vec2 hit = vec2(999.);
  if (uRay.y < -.01) {
    float t0 = max((top - uFrom.y) / uRay.y, 0.), t1 = (low - uFrom.y) / uRay.y, a = t0, b = t1;
    for (int i = 1; i <= 48; i++) {
      float t = mix(t0, t1, float(i) / 48.); vec3 p = uFrom + uRay * t;
      if (p.y < textureLod(uField, p.xz / uPatch + .5, 0.).r) { b = t; break; }
      a = t;
    }
    for (int i = 0; i < 6; i++) { float t = (a + b) * .5; vec3 p = uFrom + uRay * t; if (p.y < textureLod(uField, p.xz / uPatch + .5, 0.).r) b = t; else a = t; }
    hit = (uFrom + uRay * b).xz;
  }
  vec2 was = texelFetch(uWas, ivec2(0), 0).xy;
  if (uFresh > .5 || was.x > 900. || hit.x > 900. || distance(was, hit) > 14.) was = hit;
  o = vec4(hit, was);
}
`;

export type FieldOptions = { size: number; lightSize: number; trailSize: number; steps: number; lanternSteps: number };

export class Field {
  readonly uniforms: Uniforms;
  readonly field: THREE.WebGLRenderTarget;
  light: THREE.WebGLRenderTarget;
  private lightB: THREE.WebGLRenderTarget;
  private frame = 0;
  readonly base: THREE.WebGLRenderTarget;
  private trailA: THREE.WebGLRenderTarget;
  private trailB: THREE.WebGLRenderTarget;
  private composePass: Pass;
  private lightPass: Pass;
  private trailPass: Pass;
  private hitPass: Pass;
  private hitA = target(1, 1, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  private hitB = target(1, 1, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  /** Who casts the long shadow: x, z, size, presence. */
  readonly walker = new THREE.Vector4(0, 0, 1, 0);
  /** Shared with the grains, so the same hand that marks the snow also throws it. */
  readonly hit: THREE.IUniform = { value: this.hitA.texture };
  private basePass: Pass;
  private baseReady = false;
  /** Height of the tallest thing in the relief. Shadows are searched for this far. */
  readonly tall: THREE.IUniform = { value: 3.4 };

  constructor(options: FieldOptions, windDir: THREE.Vector2, moon: { dir: THREE.IUniform; lantern: THREE.IUniform }) {
    const { size, lightSize, trailSize, steps, lanternSteps } = options;
    this.base = target(size, size);
    this.field = target(size, size, { count: 2, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.light = target(lightSize, lightSize);
    this.lightB = target(lightSize, lightSize);
    this.trailA = target(trailSize, trailSize);
    this.trailB = target(trailSize, trailSize);

    this.basePass = new Pass(BASE, { uPatch: { value: PATCH }, uWindDir: { value: windDir } });
    this.uniforms = {
      uBase: { value: this.base.texture },
      uTrail: { value: this.trailA.texture },
      uPatch: { value: PATCH },
      uTexel: { value: 1 / size },
      uRelief: { value: null },
    };
    this.composePass = new Pass(COMPOSE, this.uniforms);
    this.lightPass = new Pass(LIGHT.replace(/LSTEPS/g, String(lanternSteps)).replace(/STEPS/g, String(steps)), {
      uField: { value: this.field.textures[0] },
      uMoonDir: moon.dir,
      uLantern: moon.lantern,
      uPatch: { value: PATCH },
      uSoft: { value: 0.085 },
      uPosts: { value: Array.from({ length: 10 }, () => new THREE.Vector4()) },
      uPostCount: { value: 0 },
      uWalker: { value: this.walker },
      uBefore: { value: this.lightB.texture },
      uBlend: { value: new THREE.Vector2(0, 0) },
      uTall: this.tall,
    });
    this.trailPass = new Pass(TRAIL, {
      uPrev: { value: this.trailB.texture },
      uHit: this.hit,
      uPatch: { value: PATCH },
      uBrush: { value: new THREE.Vector3(0.011, 0, 1) },
    });
    this.hitPass = new Pass(HIT, {
      uField: { value: this.field.textures[0] },
      uWas: { value: this.hitB.texture },
      uFrom: { value: new THREE.Vector3() },
      uRay: { value: new THREE.Vector3(0, 1, 0) },
      uPatch: { value: PATCH },
      uFresh: { value: 1 },
      uTall: this.tall,
    });
  }

  /** Find where a ray meets the snow. `fresh` starts a new stroke instead of joining it to the last one. */
  reach(renderer: THREE.WebGLRenderer, ray: THREE.Ray, fresh: boolean) {
    const u = this.hitPass.uniforms;
    (u.uFrom.value as THREE.Vector3).copy(ray.origin);
    (u.uRay.value as THREE.Vector3).copy(ray.direction);
    u.uFresh.value = fresh ? 1 : 0;
    u.uWas.value = this.hitA.texture;
    this.hitPass.render(renderer, this.hitB);
    [this.hitA, this.hitB] = [this.hitB, this.hitA];
    this.hit.value = this.hitA.texture;
  }

  /** Press the snow under the hand, or let the wind fill in what was pressed. */
  mark(renderer: THREE.WebGLRenderer, pressing: boolean, dt: number) {
    const u = this.trailPass.uniforms;
    (u.uBrush.value as THREE.Vector3).set(0.0125, pressing ? 1 : 0, Math.exp(-dt * 0.11));
    u.uPrev.value = this.trailA.texture;
    this.trailPass.render(renderer, this.trailB);
    [this.trailA, this.trailB] = [this.trailB, this.trailA];
    this.uniforms.uTrail.value = this.trailA.texture;
  }

  setPosts(posts: readonly (readonly [number, number, number, number])[]) {
    const u = this.lightPass.uniforms;
    u.uPostCount.value = Math.min(posts.length, 10);
    posts.slice(0, 10).forEach((post, i) => (u.uPosts.value as THREE.Vector4[])[i].set(...post));
  }

  /** Shape and light held in the snow. */
  compose(renderer: THREE.WebGLRenderer) {
    if (!this.baseReady) {
      this.basePass.render(renderer, this.base);
      this.baseReady = true;
    }
    this.composePass.render(renderer, this.field);
  }

  /** Shadows. Blended with the previous frame in texture space: no reprojection needed, and the noise averages out. */
  shadow(renderer: THREE.WebGLRenderer, keep = 0.72) {
    [this.light, this.lightB] = [this.lightB, this.light];
    const u = this.lightPass.uniforms;
    u.uBefore.value = this.lightB.texture;
    (u.uBlend.value as THREE.Vector2).set(this.frame === 0 ? 0 : keep, this.frame++ % 64);
    this.lightPass.render(renderer, this.light);
  }

  dispose() {
    for (const t of [this.base, this.field, this.light, this.lightB, this.trailA, this.trailB, this.hitA, this.hitB]) t.dispose();
    for (const p of [this.basePass, this.composePass, this.lightPass, this.trailPass, this.hitPass]) p.dispose();
  }
}
