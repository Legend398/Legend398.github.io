import * as THREE from "three";
import { COMMON, SKY } from "./glsl";
import type { Uniforms } from "./passes";
import { FOG } from "./terrain";
import type { V3 } from "./types";

/**
 * Things that are built rather than drifted: boats, towers, engines, shelves, bridges. `Model` puts simple shapes together into one
 * mesh and works out how much sky every corner can see. `Props` draws any number of copies of it in the light of the world.
 *
 * An object has its own space: x ahead, y up, z to its right. One unit is one metre.
 */

/** What a surface is made of. The pattern (boards, courses of stone, strands) follows the shape by itself. */
export const MATTER = { paint: 0, wood: 1, stone: 2, cloth: 3, rock: 4, glass: 5, iron: 6, lamp: 7, snow: 8 } as const;

export type Look = {
  mat?: keyof typeof MATTER;
  /** How much light it gives back, linear: 0.02 is soot, 0.2 weathered wood, 0.8 snow. */
  color?: V3;
  /** Which of the lights in `Props.lights` makes it shine: 1 to 8. 0 for none. Lamps and glass are the usual ones. */
  glow?: number;
  /** Which moving part it belongs to: 1 to 7. 0 stands still. Moved with `Props.move`. */
  part?: number;
  /** How much of the snow that falls here stays on it, 0 to 1. */
  cap?: number;
  /** Width of a board, height of a course of stone, thickness of a strand, in metres. */
  size?: number;
  /** Which way the boards run. Default: along the longest side. */
  grain?: "x" | "y" | "z";
};
export type Place = { at?: V3; turn?: V3; scale?: V3 | number };
type Options = Look & Place;

const clamp = THREE.MathUtils.clamp;

export class Model {
  private pos: number[] = [];
  private nor: number[] = [];
  private loc: number[] = [];
  private col: number[] = [];
  private tag: number[] = [];
  private index: number[] = [];
  private stack: THREE.Matrix4[] = [new THREE.Matrix4()];

  /** Everything added inside `make` is moved together. */
  group(place: Place, make: () => void) {
    this.stack.push(this.stack[this.stack.length - 1].clone().multiply(matrix(place)));
    make();
    this.stack.pop();
    return this;
  }

  /** `local` is two numbers for each corner: metres along the grain and metres across it. */
  private put(position: ArrayLike<number>, normal: ArrayLike<number>, local: ArrayLike<number>, index: ArrayLike<number>, o: Options) {
    const m = this.stack[this.stack.length - 1].clone().multiply(matrix(o)), n = new THREE.Matrix3().getNormalMatrix(m), v = new THREE.Vector3();
    const first = this.pos.length / 3, count = position.length / 3, mat = MATTER[o.mat ?? "paint"], [r, g, b] = o.color ?? [0.2, 0.2, 0.2];
    for (let i = 0; i < count; i++) {
      v.fromArray(position as number[], i * 3).applyMatrix4(m);
      this.pos.push(v.x, v.y, v.z);
      v.fromArray(normal as number[], i * 3).applyMatrix3(n).normalize();
      this.nor.push(v.x, v.y, v.z);
      this.loc.push(local[i * 2], local[i * 2 + 1], o.size ?? 0.16);
      this.col.push(r, g, b, mat);
      this.tag.push(o.glow ?? 0, o.part ?? 0, o.cap ?? 0, 1);
    }
    const flip = m.determinant() < 0;
    for (let i = 0; i < index.length; i += 3) this.index.push(first + index[i], first + index[i + (flip ? 2 : 1)], first + index[i + (flip ? 1 : 2)]);
    return this;
  }

