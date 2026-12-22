import * as THREE from "three";
import { COMMON } from "../glsl";
import { Pass, target } from "../passes";
import type { Air, Frame, Lamp, Pose, Stage, StageContext, V3 } from "../types";
import { BLUE, lerp, mix3, mixAir, mixPose, NIGHT, smooth } from "../types";
import { INK, phrase, WRITING } from "../writing";
import { at, EYE, FLOOR, SILL } from "./plan";

/**
 * Indoors at last. A log room, modelled and lit in Blender: every lamp and every group of words has its own map of where its light falls,
 * so each one can be turned up and down while the film runs. What there is to say glows on the timber.
 */

// ---- where things are ----------------------------------------------------------------------------------------------

const LEFT = -3.4, DEEP = 4.4, HIGH = 2.3, THICK = 0.085;
const BEAMS = [0.75, -0.15, -1.2, -2.55], BEAM = { w: 0.17, h: 0.24 };
const LANTERN = at(-0.33, DEEP - 0.37, 0.95);
const SCREEN = at(0.4, DEEP - 0.36, 0.9), FIRE = at(LEFT + 0.75, 3.86, 0.5), WINDOW = at(0, 0, 1.44);

/** Which light a phrase belongs to. */
const WORK = 0, DEGREE = 1, TOOLS = 2, HIRE = 3, STACK = 4, FIELD = 5;
const GROUPS = [WORK, DEGREE, TOOLS, HIRE, STACK, FIELD];
type Sign = { text: keyof (typeof WRITING)["room"]; on: "back" | "left" | "front" | number; from: readonly [number, number]; cap: number; group: number };

/** `from` is the start of the baseline: along the wall, and height. On a beam only the first counts. */
const SIGNS: readonly Sign[] = [
  { text: "Enlab", on: "back", from: [-0.4, 1.5], cap: 0.345, group: WORK },
  { text: "founding team", on: "back", from: [-0.4, 1.285], cap: 0.0885, group: WORK },
  { text: "2026", on: "back", from: [0.895, 1.285], cap: 0.0885, group: WORK },
  { text: "B.Tech", on: "left", from: [1.8, 1.72], cap: 0.3, group: DEGREE },
  { text: "computer science", on: "left", from: [1.8, 1.515], cap: 0.1085, group: FIELD },
  { text: "Python", on: 0, from: [1.14, 0], cap: 0.118, group: TOOLS },
  { text: "TypeScript", on: 0, from: [1.97, 0], cap: 0.118, group: TOOLS },
  { text: "C++", on: 1, from: [0.78, 0], cap: 0.146, group: TOOLS },
  { text: "C", on: 1, from: [1.43, 0], cap: 0.146, group: TOOLS },
  { text: "Java", on: 1, from: [1.78, 0], cap: 0.146, group: TOOLS },
  { text: "Next.js", on: 1, from: [2.53, 0], cap: 0.146, group: TOOLS },
  { text: "React", on: 2, from: [0.92, 0], cap: 0.158, group: TOOLS },
  { text: "Streamlit", on: 2, from: [1.93, 0], cap: 0.158, group: TOOLS },
  { text: "SQLite", on: 3, from: [0.34, 0], cap: 0.152, group: TOOLS },
  { text: "MySQL", on: 3, from: [1.42, 0], cap: 0.152, group: TOOLS },
  { text: "SQL Server", on: 3, from: [2.55, 0], cap: 0.152, group: TOOLS },
  { text: "open to roles", on: "front", from: [0.42, 2.075], cap: 0.072, group: HIRE },
  // a phone is too narrow for the beams: there the same words stand in a column on the wall, where the degree was
  { text: "Python", on: "left", from: [1.8, 2.08], cap: 0.105, group: STACK },
  { text: "TypeScript", on: "left", from: [2.52, 2.08], cap: 0.105, group: STACK },
  { text: "C++", on: "left", from: [1.8, 1.908], cap: 0.105, group: STACK },
  { text: "C", on: "left", from: [2.28, 1.908], cap: 0.105, group: STACK },
  { text: "Java", on: "left", from: [2.53, 1.908], cap: 0.105, group: STACK },
  { text: "Next.js", on: "left", from: [1.8, 1.736], cap: 0.105, group: STACK },
  { text: "React", on: "left", from: [2.55, 1.736], cap: 0.105, group: STACK },
  { text: "Streamlit", on: "left", from: [1.8, 1.564], cap: 0.105, group: STACK },
  { text: "SQLite", on: "left", from: [2.75, 1.564], cap: 0.105, group: STACK },
  { text: "SQL Server", on: "left", from: [1.8, 1.392], cap: 0.105, group: STACK },
  { text: "MySQL", on: "left", from: [1.8, 1.22], cap: 0.105, group: STACK },
];

