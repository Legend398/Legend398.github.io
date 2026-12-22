import * as THREE from "three";
import { AIR, COMMON, SKY } from "./glsl";
import { OVER } from "./lights";
import type { Uniforms } from "./passes";
import { FOG } from "./terrain";
import type { V3 } from "./types";
import { lerp, smooth } from "./types";

/**
 * The light that lives in the water. Most of the time it is a few thin shoals round a boat. When it has a reason to, it swims together,
 * and then it is the skin of a whale that comes up out of the sea, goes over everybody's head and back in, and leaves the whole sea full of light.
 *
 * The body follows its own nose along a course through the air, so it bends by itself. Everything here depends only on how far the nose has come:
 * nothing is simulated, and the film can be stopped or run backwards at any point.
 */

/** From the nose to the tail, in metres. In its own space x runs from the nose backwards, y up, z to its right. */
export const LONG = 13;
/** How finely the course is written down. */
const STEPS = 256;

/** The shape of a humpback, in parts of its length: how far from the nose, half its width, how high the back is, how deep the belly hangs. */
const FORM: readonly (readonly [number, number, number, number])[] = [
  [0, 0.004, 0.003, 0.004], [0.012, 0.022, 0.008, 0.019], [0.045, 0.040, 0.016, 0.040], [0.1, 0.060, 0.027, 0.064], [0.18, 0.079, 0.045, 0.090], [0.28, 0.095, 0.064, 0.107], [0.4, 0.100, 0.075, 0.106],
  [0.52, 0.090, 0.073, 0.088], [0.64, 0.069, 0.062, 0.063], [0.76, 0.044, 0.048, 0.042], [0.88, 0.022, 0.035, 0.029], [0.96, 0.012, 0.024, 0.021], [1, 0.006, 0.010, 0.010],
];
function form(s: number): V3 {
  let i = 1;
  while (i < FORM.length - 1 && s > FORM[i][0]) i++;
  const a = FORM[i - 1], b = FORM[i], before = FORM[Math.max(0, i - 2)], after = FORM[Math.min(FORM.length - 1, i + 1)], long = b[0] - a[0], x = Math.min(1, Math.max(0, (s - a[0]) / long));
  const column = (k: number) => {
    const m0 = ((b[k] - before[k]) / Math.max(1e-6, b[0] - before[0])) * long, m1 = ((after[k] - a[k]) / Math.max(1e-6, after[0] - a[0])) * long, x2 = x * x, x3 = x2 * x;
    return Math.max(0.002, (2 * x3 - 3 * x2 + 1) * a[k] + (x3 - 2 * x2 + x) * m0 + (3 * x2 - 2 * x3) * b[k] + (x3 - x2) * m1);
  };
  return [column(1), column(2), column(3)];
}

/** Where the long fins grow, in metres. They beat round this line. */
const ROOT = [0.265 * LONG, -0.050 * LONG, 0.072 * LONG] as const;

