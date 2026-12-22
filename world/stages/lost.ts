import * as THREE from "three";
import { COMMON, LAND, SKY } from "../glsl";
import { PATCH } from "../field";
import { Pass, target, type Uniforms } from "../passes";
import { STEP, Trail } from "../trail";
import type { Air, Frame, Pose, Stage, StageContext, Steps, V3 } from "../types";
import { lerp, smooth } from "../types";
import { phrase } from "../writing";

/**
 * Where a wrong address leads: into a blizzard at night, somewhere without a path. The storm itself writes the number. Its snow is
 * caught by three figures as tall as houses, pours along their strokes, tears off on the far side and is blown away, and more
 * comes in. Nothing in them stands still, and still they stand.
 */

// ---- the figures ---------------------------------------------------------------------------------------------------

/** Metres for one capital height, up and along the wall. They are set a little narrower than they were drawn, so that they tower. */
const HIGH = 7, WIDE = 5.5;
const { line: LINE, length: LONG } = phrase("storm", "404");
/** The wind blows to the right and towards us, and the figures stand along it. */
const TURN = (31 * Math.PI) / 180, ALONG: V3 = [Math.cos(TURN), 0, Math.sin(TURN)], OUT: V3 = [-ALONG[2], 0, ALONG[0]];
/** The foot of the wall, halfway along it, and its left end. */
const MIDDLE: V3 = [2, 0, -5];
const FROM: V3 = [MIDDLE[0] - (ALONG[0] * LONG * WIDE) / 2, MIDDLE[1], MIDDLE[2] - (ALONG[2] * LONG * WIDE) / 2];
/** Wind in metres a second. */
const GALE: V3 = [11.6, -0.4, 6.95];

/** How fast snow pours along a stroke and how fast it is pushed across it, in metres a second, and how long it stays if nothing takes it away. */
const POUR = 1.05, PUSH = 0.32, STAY = 9;
/** Seconds from the open storm to its place in a figure, and from there back into the storm. */
const COMES = 0.8, GOES = 1.25;
/**
 * Now and then a squall comes through everything there is, from the left. It tears at one figure after the other, and the storm writes them again behind it.
 * Seconds until the first, seconds from one to the next, metres a second, and how far out in the dark they start.
 */
const SQUALL = { first: 3.5, every: 14, speed: 8.5, out: 12 };

/**
 * Works out from the distances how snow has to move for the figures to keep their shape. For every spot: which way it pours and how
 * much of it lets go. Snow that leaves on one side has to be caught on the other, so that is where new grains are sent.
 */
