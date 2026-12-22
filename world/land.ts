/** The broad shape of the snowfield, on the CPU. Must stay in step with `drifts` in glsl.ts. */
const fract = (x: number) => x - Math.floor(x);

function hash(px: number, py: number) {
  let x = fract(px * 0.1031), y = fract(py * 0.1031), z = fract(px * 0.1031);
  const d = x * (y + 33.33) + y * (z + 33.33) + z * (x + 33.33);
  x += d; y += d; z += d;
  return fract((x + y) * z);
}

function noise(x: number, y: number) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Height of bare snow at world x, z. */
export function ground(x: number, z: number) {
  // R2 = mat2(.8, -.6, .6, .8) in column order
  const rx = 0.8 * x + 0.6 * z, rz = -0.6 * x + 0.8 * z;
  const qx = 0.8 * rx + 0.6 * rz, qz = -0.6 * rx + 0.8 * rz;
  const a = noise(x * 0.043 + 3.1, z * 0.043 + 3.1);
  const b = noise(rx * 0.105 + 17, rz * 0.105 + 17);
  const c = noise(qx * 0.26 + 41, qz * 0.26 + 41);
  const r = x * x + z * z, far = r / (r + 1500), A = 0.62 + 3.3 * far;
  return a * A + b * 0.4 * A + c * 0.06 - 0.47 - 2.3 * far;
}