/** Every corner: where it is, which way it faces, and what it belongs to: how far round from the back (0) to the belly (1), which fin (-1 left, 1 right, 2 tail, 0 body), how far out on it. */
function shape(fine: boolean) {
  const pos: number[] = [], nor: number[] = [], own: number[] = [], index: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3(), c = new THREE.Vector3();
  const sheet = (f: (u: number, v: number) => V3, middle: (u: number, v: number) => V3, of: (u: number, v: number) => V3, nu: number, nv: number, closed = false) => {
    const first = pos.length / 3, e = 1e-3;
    let out = 0;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu, v = j / nv, p = f(u, v), low = closed ? v - e : Math.max(0, v - e), high = closed ? v + e : Math.min(1, v + e);
      a.fromArray(f(Math.min(1, u + e), v)).sub(b.fromArray(f(Math.max(0, u - e), v)));
      b.fromArray(f(u, high)).sub(c.fromArray(f(u, low)));
      n.crossVectors(a, b).normalize();
      c.fromArray(p).sub(b.fromArray(middle(u, v)));
      // all of it faces out
      const side = n.dot(c);
      if (side < 0) n.negate();
      out += Math.sign(side);
      if (n.lengthSq() < 0.5) n.copy(c).normalize();
      pos.push(...p);
      nor.push(n.x, n.y, n.z);
      own.push(...of(u, v));
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const q = first + j * (nu + 1) + i, r = q + nu + 1; index.push(...(out > 0 ? [q, q + 1, r, q + 1, r + 1, r] : [q, r, q + 1, q + 1, r, r + 1])); }
  };
  const TURN = Math.PI * 2, along = (u: number) => Math.pow(u, 1.35);
  // the body, with a small fin low on the back
  sheet((u, v) => {
    const s = along(u), [w, top, belly] = form(s), A = v * TURN, y = Math.cos(A), round = Math.min(A, TURN - A);
    const fin = 0.042 * Math.exp(-(((s - 0.655 - 0.35 * 0.02) / 0.026) ** 2)) * Math.exp(-((round / 0.2) ** 2)), chin = 1 - 0.10 * smooth(0.02, 0.10, s) * (1 - smooth(0.10, 0.24, s)) * Math.exp(-(((round - Math.PI * 0.5) / 0.5) ** 2));
    return [s * LONG, (y > 0 ? y * top + fin : y * belly) * LONG, Math.sin(A) * w * chin * LONG];
  }, (u) => [along(u) * LONG, 0, 0], (u, v) => [Math.min(v, 1 - v) * 2, 0, 0], fine ? 84 : 52, fine ? 44 : 30, true);
  // the long fins, white underneath, with a knobbly front edge
  for (const side of [-1, 1]) {
    const middle = (v: number): V3 => [ROOT[0] + (0.10 * v + 0.10 * v * v) * LONG, ROOT[1] - (0.055 * v - 0.02 * v * v) * LONG, side * (ROOT[2] + 0.30 * v * LONG)];
    sheet((u, v) => {
      const A = u * TURN, wide = 0.040 * Math.pow(Math.max(0, 1 - Math.pow(v, 3.2)), 0.55) * (1 - 0.30 * v) * (0.72 + 0.28 * smooth(0, 0.18, v)), front = Math.cos(A) < 0 ? 1 + 0.16 * Math.pow(Math.abs(Math.sin(v * 17)), 2) * (1 - v) : 1, [x, y, z] = middle(v);
      return [x + Math.cos(A) * wide * front * LONG, y + Math.sin(A) * 0.0085 * (1 - 0.65 * v) * LONG, z];
    }, (_, v) => middle(v), (u, v) => [Math.sin(u * TURN) > 0 ? 0 : 1, side, v], 14, fine ? 26 : 16);
  }
  // the tail: two wings with a notch between them
  for (const side of [-1, 1]) {
    const front = (v: number) => 0.955 + 0.10 * Math.pow(v, 1.25), back = (v: number) => 1.018 + 0.052 * Math.pow(Math.sin(Math.min(1, v * 1.05) * Math.PI * 0.62), 0.8) - 0.004 * v, middle = (v: number): V3 => [((front(v) + back(v)) / 2) * LONG, -0.012 * v * v * LONG, side * v * 0.172 * LONG];
    sheet((u, v) => {
      const A = u * TURN, [x, y, z] = middle(v), wide = Math.max(0.0015, (back(v) - front(v)) / 2) * Math.pow(Math.max(0, 1 - Math.pow(v, 9)), 0.5);
      return [x + Math.cos(A) * wide * LONG, y + Math.sin(A) * 0.0075 * (1 - 0.75 * v) * LONG, z];
    }, (_, v) => middle(v), (u, v) => [Math.sin(u * TURN) > 0 ? 0 : 1, 2, v], 12, fine ? 20 : 12);
  }
  return { pos, nor, own, index };
}