function weather(image: CanvasImageSource & { width: number; height: number }, side: number) {
  const { width: w, height: h } = image, n = w * h, canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const pen = canvas.getContext("2d", { willReadFrequently: true })!;
  pen.drawImage(image, 0, 0);
  const { data } = pen.getImageData(0, 0, w, h), d = Float32Array.from({ length: n }, (_, i) => (data[i * 4] / 255 - 0.5) * 0.8333);
  const blur = (from: Float32Array, r: number) => {
    let a = from;
    for (const step of [1, w, 1, w]) {
      const b = new Float32Array(n);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x, at = step === 1 ? x : y, end = (step === 1 ? w : h) - 1;
        let sum = 0;
        for (let k = -r; k <= r; k++) sum += a[i + (Math.min(end, Math.max(0, at + k)) - at) * step];
        b[i] = sum / (2 * r + 1);
      }
      a = b;
    }
    return a;
  };
  // metres from one point of the sheet to the next
  const mx = (LINE.z / w) * WIDE, my = HIGH / h / (LINE.y - LINE.x), soft = blur(d, 1);
  // strokes run across the slope of the distances. Averaged over the width of a stroke, that direction is steady even in its middle
  const xx = new Float32Array(n), xy = new Float32Array(n), yy = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, gx = (soft[i + 1] - soft[i - 1]) / mx, gy = (soft[i - w] - soft[i + w]) / my;
    xx[i] = gx * gx; xy[i] = gx * gy; yy[i] = gy * gy;
  }
  const [jx, jm, jy] = [blur(xx, 4), blur(xy, 4), blur(yy, 4)], u0 = new Float32Array(n), v0 = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const turn = 0.5 * Math.atan2(2 * jm[i], jx[i] - jy[i]), tx = -Math.sin(turn), ty = Math.cos(turn);
    // of the two ways along a stroke it takes the one with the wind, and downwards if there is no other difference
    const way = tx - ty * 0.3 < 0 ? -1 : 1;
    u0[i] = tx * way; v0[i] = ty * way;
  }
  const u = blur(u0, 2), v = blur(v0, 2), chart = new Uint16Array(n * 4), half = THREE.DataUtils.toHalfFloat;
  const caught = new Float32Array(n), inside = Float32Array.from(d, (x) => Math.min(1, Math.max(0, x / 0.014 + 0.5))), lost = new Float32Array(n);
  for (let i = 0; i < n; i++) { u[i] = u[i] * POUR + PUSH; v[i] *= POUR; }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, edge = y < 1 || x < 1 || y > h - 2 || x > w - 2;
    // where the stream thins out, or enters a stroke across its edge, more has to arrive from the storm. Where it crowds, some lets go
    const thin = edge ? 0 : (u[i + 1] - u[i - 1]) / (2 * mx) + (v[i - w] - v[i + w]) / (2 * my);
    const enters = edge ? 0 : (u[i] * (inside[i + 1] - inside[i - 1])) / (2 * mx) + (v[i] * (inside[i - w] - inside[i + w])) / (2 * my), rate = Math.max(1 / STAY, -thin);
    caught[i] = inside[i] * (rate + thin) + Math.max(0, enters);
    lost[i] = inside[i] * rate + Math.max(0, -enters);
    chart.set([half(u[i]), half(v[i]), half(rate), half(d[i])], i * 4);
  }
  // one spot per grain from each of the three, evenly spread and in no order
  let seed = 404404;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296, count = side * side, aim = new Float32Array(count * 8);
  const read = (x: number, y: number) => { const i = Math.min(h - 2, Math.max(0, Math.floor(y))) * w + Math.min(w - 2, Math.max(0, Math.floor(x))), fx = x - Math.floor(x), fy = y - Math.floor(y); return lerp(lerp(d[i], d[i + 1], fx), lerp(d[i + w], d[i + w + 1], fx), fy); };
  const scatter = (weight: Float32Array, to: number) => {
    const total = weight.reduce((a, b) => a + b, 0), order = Uint32Array.from({ length: count }, (_, i) => i);
    for (let i = count - 1; i > 0; i--) { const j = (random() * (i + 1)) | 0, k = order[i]; order[i] = order[j]; order[j] = k; }
    let i = 0, sum = weight[0];
    for (let k = 0; k < count; k++) {
      const goal = ((k + random()) / count) * total;
      while (sum < goal && i < n - 1) sum += weight[++i];
      let x = 0, y = 0;
      for (let tries = 0; tries < 9; tries++) { x = (i % w) + random(); y = Math.floor(i / w) + random(); if (read(x - 0.5, y - 0.5) > 0.004) break; }
      aim.set([(x / w) * LINE.z - 0.41667, (LINE.y - y / h) / (LINE.y - LINE.x)], order[k] * 4 + to);
    }
    return total;
  };
  const flux = scatter(caught, 0), area = scatter(inside, 2);
  scatter(lost, count * 4);
  for (let k = 0; k < count; k++) aim.set([random(), random()], count * 4 + k * 4 + 2);
  const map = new THREE.DataTexture(chart, w, h, THREE.RGBAFormat, THREE.HalfFloatType), aims = new THREE.DataTexture(aim, side, side * 2, THREE.RGBAFormat, THREE.FloatType);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = aims.needsUpdate = true;
  /** The figures at rest: where every grain is, and which way it was going. For a machine that cannot keep them moving. */
  const rest = () => {
    const at = new Float32Array(count * 4), way = new Float32Array(count * 4);
    for (let k = 0; k < count; k++) {
      const x = aim[k * 4 + 2], y = aim[k * 4 + 3], column = Math.round(((x + 0.41667) / LINE.z) * w), row = Math.round((LINE.y - y * (LINE.y - LINE.x)) * h);
      const i = Math.min(h - 1, Math.max(0, row)) * w + Math.min(w - 1, Math.max(0, column)), out = (random() - 0.5) * 1.24 * Math.sqrt(Math.min(1, Math.max(0, d[i] / 0.115)));
      at.set([FROM[0] + ALONG[0] * x * WIDE + OUT[0] * out, y * HIGH, FROM[2] + ALONG[2] * x * WIDE + OUT[2] * out, 1], k * 4);
      way.set([ALONG[0] * u[i], v[i], ALONG[2] * u[i], 0], k * 4);
    }
    return [at, way].map((a) => {
      const t = new THREE.DataTexture(a, side, side, THREE.RGBAFormat, THREE.FloatType);
      t.needsUpdate = true;
      return t;
    });
  };
  // how the grains divide between coming, staying and going when nothing disturbs them
  const all = flux * (COMES + GOES) + area;
  return { chart: map, aim: aims, rest, share: new THREE.Vector2((flux * COMES) / all, (flux * COMES + area) / all) };
}

const vec = (v: readonly number[]) => `vec3(${v.map((x) => x.toFixed(5)).join(", ")})`;

const WALL = /* glsl */ `
const vec3 FROM = ${vec(FROM)}, ALONG = ${vec(ALONG)}, OUT = ${vec(OUT)}, GALE = ${vec(GALE)};
uniform sampler2D uChart;
uniform float uFront;   // how far the squall has come, in metres along the wind from the left end of the wall
/** How much of the squall is felt this far along the wind, and how much a stretch of that many metres is of it. */
float squall(float s, float wide) { s = (s - uFront) / wide; return exp(-s * s); }
/** Where a point is on the wall: along it and up, both in capital heights, and how far in front of it in metres. */
vec3 onWall(vec3 p) { p -= FROM; return vec3(dot(p, ALONG) / ${WIDE.toFixed(3)}, p.y / ${HIGH.toFixed(3)}, dot(p, OUT)); }
vec3 offWall(vec3 q) { return FROM + ALONG * (q.x * ${WIDE.toFixed(3)}) + vec3(0., q.y * ${HIGH.toFixed(3)}, 0.) + OUT * q.z; }
/** Which way snow pours here in metres a second, how much of it lets go every second, and the distance to the edge, above 0 inside a figure. */
vec4 chart(vec2 q) {
  vec2 uv = vec2((q.x + .41667) / ${LINE.z.toFixed(5)}, ${LINE.y.toFixed(5)} - q.y * ${(LINE.y - LINE.x).toFixed(5)});
  if (uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1.) return vec4(0., 0., 1., -.41);
  return textureLod(uChart, uv, 0.);
}
/** A stroke is round: this far from its middle plane at most. */
float deep(float d) { return .62 * sqrt(sat(d / .115)); }
`;

