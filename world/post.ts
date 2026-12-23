import * as THREE from "three";
import { COMMON } from "./glsl";
import { Pass, target } from "./passes";

/** One point that went wrong stays one point: without this the glow and the lens would make a patch of it. */
const SOUND = /* glsl */ `
vec3 sound(vec3 c) { return dot(c, c) < 1e12 ? c : vec3(0.); }
`;
const DOWN = /* glsl */ `
precision highp float; precision highp sampler2D;
${SOUND}
in vec2 vUv; out vec4 o;
uniform sampler2D uTex, uAir; uniform vec2 uPx; uniform float uFirst; // 1: only what is bright enough to glow. 2: all of it
vec3 s(vec2 d) {
  vec3 c = texture(uTex, vUv + d * uPx).rgb;
  if (uFirst < .5) return c;
  vec4 a = texture(uAir, vUv + d * uPx); c = sound(c * (1. - a.a) + a.rgb);
  if (uFirst > 1.5) return min(c, vec3(6.));
  float l = max(c.r, max(c.g, c.b));
  return min(c * smoothstep(.75, 2.2, l), vec3(14.));
}
void main() {
  vec3 c = s(vec2(0)) * .25;
  c += (s(vec2(-1, -1)) + s(vec2(1, -1)) + s(vec2(-1, 1)) + s(vec2(1, 1))) * .125;
  c += (s(vec2(-2, 0)) + s(vec2(2, 0)) + s(vec2(0, -2)) + s(vec2(0, 2))) * .0625;
  o = vec4(c, 1.);
}
`;
const UP = /* glsl */ `
precision highp float; precision highp sampler2D;
in vec2 vUv; out vec4 o;
uniform sampler2D uTex, uKeep; uniform vec2 uPx; uniform float uMix;
void main() {
  vec3 c = texture(uTex, vUv).rgb * 4.;
  c += (texture(uTex, vUv + vec2(uPx.x, 0)).rgb + texture(uTex, vUv - vec2(uPx.x, 0)).rgb + texture(uTex, vUv + vec2(0, uPx.y)).rgb + texture(uTex, vUv - vec2(0, uPx.y)).rgb) * 2.;
  c += texture(uTex, vUv + uPx).rgb + texture(uTex, vUv - uPx).rgb + texture(uTex, vUv + vec2(uPx.x, -uPx.y)).rgb + texture(uTex, vUv + vec2(-uPx.x, uPx.y)).rgb;
  o = vec4(texture(uKeep, vUv).rgb + c / 16. * uMix, 1.);
}
`;
/** Depth of field, at half size: a spiral of taps as wide as the circle of confusion. Alpha of the scene holds the distance. */
const LENS = /* glsl */ `
${COMMON}
${SOUND}
in vec2 vUv; out vec4 o;
uniform sampler2D uTex; uniform vec2 uPx; uniform vec3 uFocus; // distance, range kept sharp, strength
float coc(float d) { float away = abs(d - uFocus.x) - uFocus.y; return sat(max(away, 0.) / (d < uFocus.x ? uFocus.x * .55 : uFocus.x * 1.6)) * uFocus.z; }
void main() {
  vec4 c0 = textureLod(uTex, vUv, 0.); float r0 = coc(c0.a), a = 0., wide = max(uFocus.z, .05);
  vec3 sum = min(sound(c0.rgb), vec3(9.)); float w = 1., blur = r0;
  for (int i = 1; i <= 26; i++) {
    float r = sqrt(float(i) / 26.); a += 2.39996323;
    vec4 c = textureLod(uTex, vUv + vec2(cos(a), sin(a)) * r * wide * uPx * 13., 0.); float k = coc(c.a);
    if (c.a > c0.a) k = min(k, max(r0 * 1.6, .0));       // a blurred background must not bleed over something sharp in front
    float take = smoothstep(r - .12, r + .06, k / wide);
    sum += min(sound(c.rgb), vec3(9.)) * take; w += take; blur = max(blur, take * k * .85);
  }
  o = vec4(sum / w, blur);
}
`;
/** The faint horizontal streak an anamorphic lens draws through a bright light. */
const STREAK = /* glsl */ `
precision highp float; precision highp sampler2D;
in vec2 vUv; out vec4 o;
uniform sampler2D uTex; uniform float uStep;
void main() {
  vec3 c = vec3(0.); float w = 0.;
  for (int i = -7; i <= 7; i++) { float k = exp(-float(i * i) / 22.); c += texture(uTex, vUv + vec2(float(i) * uStep, 0.)).rgb * k; w += k; }
  o = vec4(c / w, 1.);
}
`;
/**
 * The sides of the picture words can stand on. Behind them the picture falls out of focus and into shade, over a third of its width,
 * so there is always calm ground for words and never an edge to be seen. `whole` is for the moments when a real screen takes over.
 */
