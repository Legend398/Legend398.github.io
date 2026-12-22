import * as THREE from "three";
import { PATCH } from "./field";

/** Length of one step, and how far each boot lands from the middle of the path. Shared by the boots and the prints they leave. */
export const STEP = 0.62;
export const STANCE = 0.115;

const SIZE = 256;
/** Boot prints are never further than this from the middle of the path. */
const NEAR = 1.2;

/** A path across the snow, measured in the distance walked along it. It continues in a straight line past both ends. */
export class Trail {
  readonly length: number;
  private xs: Float32Array;
  private zs: Float32Array;
  private sum: Float32Array;
  private data: THREE.DataTexture | null = null;

  /** `points` are world x, z; the path runs smoothly through all of them. */
  constructor(points: readonly (readonly [number, number])[], closed = false) {
    const curve = new THREE.CatmullRomCurve3(points.map(([x, z]) => new THREE.Vector3(x, 0, z)), closed, "centripetal");
    const n = Math.max(120, points.length * 24);
    const spaced = curve.getSpacedPoints(n);
    this.xs = Float32Array.from(spaced, (p) => p.x);
    this.zs = Float32Array.from(spaced, (p) => p.z);
    this.sum = new Float32Array(spaced.length);
    for (let i = 1; i < spaced.length; i++) this.sum[i] = this.sum[i - 1] + Math.hypot(this.xs[i] - this.xs[i - 1], this.zs[i] - this.zs[i - 1]);
    this.length = this.sum[this.sum.length - 1];
  }

  /** Position and heading after walking distance s. */
  at(s: number): { x: number; z: number; fx: number; fz: number } {
    const n = this.xs.length - 1;
    let i = 0;
    if (s >= this.length) i = n - 1;
    else if (s > 0) {
      let lo = 0, hi = n;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (this.sum[mid] <= s) lo = mid;
        else hi = mid;
      }
      i = lo;
    }
    const span = Math.max(1e-6, this.sum[i + 1] - this.sum[i]);
    const k = (s - this.sum[i]) / span;
    const dx = this.xs[i + 1] - this.xs[i], dz = this.zs[i + 1] - this.zs[i];
    // ease the heading between neighbouring segments so the walker never snaps round
    const j = Math.min(n - 1, Math.max(0, k > 0.5 ? i + 1 : i - 1)), w = s < 0 || s > this.length ? 0 : Math.abs(k - 0.5);
    const ex = this.xs[j + 1] - this.xs[j], ez = this.zs[j + 1] - this.zs[j];
    const hx = dx * (1 - w) + ex * w, hz = dz * (1 - w) + ez * w, l = Math.hypot(hx, hz) || 1;
    return { x: this.xs[i] + dx * k, z: this.zs[i] + dz * k, fx: hx / l, fz: hz / l };
  }

  /** (distance along, distance to the right, heading x, heading z) for every point within `NEAR` of the path. */
  texture(): THREE.DataTexture {
    if (this.data) return this.data;
    const out = new Float32Array(SIZE * SIZE * 4), closest = new Float32Array(SIZE * SIZE).fill(NEAR * NEAR);
    // everywhere else nobody has walked, and blending with nobody gives nobody
    for (let i = 0; i < out.length; i += 4) {
      out[i] = -1e8;
      out[i + 1] = 99;
    }
    const cell = (x: number) => (x / PATCH + 0.5) * SIZE - 0.5, clip = (i: number) => Math.min(SIZE - 1, Math.max(0, i));
    const lay = (ax: number, az: number, dx: number, dz: number, from: number) => {
      const l = Math.hypot(dx, dz);
      if (l < 1e-6) return;
      const fx = dx / l, fz = dz / l;
      const x1 = clip(Math.floor(cell(Math.max(ax, ax + dx) + NEAR))), z1 = clip(Math.floor(cell(Math.max(az, az + dz) + NEAR)));
      for (let row = clip(Math.ceil(cell(Math.min(az, az + dz) - NEAR))); row <= z1; row++) {
        for (let col = clip(Math.ceil(cell(Math.min(ax, ax + dx) - NEAR))); col <= x1; col++) {
          const vx = ((col + 0.5) / SIZE - 0.5) * PATCH - ax, vz = ((row + 0.5) / SIZE - 0.5) * PATCH - az;
          const k = Math.min(l, Math.max(0, vx * fx + vz * fz)), ox = vx - fx * k, oz = vz - fz * k, d2 = ox * ox + oz * oz, i = row * SIZE + col;
          if (d2 >= closest[i]) continue;
          closest[i] = d2;
          out.set([from + k, oz * fx - ox * fz, fx, fz], i * 4);
        }
      }
    };
    const n = this.xs.length - 1, { xs, zs, sum } = this;
    for (let i = 0; i < n; i++) lay(xs[i], zs[i], xs[i + 1] - xs[i], zs[i + 1] - zs[i], sum[i]);
    // it runs straight on past both ends
    const start = this.at(-1), end = this.at(this.length + 1);
    for (let s = 0; s < PATCH * 1.5; s += 2) {
      lay(xs[0] - start.fx * (s + 2), zs[0] - start.fz * (s + 2), start.fx * 2, start.fz * 2, -s - 2);
      lay(xs[n] + end.fx * s, zs[n] + end.fz * s, end.fx * 2, end.fz * 2, this.length + s);
    }
    this.data = new THREE.DataTexture(out, SIZE, SIZE, THREE.RGBAFormat, THREE.FloatType);
    this.data.needsUpdate = true;
    return this.data;
  }
}