  /** A box around its own middle. `bevel` is what takes the edge off: it is where the light catches. */
  box([w, h, d]: V3, o: Options & { bevel?: number } = {}) {
    const half = [w / 2, h / 2, d / 2], b = Math.min(o.bevel ?? Math.min(w, h, d) * 0.12, Math.min(...half) * 0.95);
    const pos: number[] = [], nor: number[] = [], loc: number[] = [], index: number[] = [];
    const long = o.grain ? "xyz".indexOf(o.grain) : w >= h && w >= d ? 0 : h >= d ? 1 : 2, stone = o.mat === "stone";
    // eight corners, each three times: once for every face that meets there
    const at = (c: number, face: number) => c * 3 + face;
    for (let c = 0; c < 8; c++) for (let face = 0; face < 3; face++) {
      const s = [c & 1 ? 1 : -1, c & 2 ? 1 : -1, c & 4 ? 1 : -1], p = [0, 1, 2].map((a) => s[a] * (a === face ? half[a] : half[a] - b));
      pos.push(...p);
      nor.push(...[0, 1, 2].map((a) => (a === face ? s[a] : 0)));
      const [u, v] = [0, 1, 2].filter((a) => a !== face), along = stone ? (face === 1 ? 0 : face === 0 ? 2 : 0) : long === face ? u : long, across = along === u ? v : u;
      loc.push(p[along] + (stone ? s[face] * half[face] : 0), p[across]);
    }
    const quad = (a: number, b2: number, c: number, d2: number, out: readonly number[]) => {
      // wound so that it faces away from the middle
      const A = new THREE.Vector3().fromArray(pos, a * 3), e = new THREE.Vector3().fromArray(pos, b2 * 3).sub(A), f = new THREE.Vector3().fromArray(pos, c * 3).sub(A);
      if (e.cross(f).dot(new THREE.Vector3(...(out as V3))) > 0) index.push(a, b2, c, a, c, d2);
      else index.push(a, c, b2, a, d2, c);
    };
    for (let face = 0; face < 3; face++) {
      const [u, v] = [0, 1, 2].filter((a) => a !== face), bit = (a: number) => 1 << a;
      for (const s of [0, 1]) {
        const base = s ? bit(face) : 0, out = [0, 0, 0];
        out[face] = s ? 1 : -1;
        quad(at(base, face), at(base | bit(u), face), at(base | bit(u) | bit(v), face), at(base | bit(v), face), out);
      }
      if (b <= 0) continue;
      // the strips between two faces, along the axis they share
      for (const su of [0, 1]) for (const sv of [0, 1]) {
        const base = (su ? bit(u) : 0) | (sv ? bit(v) : 0), out = [0, 0, 0];
        out[u] = su ? 1 : -1;
        out[v] = sv ? 1 : -1;
        quad(at(base, u), at(base | bit(face), u), at(base | bit(face), v), at(base, v), out);
      }
    }
    if (b > 0) for (let c = 0; c < 8; c++) {
      const s = (c & 1 ? 1 : -1) * (c & 2 ? 1 : -1) * (c & 4 ? 1 : -1);
      index.push(at(c, 0), at(c, s > 0 ? 1 : 2), at(c, s > 0 ? 2 : 1));
    }
    return this.put(pos, nor, loc, index, o);
  }

  /** Turned on a lathe: [radius, height] from the bottom to the top. Corners sharper than about 30 degrees stay sharp. */
  lathe(profile: readonly (readonly [number, number])[], o: Options & { sides?: number; from?: number; to?: number } = {}) {
    const sides = o.sides ?? 24, from = o.from ?? 0, to = o.to ?? Math.PI * 2, pos: number[] = [], nor: number[] = [], loc: number[] = [], index: number[] = [];
    const courses = o.mat === "stone" || o.mat === "paint" || o.mat === undefined, slope = profile.slice(1).map(([r, y], i) => { const dr = r - profile[i][0], dy = y - profile[i][1], l = Math.hypot(dr, dy) || 1; return [dy / l, -dr / l] as const; });
    let run = 0;
    for (let i = 0; i < slope.length; i++) {
      const soft = (j: number) => (slope[j] && slope[j][0] * slope[i][0] + slope[j][1] * slope[i][1] > 0.86 ? [(slope[j][0] + slope[i][0]) / 2, (slope[j][1] + slope[i][1]) / 2] : slope[i]);
      const first = pos.length / 3, length = Math.hypot(profile[i + 1][0] - profile[i][0], profile[i + 1][1] - profile[i][1]);
      for (const [end, n] of [[i, soft(i - 1)], [i + 1, soft(i + 1)]] as const) {
        const [r, y] = profile[end], far = run + (end === i ? 0 : length);
        for (let k = 0; k <= sides; k++) {
          const a = lerp(from, to, k / sides), c = Math.cos(a), s = Math.sin(a), round = a * Math.max(r, profile[i][0], profile[i + 1][0]);
          pos.push(c * r, y, s * r);
          nor.push(c * n[0], n[1], s * n[0]);
          loc.push(...(courses ? [round, far] : [far, round]));
        }
      }
      for (let k = 0; k < sides; k++) { const a = first + k, b = a + sides + 1; index.push(a, b, a + 1, a + 1, b, b + 1); }
      run += length;
    }
    return this.put(pos, nor, loc, index, o);
  }