/** All the writing in the room as one mesh. Every phrase knows when its turn comes within its group. */
function signs() {
  const pos: number[] = [], ink: number[] = [], box: number[] = [], line: number[] = [], turn: number[] = [], index: number[] = [];
  const total = GROUPS.map(() => 0), sofar = GROUPS.map(() => 0);
  for (const s of SIGNS) total[s.group] += phrase("room", s.text).length;
  for (const s of SIGNS) {
    const p = phrase("room", s.text), off = 0.045, first = pos.length / 3, pad = 0.4, high = 1 + pad, low = -0.42 - pad;
    const y0 = typeof s.on === "number" ? HIGH + BEAM.h / 2 - s.cap / 2 : s.from[1];
    for (const [u, v] of [[-pad, low], [p.length + pad, low], [p.length + pad, high], [-pad, high]] as const) {
      const a = s.from[0] + (s.on === "front" ? -u : u) * s.cap, z = y0 + v * s.cap;
      pos.push(...(s.on === "back" ? at(a, DEEP - THICK - off, z) : s.on === "left" ? at(LEFT + THICK + off, a, z) : s.on === "front" ? at(a, 0.125 + off * 0.6, z) : at(BEAMS[s.on] + BEAM.w / 2 + off * 0.7, a, z)));
      ink.push(u, v);
      box.push(...p.box.toArray());
      line.push(...p.line.toArray());
      turn.push(s.group, sofar[s.group] / total[s.group], p.length / total[s.group], p.length);
    }
    sofar[s.group] += p.length;
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  const g = new THREE.BufferGeometry(), set = (name: string, data: number[], n: number) => g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(data), n));
  set("position", pos, 3); set("aInk", ink, 2); set("aBox", box, 4); set("aLine", line, 3); set("aTurn", turn, 4);
  g.setIndex(index);
  return g;
}

/** Long lights, as seen in polished things: from, to, and which light they are. */
const bar = (on: Sign["on"], from: readonly [number, number], length: number): [V3, V3] => {
  const p = (a: number) => (on === "back" ? at(a, DEEP - THICK - 0.05, from[1]) : on === "left" ? at(LEFT + THICK + 0.05, a, from[1]) : at(BEAMS[on as number] + BEAM.w / 2 + 0.03, a, HIGH + BEAM.h / 2));
  return [p(from[0]), p(from[0] + length)];
};
const BARS: readonly [V3, V3][] = [
  [LANTERN, LANTERN], [FIRE, FIRE], [at(0, 0.02, 1.1), at(0, 0.02, 1.8)], bar("back", [-0.4, 1.62], 1.65), bar("left", [1.8, 1.8], 1.7), [SCREEN, SCREEN], bar(0, [1.14, 0], 2.0), bar(2, [0.92, 0], 2.4),
];

// ---- the room itself -----------------------------------------------------------------------------------------------