/** The body on its course. `aRest` is where a corner is when nothing moves, `aFace` which way it looks. */
const BODY = /* glsl */ `
uniform sampler2D uPath; uniform float uFar, uHead, uStiff; uniform vec3 uTwist, uNose, uTail;
vec3 way(float d) { float x = clamp(d / uFar, 0., 1.) * ${(STEPS - 1).toFixed(1)}; int i = int(min(x, ${(STEPS - 2).toFixed(1)})); return mix(texelFetch(uPath, ivec2(i, 0), 0).xyz, texelFetch(uPath, ivec2(i + 1, 0), 0).xyz, x - float(i)); }
/** The course at d metres: where, which way it goes, and which way the back and the right side of whoever swims there are. */
void spine(float d, out vec3 C, out vec3 T, out vec3 U, out vec3 R) {
  float x = clamp(d / uFar, 0., 1.) * ${(STEPS - 1).toFixed(1)}; int i = int(min(x, ${(STEPS - 2).toFixed(1)})); float f = x - float(i);
  C = mix(texelFetch(uPath, ivec2(i, 0), 0).xyz, texelFetch(uPath, ivec2(i + 1, 0), 0).xyz, f);
  T = normalize(mix(texelFetch(uPath, ivec2(i, 1), 0).xyz, texelFetch(uPath, ivec2(i + 1, 1), 0).xyz, f));
  R = normalize(cross(T, vec3(0., 1., 0.))); U = cross(R, T);
  // it turns on its side on the way, front first
  float a = uTwist.x * smoothstep(uTwist.y, uTwist.z, d), c = cos(a), s = sin(a); vec3 u = U; U = u * c + R * s; R = R * c - u * s;
}
/** From its own space into the world. */
void swim(vec3 q, vec3 face, vec2 fin, out vec3 P, out vec3 N) {
  vec3 C, T, U, R; float beat = sin(uHead * .42 - .6);
  if (abs(fin.x) == 1.) {
    float a = (.26 + .34 * beat) * fin.x, c = cos(a), s = sin(a); vec2 r = vec2(${ROOT[1].toFixed(3)}, ${ROOT[2].toFixed(3)} * fin.x), e = q.yz - r;
    q.yz = r + vec2(e.x * c + e.y * s, e.y * c - e.x * s); face.yz = vec2(face.y * c + face.z * s, face.z * c - face.y * s);
  }
  float s = q.x / ${LONG.toFixed(1)}; q.y += .42 * s * s * sin(uHead * .42 - s * 3.4) * (1. + max(s - .93, 0.) * 9.);
  spine(uHead - q.x, C, T, U, R);
  // something this big does not bend like a rope: it is on its way to being straight between its nose and its tail
  C = mix(C, mix(uNose, uTail, s), uStiff); T = normalize(mix(T, normalize(uNose - uTail), uStiff)); U = normalize(U - T * dot(U, T)); R = cross(T, U);
  P = C + U * q.y + R * q.z; N = normalize(-T * face.x + U * face.y + R * face.z);
}
`;