export const SIDES = ["left", "right", "above", "below", "menu", "whole"] as const;
export type Side = (typeof SIDES)[number];

const FINAL = /* glsl */ `
${COMMON}
in vec2 vUv; out vec4 o;
uniform sampler2D uTex, uBloom, uSoft, uStreakTex, uAir, uCalm, uHeld;
uniform vec2 uSoftPx;
uniform float uExposure, uTime, uGrain, uLens, uStreak;
uniform vec3 uInk;                // the colour of the deepest shadows
uniform vec3 uFlare;              // a light in the lens: where on the screen, and how strong
uniform float uContrast;
uniform vec4 uGround[${SIDES.length}];  // where the words are: centre, half size. It runs on past the side of the picture they stand on
uniform vec4 uCover[${SIDES.length}];   // how much shade, how much light where words are dark, and how far it takes to end, across and down
uniform vec2 uEase[${SIDES.length}];    // how far out of focus, and how much of the shade is there whether it is needed or not
uniform vec2 uScreen;             // size in CSS pixels
uniform vec3 uShade;              // colour of the shade in this place
uniform vec2 uTurn;               // a change of scene: how much of the old picture has gone, and how wide the gust is that takes it
/** The least and the most light behind words. With these, light words and dark ones have a contrast of 5 to 1 or better. */
const float DIM = .115, BRIGHT = .47;
const vec3 LUMA = vec3(.2126, .7152, .0722);
/** Night, day, blur and shade at this pixel. Several of them add up without a seam. Only the middle of it is out of focus, or it would spill over what there is to see. */
vec4 calm() {
  vec4 left = vec4(1.);
  for (int i = 0; i < ${SIDES.length}; i++) {
    vec4 k = uCover[i];
    if (k.x + k.y <= 0.) continue;
    float d = length(max(abs(vUv - uGround[i].xy) - uGround[i].zw, 0.) / k.zw);
    if (d >= 1.) continue;
    float f = 1. - d * d * d * (d * (d * 6. - 15.) + 10.);
    left *= 1. - vec4(f * k.xy, (k.x + k.y) * uEase[i].x * smoothstep(.5, 1., f), f * k.x * uEase[i].y);
  }
  return 1. - left;
}
/** The small copies of the picture, magnified without showing their pixels. */
vec3 far(vec2 uv, float level) {
  vec2 size = vec2(textureSize(uCalm, int(level))), p = uv * size - .5, f = fract(p); p -= f;
  vec2 a = (1. / 6.) * (f * (f * (-f + 3.) - 3.) + 1.), b = (1. / 6.) * (f * f * (3. * f - 6.) + 4.), c = (1. / 6.) * (f * (f * (-3. * f + 3.) + 3.) + 1.), d = (1. / 6.) * f * f * f;
  vec2 s0 = a + b, s1 = c + d, p0 = (p - .5 + b / s0) / size, p1 = (p + 1.5 + d / s1) / size;
  return (textureLod(uCalm, p0, level).rgb * s0.x + textureLod(uCalm, vec2(p1.x, p0.y), level).rgb * s1.x) * s0.y
       + (textureLod(uCalm, vec2(p0.x, p1.y), level).rgb * s0.x + textureLod(uCalm, p1, level).rgb * s1.x) * s1.y;
}
vec3 blurred(vec2 uv, float level) { float l = floor(level), k = level - l; vec3 c = far(uv, l); return k < .01 ? c : mix(c, far(uv, l + 1.), k); }
/**
 * Whatever happens in the picture, the ground under words stays dark enough for light ones, or light enough for dark ones. It bends the light
 * instead of cutting it, so what was brighter still is. This is the last thing that touches a pixel: grain, glare and blowing snow cannot get past it.
 */
vec3 readable(vec3 c, vec2 k) {
  if (k.x + k.y <= .002) return c;
  vec3 light = pow(max(c, 0.), vec3(2.2)); float L = max(dot(light, LUMA), 1e-5);
  light = mix(light, mix(light / L, uShade, .62) * DIM * (1. - exp(-L / DIM)), k.x);
  L = dot(light, LUMA);
  light = mix(light, vec3(.93, .96, 1.), max(0., (BRIGHT - L) / (.95 - L)) * k.y);
  return pow(light, vec3(1. / 2.2));
}
/** The wind takes the old picture away, from left to right, and for a moment the snow in it is all there is to see at that place. */
vec3 turn(vec3 next) {
  float wide = uTurn.y, k = uTurn.x, half_ = .5 * uScreen.x / uScreen.y;
  vec2 p = (vUv - .5) * vec2(uScreen.x / uScreen.y, 1.), w = vec2(p.x * .985 - p.y * .17, p.y * .985 + p.x * .17);
  float n = noise(w * vec2(1.5, 3.1) - vec2(uTime * .5, 3.)) * .52 + noise(w * vec2(3.4, 12.) - vec2(uTime * 1.7, 9.)) * .30 + noise(w * vec2(7., 41.) - vec2(uTime * 3.6, 1.)) * .18;
  float at = mix(-half_ - .1 - wide, half_ + .1 + wide, k), old = smoothstep(-.5, .5, (w.x + (n - .5) * wide * 1.7 - at) / wide);
  // the old picture is carried along a little on its way out
  vec3 was = textureLod(uHeld, (vUv - .5) * (1. - .045 * k) + .5 - vec2(.02 * k, 0.), 0.).rgb;
  vec3 c = mix(next, was, old);
  float gust = 4. * old * (1. - old) * smoothstep(.40, .78, n);
  return mix(c, mix(c, vec3(.80, .87, .96), .62) + .05, gust * .8);
}
/** A soft filmic curve: keeps the blue in the shadows and rolls the moon off gently. */
vec3 film(vec3 x) {
  x = max(x, 0.);
  const mat3 I = mat3(.842, .042, .042, .078, .878, .078, .079, .079, .879);
  x = I * x;
  x = (x * (2.35 * x + .06)) / (x * (2.28 * x + .62) + .16);
  const mat3 O = mat3(1.196, -.053, -.053, -.098, 1.152, -.098, -.099, -.099, 1.151);
  return sat(O * x);
}
float tone(vec3 c) { float l = dot(c, vec3(.25, .5, .25)); return l / (l + .18); }
/** Smooths the steps along an edge. Marched shapes have no other antialiasing. */
vec3 edges(vec2 uv) {
  vec2 px = 1. / vec2(textureSize(uTex, 0));
  vec3 m = textureLod(uTex, uv, 0.).rgb;
  float M = tone(m), a = tone(textureLod(uTex, uv + px * vec2(-1, -1), 0.).rgb), b = tone(textureLod(uTex, uv + px * vec2(1, -1), 0.).rgb);
  float c = tone(textureLod(uTex, uv + px * vec2(-1, 1), 0.).rgb), d = tone(textureLod(uTex, uv + px * vec2(1, 1), 0.).rgb);
  float lo = min(M, min(min(a, b), min(c, d))), hi = max(M, max(max(a, b), max(c, d)));
  if (hi - lo < max(.045, hi * .12)) return m;
  vec2 dir = vec2((c + d) - (a + b), (a + c) - (b + d));
  float cut = max((a + b + c + d) * .03125, .0078);
  dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + cut), -6., 6.) * px;
  vec3 A = .5 * (textureLod(uTex, uv - dir * .1667, 0.).rgb + textureLod(uTex, uv + dir * .1667, 0.).rgb);
  vec3 B = A * .5 + .25 * (textureLod(uTex, uv - dir * .5, 0.).rgb + textureLod(uTex, uv + dir * .5, 0.).rgb);
  float l = tone(B);
  return l < lo || l > hi ? A : B;
}
void main() {
  vec4 still = calm(); vec3 c = edges(vUv);
  if (uLens > 0.) {
    vec4 soft = texture(uSoft, vUv) * .28;
    for (int i = 0; i < 4; i++) { vec2 k = vec2(i < 2 ? -1. : 1., (i & 1) == 0 ? -1. : 1.); soft += texture(uSoft, vUv + k * uSoftPx * 1.15) * .18; }
    c = mix(c, soft.rgb, smoothstep(.05, .30, soft.a));
  }
  vec4 air = texture(uAir, vUv);
  c = c * (1. - air.a) + air.rgb;
  if (still.z > .01) c = mix(c, blurred(vUv, still.z * still.z * 2.7), smoothstep(.0, .30, still.z));
  c += texture(uBloom, vUv).rgb * .085;
  if (uStreak > 0.) c += texture(uStreakTex, vUv).rgb * vec3(.62, .80, 1.) * uStreak;
  vec2 q = vUv - .5;
  c *= uExposure * (1. - dot(q, q) * .55) * mix(1., .27, still.w);
  if (uFlare.z > 0.) {
    // it grows from a point into a hot middle and a wide warm haze
    float r = length((vUv - uFlare.xy) * vec2(uScreen.x / uScreen.y, 1.)), f = uFlare.z, g = f * f;
    c += vec3(3.1, 1.75, .78) * g * (.018 / (.004 + r * r * mix(16., 3., f)) + 1.1 * g * exp(-r * mix(8., 1.4, f)));
  }
  c = film(c);
  c = pow(sat(c), vec3(1. / 2.2));
  // grade: ink in the deepest shadows, a clear blue through the middle, a trace of warmth at the very top
  float l = dot(c, LUMA);
  float cold = smoothstep(.0, .30, c.b - c.r);       // night is less blue than cameras say
  c = mix(vec3(l), c, mix(.80, .97, smoothstep(.05, .42, l)) * mix(1., .80, cold));
  c *= mix(uInk, vec3(1.022, 1.004, .965), smoothstep(.45, .92, l));
  c = mix(c, c * c * (3. - 2. * c), uContrast);
  if (uTurn.x > 0. && uTurn.x < 1.) c = turn(c);
  c += (h21(gl_FragCoord.xy + fract(uTime * 7.) * 113.) - .5) * uGrain;
  o = vec4(readable(c, still.xy), 1.);
}
`;