/** Unpacks room.bin: numbers stored one kind at a time, each as the difference to the one before. See tools/room/export.py. */
async function unpack(url: string) {
  const answer = await fetch(url);
  if (!answer.ok || !answer.body) throw new Error(`Could not load ${url}`);
  const bytes = new Uint8Array(await new Response(answer.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  const [count, corners] = new Uint32Array(bytes.buffer, 0, 2), frame = new Float32Array(bytes.buffer, 8, 6);
  let o = 32;
  const wide = (n: number, out: Uint16Array, step: number, to: number) => {
    let v = 0;
    for (let i = 0; i < n; i++) out[i * step + to] = v = (v + bytes[o + i] + (bytes[o + n + i] << 8)) & 65535;
    o += n * 2;
  };
  const narrow = (n: number, out: Uint8Array | Int8Array, step: number, to: number) => {
    let v = 0;
    for (let i = 0; i < n; i++) out[i * step + to] = v = (v + bytes[o + i]) & 255;
    o += n;
  };
  const pos = new Uint16Array(count * 4), maps = new Uint16Array(count * 4), nor = new Int8Array(count * 4), col = new Uint8Array(count * 4), index = new Uint16Array(corners);
  for (let i = 0; i < 3; i++) wide(count, pos, 4, i);
  for (let i = 0; i < 4; i++) wide(count, maps, 4, i);
  for (let i = 0; i < 2; i++) narrow(count, nor, 4, i);
  for (let i = 0; i < 3; i++) narrow(count, col, 4, i);
  const kind = new Uint8Array(count * 2);
  for (let i = 0; i < 2; i++) narrow(count, kind, 2, i);
  for (let i = 0; i < count; i++) { nor[i * 4 + 2] = kind[i * 2]; col[i * 4 + 3] = kind[i * 2 + 1]; }
  wide(corners, index, 1, 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 4, true));
  g.setAttribute("aMaps", new THREE.BufferAttribute(maps, 4, true));
  g.setAttribute("aTurned", new THREE.BufferAttribute(nor, 4, false));
  g.setAttribute("aCol", new THREE.BufferAttribute(col, 4, true));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return { geometry: g, from: new THREE.Vector3(...frame.subarray(0, 3)), size: new THREE.Vector3(...frame.subarray(3, 6)) };
}

/** Nine lights, one grey panel each, turned into three colour textures so a point needs three lookups instead of nine. */
const GATHER = /* glsl */ `
precision highp float; precision highp sampler2D;
in vec2 vUv; out vec4 o;
uniform sampler2D uSheet; uniform vec4 uFirst;   // the first panel: corner and size
float panel(float i) { vec2 half_ = .5 / vec2(textureSize(uSheet, 0)) / uFirst.zw; return pow(textureLod(uSheet, uFirst.xy + (clamp(vec2(vUv.x, 1. - vUv.y), half_, 1. - half_) + vec2(i, 0.)) * uFirst.zw, 0.).r, 2.2); }
void main() { o = vec4(panel(0.), panel(1.), panel(2.), 1.); }
`;

const ROOM_VERT = /* glsl */ `
in vec4 position, aMaps, aTurned, aCol;
uniform mat4 viewMatrix, projectionMatrix;
uniform vec3 uFrom, uSize, uPut;
out vec3 vP; out vec3 vN; out vec3 vCol; out vec2 vLight; out vec2 vSkin; flat out float vKind; flat out float vSeed;
void main() {
  vP = position.xyz * uSize + uFrom + uPut;
  vec2 f = aTurned.xy / 127.; vec3 n = vec3(f, 1. - abs(f.x) - abs(f.y)); float t = max(-n.z, 0.); n.xy += vec2(n.x >= 0. ? -t : t, n.y >= 0. ? -t : t); vN = n;
  vCol = pow(aCol.rgb, vec3(2.2)); vLight = aMaps.xy; vSkin = aMaps.zw * 16.; vKind = aTurned.z; vSeed = aCol.a;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
}
`;

const LOG = 0, BOARD = 1, CLOTH = 2, IRON = 3, PRINT = 4, GLOW = 5, CLAY = 6, RUG = 7, SNOW = 8, FUR = 9, END = 10, BOOK = 11, LEAF = 12, BRASS = 13;

const ROOM_FRAG = /* glsl */ `
${COMMON}
in vec3 vP; in vec3 vN; in vec3 vCol; in vec2 vLight; in vec2 vSkin; flat in float vKind; flat in float vSeed;
layout(location = 0) out vec4 o;
uniform vec3 cameraPosition;
uniform vec3 uPut;
uniform sampler2D uLampA, uLampB, uLampC, uPrints;
uniform vec3 uLamps[9];      // colour and strength of every light
uniform vec3 uBarA[8], uBarB[8];
uniform vec4 uBarCol[8];
uniform float uTime;
uniform int uBars;
bool is(int k) { return int(vKind + .5) == k; }
/** Split timber: long fibres, a few cracks, now and then a knot. x runs along the grain. */
float knots(vec2 p, out float ring) {
  vec2 c = floor(vec2(p.x * .55, p.y * 3.1)); vec3 r = h32(c + vSeed * 57.); ring = 0.;
  if (r.z < .62) return 0.;
  vec2 q = (fract(vec2(p.x * .55, p.y * 3.1)) - .28 - .44 * r.xy) * vec2(1.82, .322); float d = length(q * vec2(.55, 1.)) / (.012 + .012 * fract(r.z * 17.));
  ring = exp(-max(d - 1., 0.) * .8); return smoothstep(1.15, .8, d);
}
vec3 wood(vec2 p, vec3 base, float rough, out float gloss, out vec2 bend) {
  float ring, knot = knots(p, ring), flow = p.y * 1. + ring * .020 * sin(p.x * 9.) + (noise(vec2(p.x * .9, vSeed * 31.)) - .5) * .030;
  float broad = noise(vec2(p.x * .8 + vSeed * 13., flow * 24.)), fine = noise(vec2(p.x * 5.5 + vSeed * 7., flow * 150.)), pores = noise(vec2(p.x * 22., flow * 420.));
  float crack = smoothstep(.030, .0, abs(noise(vec2(p.x * .42 + vSeed * 31., flow * 17.)) - .5)) * smoothstep(.42, .75, noise(vec2(p.x * 1.1, vSeed * 3.7 + floor(flow * 17.)))) * rough;
  vec3 c = base * (.52 + .62 * broad + .34 * fine) * mix(1., .80 + .4 * pores, .6);
  c = mix(c, c * vec3(1.18, .92, .72), smoothstep(.35, .8, noise(vec2(p.x * .35 + 9., vSeed * 5.))) * .6);
  c *= 1. - .82 * crack; c = mix(c, base * vec3(.34, .26, .22), knot * .85 + (ring - knot) * .25);
  gloss = mix(.42, .30, broad) + crack * .4; bend = vec2((fine - .5) * .5 + (broad - .5) * .7, (pores - .5) * .2) * rough; return c;
}
/** Shine of a long light on something half polished: the point on the light nearest to the mirrored ray stands for all of it. */
vec3 shine(vec3 P, vec3 N, vec3 V, float rough, float vis[8]) {
  vec3 R = reflect(-V, N), s = vec3(0.); float a = rough * rough;
  for (int i = 0; i < uBars; i++) {
    if (uBarCol[i].a <= 0.) continue;
    vec3 A = uBarA[i] - P, D = uBarB[i] - uBarA[i]; float rd = dot(R, D), dd = dot(D, D), t = dd > 1e-4 ? sat((dot(R, A) * rd - dot(A, D)) / max(dd - rd * rd, 1e-4)) : 0.;
    vec3 L = A + D * t; float d2 = dot(L, L); L /= sqrt(d2); float nl = dot(N, L); if (nl <= 0.) continue;
    vec3 H = normalize(L + V); float nh = sat(dot(N, H)), wide = sat(a + .10 / (1. + sqrt(d2) * 3.)), w2 = wide * wide, q = nh * nh * (w2 - 1.) + 1.;
    s += uBarCol[i].rgb * (w2 / (PI * q * q)) * nl * (.04 + .96 * pow(1. - sat(dot(H, V)), 5.)) / (.12 + d2) * vis[i];
  }
  return s;
}
void main() {
  vec3 toEye = cameraPosition - vP; float dist = length(toEye); vec3 V = toEye / dist, N = normalize(vN); if (dot(N, V) < -.2) N = -N;
  vec3 a = texture(uLampA, vLight).rgb, b = texture(uLampB, vLight).rgb, c = texture(uLampC, vLight).rgb, base = vCol, glow = vec3(0.); vec2 p = vSkin, bend = vec2(0.); float rough = .6, shiny = 1., fuzz = 0.;
  vec3 room = vP - uPut;   // -x to the right as you come in, y up, z into the room
  if (is(${LOG})) { base = wood(p, base, 1., rough, bend); rough += .12; shiny = .8; }
  else if (is(${BOARD})) {
    base = wood(p, base, .45, rough, bend); float worn = noise(room.xz * 1.7 + 3.) * noise(room.xz * vec2(5., 1.3)); rough = mix(.24, .46, sat(worn * 1.8 + (rough - .3))); shiny = 1.3;
  }
  else if (is(${END})) { vec2 q = p - 1.; float r = length(q), ang = atan(q.y, q.x); base *= .62 + .38 * sin(r * 620. + noise(q * 60.) * 4.); base *= 1. - .6 * smoothstep(.05, .0, abs(fract(ang * .7 + vSeed * 6.) - .5)) * smoothstep(.004, .03, r); shiny = .2; }
  else if (is(${CLOTH})) { float w = noise(p * 700.), l = noise(p * 38.); base *= .68 + .30 * w + .34 * l; fuzz = .55; rough = .85; shiny = .25; }
  else if (is(${FUR})) { float w = noise(vec2(p.x * 260., p.y * 90.) + noise(p * 40.) * 6.); base *= .45 + 1.0 * w; fuzz = 1.; shiny = 0.; }
  else if (is(${IRON})) { float w = noise(p * 90.); base *= .7 + .6 * w; rough = .34 + .2 * w; shiny = 2.2; bend = vec2(noise(p * 40.), noise(p * 40. + 9.)) * .16 - .08; }
  else if (is(${BRASS})) { rough = .25; shiny = 3.; }
  else if (is(${CLAY})) { float w = noise(p * 130.); base *= .8 + .35 * w; rough = .30 + .3 * w; }
  else if (is(${BOOK})) { float w = noise(p * 420.); base *= .78 + .3 * w; float band = smoothstep(.0022, .0012, abs(abs(p.x - .1 - .02 * vSeed) - .06 - .02 * fract(vSeed * 7.))); base = mix(base, vec3(.55, .38, .14), band * step(.45, fract(vSeed * 13.)) * .7); rough = .5; }
  else if (is(${LEAF})) { float w = noise(vec2(p.x * 420., p.y * 60.)); base *= .35 + 1.3 * w; fuzz = .4; shiny = .2; }
  else if (is(${RUG})) {
    // woven stripes with a row of diamonds: x runs across the room, y along it
    vec2 q = vec2(-room.x + .75, room.z - 2.35) / vec2(1.35, .875); float s = abs(q.x), warp = noise(vec2(room.x * 240., room.z * 60.)), weft = noise(vec2(room.x * 40., room.z * 330.));
    vec3 red = vec3(.205, .024, .022), navy = vec3(.018, .030, .070), cream = vec3(.42, .35, .25); vec3 k = red;
    k = mix(k, navy, step(.62, s)); k = mix(k, cream, step(.60, s) * step(s, .635)); k = mix(k, cream, step(.86, s) * step(s, .89)); k = mix(k, red, step(.89, s));
    float dia = abs(fract(q.y * 3.5) - .5) * .62 + abs(s - .30) * 1.55; k = mix(k, cream, step(dia, .27) * step(.215, dia)); k = mix(k, navy, step(dia, .13));
    base = k * (.62 + .34 * warp + .34 * weft); fuzz = .4; rough = .9; shiny = .15;
  }
  else if (is(${SNOW})) { base = vec3(.46, .49, .53); shiny = .3; }
  else if (is(${PRINT})) { if (vSeed > .7) { base = vec3(.60, .56, .46) * (1. - .35 * smoothstep(.0016, .0006, abs(fract(p.x * 62.) - .5) / 62.)); } else base = pow(texture(uPrints, p).rgb, vec3(2.2)) * (vSeed > .2 ? .8 : 1.); rough = .35; shiny = .6; }
  else if (is(${GLOW})) {
    if (vSeed < .15) { float f = noise(vec2(p.x * 30., uTime * 3.)); glow = mix(vec3(1., .42, .10), vec3(1., .72, .34), .5 + .5 * f) * uLamps[0] * 1.6; }
    else if (vSeed < .25) {
      vec2 q = vec2((p.x - .5) * 2., p.y); float n1 = noise(vec2(q.x * 3.2, q.y * 2.6 - uTime * 1.9)), n2 = noise(vec2(q.x * 7.5 + 4., q.y * 5.5 - uTime * 3.3)), h = q.y - .10 - .75 * (1. - q.x * q.x) * (.35 + .65 * n1) - .22 * (n2 - .5);
      float body = smoothstep(.22, -.30, h), coals = smoothstep(.22, .0, q.y) * (.4 + .9 * noise(q * vec2(9., 14.) + vec2(0., uTime * .25)));
      glow = (mix(vec3(1., .20, .02), vec3(1., .66, .24), body * body) * body * 1.5 + vec3(1., .24, .04) * coals + vec3(.10, .025, .004)) * uLamps[1] * 1.5;
    } else glow = pow(texture(uPrints, p).rgb, vec3(2.2)) * uLamps[5] * 2.2;
    base = vec3(.02);
  }
  // fibres tip the surface a little; the maps already hold everything larger than that
  vec3 T = normalize(cross(N, abs(N.y) > .9 ? vec3(0., 0., 1.) : vec3(0., 1., 0.))), M = normalize(N + (T * bend.y + cross(T, N) * bend.x) * .34);
  float vis[8]; vis[0] = min(1., a.r * 9.); vis[1] = min(1., a.g * 9.); vis[2] = min(1., a.b * 9.); vis[3] = min(1., b.r * 9.); vis[4] = min(1., b.g * 9.); vis[5] = min(1., b.b * 9.); vis[6] = min(1., c.r * 9.); vis[7] = min(1., c.g * 9.);
  vec3 light = a.r * uLamps[0] + a.g * uLamps[1] + a.b * uLamps[2] + b.r * uLamps[3] + b.g * uLamps[4] + b.b * uLamps[5] + c.r * uLamps[6] + c.g * uLamps[7] + c.b * uLamps[8];
  // light that has been round the room twice is the colour of the timber
  float far = exp(-dot(light, vec3(.3)) * 9.); light *= mix(vec3(1.), vec3(1.04, .92, .84), far);
  light *= 1. + dot(M - N, V) * .5;
  light += vec3(.0050, .0078, .0150) * (.6 + .4 * N.y);
  vec3 col = base * light + glow;
  col += base * light * fuzz * pow(1. - sat(dot(N, V)), 2.5) * 2.2;
  col += shine(vP, M, V, rough, vis) * shiny * (is(${BRASS}) ? base * 6. : vec3(1.));
  o = vec4(max(col, 0.), dist);
}
`;

const SIGN_VERT = /* glsl */ `
in vec3 position; in vec2 aInk; in vec4 aBox; in vec3 aLine; in vec4 aTurn;
uniform mat4 viewMatrix, projectionMatrix;
uniform vec2 uGroup[6];
out vec3 vP; out vec2 vInk; out vec4 vBox; out vec3 vLine; out float vOn; out float vFront;
void main() {
  vP = position; vInk = aInk; vBox = aBox; vLine = aLine; int g = int(aTurn.x + .5); vOn = uGroup[g].x;
  // the light runs through one word after the other, and a little past the end, so the last letter cools down too
  vFront = min(1., (uGroup[g].y - aTurn.y) / aTurn.z) * (aTurn.w + 1.8);
  gl_Position = vOn > .001 ? projectionMatrix * viewMatrix * vec4(position, 1.) : vec4(2., 2., 2., 1.);
}
`;
const SIGN_FRAG = /* glsl */ `
${COMMON}
${INK}
in vec3 vP; in vec2 vInk; in vec4 vBox; in vec3 vLine; in float vOn; in float vFront;
layout(location = 0) out vec4 o;
uniform sampler2D uWords; uniform vec4 uHand; uniform float uTime;
void main() {
  float d = ink(uWords, vBox, vLine, vInk), w = max(fwidth(vInk.y) * .75, .004), run = vFront - vInk.x;
  float body = smoothstep(-w, w, d), there = smoothstep(0., 1.6, run), tip = exp(-abs(run - .3) * 2.2) * smoothstep(-.8, .3, run);
  vec3 off = vP - uHand.xyz; float near = exp(-dot(off, off) * 7.) * uHand.w;                  // it brightens where the visitor points, like embers when somebody blows on them
  float live = .94 + .06 * noise(vec2(uTime * 2.1, vBox.x * 91. + vBox.y * 37.)) + near * .7, deep = smoothstep(.0, .13, d);
  vec3 c = mix(vec3(1., .31, .045), vec3(1., .57, .205), deep) * (1.9 + 2.3 * deep) * live;
  c = c * there + vec3(1., .78, .46) * tip * 5.;
  float a = body * max(there, tip) * smoothstep(0., .25, vOn);
  // the air and the wood right next to a letter
  float halo = exp(min(d, 0.) * 11.) * .16 * there + exp(-dot(vec2(run - .3, vInk.y - .5), vec2(run - .3, vInk.y - .5)) * 3.) * tip * .35;
  o = vec4((c * a + vec3(1., .36, .07) * halo * (1. - a) * live) * vOn, a);
}
`;

/** The glass, from inside: frost in the corners, snow going by, and at the end the light of the morning on it. */
const PANE_VERT = /* glsl */ `
in vec3 position; in vec2 uv; uniform mat4 viewMatrix, projectionMatrix; out vec2 vUv; out vec3 vP;
void main() { vUv = uv; vP = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }
`;
const PANE_FRAG = /* glsl */ `
${COMMON}
in vec2 vUv; in vec3 vP; layout(location = 0) out vec4 o;
uniform vec3 cameraPosition, uAmbient, uHorizon; uniform float uTime, uGlass;
float flakes(vec2 p, float size, float speed) {
  p.y += uTime * speed; p.x += sin(p.y * 1.3 + uTime * .3) * .10; vec2 g = p / size, i = floor(g); vec3 r = h32(i); vec2 q = fract(g) - .5 - (r.xy - .5) * .6;
  return smoothstep(.16, .02, length(q)) * step(.55, r.z);
}
/** Feathers of ice: ridges that fork, turned a little each time they get finer, so there is no grid to see from close by. */
float feathers(vec2 p) {
  p += (vec2(fbm(p * 7.), fbm(p * 7. + 5.)) - .5) * .09;
  float f = 0., a = .5; vec2 q = p * 15.;
  for (int i = 0; i < 5; i++) { float r = 1. - abs(noise(q) * 2. - 1.); f += a * r * r; q = mat2(1.58, 1.24, -1.24, 1.58) * q + 3.7; a *= .56; }
  return f;
}
void main() {
  vec3 v = normalize(vP - cameraPosition); vec2 way = v.xy / max(abs(v.z), .15);
  float snow = flakes(vP.xy + way * 1.2, .34, .55) * .55 + flakes(vP.xy + way * 2.8 + 7., .52, .85) * .65 + flakes(vP.xy + way * 5.5 + 3., .85, 1.2) * .75;
  vec2 e = min(vUv, 1. - vUv) * vec2(.92, 1.); float corner = length(max(.20 - e, 0.)) + .4 * max(.045 - min(e.x, e.y), 0.), fern = feathers(vP.xy);
  float frost = smoothstep(.09, .24, corner + (fern - .5) * .12) * .75;
  vec3 c = mix(uHorizon * 2.2 + uAmbient, vec3(.42, .56, .82) * (.2 + dot(uHorizon, vec3(1.2))), frost) * mix(1., .6 + .8 * fern, frost);
  float a = max(frost, snow * .55) * uGlass; if (a < .003) discard; o = vec4(c, a);
}
`;

/** Steam from the mug and the kettle, and dust turning in the lamplight. */
const AIR_VERT = /* glsl */ `
${COMMON}
in vec3 position; in vec4 aPuff;    // corner; where it is, and what: 0 steam, 1 dust
uniform mat4 viewMatrix, projectionMatrix; uniform vec3 cameraPosition; uniform float uTime; uniform vec3 uLamps[9]; uniform vec3 uLantern_;
out vec2 vQ; out vec4 vCol; out float vKind; out float vSeed;
void main() {
  vQ = position.xy; vec3 at = aPuff.xyz; vKind = aPuff.w >= 1. ? 1. : 0.; vSeed = fract(aPuff.w);
  if (vKind < .5) { vec4 c = viewMatrix * vec4(at + vec3(0., .13, 0.), 1.); c.xy += position.xy * vec2(.07, .14); gl_Position = projectionMatrix * c; vCol = vec4(uLamps[0] * .10 + uLamps[3] * .03 + uLamps[4] * .02 + uLamps[2] * .05, 1.); return; }
  float s = vSeed; at += vec3(sin(uTime * .11 + s * 60.) * .5, sin(uTime * .07 + s * 91.) * .35, cos(uTime * .09 + s * 37.) * .5);
  vec4 c = viewMatrix * vec4(at, 1.); float dist = length(c.xyz), r = .0016 + .0022 * fract(s * 17.); float soft = smoothstep(1.6, .3, dist); r *= 1. + soft * 4.; c.xy += position.xy * r; gl_Position = projectionMatrix * c;
  vec3 l = uLantern_ - at; float twinkle = .35 + .65 * pow(.5 + .5 * sin(uTime * (.5 + s) + s * 211.), 3.);
  vCol = vec4((uLamps[0] * .20 / (.25 + dot(l, l)) + uLamps[3] * .06 + uLamps[4] * .05 + uLamps[6] * .05 + uLamps[7] * .05 + uLamps[2] * .06) * twinkle, mix(.8, .10, soft) * smoothstep(.15, .5, dist));
}
`;
const AIR_FRAG = /* glsl */ `
${COMMON}
in vec2 vQ; in vec4 vCol; in float vKind; in float vSeed; layout(location = 0) out vec4 o; uniform float uTime;
void main() {
  if (vKind > .5) { float r = dot(vQ, vQ); if (r > 1.) discard; o = vec4(vCol.rgb * vCol.a * exp(-r * 2.5), 0.); return; }
  float h = vQ.y * .5 + .5, bend = (noise(vec2(h * 2.6 - uTime * .35, vSeed * 40.)) - .5) * 1.1 * h, x = (vQ.x - bend) / (.16 + .55 * h);
  float torn = noise(vec2(vQ.x * 2.2 + h, h * 4.5 - uTime * .7) + vSeed * 9.) * noise(vec2(vQ.x * 5., h * 9. - uTime * 1.1)) * 2.4;
  o = vec4(vCol.rgb * exp(-x * x * 3.) * torn * smoothstep(0., .12, h) * pow(1. - h, 1.4) * .55, 0.);
}
`;

function floating() {
  const g = new THREE.InstancedBufferGeometry(), data: number[] = [];
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  data.push(...at(0.8, DEEP - 0.5, 0.86), 0.2, ...at(LEFT + 0.74, 3.66, 0.955), 0.7);
  let s = 90210;
  const random = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 360; i++) data.push(...at(lerp(LEFT + 0.6, 2, random()), lerp(0.4, DEEP - 0.5, random()), lerp(0.5, 2.6, random())), 1 + random() * 0.999);
  g.setAttribute("aPuff", new THREE.InstancedBufferAttribute(new Float32Array(data), 4));
  g.instanceCount = data.length / 4;
  return g;
}