const FLY = /* glsl */ `
${COMMON}
${WALL}
in vec2 vUv;
layout(location = 0) out vec4 oPos;   // where it is, and its clock: below 0 on its way in, then held, from TORN on blown away
layout(location = 1) out vec4 oVel;   // how fast, and how many times it has come round
uniform sampler2D uPos, uVel, uAim;
uniform float uDt, uNow, uStart, uPush;
uniform vec2 uShare;
uniform vec3 uHandFrom, uHandRay, uSweep;
uniform vec4 uMend;   // where the visitor's hand has been, and how much more snow is sent there
const float TORN = 100., COMES = ${COMES.toFixed(2)}, GOES = ${GOES.toFixed(2)}, WIDE = ${WIDE.toFixed(3)};
/** Turns without ever bunching up or thinning out. */
vec3 swirl(vec3 p) {
  vec2 a = noised(p.xy + uNow * .23).yz, b = noised(p.yz + 17.3 - uNow * .19).yz, c = noised(p.zx + 43.7 + uNow * .17).yz;
  return vec3(a.y - c.x, b.y - a.x, c.y - b.x);
}
void main() {
  ivec2 id = ivec2(gl_FragCoord.xy); int side = textureSize(uAim, 0).x;
  vec4 P = texelFetch(uPos, id, 0), V = texelFetch(uVel, id, 0);
  vec3 p = P.xyz, v = V.xyz, me = h32(vec2(id) + .5); float clock = P.w + uDt, trip = V.w;
  if (uStart > .5) {
    trip = 0.; v = GALE;
    vec4 any = texelFetch(uAim, id, 0), end = texelFetch(uAim, id + ivec2(0, side), 0); float r = me.x, k;
    if (r < uShare.x) clock = -COMES * end.z;
    else if (r < uShare.y) {
      clock = .01 + end.z * 4.; vec4 c = chart(any.zw);
      p = offWall(vec3(any.zw, (me.y * 2. - 1.) * deep(c.w))); v = ALONG * c.x + vec3(0., c.y, 0.);
    } else {
      // torn off a while ago: the way it has gone since, speeding up
      k = end.z * GOES; clock = TORN + k; float e = exp(-k * 1.5);
      vec3 go = GALE * (.7 + .6 * me.z); v = go * (1. - e); p = offWall(vec3(end.xy, (me.y * 2. - 1.) * .3)) + go * (k - (1. - e) / 1.5) + swirl(offWall(vec3(end.xy, 0.)) * .5) * k * k * 1.6;
    }
  }
  if (clock > TORN + GOES) { trip = mod(trip + 1., 509.); clock = -COMES; }
  if (clock < 0. || P.w < 0.) {
    // where it will be caught, and the way there: straight down the wind and slower at the end
    vec3 r = h32(vec2(id) * 1.37 + trip * 7.13); vec4 to = texelFetch(uAim, ivec2(r.xy * float(side)), 0);
    if (r.z < uMend.w) for (float i = 1.; i < 12.; i++) {
      vec4 other = texelFetch(uAim, ivec2(h22(vec2(id) * 2.11 + trip * 3.7 + i * 19.) * float(side)), 0);
      if (distance(offWall(vec3(other.zw, 0.)), uMend.xyz) < 1.3) { to = other.zwxy; break; }
    }
    vec3 goal = offWall(vec3(to.xy, (me.y * 2. - 1.) * deep(chart(to.xy).w))), go = GALE * (.85 + .5 * r.z) - OUT * (me.z * 5. - 1.8) + vec3(0., (r.x - .5) * 2.4, 0.);
    float left = max(-clock, 0.), e = exp(-left / .10);
    p = goal - go * (left - .10 * (1. - e)); v = go * (1. - e);
    if (clock >= 0.) v = go * .06;
  } else {
    vec3 q = onWall(p), off = p - uHandFrom; vec4 c = chart(q.xy);
    float far = dot(off, uHandRay); off -= uHandRay * far; float wide = far * .050, near = uPush * exp(-dot(off, off) / (wide * wide));
    vec3 away = normalize(off + 1e-4) * 8. + cross(uHandRay, off) / wide * 3.5 + uSweep * .7;
    if (clock < TORN) {
      float gust = noise(vec2(dot(p, ALONG) * .16 - uNow * 1.3, p.y * .22));
      vec3 want = (ALONG * c.x + vec3(0., c.y, 0.)) * mix(.6, 1.4, gust) + OUT * ((me.y * 2. - 1.) * deep(c.w) - q.z) * 2. + swirl(p * 1.1) * .10
        + (ALONG * 2.7 + vec3(0., (me.z - .35) * 1.6, 0.)) * squall(q.x * WIDE, 1.5);
      v += (mix(want, away, near) - v) * (1. - exp(-uDt * 16.));
      p += v * uDt;
      if (c.w < 0. || near > .4 || h21(vec2(id) + fract(uNow * 3.7) * 91.) < c.z * uDt * mix(.4, 1.6, gust)) clock = TORN;
    } else {
      vec3 want = GALE * (.7 + .6 * me.z) + swirl(p * .5) * 3.2;
      v += (mix(want, away, near) - v) * (1. - exp(-uDt * mix(1.5, 10., near)));
      p += v * uDt;
    }
  }
  oPos = vec4(p, clock); oVel = vec4(v, trip);
}
`;

