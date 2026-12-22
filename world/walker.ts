import * as THREE from "three";
import { COMMON, SKY } from "./glsl";
import { ground } from "./land";
import type { Uniforms } from "./passes";
import { FOG } from "./terrain";
import { STANCE, STEP, type Trail } from "./trail";
import type { Steps } from "./types";

/**
 * Whoever carries the lantern. Drawn by marching a distance field inside one quad, so the coat stays soft at any size.
 * The pose is worked out from the distance walked: the boot on the ground is always standing in its own print.
 */
const VERT = /* glsl */ `
in vec3 position;
uniform mat4 viewMatrix, projectionMatrix;
uniform vec3 cameraPosition, uRoot, uAhead, uAside;
uniform float uSize;
uniform vec3 uJ[14], uScarf[4];
uniform vec2 uHem;
out vec3 vRay;
const float REACH[14] = float[14](.21, .09, .24, .09, .24, .19, .27, .11, .10, .08, .11, .10, .08, .22);
/** A ball that holds part of the figure: middle and radius. */
vec4 ball(int i) {
  if (i < 14) return vec4(uJ[i], REACH[i]);
  if (i < 18) return vec4(uScarf[i - 14], .08);
  if (i == 18) return vec4(uHem.x, .56, uHem.y, .31);
  if (i == 19) return vec4(0., 1.02, 0., .21);
  if (i == 20) return vec4(uJ[5].x - .275, 1.13, 0., .32);
  return vec4(uJ[5].x - .245, 1.405, i == 21 ? -.19 : .19, .09);
}
void main() {
  vec3 centre = uRoot + vec3(0., .92 * uSize, 0.), f = normalize(centre - cameraPosition);
  vec3 r = normalize(cross(f, vec3(0, 1, 0))), u = cross(r, f);
  // the tightest frame that holds all of them, seen from here
  vec2 lo = vec2(1e3), hi = vec2(-1e3); float closest = 1e3;
  for (int i = 0; i < 23; i++) {
    vec4 b = ball(i); float R = b.w * uSize;
    vec3 v = uRoot + (uAhead * b.x + vec3(0, b.y, 0) + uAside * b.z) * uSize - cameraPosition;
    float z = dot(v, f) - R; closest = min(closest, z);
    vec2 s = vec2(dot(v, r), dot(v, u)), a = s - R, c = s + R;
    // the near side of a ball reaches furthest out
    lo = min(lo, min(a / max(z, .05), a / max(z + 2. * R, .05)));
    hi = max(hi, max(c / max(z, .05), c / max(z + 2. * R, .05)));
  }
  if (closest < .1) { lo = vec2(-9.); hi = vec2(9.); }
  vRay = f + r * mix(lo.x, hi.x, position.x * .5 + .5) + u * mix(lo.y, hi.y, position.y * .5 + .5);
  gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + vRay * max(closest, .15), 1.);
}
`;