  /** A post, pipe or drum standing on 0, closed at both ends. The ends are slightly rounded. */
  rod(r: number, height: number, o: Options & { top?: number; sides?: number; bevel?: number } = {}) {
    const t = o.top ?? r, b = Math.min(o.bevel ?? r * 0.14, height * 0.4, Math.max(t, 0.001) * 0.8);
    return this.lathe([[0, 0], [r - b, 0], [r, b], [t, height - b], [Math.max(0, t - b), height], [0, height]], { ...o, sides: o.sides ?? 14 });
  }

  /** A round thing of even thickness along a line: rope, rail, pipe, railing. */
  tube(points: readonly V3[], r: number, o: Options & { sides?: number; round?: boolean } = {}) {
    const sides = o.sides ?? 7, line = points.map((p) => new THREE.Vector3(...p)), path = o.round ? new THREE.CatmullRomCurve3(line).getSpacedPoints(line.length * 5) : line;
    const pos: number[] = [], nor: number[] = [], loc: number[] = [], index: number[] = [], t = new THREE.Vector3(), up = new THREE.Vector3(), side = new THREE.Vector3(), q = new THREE.Vector3();
    let run = 0;
    path.forEach((p, i) => {
      t.subVectors(path[Math.min(i + 1, path.length - 1)], path[Math.max(i - 1, 0)]).normalize();
      if (i === 0) up.set(0, 1, 0).addScaledVector(t, -t.y);
      if (up.addScaledVector(t, -up.dot(t)).lengthSq() < 1e-4) up.set(1, 0, 0).addScaledVector(t, -t.x);
      up.normalize();
      side.crossVectors(t, up);
      if (i) run += p.distanceTo(path[i - 1]);
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        q.copy(up).multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a));
        pos.push(p.x + q.x * r, p.y + q.y * r, p.z + q.z * r);
        nor.push(q.x, q.y, q.z);
        loc.push(run, a * r);
      }
      if (i) for (let k = 0; k < sides; k++) { const b = i * (sides + 1) + k, a = b - sides - 1; index.push(a, a + 1, b, a + 1, b + 1, b); }
    });
    return this.put(pos, nor, loc, index, o);
  }

  /** A flat outline in x and y (counted anticlockwise) with some thickness along z, around its middle. */
  slab(outline: readonly (readonly [number, number])[], thick: number, o: Options & { bevel?: number } = {}) {
    const shape = outline.map(([x, y]) => new THREE.Vector2(x, y)), n = shape.length, h = thick / 2, b = Math.min(o.bevel ?? thick * 0.12, h * 0.9);
    const pos: number[] = [], nor: number[] = [], loc: number[] = [], index: number[] = [];
    const edge = shape.map((p, i) => { const q = shape[(i + 1) % n], l = p.distanceTo(q) || 1; return new THREE.Vector2((q.y - p.y) / l, (p.x - q.x) / l); });
    const inner = shape.map((p, i) => p.clone().addScaledVector(edge[i].clone().add(edge[(i + n - 1) % n]).normalize(), -b));
    for (const s of [1, -1]) {
      const first = pos.length / 3;
      for (const p of inner) { pos.push(p.x, p.y, s * h); nor.push(0, 0, s); loc.push(p.x, p.y); }
      for (const [a, c, d] of THREE.ShapeUtils.triangulateShape(inner, [])) index.push(...(s > 0 ? [first + a, first + c, first + d] : [first + a, first + d, first + c]));
    }
    let run = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, l = shape[i].distanceTo(shape[j]), before = edge[(i + n - 1) % n], after = edge[j], e = edge[i], soft = (k: THREE.Vector2) => (k.dot(e) > 0.86 ? k.clone().add(e).normalize() : e), first = pos.length / 3;
      for (const [p, q, m, u] of [[shape[i], inner[i], soft(before), run], [shape[j], inner[j], soft(after), run + l]] as const) for (const [c, z, tilt] of [[q, h, 0.8], [p, h - b, 0.1], [p, b - h, -0.1], [q, -h, -0.8]] as const) {
        pos.push(c.x, c.y, z);
        nor.push(m.x, m.y, tilt);
        loc.push(u, z);
      }
      for (let k = 0; k < 3; k++) { const a = first + k, c = first + 4 + k; index.push(a, a + 1, c, a + 1, c + 1, c); }
      run += l;
    }
    return this.put(pos, nor, loc, index, o);
  }

  /** Any surface as a function of two numbers from 0 to 1: a hull, a sail, a rock face. `across` and `along` are its real lengths, for the grain. */
  sheet(f: (u: number, v: number) => V3, nu: number, nv: number, o: Options & { both?: boolean; flip?: boolean } = {}) {
    const p: THREE.Vector3[][] = [], pos: number[] = [], nor: number[] = [], loc: number[] = [], index: number[] = [], a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let j = 0; j <= nv; j++) p.push(Array.from({ length: nu + 1 }, (_, i) => new THREE.Vector3(...f(i / nu, j / nv))));
    const down = new Array<number>(nu + 1).fill(0);
    for (let j = 0; j <= nv; j++) {
      let run = 0;
      for (let i = 0; i <= nu; i++) {
        const c = p[j][i];
        a.subVectors(p[j][Math.min(nu, i + 1)], p[j][Math.max(0, i - 1)]);
        b.subVectors(p[Math.min(nv, j + 1)][i], p[Math.max(0, j - 1)][i]);
        a.cross(b);
        if (a.lengthSq() < 1e-14) a.set(0, 1, 0);
        a.normalize().multiplyScalar(o.flip ? -1 : 1);
        if (i) run += c.distanceTo(p[j][i - 1]);
        if (j) down[i] += c.distanceTo(p[j - 1][i]);
        pos.push(c.x, c.y, c.z);
        nor.push(a.x, a.y, a.z);
        loc.push(run, down[i]);
      }
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const q = j * (nu + 1) + i, r = q + nu + 1; index.push(...(o.flip ? [q, r, q + 1, q + 1, r, r + 1] : [q, q + 1, r, q + 1, r + 1, r])); }
    this.put(pos, nor, loc, index, o);
    if (o.both) this.sheet(f, nu, nv, { ...o, both: false, flip: !o.flip });
    return this;
  }

  /**
   * The finished shape. A coarse copy of it, made of small cubes, says how much sky each corner sees and lets the shader look
   * from any point towards a light to see what is in the way.
   */
  build(cells = 60) {
    const { pos, nor, tag, index } = this, box = new THREE.Box3().setFromArray(pos), span = box.getSize(new THREE.Vector3());
    const cell = Math.max(span.x, span.y, span.z, 1e-3) / cells, pad = 3 * cell, from = box.min.clone().subScalar(pad), n = [span.x, span.y, span.z].map((s) => Math.ceil((s + 2 * pad) / cell)) as [number, number, number];
    const grid = new Uint8Array(n[0] * n[1] * n[2]);
    const a = new THREE.Vector3(), e = new THREE.Vector3(), f = new THREE.Vector3(), q = new THREE.Vector3();
    for (let i = 0; i < index.length; i += 3) {
      if (tag[index[i] * 4 + 1] > 0) continue; // what moves is not in its own way
      a.fromArray(pos, index[i] * 3);
      e.fromArray(pos, index[i + 1] * 3).sub(a);
      f.fromArray(pos, index[i + 2] * 3).sub(a);
      const steps = Math.max(1, Math.ceil(Math.max(e.length(), f.length()) / (cell * 0.7)));
      for (let u = 0; u <= steps; u++) for (let v = 0; v <= steps - u; v++) {
        q.copy(a).addScaledVector(e, u / steps).addScaledVector(f, v / steps).sub(from).divideScalar(cell);
        grid[Math.floor(q.x) + n[0] * (Math.floor(q.y) + n[1] * Math.floor(q.z))] = 255;
      }
    }
    const seen = (x: number, y: number, z: number) => {
      const i = Math.floor(x - 0.5), j = Math.floor(y - 0.5), k = Math.floor(z - 0.5), u = x - 0.5 - i, v = y - 0.5 - j, w = z - 0.5 - k;
      if (i < 0 || j < 0 || k < 0 || i > n[0] - 2 || j > n[1] - 2 || k > n[2] - 2) return 0;
      const o = i + n[0] * (j + n[1] * k), Y = n[0], Z = n[0] * n[1], g = (d: number) => grid[o + d] / 255;
      return ((g(0) * (1 - u) + g(1) * u) * (1 - v) + (g(Y) * (1 - u) + g(Y + 1) * u) * v) * (1 - w) + ((g(Z) * (1 - u) + g(Z + 1) * u) * (1 - v) + (g(Z + Y) * (1 - u) + g(Z + Y + 1) * u) * v) * w;
    };
    const side = new THREE.Vector3(), over = new THREE.Vector3(), normal = new THREE.Vector3(), d = new THREE.Vector3();
    for (let i = 0; i < pos.length / 3; i++) {
      a.fromArray(pos, i * 3).sub(from).divideScalar(cell);
      normal.fromArray(nor, i * 3);
      side.set(normal.y, normal.z, normal.x).cross(normal).normalize();
      over.crossVectors(normal, side);
      let shut = 0;
      for (let k = 0; k < 5; k++) {
        const w = k === 0 ? 0 : 0.95, turn = (k * Math.PI) / 2 + 0.4;
        d.copy(normal).addScaledVector(side, Math.cos(turn) * w).addScaledVector(over, Math.sin(turn) * w).normalize();
        let open = 1;
        for (let s = 1.8; s < 9; s *= 1.6) open *= 1 - 0.55 * seen(a.x + d.x * s, a.y + d.y * s, a.z + d.z * s);
        shut += (1 - open) * (k === 0 ? 1.4 : 0.9);
      }
      tag[i * 4 + 3] = clamp(1 - shut / 5, 0.06, 1);
    }
    const geometry = new THREE.BufferGeometry(), set = (name: string, data: number[], size: number) => geometry.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
    set("position", pos, 3); set("normal", nor, 3); set("aLocal", this.loc, 3); set("aCol", this.col, 4); set("aTag", tag, 4);
    geometry.setIndex(index);
    const texture = new THREE.Data3DTexture(grid, ...n);
    texture.format = THREE.RedFormat;
    texture.minFilter = texture.magFilter = THREE.LinearFilter;
    texture.unpackAlignment = 1;
    texture.needsUpdate = true;
    return { geometry, grid: texture, from, size: new THREE.Vector3(...n).multiplyScalar(cell), cell };
  }
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const matrix = ({ at = [0, 0, 0], turn = [0, 0, 0], scale = 1 }: Place) =>
  new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), typeof scale === "number" ? new THREE.Vector3(scale, scale, scale) : new THREE.Vector3(...scale));