// ---- everything in the air -----------------------------------------------------------------------------------------

type Point = readonly [number, number];

/**
 * Sheets of driven snow. Each one stands upright along the wind, this many metres to the side of the camera, so that everything in it streams out of one
 * point far to the left and past us on the right. The second number is how thick it is. The first ones hang behind the figures, the others in front.
 * To the rest of the world those behind are all FAR metres away.
 */
const SHEETS: readonly Point[] = [[34, 0.8], [22, 0.7], [9.5, 0.34], [4.2, 0.24]];
const BEHIND = 2, FAR = 60;
/** What an instance is: a grain, a wisp of the finest snow, a sheet, or the snow that creeps over the ground. */
const GRAIN = 0, WISP = 1, SHEET = 2, CREEP = 3;
/** Flakes that have nothing to do with the figures and tear past the camera, how many of them pass close to the lantern, and the cells of the net that lies on the ground. */
const LOOSE = 1700, EMBERS = 150, CELLS: Point = [32, 12], NET = CELLS[0] * CELLS[1];

const AIR_VERT = /* glsl */ `
${COMMON}
${SKY}
${LAND}
${WALL}
in vec3 position;
uniform mat4 viewMatrix, projectionMatrix;
uniform vec3 cameraPosition, uLanternCol;
uniform vec4 uLantern;
uniform vec2 uSheets[${SHEETS.length}];
uniform sampler2D uPos, uVel;
uniform vec2 uRes;
uniform float uGrain, uShow, uTime;
uniform int uCount, uWisps, uLoose;
out vec2 vQ; out vec4 vCol; out vec3 vP; out vec4 vW; flat out int vKind;
const float TORN = 100., COMES = ${COMES.toFixed(2)}, GOES = ${GOES.toFixed(2)};
void main() {
  vQ = position.xy; vKind = ${GRAIN}; vP = vec3(0.); vW = vec4(0.); vCol = vec4(0.); gl_Position = vec4(2., 2., 2., 1.);
  int n = gl_InstanceID - ${BEHIND + NET};
  if (n < -${NET} || n >= uCount + uLoose) {
    int i = n < 0 ? gl_InstanceID : gl_InstanceID - uCount - uLoose - ${NET};
    vKind = ${SHEET}; vW.xy = uSheets[i];
    // covers the picture; only its place among the other things counts here
    float d = i < ${BEHIND} ? ${FAR.toFixed(1)} : vW.x * .8;
    vec3 v = vec3((position.x + projectionMatrix[2][0]) / projectionMatrix[0][0], (position.y + projectionMatrix[2][1]) / projectionMatrix[1][1], -1.) * d;
    vP = transpose(mat3(viewMatrix)) * v; gl_Position = projectionMatrix * vec4(v, 1.);
    return;
  }
  if (n < 0) {
    int i = n + ${NET}; vKind = ${CREEP}; vec2 k = (vec2(i % ${CELLS[0]}, i / ${CELLS[0]}) + position.xy * .5 + .5) / vec2(${CELLS[0]}., ${CELLS[1]}.);
    vP = FROM + ALONG * mix(-12., 32., k.x) + OUT * mix(-3., 14., k.y); vP.y = drifts(vP.xz).x + .05;
    // it lies on the snow, but counts as a little nearer to the eye, so that no ripple cuts through it
    vec4 at = projectionMatrix * viewMatrix * vec4(vP, 1.), pulled = projectionMatrix * viewMatrix * vec4(vP + normalize(cameraPosition - vP) * .3, 1.);
    gl_Position = vec4(at.xy, pulled.z / pulled.w * at.w, at.w);
    return;
  }
  if (n >= uCount) {
    // the box they fly through goes with the camera, and whatever leaves it on one side comes in on the other. Some of them pass through the light of the lantern
    bool by = n - uCount < ${EMBERS} && uLantern.w > 0.; vec3 h = vec3(h22(vec2(float(n) * 1.31, 3.7)), h21(vec2(float(n), 91.3))), box = by ? vec3(5., 2.6, 4.4) : vec3(26., 11., 26.); float q = fract(h.x * 7.7 + h.y * 3.1);
    vec3 go = GALE * (.95 + .7 * q) * (by ? .55 : 1.) + vec3(0., 2.4 * (h.z - .5), 0.), f = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
    vec3 at = by ? uLantern.xyz + vec3(0., .35, 0.) : cameraPosition + vec3(f.x, 0., f.z) * 11. + vec3(0., 3.6, 0.), p = mod(h * box + go * uTime - at + box * .5, box) - box * .5, rim = .5 * box - abs(p); p += at;
    vec3 c = (viewMatrix * vec4(p, 1.)).xyz, w = mat3(viewMatrix) * go; float d = length(c);
    vec2 dir = normalize(w.xy - c.xy * w.z / min(c.z, -.3) + 1e-5); float blur = smoothstep(4.2, 1.4, d);
    float size = (by ? .010 : .007 + .010 * q * q) * (1. + blur * 4.), px = 1.3 * d / (projectionMatrix[1][1] * uRes.y), thick = max(size, px), gust = noise(vec2(dot(p, ALONG) * .13 - uTime * 1.6, p.y * .35));
    float a = smoothstep(.8, 1.8, d) * smoothstep(0., by ? 1. : 2.5, min(rim.x, rim.z)) * mix(1., .16, blur) * min(1., size / px) * smoothstep(.15, .70, gust) * (.35 + .65 * h.x) * .62;
    vCol = vec4(uHorizon * 5., a * uShow);
    if (by) { vec3 l = uLantern.xyz - p; float near = 1. / (.2 + dot(l, l)); vCol = vec4(uLanternCol * .30 * near, min(1., near * .8) * smoothstep(0., 1., min(rim.x, rim.z)) * smoothstep(0., .4, rim.y) * uShow); }
    if (vCol.a < .004 || c.z > -.5) return;
    gl_Position = projectionMatrix * vec4(c + vec3(dir * position.x * (by ? .05 + .10 * q : .10 + .26 * q) + vec2(-dir.y, dir.x) * position.y * thick, 0.), 1.);
    return;
  }
  int side = textureSize(uPos, 0).x; ivec2 id = ivec2(n % side, n / side);
  vec4 P = texelFetch(uPos, id, 0), V = texelFetch(uVel, id, 0); vec3 r = h32(vec2(id) + 7.7), eye = cameraPosition - P.xyz;
  float clock = P.w, away = clock < TORN ? 0. : smoothstep(2.4, 7., length(V.xyz)), dist = length(eye), warm = 0.;
  // gusts run along the wall, and what is farther away stands deeper in the storm
  float strong = (.74 + .72 * noise(vec2((dot(P.xyz - FROM, ALONG) - uTime * 3.2) * .17, P.y * .18)) + .5 * squall(dot(P.xyz - FROM, ALONG), 1.8)) * exp(-max(dist - 18., 0.) * .012);
  if (uLantern.w > 0.) { vec3 l = uLantern.xyz - P.xyz; float q = dot(l, l); warm = .9 / (1. + q * q * .10) * smoothstep(4.8, 2.3, sqrt(q)); }
  if (n < uWisps) {
    // a wisp lies in the wall and drifts along its stroke. Once it is torn off it is drawn out along the wind and turned towards us
    vKind = ${WISP};
    vec3 e = normalize(V.xyz + 1e-4 * ALONG), f = normalize(cross(e, mix(OUT, eye / dist, away)));
    vec2 size = vec2(mix(.95, 2.3, away) * (.7 + .6 * r.x), mix(.46, .34, away) * (.7 + .6 * r.y));
    float a = smoothstep(-.2, .4, clock) * (clock < TORN ? 1. : exp(-(clock - TORN) * 1.9) * smoothstep(GOES, GOES * .6, clock - TORN));
    if (a < .004) return;
    vP = P.xyz + e * position.x * size.x + f * position.y * size.y; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
    vW = vec4(onWall(vP).xy, away, r.z * 61.); vQ = position.xy; vCol = vec4(size, warm, a * uShow); vP.x = strong;
    return;
  }
  float a = clock < 0. ? smoothstep(-.42, -.05, clock) * .6 : clock < TORN ? 1. : mix(1., .55, away) * smoothstep(GOES, GOES * .2, clock - TORN);
  vec3 c = (viewMatrix * vec4(P.xyz, 1.)).xyz, w = mat3(viewMatrix) * V.xyz;
  // drawn out along its own flight
  vec2 dir = w.xy - c.xy * w.z / min(c.z, -.3); float speed = length(dir); dir = speed > 1e-3 ? dir / speed : vec2(1., 0.);
  float size = uGrain * (.55 + 1.1 * r.x * r.x), px = 1.4 * -c.z / (projectionMatrix[1][1] * uRes.y), thick = max(size, px), len = min(speed * mix(.055, .034, sat(speed / 8.)), .8);
  a *= min(1., size * size / (px * px)) * thick / (thick + len * .5) * smoothstep(.8, 3., dist);
  if (a < .004) return;
  // strokes are round, and the light comes from where the wind comes from
  vec3 at = onWall(P.xyz); float d = chart(at.xy).w, s = chart(at.xy + vec2(-.034, .030)).w - chart(at.xy - vec2(-.034, .030)).w;
  float lit = d > -.02 ? sat(.5 - s * 5.6 * smoothstep(.15, .03, d)) : .45;
  vCol = vec4((mix(vec3(.15, .24, .46), vec3(1.6, 1.85, 2.2), lit * lit) * strong * (1. - .85 * sat(warm * 3.2)) + uLanternCol * warm) * (.6 + .8 * r.y), a * uShow);
  gl_Position = projectionMatrix * vec4(c + vec3(dir * position.x * (thick + len * .5) + vec2(-dir.y, dir.x) * position.y * thick, 0.), 1.);
}
`;