const FRAG = /* glsl */ `
${COMMON}
${SKY}
${FOG}
in vec3 vRay;
layout(location = 0) out vec4 o;
uniform mat4 viewMatrix, projectionMatrix;
uniform vec3 cameraPosition, uAmbient, uLanternCol, uRoot, uAhead, uAside;
uniform vec4 uLantern;
uniform float uSize, uOn;
uniform vec3 uJ[14];     // hip, kneeR, ankleR, kneeL, ankleL, neck, head, shoulderR, elbowR, handR, shoulderL, elbowL, handL, lantern
uniform vec3 uScarf[4];
uniform vec2 uHem;       // how far the coat swings, forward and aside
float cap(vec3 p, vec3 a, vec3 b, float r) { vec3 q = p - a, e = b - a; return length(q - e * sat(dot(q, e) / dot(e, e))) - r; }
float cone(vec3 p, vec3 a, vec3 b, float r, float s) { vec3 q = p - a, e = b - a; float h = sat(dot(q, e) / dot(e, e)); return (length(q - e * h) - mix(r, s, h)) * .92; }
float box(vec3 p, vec3 b, float r) { vec3 d = abs(p) - b + r; return length(max(d, 0.)) + min(max(d.x, max(d.y, d.z)), 0.) - r; }
float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.) / k; return min(a, b) - h * h * k * .25; }
float gM = 0.;
void take(inout float d, float e, float m) { if (e < d) { d = e; gM = m; } }
/** Far from a part, the distance to a ball round it is enough. True when the part itself has to be worked out. */
bool close(inout float d, vec3 q, vec3 c, float R) { float b = length(q - c) - R; if (b > .10) { d = min(d, b); return false; } return true; }
float map(vec3 q) {
  float d = 1e3; gM = 0.;
  // legs and boots
  float leg = min(cone(q, uJ[0] + vec3(0, 0, .09), uJ[1], .095, .070), cone(q, uJ[1], uJ[2], .070, .058));
  leg = min(leg, min(cone(q, uJ[0] - vec3(0, 0, .09), uJ[3], .095, .070), cone(q, uJ[3], uJ[4], .070, .058)));
  take(d, leg, 2.);
  // tall boots, flat underneath
  for (int i = 0; i < 2; i++) {
    vec3 a = i == 0 ? uJ[2] : uJ[4], k = i == 0 ? uJ[1] : uJ[3]; vec3 up = normalize(k - a);
    if (!close(d, q, a + up * .07, .27)) continue;
    float shoe = cap(q, a + vec3(-.050, -.012, 0), a + vec3(.115, -.022, 0), .064);
    shoe = max(shoe, a.y - .062 - q.y);
    shoe = smin(shoe, cone(q, a + up * .02, a + up * .20, .066, .082), .03);
    take(d, shoe, 5.);
    take(d, length(vec2(length(q - a - up * .205 - up * dot(q - a - up * .205, up)) - .072, dot(q - a - up * .205, up))) - .022, 9.);
  }
  // coat, flatter front to back than it is wide
  vec3 k = q; k.x = (k.x - uJ[5].x * smoothstep(.4, 1.4, k.y)) * 1.20;
  vec3 waist = vec3(0., 1.02, 0.), hem = vec3(uHem.x, .50, uHem.y);
  float ang = atan(k.z, k.x);
  float fold = (sin(ang * 7. + k.y * 3.) * .5 + sin(ang * 12. - k.y * 5. + 1.) * .3) * .013 * smoothstep(1.15, .5, k.y);
  float coat = smin(cone(k, vec3(0, 1.40, 0), waist, .105, .180), cone(k, waist, hem, .180, .272), .10) - fold;
  coat = max(coat, .47 + .02 * sin(ang * 5.) - q.y);
  coat = smin(coat, cap(q, uJ[7], uJ[10], .088), .10);
  float arms = min(cone(q, uJ[7], uJ[8], .086, .070), cone(q, uJ[8], uJ[9], .070, .052));
  arms = min(arms, min(cone(q, uJ[10], uJ[11], .086, .070), cone(q, uJ[11], uJ[12], .070, .052)));
  coat = smin(coat, arms, .055);
  // hood, with a soft peak falling back
  vec3 h = q - uJ[6];
  float hood = (length(h / vec3(.152, .162, .138)) - 1.) * .138;
  hood = smin(hood, cone(h, vec3(-.03, .045, 0), vec3(-.120, -.030, 0), .118, .080), .10);
  hood = smin(hood, cone(q, uJ[5] - vec3(.02, .02, 0), uJ[6] - vec3(.03, .02, 0), .150, .128), .07);
  hood = max(hood, -(length((h - vec3(.135, -.010, 0)) / vec3(.088, .116, .106)) - 1.) * .088);
  coat = smin(coat, hood, .05);
  take(d, coat, 1.);
  if (close(d, h, vec3(.045, 0, 0), .22)) {
    // a face, and the scarf pulled up over the chin
    take(d, smin(length(h - vec3(.036, -.01, 0)) - .102, length(h - vec3(.134, -.014, 0)) - .008, .018), 10.);
    take(d, (length((h - vec3(.036, -.082, 0)) / vec3(.112, .056, .112)) - 1.) * .056, 3.);
    // fur round the opening: it stands proud of the hood, so moonlight draws a bright ring round the head
    vec3 fh = h - vec3(.052, -.006, 0); float fr = length(vec2(fh.y / 1.12, fh.z)) - .146;
    float fur = length(vec2(fr, fh.x + fr * .4)) - .034;
    if (fur < .06) fur -= .016 * (noise(vec2(atan(fh.y, fh.z) * 13., fh.x * 60.)) + .6 * noise(vec2(atan(fh.y, fh.z) * 31., fh.x * 90. + 7.)) - .7);
    take(d, fur * .8, 9.);
  }
  take(d, min(length(q - uJ[9]) - .054, length(q - uJ[12]) - .054), 5.);
  // scarf: wound once, one end loose
  vec2 n = vec2(length(q.xz - uJ[5].xz - vec2(.012, 0)) - .108, q.y - uJ[5].y - .035);
  take(d, length(n / vec2(1., 1.25)) - .046, 3.);
  // the loose end is a flat ribbon: thin across the wind, tall along gravity
  vec3 mid = (uScarf[0] + uScarf[3]) * .5;
  if (close(d, q, mid, max(length(uScarf[0] - mid), max(length(uScarf[1] - mid), length(uScarf[2] - mid))) + .08)) {
    float tail = 1e3;
    for (int i = 0; i < 3; i++) {
      vec3 a = uScarf[i], e = uScarf[i + 1] - a, v = q - a; float l = length(e); e /= l; float s = clamp(dot(v, e), 0., l);
      vec3 w = v - e * s; vec3 side = normalize(vec3(e.y * .3, 1., -e.y * .2) - e * dot(vec3(e.y * .3, 1., -e.y * .2), e));
      float tall = dot(w, side); w -= side * clamp(tall, -.050, .050);
      tail = smin(tail, length(w) - .017, .015);
    }
    take(d, tail * .85, 3.);
  }
  // pack with a bedroll
  vec3 b = q - vec3(uJ[5].x - .255, 1.13, 0.);
  if (close(d, b, vec3(-.01, .05, 0), .37)) {
    take(d, min(box(b, vec3(.105, .215, .155), .055), box(b - vec3(-.10, -.05, 0.), vec3(.045, .10, .10), .035)), 4.);
    take(d, cap(q, vec3(uJ[5].x - .245, 1.405, -.17), vec3(uJ[5].x - .245, 1.405, .17), .072), 6.);
  }
  // lantern: a small house of glass
  vec3 c = q - uJ[13];
  if (close(d, c, vec3(0, .05, 0), .17)) {
    float r = length(c.xz);
    take(d, max(r - .050, abs(c.y) - .066) , 8.);
    take(d, min(max(r - .062 + max(c.y - .075, 0.) * .7, abs(c.y - .092) - .024), max(r - .062, abs(c.y + .080) - .014)), 7.);
    take(d, length(vec2(length(c.xy - vec2(0., .150)) - .048, c.z)) - .007, 7.);
  }
  return d;
}
vec3 normal(vec3 p, float e) { vec2 k = vec2(1, -1); return normalize(k.xyy * map(p + k.xyy * e) + k.yyx * map(p + k.yyx * e) + k.yxy * map(p + k.yxy * e) + k.xxx * map(p + k.xxx * e)); }
void main() {
  if (uOn < .999 && ign(gl_FragCoord.xy) > uOn) discard;
  vec3 rd = normalize(vRay);
  // into the walker's own space: x ahead, y up, z to their right
  mat3 M = mat3(uAhead, vec3(0, 1, 0), uAside);
  vec3 ro = (cameraPosition - uRoot) * M / uSize, dir = rd * M;
  vec3 c = vec3(0., .92, 0.); float b = dot(ro - c, dir), disc = b * b - dot(ro - c, ro - c) + 1.32 * 1.32;
  if (disc < 0.) discard;
  float t = max(-b - sqrt(disc), .02), far = -b + sqrt(disc); bool hit = false;
  for (int i = 0; i < 72; i++) {
    float d = map(ro + dir * t);
    if (d < .0008 * (1. + t)) { hit = true; break; }
    t += d * .92; if (t > far) break;
  }
  if (!hit) discard;
  vec3 q = ro + dir * t; map(q); float m = gM;
  vec3 n = normal(q, .0022 + t * .0004), P = cameraPosition + rd * t * uSize, V = -dir;
  vec3 moon = uMoonDir * M, lamp = uJ[13];
  float weave = noise(q.xy * 60.) * .5 + noise(q.zy * 57.) * .5;
  vec3 albedo = m < 1.5 ? vec3(.105, .122, .175) : m < 2.5 ? vec3(.055, .060, .080) : m < 3.5 ? vec3(.560, .085, .045) : m < 4.5 ? vec3(.190, .135, .090) : m < 5.5 ? vec3(.080, .058, .044) : m < 6.5 ? vec3(.155, .150, .150) : m < 8.5 ? vec3(.05, .045, .04) : vec3(.46, .40, .34);
  albedo *= .72 + .5 * weave;
  float skin = step(9.5, m);
  if (skin > .5) {
    // drawn as simply as it can be: a fringe, two brows, two eyes
    vec3 f = (q - uJ[6] - vec3(.036, -.01, 0)) / .102; float side = abs(f.z), px = min(.05, 1.2 * t * uSize * length(fwidth(rd)) / .102) + .006;
    albedo = vec3(.420, .225, .135) + vec3(.09, -.01, -.02) * exp(-pow((side - .52) / .20, 2.) - pow((f.y + .10) / .20, 2.));
    float dark = smoothstep(px, -px, abs(f.y - .40 + .10 * pow((side - .30) / .2, 2.)) - .035) * smoothstep(.20, .16, abs(side - .33));
    dark = max(dark, smoothstep(px, -px, (length(vec2((side - .35) / .082, (f.y - .15) / .125)) - 1.) * .09));
    dark = max(dark, smoothstep(px, -px, .60 + .09 * sin(f.z * 9. + 1.) + .05 * sin(f.z * 23.) - f.y));
    albedo = mix(albedo, vec3(.014, .012, .014), dark);
  }
  // snow settles wherever it can
  float soft = m > 8.5 && m < 9.5 ? 1. : 0., cloth = max(step(m, 6.5), max(soft, skin));
  float settle = smoothstep(.50, .86, n.y + (noise(q.xz * 26.) - .5) * .5) * step(m, 6.5) * smoothstep(.55, .95, q.y);
  albedo = mix(albedo, vec3(.82, .86, .92), settle * .82);
  float ndl = dot(n, moon), sh = 1., sun = sunlit(P);
  if (ndl > -.1) { float s = .035; for (int i = 0; i < 12; i++) { float d = map(q + n * .012 + moon * s); sh = min(sh, .5 + d / (.16 * s + .006)); s += clamp(d, .025, .16); if (sh <= 0. || s > 1.6) break; } sh = sat(sh); }
  sh *= sun;
  float ao = sat(.35 + map(q + n * .10) * 5.) * sat(.45 + map(q + n * .26) * 2.2) * mix(.55, 1., smoothstep(0., .7, q.y));
  vec3 up = mix(uHorizon * .7, uAmbient * 1.2, sat(n.y * .5 + .5));
  // snow all round throws light back up at them
  vec3 col = albedo * (uMoonCol * sat((ndl + .12) / 1.12) * sh * 1.25 + up * ao * 2.6 + uMoonCol * .22 * sat(-n.y * .6 + .5) * ao);
  // wool and frost catch light from behind
  float f = pow(1. - sat(dot(n, V)), 3.2), behind = pow(sat(dot(rd, uMoonDir) * .5 + .5), 5.);
  col += uMoonCol * f * (.05 + .62 * behind) * mix(.35, 1., sh) * vec3(.80, .92, 1.) * cloth;
  // fur lets the light through
  col += uMoonCol * soft * (.05 + .85 * behind * pow(1. - sat(dot(n, V)), 1.2)) * mix(.5, 1., sh) * vec3(.90, .95, 1.);
  // the lantern
  vec3 l = lamp - q; float d2 = dot(l, l); l /= sqrt(d2);
  float near = .115 / (d2 + .030), nl = sat((dot(n, l) + .22) / 1.22);
  col += (albedo * .9 + .012) * uLanternCol * near * nl * mix(.5, 1., ao) * cloth;
  col += uLanternCol * pow(sat(dot(n, normalize(l + V))), 24.) * near * .035;
  // from far away it has to read as a light, from close up as a lantern
  if (m > 7.5 && m < 8.5) { float core = sat(dot(n, V)), by = smoothstep(9., 3., t * uSize); col = uLanternCol * mix(.9 + 3.6 * core * core, .22 + .5 * core * core, by) + vec3(.9, .7, .4) * core * length(uLanternCol) * mix(.5, .08, by); }
  else if (m > 6.5 && m < 7.5) col = albedo * (uMoonCol * sat(ndl) + up) + uLanternCol * .06;
  vec4 clip = projectionMatrix * viewMatrix * vec4(P, 1.);
  gl_FragDepth = clamp(clip.z / clip.w * .5 + .5, 0., 1.);
  o = vec4(airlight(col, P, cameraPosition), t * uSize);
}
`;