/** How many parts of a model can move by themselves. */
const PARTS = 8;

const VERT = /* glsl */ `
in vec3 position, normal, aLocal; in vec4 aCol, aTag;
in vec4 aPlace, aTilt, aLit;
uniform mat4 viewMatrix, projectionMatrix, uPart[${PARTS}];
uniform vec4 uGlowing[9];
uniform vec3 uMoonDir;
out vec3 vP, vN, vQ, vL; out vec3 vCol; out vec4 vTag; out vec3 vShine;
flat out float vMat; flat out vec3 vMoon; flat out float vFade; flat out float vOne;
void main() {
  mat4 m = uPart[int(aTag.y + .5)];
  vec3 q = (m * vec4(position, 1.)).xyz, n = mat3(m) * normal;
  vQ = q; vL = aLocal; vCol = aCol.rgb; vMat = aCol.a; vTag = aTag; vFade = aTilt.w; vOne = float(gl_InstanceID);
  int g = int(aTag.x + .5);
  vShine = g == 0 ? vec3(0.) : uGlowing[g].rgb * uGlowing[g].a * (g <= 4 ? aLit[g - 1] : 1.);
  // pitch lifts the nose, roll dips the right side, and then it is turned and put in its place
  float cp = cos(aTilt.x), sp = sin(aTilt.x), cr = cos(aTilt.y), sr = sin(aTilt.y), ct = cos(aPlace.w), st = sin(aPlace.w);
  mat3 roll = mat3(1., 0., 0., 0., cr, -sr, 0., sr, cr), pitch = mat3(cp, sp, 0., -sp, cp, 0., 0., 0., 1.), turn = mat3(ct, 0., st, 0., 1., 0., -st, 0., ct), M = turn * pitch * roll;
  vP = aPlace.xyz + M * (q * aTilt.z); vN = M * n; vMoon = uMoonDir * M;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
  if (aTilt.w <= .001 || aTilt.z <= 0.) gl_Position = vec4(2., 2., 2., 1.);
}
`;