export class Post {
  scene!: THREE.WebGLRenderTarget;
  /** Everything that floats: colour already multiplied by coverage, coverage in alpha. */
  air!: THREE.WebGLRenderTarget;
  private mips: THREE.WebGLRenderTarget[] = [];
  private ups: THREE.WebGLRenderTarget[] = [];
  private down = new Pass(DOWN, { uTex: { value: null }, uAir: { value: null }, uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 } });
  private up = new Pass(UP, { uTex: { value: null }, uKeep: { value: null }, uPx: { value: new THREE.Vector2() }, uMix: { value: 1 } });
  readonly final = new Pass(FINAL, {
    uTex: { value: null }, uBloom: { value: null }, uExposure: { value: 1 }, uTime: { value: 0 }, uGrain: { value: 0.028 },
    uContrast: { value: 0.35 },
    uSoft: { value: null }, uSoftPx: { value: new THREE.Vector2() }, uAir: { value: null }, uCalm: { value: null }, uHeld: { value: null }, uLens: { value: 0 }, uStreakTex: { value: null }, uStreak: { value: 0.05 },
    uInk: { value: new THREE.Vector3(0.955, 0.99, 1.055) }, uFlare: { value: new THREE.Vector3(0.5, 0.5, 0) }, uShade: { value: new THREE.Vector3(0.62, 1.02, 1.9) },
    uGround: { value: SIDES.map(() => new THREE.Vector4()) }, uCover: { value: SIDES.map(() => new THREE.Vector4(0, 0, 1, 1)) }, uEase: { value: SIDES.map(() => new THREE.Vector2(1, 1)) },
    uScreen: { value: new THREE.Vector2(1, 1) }, uTurn: { value: new THREE.Vector2(0, 0.5) },
  });
  private lens = new Pass(LENS, { uTex: { value: null }, uPx: { value: new THREE.Vector2() }, uFocus: { value: new THREE.Vector3(5, 1, 0) } });
  private streak = new Pass(STREAK, { uTex: { value: null }, uStep: { value: 0 } });
  private soft!: THREE.WebGLRenderTarget;
  /** The whole picture at a quarter of its size, with smaller and smaller copies: what the ground behind words is made of. */
  private calm!: THREE.WebGLRenderTarget;
  /** The last picture of the place that is being left. */
  private held!: THREE.WebGLRenderTarget;
  private streakA!: THREE.WebGLRenderTarget;
  private streakB!: THREE.WebGLRenderTarget;
  /** Distance in focus, range kept sharp, strength 0 to 1. Strength 0 costs nothing. */
  readonly focus = this.lens.uniforms.uFocus.value as THREE.Vector3;
  constructor(public samples: number, private levels: number) {}
  resize(w: number, h: number) {
    for (const t of [this.scene, this.air, this.soft, this.calm, this.held, this.streakA, this.streakB]) t?.dispose();
    for (const t of [...this.mips, ...this.ups]) t.dispose();
    this.scene = target(w, h, { depthBuffer: true, samples: this.samples });
    this.air = target(w, h);
    this.soft = target(Math.max(2, w >> 1), Math.max(2, h >> 1));
    this.calm = target(Math.max(16, w >> 2), Math.max(16, h >> 2), { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.held = target(w, h, { type: THREE.UnsignedByteType });
    this.streakA = target(Math.max(2, w >> 2), Math.max(2, h >> 3)); this.streakB = target(Math.max(2, w >> 2), Math.max(2, h >> 3));
    this.mips = []; this.ups = [];
    let mw = w, mh = h;
    for (let i = 0; i < this.levels; i++) {
      mw = Math.max(2, mw >> 1); mh = Math.max(2, mh >> 1);
      this.mips.push(target(mw, mh)); this.ups.push(target(mw, mh));
    }
  }
  /** To the screen, or, with `keep`, into the picture that stays up while the next place takes over. */
  render(renderer: THREE.WebGLRenderer, keep = false) {
    const f = this.final.uniforms;
    if ((f.uCover.value as THREE.Vector4[]).some((k) => k.x + k.y > 0)) {
      const u = this.down.uniforms;
      u.uTex.value = this.scene.texture; (u.uPx.value as THREE.Vector2).set(1 / this.scene.width, 1 / this.scene.height); u.uFirst.value = 2; u.uAir.value = this.air.texture;
      this.down.render(renderer, this.calm);
    }
    f.uCalm.value = this.calm.texture;
    f.uHeld.value = keep ? null : this.held.texture;
    let src = this.scene.texture, w = this.scene.width, h = this.scene.height;
    this.mips.forEach((m, i) => {
      const u = this.down.uniforms;
      u.uTex.value = src; (u.uPx.value as THREE.Vector2).set(1 / w, 1 / h); u.uFirst.value = i === 0 ? 1 : 0; u.uAir.value = this.air.texture;
      this.down.render(renderer, m); src = m.texture; w = m.width; h = m.height;
    });
    let low = this.mips[this.mips.length - 1].texture, lw = w, lh = h;
    for (let i = this.mips.length - 2; i >= 0; i--) {
      const u = this.up.uniforms;
      u.uTex.value = low; u.uKeep.value = this.mips[i].texture; (u.uPx.value as THREE.Vector2).set(1 / lw, 1 / lh);
      this.up.render(renderer, this.ups[i]); low = this.ups[i].texture; lw = this.ups[i].width; lh = this.ups[i].height;
    }
    f.uLens.value = this.focus.z > 0.01 ? 1 : 0;
    if (this.focus.z > 0.01) {
      const u = this.lens.uniforms;
      u.uTex.value = this.scene.texture;
      (u.uPx.value as THREE.Vector2).set(1 / this.soft.width, 1 / this.soft.height).multiplyScalar(this.scene.height / 1000);
      this.lens.render(renderer, this.soft);
    }
    f.uSoft.value = this.soft.texture;
    (f.uSoftPx.value as THREE.Vector2).set(1 / this.soft.width, 1 / this.soft.height);
    f.uAir.value = this.air.texture;
    if (f.uStreak.value > 0) {
      const u = this.streak.uniforms;
      u.uTex.value = this.mips[Math.min(1, this.mips.length - 1)].texture; u.uStep.value = 0.006;
      this.streak.render(renderer, this.streakA);
      u.uTex.value = this.streakA.texture; u.uStep.value = 0.034;
      this.streak.render(renderer, this.streakB);
      f.uStreakTex.value = this.streakB.texture;
    }
    this.final.uniforms.uTex.value = this.scene.texture;
    this.final.uniforms.uBloom.value = low;
    this.final.render(renderer, keep ? this.held : null);
  }
}