const clamp = THREE.MathUtils.clamp;
const smooth = (x: number) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Share of the cycle a boot spends on the ground. */
const PLANTED = 0.29;

export class Walker {
  readonly mesh: THREE.Mesh;
  readonly uniforms: Uniforms;
  /** The lantern in world space, after `set`. */
  readonly lantern = new THREE.Vector3();
  readonly root = new THREE.Vector3();
  private joints = Array.from({ length: 14 }, () => new THREE.Vector3());
  private scarf = Array.from({ length: 4 }, () => new THREE.Vector3());

  constructor(shared: Uniforms) {
    this.uniforms = {
      ...shared,
      uRoot: { value: this.root }, uAhead: { value: new THREE.Vector3(1, 0, 0) }, uAside: { value: new THREE.Vector3(0, 0, 1) },
      uJ: { value: this.joints }, uScarf: { value: this.scarf }, uHem: { value: new THREE.Vector2() }, uSize: { value: 1 }, uOn: { value: 1 },
    };
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms, side: THREE.DoubleSide }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  /** Stand (or stride) at distance `steps.s` along the trail. */
  set(trail: Trail, steps: Steps, time: number, wind: THREE.Vector2, gust: number, rise?: (x: number, z: number) => number) {
    const floor = rise ? (x: number, z: number) => ground(x, z) + rise(x, z) : ground;
    const size = steps.size ?? 1, S = STEP * size, raise = steps.raise ?? 0, lean = 0.035 + (steps.lean ?? 0) * 0.32;
    const here = trail.at(steps.s), J = this.joints, stand = steps.stand ?? false;
    if (steps.turn) {
      const c = Math.cos(steps.turn), d = Math.sin(steps.turn), { fx, fz } = here;
      here.fx = fx * c - fz * d;
      here.fz = fz * c + fx * d;
    }
    const ahead = this.uniforms.uAhead.value as THREE.Vector3, aside = this.uniforms.uAside.value as THREE.Vector3;
    ahead.set(here.fx, 0, here.fz);
    aside.set(-here.fz, 0, here.fx);
    const base = floor(here.x, here.z) + (steps.y ?? 0);
    this.root.set(here.x, base, here.z);

    // feet: each boot is planted in print number 2m + foot, and swings two prints forward in between
    const phase = steps.s / S;
    const foot = (which: 0 | 1, ankle: THREE.Vector3, knee: THREE.Vector3, hipZ: number) => {
      // on a deck: one boot a little ahead of the other
      if (stand) ankle.set(which === 0 ? 0.07 : -0.06, 0.055, which === 0 ? STANCE : -STANCE);
      else {
      const x = (phase - which - 0.5) / 2, m = Math.round(x), d = x - m;
      let at = 2 * m + which + 0.5, lift = 0, w = 0;
      if (d > PLANTED) { w = (d - PLANTED) / (1 - 2 * PLANTED); at += 2 * smooth(w); }
      else if (d < -PLANTED) { w = 1 + (d + PLANTED) / (1 - 2 * PLANTED); at -= 2 * (1 - smooth(w)); }
      if (w > 0) lift = Math.sin(Math.PI * w) * 0.17;
      const p = trail.at(at * S), side = which === 0 ? 1 : -1;
      const wx = p.x + side * STANCE * size * -p.fz - here.x, wz = p.z + side * STANCE * size * p.fx - here.z;
      ankle.set((wx * here.fx + wz * here.fz) / size, 0.055 + lift + (floor(p.x, p.z) + (steps.y ?? 0) - base) / size, (wx * -here.fz + wz * here.fx) / size);
      }
      // two-bone leg: the knee goes forward
      const hx = J[0].x, hy = J[0].y, hz = hipZ;
      const dx = ankle.x - hx, dy = ankle.y - hy, dz = ankle.z - hz, l = Math.min(0.835, Math.hypot(dx, dy, dz)), a = 0.42;
      const bend = Math.sqrt(Math.max(0, a * a - (l * l) / 4));
      knee.set(hx + dx / 2 + bend * Math.cos(Math.atan2(dx, -dy)), hy + dy / 2 + bend * Math.sin(Math.atan2(dx, -dy)), hz + dz / 2);
    };
    const stride = stand ? 0 : Math.cos(2 * Math.PI * (phase - 0.5)), swing = stand ? 0 : Math.sin(Math.PI * (phase - 0.5)), breath = Math.sin(time * 1.5) * 0.004;
    // the coat leans over the hips, so they come along with it
    J[0].set(lean * 0.52, 0.868 + 0.018 * stride, 0.016 * swing);
    foot(0, J[2], J[1], 0.09);
    foot(1, J[4], J[3], -0.09);
    J[5].set(lean * 1.15, 1.425 + 0.014 * stride + breath - lean * 0.10, 0.010 * swing);
    J[6].set(J[5].x + 0.035 + lean * 0.4, J[5].y + 0.178 - (steps.lean ?? 0) * 0.035, J[5].z * 0.6);
    J[7].set(J[5].x - 0.015 + swing * 0.02, J[5].y - 0.075, 0.165);
    J[10].set(J[5].x - 0.015 - swing * 0.02, J[5].y - 0.075, -0.165);
    // lantern arm: held out, lifted when there is something to look at
    const lift = raise * 0.52;
    J[9].set(J[5].x + 0.27 + raise * 0.10, 0.99 + lift + 0.012 * stride, 0.335);
    J[8].set(J[5].x + 0.05, 1.10 + lift * 0.42, 0.295);
    // the other hand swings with the opposite leg
    J[12].set(J[5].x + 0.03 - swing * 0.17, 0.86 + Math.abs(swing) * 0.035, -0.255);
    J[11].set(J[5].x - 0.045 - swing * 0.06, 1.09, -0.262);
    const sway = swing * 0.10 + Math.sin(time * 1.9) * 0.03 * (1 + gust);
    J[13].set(J[9].x + sway * 0.19, J[9].y - 0.215, J[9].z + Math.cos(time * 1.3) * 0.006);
    (this.uniforms.uHem.value as THREE.Vector2).set(-0.045 + swing * swing * 0.03 - (steps.lean ?? 0) * 0.10, swing * 0.012);

    // the loose end of the scarf shows the wind
    const wx = (wind.x * ahead.x + wind.y * ahead.z), wz = (wind.x * aside.x + wind.y * aside.z), blow = clamp(0.28 + gust * 0.72, 0, 1);
    let x = J[5].x - 0.085, y = J[5].y + 0.055, z = 0.05;
    this.scarf[0].set(x, y, z);
    for (let i = 1; i < 4; i++) {
      const wave = Math.sin(time * (3.1 + blow * 5) - i * 1.25) * (0.03 + 0.05 * blow) * i * 0.6;
      const out = mix(0.07, 0.235, blow);
      // streams away behind, on the side the wind is going, over the top of the pack
      x += (wx * 0.45 - 0.62) * out - (i === 1 ? 0.10 : 0);
      z += wz * out * 0.85 + wave * 0.7;
      y += (i === 1 ? 0.02 : -mix(0.17, 0.035, blow)) + wave * blow * 0.8;
      this.scarf[i].set(x, y, z);
    }

    this.uniforms.uSize.value = size;
    this.uniforms.uOn.value = steps.on ?? 1;
    this.mesh.visible = (steps.on ?? 1) > 0.01;
    this.lantern.copy(this.root).addScaledVector(ahead, J[13].x * size).addScaledVector(aside, J[13].z * size);
    this.lantern.y += J[13].y * size;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