// ---- what the camera does ------------------------------------------------------------------------------------------

type View = { eye: V3; look: V3; fov: number; shift?: readonly [number, number]; focus?: readonly [number, number, number] };
const pose = ({ eye, look, fov, shift, focus }: View): Pose => ({ pos: at(...eye), look: at(...look), fov, shift, focus });

/** One place to stand for every chapter: work, degree, tools, and the window. The words are on the right, or on phones above what there is to read. */
const WIDE: readonly Pose[] = [
  pose({ eye: [0.05, 0.95, 1.36], look: [0.36, 4.4, 1.3], fov: 40, shift: [0.34, 0.03], focus: [3.35, 1.0, 0.3] }),
  pose({ eye: [0.75, 2.2, 1.3], look: [-3.4, 2.62, 1.36], fov: 36, shift: [0.3, 0.02], focus: [4.1, 1.2, 0.3] }),
  pose({ eye: [2.08, 2.12, 1.0], look: [-0.92, 2.12, 2.73], fov: 57, shift: [0, 0.075] }),
  pose({ eye: [-0.3, 3.2, 1.42], look: [-0.36, 0, 1.4], fov: 42, shift: [0.04, 0.02] }),
];
/** The third of them on a wide and low screen, where the menu and the words take more of the height: the beams stand closer together. */
const LOW = pose({ eye: [2.08, 2.12, 1.0], look: [-0.92, 2.12, 2.73], fov: 64, shift: [0, 0.13] });
const TALL: readonly Pose[] = [
  pose({ eye: [0.38, 0.5, 1.36], look: [0.435, 4.4, 1.36], fov: 57, shift: [0, 0.42] }),
  pose({ eye: [0.5, 2.45, 1.3], look: [-3.4, 2.655, 1.4], fov: 56.5, shift: [0, 0.4] }),
  pose({ eye: [0.5, 2.6, 1.25], look: [-3.4, 2.65, 1.6], fov: 56.5, shift: [0, 0.36] }),
  pose({ eye: [-0.14, 3.75, 1.42], look: [-0.2, 0, 1.45], fov: 56, shift: [0, 0.3] }),
];
/** When each chapter is read, for stills and for anyone who plays the room straight through. */
const TIMES = [0.14, 0.4, 0.66, 0.93];