const AIR_FRAG = /* glsl */ `
${COMMON}
${SKY}
${WALL}
in vec2 vQ; in vec4 vCol; in vec3 vP; in vec4 vW; flat in int vKind;
layout(location = 0) out vec4 o;
uniform vec3 cameraPosition, uLanternCol;
uniform vec4 uLantern;
uniform float uTime, uShow;
uniform sampler2D uField;
uniform vec2 uWho;   // where the walker stands
/** The figures light up the snow around them: strongest at the wall, gone ten metres away. */
float near(vec3 p) { vec3 q = p - FROM; float x = dot(q, ALONG), z = dot(q, OUT), far = max(max(-x, x - ${(LONG * WIDE).toFixed(2)}), 0.); return exp(-(far * far + z * z + max(q.y - 5., 0.) * max(q.y - 5., 0.)) * .045); }
void main() {
  if (vKind == ${GRAIN}) {
    float a = exp(-vQ.x * vQ.x * 2.2 - vQ.y * vQ.y * 2.6) * smoothstep(1., .75, abs(vQ.x)) * vCol.a;
    o = vec4(vCol.rgb * a, a * .8);
    return;
  }
  if (vKind == ${WISP}) {
    vec2 e = 1. - vQ * vQ; float a = e.x * e.x * e.y * e.y * vCol.a, d = chart(vW.xy).w;
    // a good part of every wisp lies beside its stroke. That is known before anything costly is worked out
    if (a < .002 || (vW.z <= 0. && d < -.08)) discard;
    vec2 m = vQ * vCol.xy; float hair = noise(vec2(m.x * 1.1 + vW.w, m.y * 9. + vW.w * 3.)) * .55 + noise(vec2(m.x * 2. - vW.w, m.y * 23. + vW.w)) * .45;
    a *= smoothstep(.30, .72, hair);
    if (a < .002) discard;
    // sharp where the wind meets a stroke, frayed where it leaves it
    float s = chart(vW.xy + vec2(-.034, .030)).w - chart(vW.xy - vec2(-.034, .030)).w, lee = smoothstep(-.02, .07, s) * (1. - vW.z);
    a *= mix(smoothstep(-.004, .020, d + lee * (hair - .55) * .16), 1., vW.z);
    float lit = sat(.5 - s * 5.6 * smoothstep(.15, .03, d)); lit = mix(lit * lit, .28, vW.z);
    vec3 c = mix(vec3(.085, .150, .32), vec3(1.20, 1.42, 1.78), lit) * vP.x * (1. - .85 * sat(vCol.z * 3.2)) + uLanternCol * vCol.z;
    a *= mix(.36, .25, vW.z); o = vec4(c * a, a * .8);
    return;
  }
  vec3 v = normalize(vKind == ${SHEET} ? vP : vP - cameraPosition), p = vP; float a, k = 1., calm = 1., thick;
  if (vKind == ${SHEET}) { float n = -dot(v, OUT); if (n < .02) discard; p = cameraPosition + v * (vW.x / n); k = smoothstep(.03, .30, n); calm = smoothstep(.05, .38, n); }
  float s = dot(p - FROM, ALONG), lit = near(p);
  if (vKind == ${CREEP}) {
    // it runs over the ground in long braids, and the figures shine on it
    float z = dot(p - FROM, OUT), t = uTime * 7.5, bend = noise(vec2((s - t) * .10, z * .3)) * 2.;
    thick = smoothstep(.40, .86, noise(vec2((s - t) * .15, (z + bend) * .8)) * .62 + noise(vec2((s - t * 1.2) * .30, (z + bend) * 2.4)) * .38);
    thick = min(1., thick * (1. + 1.2 * squall(s, 4.)) + .25 * squall(s, 3.));
    float ends = smoothstep(-3., -.5, z) * smoothstep(14., 8., z) * smoothstep(-12., -2., s) * smoothstep(32., 20., s) * uShow;
    // each of them is a tall light standing in the snow. Ripples turned towards it catch more
    vec3 aside = vec3(s) - vec3(3., 9., 15.8), far = 1. / (1. + (aside * aside + z * z) / 15.); far *= sqrt(far);
    vec2 slope = texture(uField, p.xz / ${PATCH}. + .5).yz; vec3 N = normalize(vec3(-slope.x, 1., -slope.y));
    float shine = dot(far, vec3(1.)) * sat(.42 + 1.6 * dot(N, normalize(vec3(-OUT.x * z, 2.4, -OUT.z * z))) - .75);
    vec3 c = uHorizon * 1.6 + vec3(.20, .30, .50) * lit;
    if (uLantern.w > 0.) { vec3 l = uLantern.xyz - p; c += uLanternCol * .10 / (.3 + dot(l, l)); }
    // the walker stands in that light, and their shadow falls towards us
    vec2 q = p.xz - uWho, back = normalize(OUT.xz); float along = dot(q, back), wide = length(q - back * along);
    shine *= 1. - .8 * smoothstep(.62 + .10 * along, .10, wide) * smoothstep(-.7, .1, along) * exp(-max(along, 0.) * .5);
    a = thick * .34 * ends; o = vec4(c * a + vec3(.23, .34, .56) * shine * (.75 + .5 * thick) * ends, a);
    return;
  }
  float big = clamp(vW.x / 13., .35, 2.4), up = p.y - .1, u = vW.x * 3.7, y = p.y / big;
  float gust = noise(vec2((s - uTime * 11.) * .085 / big + u, y * .24 + u)), band = noise(vec2((s - uTime * 13.) * .17 / big + u, y * 1.25 + u)), fine = noise(vec2((s - uTime * 15.) * .30 / big + u * 3., y * 5.2));
  // far down the wind everything runs together, and nothing can be told apart there
  gust = mix(.5, gust, calm); band = mix(.5, band, calm); fine = mix(.5, fine, calm);
  thick = .12 + 1.0 * gust * gust + .42 * (smoothstep(.2, .85, band) - .5) + .50 * (smoothstep(.45, .85, fine * .65 + band * .4) - .35) * (.35 + gust);
  thick *= 1. + .9 * squall(s, 5.);
  // the ground hides the ones behind up to there, so they have faded by then and leave no line
  if (vW.x > 12.) k *= smoothstep(${FAR.toFixed(1)}, ${(FAR * 2).toFixed(1)}, cameraPosition.y / max(-v.y, 1e-3));
  a = vW.y * k * sat(thick + .60 * exp(-max(up, 0.) * .7) * (.4 + band)) * smoothstep(0., .4 + .55 * big, up) * exp(-max(up - 4.5, 0.) * .10) * uShow;
  vec3 c = mix(uHorizon, uZenith, .15 + .5 * smoothstep(0., 11., up)) * (.55 + 1.5 * thick) + vec3(.13, .20, .34) * lit * (.25 + thick);
  if (uLantern.w > 0.) { vec3 l = uLantern.xyz - p; c += uLanternCol * .012 / (.05 + dot(l, l)); }
  o = vec4(c * a, a);
}
`;