const SKIN_VERT = /* glsl */ `
${COMMON}
${BODY}
in vec3 position, normal, aOwn;
uniform mat4 viewMatrix, projectionMatrix;
out vec3 vP, vN, vQ; out vec3 vOwn;
void main() { swim(position, normal, aOwn.yz, vP, vN); vQ = position; vOwn = aOwn; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }
`;
const SKIN_FRAG = /* glsl */ `
${COMMON}
${SKY}
${FOG}
in vec3 vP, vN, vQ; in vec3 vOwn;
layout(location = 0) out vec4 o;
uniform vec3 cameraPosition, uAmbient, uWarm, uCold, uLanternCol, uHalf; uniform vec4 uLampAt[5], uLantern, uWord; uniform float uBorn;
vec3 bump(vec3 n, float h) { vec3 x = dFdx(vP), y = dFdy(vP), a = cross(y, n), b = cross(n, x); float det = dot(x, a); return normalize(abs(det) * n - sign(det) * (dFdx(h) * a + dFdy(h) * b)); }
void main() {
  vec3 V = cameraPosition - vP; float dist = length(V); V /= dist;
  vec3 N = normalize(vN); float s = vQ.x / ${LONG.toFixed(1)}, round = vOwn.x, body = step(abs(vOwn.y), .5);
  vec2 q = body > .5 ? vec2(vQ.x, round * 4.2) : vQ.xz;
  float worn = noise(q * .9 + 3.) * .55 + noise(q * 2.9) * .30 + noise(q * 9.1 + 7.) * .15, fine = smoothstep(.05, .008, length(fwidth(vQ)));
  // dark above, pale below. Nobody could say where exactly one ends and the other begins
  float pale = mix(smoothstep(.30, .80, round * .62 + worn * .5), smoothstep(.45, .62, round + (worn - .5) * .30 - .42 * smoothstep(.50, .86, s)), body);
  // grooves run from its chin to the middle of its belly, and in every one of them a thread of light, some from the one tower and some from the other
  float g = round * 24. + .22 * sin(s * 11.) + .5, id = floor(g), wide = fwidth(g), f = abs(fract(g) - .5) * 2., seen = smoothstep(.9, .3, wide);
  float throat = body * smoothstep(.52, .60, round) * smoothstep(.02, .07, s) * smoothstep(.61, .42, s), groove = mix(.22, smoothstep(.66 - wide, .92 + wide * .4, f), seen);
  float pulse = pow(.5 + .5 * sin(s * 19. - uTime * 2.4 + h11(id * 1.7 + step(.5, fract(g)) + 2.) * 6.28), 5.);
  // the mouth, and an eye right behind its corner
  float lip = .455 + .075 * sin(sat(s / .19) * 3.1), mouth = body * smoothstep(.010 + fwidth(round), .0, abs(round - lip)) * smoothstep(.205, .18, s) * smoothstep(.015, .05, s), eye = body * smoothstep(1., .5, length(vec2((s - .213) / .0062, (round - .488) / .0125)));
  float marks = smoothstep(.56, .74, noise(q * 1.5 + 11.) * .6 + noise(q * 4.7) * .4);
  vec3 albedo = mix(vec3(.018, .025, .034) * (.5 + worn), vec3(.22, .28, .32) * (.40 + .85 * worn) * (1. - .55 * marks), pale) * (1. - .70 * throat * groove) * (1. - .8 * mouth) * (1. - eye * .95);
  // barnacles and scars
  float knob = body * smoothstep(.20, .10, s) * smoothstep(.02, .06, s) * smoothstep(.50, .30, round) * smoothstep(.58, .86, noise(vec2(q.x * 5.3, round * 17.) + 2.)); albedo = mix(albedo, vec3(.10, .12, .13), knob * .6);
  float turn = throat * seen * sin(fract(g) * 6.2832); // every ridge between two grooves is round
  N = bump(N, (noise(q * .9 + 3.) * .022 + knob * .012) * fine); N = normalize(N + turn * .35 * normalize(cross(N, vec3(N.z, 0., -N.x)) + 1e-4));
  float nv = sat(dot(N, V)), fres = .035 + .965 * pow(1. - nv, 5.), under = sat(.5 - .5 * N.y);
  vec3 up = mix(uHorizon * .55, uAmbient * 1.2, N.y * .5 + .5), c = albedo * (uMoonCol * sat((dot(N, uMoonDir) + .1) / 1.1) * 1.15 + up * 1.5);
  // it is wet: every light runs along it
  c += skyBase(reflect(-V, N) + vec3(0., .04, 0.)) * fres * 1.1 + uMoonCol * pow(sat(dot(N, normalize(V + uMoonDir))), 60.) * (.35 + 5. * fres);
  for (int i = 0; i < 4; i++) {
    // the two lamps, the word they make, and the lantern below
    vec3 L = (i < 2 ? uLampAt[i].xyz : i == 2 ? vec3(0., uWord.y + uWord.w * .5, uWord.z) : uLantern.xyz) - vP; float d2 = dot(L, L); L /= sqrt(d2);
    vec3 tint = i == 3 ? uLanternCol * step(.001, uLantern.w) * .34 / (1. + d2 * .035) : uWarm * (i == 2 ? (uHalf.x + uHalf.y) * 1.5 / (1. + d2 * .0012) : uLampAt[i].w / (1. + d2 * .0045));
    c += tint * (albedo * sat((dot(N, L) + .22) / 1.22) * (i == 3 ? 2. : 3.2) + pow(sat(dot(N, normalize(V + L))), 34.) * (.30 + 4. * fres) + pow(1. - nv, 3.) * sat(dot(-V, L) * .5 + .5) * .55);
  }
  // the sea shines up at it, and what it is made of shines through
  float veins = pow(sat(1. - abs(noise(q * vec2(.55, 1.1) + 5.) * 2. - 1.)), 14.) * (1. - throat) * (.35 + .65 * pale);
  c += uCold * uBorn * (albedo * under * .70 * exp(-max(vP.y, 0.) * .13) + veins * (.10 + .5 * pow(.5 + .5 * sin(s * 13. - uTime * 1.9 + worn * 5.), 4.)) * .55 * fine);
  c += mix(uCold, uWarm * 1.15, step(.6, h11(id * 3.1 + step(.5, fract(g)) + 9.))) * uBorn * throat * groove * (.09 + 1.05 * pulse) * (.45 + .55 * nv);
  o = vec4(airlight(c, vP, cameraPosition), dist);
}
`;