const HOT = new THREE.Color(1, 0.47, 0.135), LAMP = new THREE.Color(1, 0.5, 0.16), COAL = new THREE.Color(1, 0.34, 0.075), SCREENLIGHT = new THREE.Color(0.42, 0.62, 1);
/** What is outside while they are in here, and how wide the camera sees as it comes in. */
const INDOORS: Air = {
  ...NIGHT, moonAz: 24, moonEl: 16, moonPower: 0.34, glow: 0.6, hand: 0.1, halo: 0, ring: 0, stars: 0.8, dust: 0, grains: 0, snow: 0, wind: 0.4,
  zenith: [0.012, 0.027, 0.066], horizon: [0.05, 0.088, 0.155], ambient: [0.028, 0.048, 0.095],
};
const inside = (portrait: boolean) => (portrait ? 60 : 50);
const NIGHT_IN: V3 = [0.2, 0.36, 0.86], MORNING_IN: V3 = [0.92, 0.62, 0.62];

export function createRoomStage(): Stage {
  const group = new THREE.Group();
  const lamps = Array.from({ length: 9 }, () => new THREE.Vector3()), bars = BARS.map(() => new THREE.Vector4()), groups = Array.from({ length: 6 }, () => new THREE.Vector2());
  const own = {
    uPut: { value: new THREE.Vector3(0, FLOOR, SILL) }, uLamps: { value: lamps }, uBarA: { value: BARS.map(([a]) => new THREE.Vector3(...a)) }, uBarB: { value: BARS.map(([, b]) => new THREE.Vector3(...b)) }, uBarCol: { value: bars }, uBars: { value: 8 },
    uGroup: { value: groups }, uHand: { value: new THREE.Vector4() }, uLantern_: { value: new THREE.Vector3(...LANTERN) }, uGlass: { value: 1 },
  };
  const plane = new THREE.Plane(), hit = new THREE.Vector3(), normal = new THREE.Vector3();

  /** How lit each group of words is, and how much of it has been written. Lit means it counts now. */
  const words = (t: number) => {
    const back = lerp(0.03, 1, smooth(0, 0.05, t)) * lerp(1, 0.1, smooth(0.25, 0.36, t)), left = smooth(0.25, 0.28, t) * lerp(1, 0, smooth(0.5, 0.56, t)), beams = smooth(0.516, 0.546, t) * lerp(1, 0.12, smooth(0.78, 0.86, t)), front = smooth(0.78, 0.81, t);
    return [[back, smooth(0, 0.1, t)], [left, smooth(0.26, 0.36, t)], [beams, smooth(0.516, 0.64, t)], [front, smooth(0.79, 0.88, t)]] as const;
  };
  const along = (k: number, { portrait, aspect }: Frame) => {
    const list = portrait ? TALL : WIDE, stand = (i: number) => (portrait || i !== 2 ? list[Math.min(list.length - 1, i)] : mixPose(WIDE[2], LOW, smooth(1.65, 2.05, aspect)));
    const i = Math.min(list.length - 1, Math.max(0, Math.floor(k)));
    return mixPose(stand(i), stand(i + 1), k - i);
  };

  return {
    id: "room",
    shade: [2.2, 0.76, 0.2],
    object: group,
    async load(context: StageContext) {
      const [{ geometry, from, size }, sheet, prints, sdf] = await Promise.all([unpack("/world/room.bin"), context.texture("room-light.webp"), context.texture("room-prints.webp"), context.texture("words-room.webp")]);
      const gather = (first: readonly [number, number, number, number], side: number) => {
        const rt = target(side, side), pass = new Pass(GATHER, { uSheet: { value: sheet }, uFirst: { value: new THREE.Vector4(...first) } });
        pass.render(context.renderer, rt);
        pass.dispose();
        return rt.texture;
      };
      const [a, b, c] = [gather([0, 0, 1 / 3, 2 / 3], 1024), gather([0, 2 / 3, 1 / 6, 1 / 3], 512), gather([0.5, 2 / 3, 1 / 6, 1 / 3], 512)];
      sheet.dispose();
      const uniforms = { ...context.shared, ...own, uFrom: { value: from }, uSize: { value: size }, uLampA: { value: a }, uLampB: { value: b }, uLampC: { value: c }, uPrints: { value: prints }, uWords: { value: sdf } };
      own.uBars.value = context.quality.tier === "low" ? 5 : 8;
      const make = (g: THREE.BufferGeometry, vertexShader: string, fragmentShader: string, options: THREE.ShaderMaterialParameters, order: number) => {
        const mesh = new THREE.Mesh(g, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader, fragmentShader, uniforms, side: THREE.DoubleSide, ...options }));
        mesh.frustumCulled = false;
        mesh.renderOrder = order;
        group.add(mesh);
        return mesh;
      };
      // light is added to the picture; the distances in its alpha channel stay as they are
      const over = (src: THREE.BlendingSrcFactor): THREE.ShaderMaterialParameters => ({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: src, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
      make(geometry, ROOM_VERT, ROOM_FRAG, {}, -5);
      const glass = new THREE.PlaneGeometry(0.92, 1);
      glass.translate(WINDOW[0], WINDOW[1], WINDOW[2] - 0.01);
      make(glass, PANE_VERT, PANE_FRAG, over(THREE.SrcAlphaFactor), 3);
      make(signs(), SIGN_VERT, SIGN_FRAG, over(THREE.OneFactor), 5);
      make(floating(), AIR_VERT, AIR_FRAG, over(THREE.OneFactor), 6);
    },
    lamp: (): Lamp => ({ pos: LANTERN, reach: 2.2, power: 0.55, size: 0.026 }),
    update(t, frame) {
      const { time, still, portrait } = frame, w = words(t), morning = smooth(0.84, 1, t);
      const flame = still ? 1 : 0.94 + 0.05 * Math.sin(time * 9.1) * Math.sin(time * 5.3 + 1) + 0.03 * Math.sin(time * 17.7), fire = still ? 1 : 0.86 + 0.16 * Math.sin(time * 7.3) * Math.sin(time * 3.1 + 2) + 0.09 * Math.sin(time * 13.9 + 1);
      const put = (i: number, c: THREE.Color, k: number) => lamps[i].set(c.r, c.g, c.b).multiplyScalar(k);
      put(0, LAMP, 6.5 * flame);
      put(1, COAL, 8 * fire);
      lamps[2].set(...mix3(NIGHT_IN, MORNING_IN, morning)).multiplyScalar(lerp(6, 8.5, morning));
      put(3, HOT, 2.6 * w[0][0] * w[0][1]);
      put(4, HOT, Math.max(3.5 * w[1][0] * w[1][1], portrait ? 1.9 * w[2][0] * w[2][1] : 0));
      put(5, SCREENLIGHT, 2.4);
      put(6, HOT, portrait ? 0 : 2.3 * w[2][0] * smooth(0, 0.6, w[2][1]));
      put(7, HOT, portrait ? 0 : 2.3 * w[2][0] * smooth(0.45, 1, w[2][1]));
      put(8, HOT, 2.4 * w[3][0] * w[3][1]);
      // the beams lie flat to the eye, where a shine becomes a line that crosses the words out. And
      // on a phone the tools hang on the wall at the side, and the timber around them would shine as brightly as they do
      const shine = [0.10, 0.16, 0.10, 0.5, portrait ? lerp(0.5, 0.06, w[2][0]) : 0.5, 0.03, 0.22, 0];
      bars.forEach((b, i) => b.set(lamps[i].x, lamps[i].y, lamps[i].z, 0).multiplyScalar(shine[i]).setW(lamps[i].x + lamps[i].z > 0.01 ? 1 : 0));
      groups[WORK].set(...w[0]);
      groups[DEGREE].set(w[1][0], w[1][1] / 0.3);
      // on a phone the page says the rest, right below
      groups[FIELD].set(portrait ? 0 : w[1][0], (w[1][1] - 0.3) / 0.7);
      groups[TOOLS].set(portrait ? 0 : w[2][0], w[2][1]);
      groups[HIRE].set(...w[3]);
      groups[STACK].set(portrait ? w[2][0] : 0, w[2][1]);
      own.uGlass.value = smooth(0.02, 0.2, t);
      // where the visitor points, on the wall that is being read
      const k = t < 0.3 ? 0 : t < 0.78 ? 1 : 2;
      own.uHand.value.w = 0;
      if (frame.hand && !still && frame.hand.live > 0.01) {
        const spot = k === 0 ? at(0, DEEP - 0.13, 1.5) : k === 1 ? at(LEFT + 0.13, 2, 1.5) : at(0, 0.15, 2.1);
        normal.set(k === 1 ? -1 : 0, 0, k === 1 ? 0 : k === 0 ? -1 : 1);
        plane.setFromNormalAndCoplanarPoint(normal, hit.set(...spot));
        if (frame.hand.ray.intersectPlane(plane, hit)) own.uHand.value.set(hit.x, hit.y, hit.z, frame.hand.live);
      }
      return false;
    },
    pose(t, frame) {
      let k = 0;
      for (let i = 1; i < TIMES.length; i++) k += smooth(TIMES[i - 1] + 0.05, TIMES[i] - 0.05, t);
      return along(k, frame);
    },
    view: (k, _t, frame) => along(k, frame),
    // the night ends while they are indoors: the moon goes, and then there is a sun behind the mountains
    air(t): Partial<Air> {
      const morning = smooth(0.8, 0.98, t), sun = morning > 0.45;
      return { ...mixAir(INDOORS, BLUE, morning), moonAz: sun ? BLUE.moonAz : INDOORS.moonAz, moonEl: sun ? BLUE.moonEl : INDOORS.moonEl, moonTint: sun ? BLUE.moonTint : INDOORS.moonTint, moonPower: sun ? BLUE.moonPower * smooth(0.45, 1, morning) : INDOORS.moonPower * (1 - morning / 0.45) };
    },
    edge: (t) => lerp(34, 15, smooth(0.86, 1, t)),
    door: {
      // straight in through the window of the hut, .15 m from the glass at the moment it happens
      from: "window",
      out: (x, last, { portrait }) => {
        // it arrives at walking pace and goes on at the same pace on the other side
        const far = last.pos[2] - last.look[2], q = x * x, c = q * x, z = last.look[2] + far * (2 * c - 3 * q + 1) - 2.75 * (c - 2 * q + x) + 0.15 * (3 * q - 2 * c) - 2.2 * (c - q);
        return { pos: [last.pos[0], last.pos[1], z], look: [last.look[0], last.look[1], last.look[2] - 4], fov: lerp(last.fov, inside(portrait), smooth(0, 1, x)), shift: [0, 0] };
      },
      into: (x, first, { portrait }) => mixPose({ pos: at(0, -0.15, EYE), look: at(0, 4, EYE), fov: inside(portrait), shift: [0, 0] }, first, 1 - (1 - x) * (1 - x)),
    },
  };
}