// ---- whoever is out there ------------------------------------------------------------------------------------------

/**
 * They have been walking in a circle, as people do in a storm, and have stopped in front of the figures, face to the wind. We see them from the side,
 * so that their lean and the light in their hand can be read. On an upright screen we meet them a little earlier on their way round, closer to us.
 */
const LANDSCAPE: Point = [3.1, -2.05], PORTRAIT: Point = [6.43, 0.34];
const from = ([x, z]: Point, back: number): Point => [x + 0.961 * back, z - 0.276 * back];
const trail = new Trail([from(PORTRAIT, 5), PORTRAIT, from(PORTRAIT, -2), [1, 4.6], [-4, 4], [-8, 0], [-8, -6], [-2, -9.5], [6, -9.5], [12, -8], from(LANDSCAPE, 9), from(LANDSCAPE, 5), LANDSCAPE, from(LANDSCAPE, -4)]);
/** How far along it they are then: always a whole number of steps, with both boots on the ground and one ahead of the other. */
const [here, there] = [LANDSCAPE, PORTRAIT].map(([x, z]) => {
  let best = 0, near = 9;
  for (let k = 0; k * STEP < trail.length; k++) { const p = trail.at(k * STEP), d = Math.hypot(p.x - x, p.z - z); if (d < near) { near = d; best = k * STEP; } }
  return best;
});