/** The way of a shoal, q from 0 to 1: from the tower that knows something to the boat, round it and up to the lantern, and from there in one leap into the sea. The two are on opposite sides all the way up. */
const SHOAL = /* glsl */ `
vec3 shoal(float q, float first, vec2 off) {
  vec2 F = first > .5 ? uFeet.xy : uFeet.zw; float near = 1. - pow(1. - sat(q / .5), 2.2), climb = smoothstep(.46, .82, q), leave = smoothstep(.80, 1., q);
  float a = first * PI + q * 24., r = mix(2.7, .85, climb) + off.x * .5; vec3 p = vec3(uBoat.x + cos(a) * r, .03 + climb * 2.9 + off.y * .5 * climb, uBoat.y + sin(a) * r * mix(1.35, 1., climb) - .2);
  p.xz = mix(F + vec2(sin(q * 21. + first * 2.) * 1.3 + off.x * 1.6, off.y * 1.6), p.xz, near);
  vec3 M = vec3(uMeet.x, -.6, uMeet.z); p = mix(p, M + vec3(off.x, 0., off.y) * .8, leave * leave * (3. - 2. * leave)); p.y += sin(leave * PI) * 3.2;
  return p;
}
`;
const LIGHT_VERT = /* glsl */ `
${COMMON}
${BODY}
in vec3 position, normal, aOwn; in vec4 aWhat; // what it is (0 living light, 1 a drop that falls off, 2 spray), and three numbers of its own
uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform vec2 uRes;
uniform float uTime, uBorn, uIdle, uPace, uGild;
uniform vec2 uSwim, uCross;  // how far each shoal has come; where along the course it leaves the water, and where it goes back in
uniform vec4 uFeet, uBoat; uniform vec3 uMeet, uWarm, uCold;
uniform vec4 uSpent;         // afterwards the light lies on the sea: how far it has spread, how bright, how far the yes has come, how high it has risen
out vec3 vTint; out float vFar; out float vSlack;
const float G = 5.6;
${SHOAL}
void main() {
  float h = aWhat.y, k = aWhat.z, l = aWhat.w, on = 0., size = .05, gold = step(.5, fract(h * 7.13)); vec3 p = vec3(0.), C, T, U, R;
  vSlack = .3;
  if (aWhat.x < .5) {
    float school = floor(fract(h * 3.7) * 9.), trail = fract(h * 517.3), lane = k - .5; vec2 M = uMeet.xz;
    if (uHead > uCross.x - .6 && uHead < uCross.y + ${LONG.toFixed(1)} + 1. && uBorn > .5) {
      // on its skin
      vec3 N; swim(position, normal, aOwn.yz, p, N); p += N * .035; vec3 V = normalize(cameraPosition - p);
      float s = position.x / ${LONG.toFixed(1)}, there = noise(vec2(position.x * .8, aOwn.x * 5. + aOwn.y * 3.) + 4.);
      on = smoothstep(-.05, .30, dot(N, V)) * (.12 + 1.5 * smoothstep(.42, .75, there)) * (.65 + .35 * sin(uTime * (1.5 + 2. * k) + h * 60.)) * mix(1., .55, step(aOwn.x, .45) * step(abs(aOwn.y), .5));
      size = .018 + .055 * l * l * l; vSlack = .10; gold = step(.62, fract(h * 7.13));
    } else if (uSpent.y > .001) {
      // spread over the sea, and after the yes on its way up
      vec3 E; spine(uCross.y, E, T, U, R); float r = 46. * uSpent.x * sqrt(l) * (.55 + .45 * k), a = h * 391.7;
      p = vec3(E.x + cos(a) * r, .04, E.z + sin(a) * r);
      float woken = smoothstep(0., 9., uSpent.z - length(p.xz - uBoat.xy)), up = uSpent.w * (.25 + .75 * fract(h * 77.7));
      p.y += woken * up * 8.5; p.xz += woken * up * vec2(sin(uTime * .21 + h * 50.), cos(uTime * .17 + h * 31.)) * 1.1;
      float crowd = smoothstep(.40, .74, noise(p.xz * .23 + 3.) * .65 + noise(p.xz * .71 - uTime * .05) * .35), z = fract(h * 173.3);
      on = uSpent.y * (.45 + .55 * sin(uTime * (.7 + 1.6 * k) + h * 70.)) * mix(.12 + 1.2 * crowd, step(.52, k) * 1.5, woken) * smoothstep(0., .1, uSpent.x); gold = max(woken, uGild); size = mix(.022 + .085 * z * z * z, .035 + .05 * k * k, woken);
    } else {
      // round the boat, each shoal on its own circle
      float n = school + 9. * gold, way = mod(n, 2.) * 2. - 1., r = 1.75 + .15 * n + .16 * sin(trail * 8. - uTime * 2.4 + n) + lane * .20 * (1. - .7 * trail), a = n * 2.4 + way * (uTime * (.36 - .010 * n) - trail * 2.1 / r);
      p = vec3(uBoat.x + cos(a) * r * .92, .03, uBoat.y + sin(a) * r * 1.3); on = uIdle * (1. - trail) * (.35 + .65 * step(.3, l)) * .42; size = .020 + .048 * (1. - trail) * l * l; gold *= .35;
      if (uSwim.x + uSwim.y > 0.) {
        gold = step(.01, gold); float q = (gold > .5 ? uSwim.x : uSwim.y) * 1.16 - trail * trail * .16 - school * .004;
        p = shoal(q, gold, vec2(lane, fract(h * 91.7) - .5) * (.25 + .75 * trail) * (1. + .10 * school));
        on = step(.001, q) * (1. - .75 * trail) * smoothstep(1.02, .97, q) * .62; size = .024 + .060 * l * l * (1. - .5 * trail);
      }
    }
  } else if (aWhat.x < 1.5) {
    // water running off it: every drop lets go somewhere on the way, and falls
    float from = mix(uCross.x + 1.2, uCross.y, h), t = (uHead - position.x - from) / uPace;
    if (t > 0. && t < 2.6 && uBorn > .5) {
      spine(from, C, T, U, R); C = mix(C, mix(way(from + position.x), way(from + position.x - ${LONG.toFixed(1)}), position.x / ${LONG.toFixed(1)}), uStiff); vec3 v = T * uPace * (.22 + .3 * k) + R * (l - .5) * 1.3 + vec3(0., .5 * k, 0.);
      p = C + U * position.y + R * position.z + v * t; p.y -= .5 * G * t * t; on = step(.02, p.y) * smoothstep(2.6, .4, t) * .8; size = .018 + .034 * k * k; gold = step(.45, fract(h * 13.7)); vSlack = .05;
    }
  } else {
    // spray: a little where it comes out, much more where it goes in
    float into = step(.36, k), at = into > .5 ? uCross.y : uCross.x, late = fract(h * 31.7), t = (uHead - at - (into > .5 ? 1.4 + 6.5 * late * late : .2 + 7. * late)) / uPace;
    if (t > 0. && t < 3. && uBorn > .5) {
      spine(at, C, T, U, R); float a = h * 251.3, r = .5 + 1.1 * l, thrown = 1. - late * .45; vec2 dir = vec2(cos(a), sin(a)), flat_ = normalize(T.xz);
      vec3 v = vec3(dir.x * (.6 + 2.3 * l), (into > .5 ? 3.4 : 2.6) + 3.6 * fract(h * 97.3), dir.y * (.6 + 2.3 * l)) * thrown; v.xz += flat_ * (into > .5 ? 1.5 : .8);
      p = vec3(C.x + dir.x * r + flat_.x * late * 1.6, 0., C.z + dir.y * r + flat_.y * late * 1.6) + v * t; p.y -= .5 * G * t * t; on = step(.0, p.y) * smoothstep(3., .6, t) * .75; size = .020 + .045 * l * l * k; gold = step(.4, fract(h * 13.7)); vSlack = .05;
    }
  }
  vec3 v = p - cameraPosition; float dist = length(v); vFar = dist;
  vTint = mix(uCold * 1.25, uWarm * vec3(1.5, 1.7, 2.1), max(gold, uGild)) * on;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
  // what is smaller than a pixel is drawn as one, and fainter
  float px = size * uRes.y * projectionMatrix[1][1] / max(dist, .01), least = 1.6; vTint *= min(1., px * px / (least * least)) * smoothstep(.5, 2.5, dist);
  gl_PointSize = clamp(px, least, 40.);
  if (on <= .003 || max(vTint.r, vTint.b) < .001) gl_Position = vec4(2., 2., 2., 1.);
}
`;
const LIGHT_FRAG = /* glsl */ `
precision highp float;
precision highp sampler2D;
${AIR}
in vec3 vTint; in float vFar; in float vSlack;
layout(location = 0) out vec4 o;
void main() {
  vec2 q = gl_PointCoord * 2. - 1.; float r = dot(q, q);
  if (r > 1. || hidden(vFar - vSlack)) discard;
  o = vec4(vTint * (exp(-r * 4.) + .5 * exp(-r * 22.)), 0.);
}
`;