const FRAG = /* glsl */ `
${COMMON}
precision highp sampler3D;
${SKY}
${FOG}
in vec3 vP, vN, vQ, vL; in vec3 vCol; in vec4 vTag; in vec3 vShine;
flat in float vMat; flat in vec3 vMoon; flat in float vFade; flat in float vOne;
layout(location = 0) out vec4 o;
uniform vec3 cameraPosition, uAmbient, uLanternCol;
uniform vec4 uLantern;
uniform vec4 uLamp[LAMPS]; uniform vec3 uLampCol[LAMPS];
uniform sampler3D uGrid; uniform vec3 uGridFrom, uGridSize; uniform float uCell;
uniform float uSnowed;
/** How much of a light arrives: a short walk towards it through the coarse copy of the shape. */
float open(vec3 q, vec3 n, vec3 d) {
  float s = 0., at = 1.7 + ign(gl_FragCoord.xy) * .7; vec3 g = (q + n * uCell * 1.1 - uGridFrom) / uGridSize, e = d * uCell / uGridSize;
  for (int i = 0; i < SHADOW; i++) { s += textureLod(uGrid, g + e * at, 0.).r; at *= 1.42; }
  return exp(-s * 1.5);
}
/** Tilts the surface by a height painted on it. */
vec3 bump(vec3 n, float h) {
  vec3 x = dFdx(vP), y = dFdy(vP), a = cross(y, n), b = cross(n, x); float det = dot(x, a);
  return normalize(abs(det) * n - sign(det) * (dFdx(h) * a + dFdy(h) * b));
}
void main() {
  if (vFade < .999 && ign(gl_FragCoord.xy) > vFade) discard;
  vec3 V = cameraPosition - vP; float dist = length(V); V /= dist;
  vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
  vec3 albedo = vCol, shine = vShine, face = N; float m = vMat, gloss = .25, f0 = .04, h = 0., ao = vTag.w, one = h11(vOne * 1.7 + 3.);
  vec2 l = vL.xy; float size = vL.z, px = max(length(dFdx(l)), length(dFdy(l))), near = smoothstep(size * .8, size * .15, px), fine = smoothstep(.030, .004, px);
  if (m < .5) {
    // paint: a little uneven, worn at random
    float w = noise(l * 3.1 + one * 40.) * .6 + noise(l * 13. + 7.) * .4;
    albedo *= .80 + .40 * w; gloss = .42 + .2 * w; h = w * .003 * fine;
  } else if (m < 1.5) {
    // boards: each its own shade, a dark line between two, grain along them
    float b = l.y / size + one * 7., id = floor(b), f = fract(b), gap_ = smoothstep(.07 + px / size, .0, min(f, 1. - f)) * near;
    float grain = noise(vec2(l.x * 2.2 + id * 19. + one * 31., l.y * 52.)), streak = noise(vec2(l.x * .7 + id * 7., l.y * 17. + one * 9.));
    albedo *= mix(1., .66 + .62 * h11(id * 3.7 + 1.3), .8) * mix(.92, .62 + .76 * mix(streak, grain, .55), fine * .7 + .3);
    albedo *= 1. - .82 * gap_; ao *= 1. - .5 * gap_; h = (grain * .0022 + streak * .002) * fine - gap_ * .010; gloss = .16;
  } else if (m < 2.5) {
    // courses of stone, every other one shifted by half a stone
    vec2 c = vec2(l.x / (size * 2.1), l.y / size); float row = floor(c.y); c.x += .5 * mod(row, 2.) + h11(row * 5.1) * .3; vec2 id = vec2(floor(c.x), row), f = fract(c);
    float joint = smoothstep(.10 + px / size, .02, min(min(f.y, 1. - f.y), min(f.x, 1. - f.x) * 2.1)) * near, tone = h21(id + 3.), rough = noise(l * 9.) * .6 + noise(l * 31.) * .4;
    albedo *= (.68 + .5 * tone) * (.74 + .5 * rough) * (1. - .55 * joint); ao *= 1. - .35 * joint; h = (rough * .010 + tone * .006) * near - joint * .018; gloss = .12;
  } else if (m < 3.5) {
    // rope and canvas: strands that run round
    float s = sin((l.x / size + l.y / size * 1.4) * 6.2832) * .5 + .5; s = mix(.5, s, near);
    albedo *= .58 + .62 * s; h = s * size * .22; gloss = .05;
  } else if (m < 4.5) {
    // rock: layers, cracks, and a grain that never repeats
    vec3 q = vP + one * 50.; float layer = noise(vec2(q.y * 1.7 + noise(q.xz * .4) * 2.2, one * 9.)), big = noise(q.xy * .8 + q.z * .6) * .5 + noise(q.zy * 1.9 + 5.) * .3 + noise(q.xz * 4.3 + q.y * 2.) * .2, small = noise(q.xy * 11. + q.z * 7.);
    float crack = smoothstep(.06, .0, abs(noise(q.xy * .9 + q.z * 1.3) - .5)) * .7;
    albedo *= (.55 + .55 * layer) * (.62 + .76 * big) * (.85 + .3 * small * fine) * (1. - crack * .6); h = big * .16 + layer * .06 + small * .018 * fine - crack * .05; gloss = .18;
  } else if (m < 5.5) {
    // glass: dark and shiny until there is light behind it, and then brightest in the middle
    albedo = vec3(.012, .016, .022); gloss = .95; f0 = .06;
    shine *= .62 + .55 * pow(sat(dot(N, V)), 1.5) + .18 * noise(l * 6. + one * 20.);
  } else if (m < 6.5) {
    // the bumps stay broad: a slope is the same for four pixels at a time, and in a highlight small ones look like a mosaic
    float broad = noise(l * 5. + one * 30.), w = broad * .7 + noise(R2 * l * 12.) * .3;
    albedo *= .7 + .6 * w; gloss = .58 + .2 * w; f0 = .22; h = broad * .0015 * fine;
  } else if (m < 7.5) {
    gloss = .6; shine *= .75 + .5 * sat(dot(N, V));
  } else {
    h = (noise(vP.xz * 3.) * .05 + noise(vP.xz * 11. + 4.) * .012 * fine); gloss = .08; f0 = .02;
  }
  N = bump(N, h);
  // what has fallen on it since yesterday
  float lies = vTag.z * uSnowed, bed = lies > 0. ? smoothstep(1.06 - .62 * lies, 1.20 - .58 * lies, face.y + (noise(vP.xz * 2.3 + vP.y) - .5) * .42 + (noise(vP.xz * 9.) - .5) * .16) : 0.;
  if (bed > 0.) { albedo = mix(albedo, vec3(.84, .89, .96), bed); gloss = mix(gloss, .06, bed); f0 = mix(f0, .02, bed); shine *= 1. - bed; N = normalize(mix(N, bump(face, noise(vP.xz * 5.) * .02), bed)); }
  float ndl = dot(N, uMoonDir), lit = ndl > -.12 ? open(vQ, normalize(vMoon) * .5 + vec3(0., .3, 0.), vMoon) * sunlit(vP) : 0., nv = sat(dot(N, V));
  vec3 up = mix(uHorizon * .62, uAmbient * 1.15, sat(N.y * .5 + .5));
  vec3 c = albedo * (uMoonCol * sat((ndl + .10) / 1.10) * lit * 1.15 + up * ao * mix(1.5, 1., bed) + uMoonCol * .05 * sat(-N.y * .7 + .3) * ao);
  // polish: the moon as a point, the sky as a sheen, strongest at the edges
  float power = exp2(2. + gloss * 8.), fres = f0 + (1. - f0) * pow(1. - nv, 5.) * gloss;
  c += uMoonCol * pow(sat(dot(N, normalize(V + uMoonDir))), power) * (power + 8.) * .012 * gloss * fres * 5. * lit * step(0., ndl);
  c += skyBase(reflect(-V, N) + vec3(0., .03, 0.)) * fres * ao * (.35 + gloss);
  // against the light every edge has a thin bright line
  float behind = pow(sat(dot(-V, uMoonDir) * .5 + .5), 5.);
  c += uMoonCol * pow(1. - nv, 3.6) * (.03 + .55 * behind) * mix(.35, 1., lit) * ao * mix(.5, 1., bed);
  for (int i = -1; i < LAMPS; i++) {
    vec4 at = i < 0 ? uLantern : uLamp[i]; if (at.w <= 0.) continue;
    vec3 tint = i < 0 ? uLanternCol : uLampCol[i], d = at.xyz - vP; float d2 = dot(d, d), fall = 1. / (1. + 3.2 * d2 / (at.w * at.w)); if (fall < .004) continue; d /= sqrt(d2);
    float nl = sat((dot(N, d) + .18) / 1.18);
    c += (albedo * nl + pow(sat(dot(N, normalize(V + d))), power) * (power + 8.) * .010 * gloss * fres * 4.) * tint * fall * mix(.35, 1., ao) * .62;
  }
  c += shine;
  o = vec4(airlight(c, vP, cameraPosition), dist);
}
`;