/** Grains on a side, by how much the machine can draw: about 38 000, 30 000 or 11 000 of them. Some of them are drawn as wisps, which fill the strokes. */
const SIDE = { high: 195, mid: 173, low: 104 } as const, WISPS = { high: 2000, mid: 1900, low: 1900 } as const;

export function createLostStage(): Stage {
  const group = new THREE.Group();
  let renderer: THREE.WebGLRenderer, fly: Pass | null = null, now: THREE.WebGLRenderTarget, next: THREE.WebGLRenderTarget, air: Uniforms, born = -1, since = 9;
  const front = { value: -99 };
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(...OUT), new THREE.Vector3(...MIDDLE)), hit = new THREE.Vector3(), last = new THREE.Vector3(), sweep = new THREE.Vector3(), mend = new THREE.Vector4(0, 0, 0, 0);

  /** Lets `dt` seconds pass in the storm. */
  const step = (dt: number, time: number) => {
    const { uniforms: u } = fly!;
    u.uDt.value = dt;
    u.uNow.value = time;
    u.uPos.value = now.textures[0];
    u.uVel.value = now.textures[1];
    fly!.render(renderer, next);
    [now, next] = [next, now];
    u.uStart.value = 0;
    air.uPos.value = now.textures[0];
    air.uVel.value = now.textures[1];
  };

  const pose = (_t: number, { portrait, aspect }: Frame): Pose => {
    // low in the snow, and with the wall running away from us towards the words. The figures keep their place beside or below those, whatever shape the window has
    const half = portrait ? 0.2222 / Math.min(aspect, 0.47) : 0.489 / Math.min(aspect, 1.78), fov = (Math.atan(half) * 360) / Math.PI;
    // the words take more of a short phone than of a long one, so there the figures stand lower
    if (portrait) return { pos: [14, 1.35, 17], look: [4, 3, -5], fov, shift: [0.012 / (half * aspect), -0.36 - 0.12 * smooth(0.47, 0.55, aspect) + 0.08 * smooth(0.58, 0.7, aspect)] };
    return { pos: [11, 1.6, 19], look: [4, 3, -5], fov, shift: [0.93 - 0.2298 / (half * aspect), -0.28] };
  };

  return {
    id: "lost",
    trail,
    object: group,
    async load(context: StageContext) {
      renderer = context.renderer;
      const sheet = await context.texture("words-storm.webp"), { tier } = context.quality, side = SIDE[tier], loose = tier === "low" ? LOOSE / 2 : LOOSE;
      const { chart, aim, share, rest } = weather(sheet.image as CanvasImageSource & { width: number; height: number }, side);
      sheet.dispose();
      const moves = renderer.extensions.has("EXT_color_buffer_float"), [at, way] = moves ? [] : rest();
      if (moves) {
        const options: THREE.RenderTargetOptions = { count: 2, type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
        now = target(side, side, options);
        next = target(side, side, options);
        fly = new Pass(FLY, {
          uPos: { value: null }, uVel: { value: null }, uAim: { value: aim }, uChart: { value: chart }, uFront: front, uDt: { value: 0 }, uNow: { value: 0 }, uStart: { value: 1 }, uShare: { value: share },
          uHandFrom: { value: new THREE.Vector3() }, uHandRay: { value: new THREE.Vector3(0, 0, -1) }, uSweep: { value: sweep }, uPush: { value: 0 }, uMend: { value: mend },
        });
      }
      const square = new THREE.InstancedBufferGeometry();
      square.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
      square.setIndex([0, 1, 2, 0, 2, 3]);
      // small devices do without the nearest sheet, which covers the whole picture like all of them
      square.instanceCount = side * side + loose + SHEETS.length + NET - (tier === "low" ? 1 : 0);
      air = {
        ...context.shared, uPos: { value: at ?? null }, uVel: { value: way ?? null }, uChart: { value: chart }, uFront: front, uCount: { value: side * side }, uShow: { value: 1 }, uField: { value: context.field().height }, uWho: { value: new THREE.Vector2() },
        uWisps: { value: WISPS[tier] }, uLoose: { value: loose },
        uGrain: { value: 0.026 * Math.sqrt(173 / side) }, uSheets: { value: SHEETS.map(([d, a]) => new THREE.Vector2(d, a)) },
      };
      // drawn over the finished world without touching the distances it keeps in alpha
      const snow = new THREE.Mesh(square, new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3, vertexShader: AIR_VERT, fragmentShader: AIR_FRAG, uniforms: air, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      }));
      snow.frustumCulled = false;
      group.add(snow);
      await fly?.compile(renderer);
    },
    walker: (_t, { time, still, portrait }): Steps => {
      const s = (portrait ? there : here) + (still ? 0 : 0.02 * Math.sin(time * 1.3)), who = trail.at(s);
      // when the squall gets to them they duck into it, and the flame burns low until it has passed
      const hit = Math.exp(-((((who.x - FROM[0]) * ALONG[0] + (who.z - FROM[2]) * ALONG[2] - front.value - 1) / 3.2) ** 2));
      return { s, from: s - STEP * 5, lean: 0.95 + 0.2 * hit, raise: 0.5 - 0.1 * hit, power: 1.2 * (1 - 0.4 * hit), reach: 3, glow: 0.07 };
    },
    pose,
    // what the figures shine on the walker with. The snow gets its light from them as they fade into the storm, so this stays off the ground
    edge: () => 1,
    air: (): Partial<Air> => ({
      moonAz: -135, moonEl: 20, moonPower: 0.9, zenith: [0.008, 0.0135, 0.027], horizon: [0.024, 0.038, 0.068], ambient: [0.014, 0.0225, 0.045],
      glow: 0.1, halo: 0, ring: 0, stars: 0, fog: 0.045, wind: 13, snow: 0, dust: 0.1, grains: 0.8, hand: 0.1, exposure: 1.1,
    }),
    update(_t, { hand, still, dt, time, portrait }) {
      const who = trail.at(portrait ? there : here);
      air.uWho.value.set(who.x, who.z);
      if (!fly) return false;
      if (born < 0) {
        // it has been blowing for a while when anybody arrives
        born = time;
        for (let k = 36; k >= 0; k--) step(1 / 24, time - k / 24);
      }
      // the film is held, and so is the storm
      if (still) return false;
      const { uniforms: u } = fly, live = hand ? smooth(0.05, 0.7, hand.live) : 0;
      since += dt;
      const blown = time - born - SQUALL.first;
      front.value = blown < 0 ? -99 : (blown % SQUALL.every) * SQUALL.speed - SQUALL.out;
      if (hand && live > 0 && hand.ray.intersectPlane(plane, hit)) {
        u.uHandFrom.value.copy(hand.ray.origin);
        u.uHandRay.value.copy(hand.ray.direction);
        sweep.copy(hit).sub(last).divideScalar(Math.max(dt, 1 / 120)).clampLength(0, since > 0.3 ? 0 : 14);
        last.copy(hit);
        since = 0;
      }
      u.uPush.value = live;
      // once the hand has gone, more snow is sent to where it was, until the gap has closed
      mend.set(last.x, last.y, last.z, since > 0 && since < 1.6 ? 0.16 : 0);
      step(Math.min(dt, 1 / 24), time);
      return false;
    },
  };
}