export class Whale {
  /** The body, which belongs into the world, and everything that shines or flies, which is drawn into the air. */
  readonly skin: THREE.Mesh;
  readonly light: THREE.Points;
  readonly uniforms: Uniforms;
  /** How long its course is, and where along it the course leaves the water and goes back in. */
  far = 1;
  readonly cross: [number, number] = [0, 1];
  private line: THREE.Vector3[] = [];
  private nose: [number, number, number] = [0, 0, 0];
  private tail: [number, number, number] = [0, 0, 0];
  private table = new Float32Array(STEPS * 2 * 4);
  private path = new THREE.DataTexture(this.table, STEPS, 2, THREE.RGBAFormat, THREE.FloatType);

  constructor(count: number, fine: boolean, shared: Uniforms) {
    const { pos, nor, own, index } = shape(fine), body = new THREE.BufferGeometry();
    body.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    body.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    body.setAttribute("aOwn", new THREE.Float32BufferAttribute(own, 3));
    body.setIndex(index);
    this.uniforms = {
      ...shared,
      uPath: { value: this.path }, uFar: { value: 1 }, uHead: { value: 0 }, uTwist: { value: new THREE.Vector3() }, uStiff: { value: 0.5 }, uNose: { value: new THREE.Vector3() }, uTail: { value: new THREE.Vector3() },
      uIdle: { value: 0 }, uPace: { value: 8 }, uGild: { value: 0 }, uSwim: { value: new THREE.Vector2() }, uCross: { value: new THREE.Vector2() }, uFeet: { value: new THREE.Vector4() }, uMeet: { value: new THREE.Vector3() }, uSpent: { value: new THREE.Vector4() },
    };
    this.skin = new THREE.Mesh(body, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: SKIN_VERT, fragmentShader: SKIN_FRAG, uniforms: this.uniforms, side: THREE.DoubleSide }));

    // points all over it, as many on every square metre
    const corner = (i: number, from: number[], size: number) => Array.from({ length: 3 }, (_, k) => new THREE.Vector3().fromArray(from, index[i + k] * size)), sums: number[] = [], e = new THREE.Vector3(), f = new THREE.Vector3();
    let all = 0, seed = 20261222;
    for (let i = 0; i < index.length; i += 3) { const [a, b, c] = corner(i, pos, 3); all += e.subVectors(b, a).cross(f.subVectors(c, a)).length(); sums.push(all); }
    const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const at = new Float32Array(count * 3), face = new Float32Array(count * 3), of = new Float32Array(count * 3), what = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const pick = rand() * all;
      let lo = 0, hi = sums.length - 1;
      while (lo < hi) { const half = (lo + hi) >> 1; if (sums[half] < pick) lo = half + 1; else hi = half; }
      let u = rand(), v = rand();
      if (u + v > 1) { u = 1 - u; v = 1 - v; }
      const mix = (from: number[], out: Float32Array) => { const [a, b, c] = corner(lo * 3, from, 3); out.set([a.x + (b.x - a.x) * u + (c.x - a.x) * v, a.y + (b.y - a.y) * u + (c.y - a.y) * v, a.z + (b.z - a.z) * u + (c.z - a.z) * v], i * 3); };
      mix(pos, at);
      mix(nor, face);
      mix(own, of);
      what.set([i % 20 < 11 ? 0 : i % 20 < 15 ? 1 : 2, rand(), rand(), rand()], i * 4);
    }
    const cloud = new THREE.BufferGeometry();
    cloud.setAttribute("position", new THREE.BufferAttribute(at, 3));
    cloud.setAttribute("normal", new THREE.BufferAttribute(face, 3));
    cloud.setAttribute("aOwn", new THREE.BufferAttribute(of, 3));
    cloud.setAttribute("aWhat", new THREE.BufferAttribute(what, 4));
    this.light = new THREE.Points(cloud, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: LIGHT_VERT, fragmentShader: LIGHT_FRAG, uniforms: this.uniforms, ...OVER }));
    this.skin.frustumCulled = this.light.frustumCulled = false;
    this.light.renderOrder = 16;
  }

  /** The way it takes: down in the water, up through the surface once, and down again. `twist`: how far it turns on its side. */
  lay(course: readonly V3[], twist: number) {
    const curve = new THREE.CatmullRomCurve3(course.map((p) => new THREE.Vector3(...p)), false, "centripetal");
    curve.arcLengthDivisions = 1200;
    this.line = curve.getSpacedPoints(STEPS - 1);
    this.far = curve.getLength();
    const t = new THREE.Vector3(), step = this.far / (STEPS - 1);
    this.line.forEach((p, i) => {
      t.subVectors(this.line[Math.min(STEPS - 1, i + 1)], this.line[Math.max(0, i - 1)]).normalize();
      this.table.set([p.x, p.y, p.z, 0], i * 4);
      this.table.set([t.x, t.y, t.z, 0], (STEPS + i) * 4);
      const before = this.line[i - 1];
      if (before && before.y < 0 !== p.y < 0) this.cross[before.y < 0 ? 0 : 1] = (i - 1 + before.y / (before.y - p.y)) * step;
    });
    this.path.needsUpdate = true;
    const u = this.uniforms;
    u.uFar.value = this.far;
    (u.uCross.value as THREE.Vector2).set(...this.cross);
    (u.uTwist.value as THREE.Vector3).set(twist, this.cross[0] + 1, lerp(this.cross[0], this.cross[1], 0.72));
  }

  /** Where it is when its nose has come so many metres. */
  swim(head: number) {
    const u = this.uniforms;
    u.uHead.value = head;
    this.at(head, this.nose);
    this.at(head - LONG, this.tail);
    (u.uNose.value as THREE.Vector3).fromArray(this.nose);
    (u.uTail.value as THREE.Vector3).fromArray(this.tail);
  }

  /** A place on its spine, 0 at the nose and 1 at the tail. */
  spine(s: number, out: [number, number, number]) {
    const { nose, tail } = this, k = this.uniforms.uStiff.value as number;
    this.at((this.uniforms.uHead.value as number) - s * LONG, out);
    for (const i of [0, 1, 2] as const) out[i] = lerp(out[i], lerp(nose[i], tail[i], s), k);
    return out;
  }

  /** Its course at so many metres along the way. */
  at(d: number, out: [number, number, number]) {
    const x = Math.min(1, Math.max(0, d / this.far)) * (STEPS - 1), i = Math.min(STEPS - 2, Math.floor(x)), a = this.line[i], b = this.line[i + 1], f = x - i;
    out[0] = lerp(a.x, b.x, f);
    out[1] = lerp(a.y, b.y, f);
    out[2] = lerp(a.z, b.z, f);
    return out;
  }
}