export type Prop = {
  at: V3;
  /** Heading from above: at 0 its nose points along x, and it turns from x towards z. */
  turn?: number;
  /** Nose up, and right side down, in radians. */
  pitch?: number;
  roll?: number;
  scale?: number;
  /** 0 hidden, 1 solid. */
  fade?: number;
  /** How brightly this copy's own lights 1 to 4 burn. */
  lit?: readonly number[];
};

export class Props {
  readonly mesh: THREE.Mesh;
  readonly uniforms: Uniforms;
  /** Lights 1 to 8 of the model: colour and power. Set with `light`. */
  private glowing = Array.from({ length: 9 }, () => new THREE.Vector4());
  private parts = Array.from({ length: PARTS }, () => new THREE.Matrix4());
  private lamps: THREE.Vector4[];
  private tints: THREE.Vector3[];
  private place: THREE.InstancedBufferAttribute;
  private tilt: THREE.InstancedBufferAttribute;
  private lit: THREE.InstancedBufferAttribute;

  /** `snowed`: how much snow lies on the parts that can hold it. `shadow`: steps towards the moon, fewer for things that are small or many. `lamps`: how many lights from outside it can stand in, besides the moon and the lantern. */
  constructor(model: ReturnType<Model["build"]>, shared: Uniforms, { count = 1, snowed = 1, shadow = 7, both = false, lamps = 4 }: { count?: number; snowed?: number; shadow?: number; both?: boolean; lamps?: number } = {}) {
    this.lamps = Array.from({ length: lamps }, () => new THREE.Vector4());
    this.tints = Array.from({ length: lamps }, () => new THREE.Vector3());
    const g = new THREE.InstancedBufferGeometry();
    g.index = model.geometry.index;
    for (const name of ["position", "normal", "aLocal", "aCol", "aTag"]) g.setAttribute(name, model.geometry.getAttribute(name));
    const attribute = (name: string, fill: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(count * 4).fill(fill), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.place = attribute("aPlace", 0);
    this.tilt = attribute("aTilt", 0);
    this.lit = attribute("aLit", 1);
    g.instanceCount = count;
    this.uniforms = {
      ...shared,
      uPart: { value: this.parts }, uGlowing: { value: this.glowing }, uLamp: { value: this.lamps }, uLampCol: { value: this.tints }, uSnowed: { value: snowed },
      uGrid: { value: model.grid }, uGridFrom: { value: model.from }, uGridSize: { value: model.size }, uCell: { value: model.cell },
    };
    this.mesh = new THREE.Mesh(g, new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms, defines: { SHADOW: shadow, LAMPS: lamps }, side: both ? THREE.DoubleSide : THREE.FrontSide }));
    this.mesh.frustumCulled = false;
    if (count === 1) this.set(0, { at: [0, 0, 0] });
  }

  set(i: number, { at, turn = 0, pitch = 0, roll = 0, scale = 1, fade = 1, lit }: Prop) {
    this.place.setXYZW(i, at[0], at[1], at[2], turn);
    this.tilt.setXYZW(i, pitch, roll, scale, fade);
    this.place.needsUpdate = this.tilt.needsUpdate = true;
    if (lit) {
      this.lit.setXYZW(i, lit[0] ?? 1, lit[1] ?? 1, lit[2] ?? 1, lit[3] ?? 1);
      this.lit.needsUpdate = true;
    }
  }

  /** One of the model's own lights, 1 to 8: linear colour and power. 0 is off. Around 2 to 6 it blooms. */
  light(i: number, color: V3, power: number) {
    this.glowing[i].set(color[0], color[1], color[2], power);
  }

  /** A light from outside that falls on it, counted from 0: where, how far it reaches (about where it is down to a quarter), colour times power. */
  lamp(i: number, at: V3, reach: number, color: V3) {
    this.lamps[i].set(at[0], at[1], at[2], reach);
    this.tints[i].fromArray(color);
  }

  /** Moves part 1 to 7 of every copy: turned round a point of the model, and shifted. */
  move(part: number, turn: V3, round: V3 = [0, 0, 0], shift: V3 = [0, 0, 0]) {
    const m = this.parts[part].makeRotationFromEuler(E.set(turn[0], turn[1], turn[2])), p = V.set(round[0], round[1], round[2]).applyMatrix4(m);
    m.setPosition(round[0] - p.x + shift[0], round[1] - p.y + shift[1], round[2] - p.z + shift[2]);
  }
}

const E = new THREE.Euler(), V = new THREE.Vector3();