/** Boot prints, drawn per pixel so they stay sharp when the camera is at knee height. */
export const PRINTS = /* glsl */ `
uniform highp sampler2D uTrack;
uniform vec4 uTrod;   // first and last distance walked, strength, unused
vec4 track(vec2 p) {
  vec2 q = (p / uPatch + .5) * ${SIZE}. - .5; ivec2 i = ivec2(floor(q)); vec2 f = fract(q);
  ivec2 hi = ivec2(${SIZE - 1});
  vec4 a = texelFetch(uTrack, clamp(i, ivec2(0), hi), 0), b = texelFetch(uTrack, clamp(i + ivec2(1, 0), ivec2(0), hi), 0);
  vec4 c = texelFetch(uTrack, clamp(i + ivec2(0, 1), ivec2(0), hi), 0), d = texelFetch(uTrack, clamp(i + ivec2(1, 1), ivec2(0), hi), 0);
  // where two parts of the path meet, what lies halfway between them belongs to neither
  vec4 s = vec4(a.x, b.x, c.x, d.x);
  if (max(max(s.x, s.y), max(s.z, s.w)) - min(min(s.x, s.y), min(s.z, s.w)) > 2.) return vec4(-1e8, 99., a.zw);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
/** Depth of the prints at distance s along the path and d to the right of it. */
float printAt(float s, float d) {
  float k = floor(s / ${STEP}), c = (k + .5) * ${STEP};
  if (c < uTrod.x || c > uTrod.y) return 0.;
  float side = mod(k, 2.) < 1. ? 1. : -1.;
  vec2 q = vec2(s - c, d - side * ${STANCE});
  float a = side * .16; q = mat2(cos(a), -sin(a), sin(a), cos(a)) * q;
  float ball = length((q - vec2(.050, 0.)) / vec2(.125, .068)), heel = length((q + vec2(.095, 0.)) / vec2(.080, .057));
  float n = max(.55 - abs(ball - heel), 0.) / .55, f = min(ball, heel) - n * n * .55 * .25 + (noise(q * 34. + k) - .5) * .22;
  // the toe digs in; the heel drags a little on the way in and out
  float drag = smoothstep(.10, .02, abs(q.y)) * smoothstep(-.30, -.15, q.x) * smoothstep(-.10, -.18, q.x);
  return -(.085 + .10 * q.x) * smoothstep(1.22, .50, f) + .007 * exp(-pow((f - 1.62) / .42, 2.)) - .020 * drag;
}
`;
