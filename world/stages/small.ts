import { Model } from "../model";
import type { V3 } from "../types";

/** Every place of the night, as small as it looks from far above. Made at the size it has on the map: x ahead, y up, one unit is a metre. */
const WHITE: V3 = [0.6, 0.58, 0.54], RED: V3 = [0.36, 0.035, 0.024], IRON: V3 = [0.045, 0.05, 0.06], TIMBER: V3 = [0.15, 0.085, 0.045], TAR: V3 = [0.045, 0.034, 0.03], GREEN: V3 = [0.03, 0.09, 0.065], CREAM: V3 = [0.5, 0.42, 0.28];
const ALONG: V3 = [0, 0, -Math.PI / 2];

/** Light 1 is its lamp. Its foot stands a little under the water. */
export function tower() {
  const m = new Model();
  m.sheet((u, v) => { const a = u * Math.PI * 2, k = Math.sin(v * 2.35) * 0.98 * (1 + 0.24 * Math.sin(a * 3 + 1) + 0.12 * Math.sin(a * 7 + v * 9)); return [Math.cos(a) * k * 1.2, (1 - v) * 0.62 - 0.22, Math.sin(a) * k]; }, 26, 10, { mat: "rock", color: [0.1, 0.095, 0.09], cap: 1, flip: true });
  m.lathe([[0.42, 0.24], [0.37, 0.46], [0.27, 2.2], [0.27, 2.3]], { color: WHITE, sides: 18 });
  for (const [a, b] of [[0.72, 1.12], [1.52, 1.92]]) m.lathe([[0.36, a], [0.405 - 0.0575 * a, a + 0.01], [0.405 - 0.0575 * b, b - 0.01], [0.27, b]], { color: RED, sides: 18 });
  m.lathe([[0.27, 2.3], [0.4, 2.32], [0.4, 2.37], [0.2, 2.38]], { mat: "iron", color: IRON, cap: 1, sides: 18 });
  m.tube(Array.from({ length: 17 }, (_, i): V3 => [Math.cos((i / 16) * 6.2832) * 0.38, 2.5, Math.sin((i / 16) * 6.2832) * 0.38]), 0.012, { mat: "iron", color: IRON, sides: 4 });
  m.lathe([[0.17, 2.38], [0.17, 2.68]], { mat: "glass", glow: 1, sides: 10 });
  m.lathe([[0.25, 2.68], [0.15, 2.84], [0.035, 2.95], [0.02, 3.1], [0, 3.11]], { color: RED, cap: 0.8, sides: 14 });
  return m.build(48);
}

export function boat() {
  const m = new Model(), rim = (u: number) => Math.pow(1 - Math.pow(Math.abs(2 * u - 1), 2.4), 0.8) * 0.24, lift = (u: number) => Math.pow(Math.abs(2 * u - 1), 3) * 0.12;
  m.sheet((u, v) => { const w = rim(u), a = (v - 0.5) * Math.PI; return [(u - 0.5) * 1.35, 0.2 - Math.cos(a) * 0.2 * (0.55 + (0.45 * w) / 0.24) + lift(u), Math.sin(a) * w]; }, 18, 8, { mat: "wood", color: [0.2, 0.11, 0.055], size: 0.06, both: true, grain: "x" });
  for (const s of [-1, 1]) m.tube(Array.from({ length: 13 }, (_, i): V3 => [(i / 12 - 0.5) * 1.35, 0.205 + lift(i / 12), rim(i / 12) * s]), 0.016, { mat: "wood", color: [0.3, 0.18, 0.09], sides: 4 });
  return m.build(30);
}

/** The tail of something large, standing in the air. What it belongs to is under the water. */
export function fluke() {
  const m = new Model(), skin = { mat: "iron", color: [0.05, 0.085, 0.11] as V3 } as const;
  m.lathe([[0.26, -0.9], [0.17, -0.2], [0.09, 0.3], [0.055, 0.52], [0, 0.6]], { ...skin, sides: 14, scale: [1.25, 1, 0.8] });
  for (const s of [-1, 1]) {
    // from the root to the tip: the edge in front sweeps up and out, the one behind leaves a notch in the middle
    const front = (u: number) => 0.4 + 0.34 * Math.pow(u, 1.35), behind = (u: number) => 0.57 + 0.17 * Math.pow(u, 0.55) + 0.05 * Math.sin(u * Math.PI);
    m.sheet((u, v) => { const a = v * Math.PI * 2, low = front(u), high = Math.max(low + 0.002, behind(u) * (1 - u ** 6) + low * u ** 6); return [Math.sin(a) * 0.05 * (1 - u * 0.9) - 0.12 * u * u, (low + high) / 2 + (Math.cos(a) * (high - low)) / 2, s * u * 0.66]; }, 14, 10, { ...skin, flip: s < 0 });
  }
  return m.build(30);
}

/** The ring the train runs on: sleepers, and two rails. */
export function track(radius: number) {
  const m = new Model(), rail = (r: number) => Array.from({ length: 97 }, (_, i): V3 => [Math.cos((i / 96) * 6.28319) * r, 0.045, Math.sin((i / 96) * 6.28319) * r]);
  m.lathe([[radius + 0.27, 0.012], [radius - 0.27, 0.012]], { mat: "wood", color: TIMBER, size: 0.2, sides: 96 });
  for (const s of [-1, 1]) m.tube(rail(radius + s * 0.14), 0.016, { mat: "iron", color: [0.2, 0.21, 0.23], sides: 4 });
  return m.build(24);
}

const wheels = (m: Model, xs: readonly number[], r: number) => { for (const x of xs) for (const s of [-1, 1]) m.rod(r, 0.035, { at: [x, r + 0.05, s * 0.15 - 0.018], turn: [Math.PI / 2, 0, 0], mat: "iron", color: IRON, sides: 10 }); };

/** Light 1 is the lamp in front, light 2 the fire in the cab. */
export function engine() {
  const m = new Model();
  m.box([1.12, 0.08, 0.32], { at: [0.06, 0.2, 0], mat: "iron", color: TAR });
  m.lathe([[0, -0.08], [0.17, -0.06], [0.17, 0.46], [0.182, 0.47], [0.182, 0.64], [0.1, 0.665], [0, 0.67]], { at: [0, 0.41, 0], turn: ALONG, mat: "iron", color: GREEN, sides: 14 });
  m.rod(0.045, 0.24, { at: [0.52, 0.55, 0], top: 0.075, mat: "iron", color: TAR, sides: 10 });
  m.lathe([[0.075, 0], [0.075, 0.06], [0.045, 0.11], [0, 0.12]], { at: [0.18, 0.55, 0], mat: "iron", color: [0.35, 0.2, 0.06], sides: 10 });
  m.box([0.34, 0.4, 0.4], { at: [-0.26, 0.45, 0], color: GREEN });
  m.box([0.14, 0.14, 0.41], { at: [-0.2, 0.52, 0], mat: "glass", glow: 2, bevel: 0 });
  m.box([0.44, 0.045, 0.5], { at: [-0.27, 0.68, 0], color: TAR, cap: 1 });
  m.box([0.52, 0.27, 0.36], { at: [-0.78, 0.36, 0], color: GREEN });
  m.box([0.44, 0.08, 0.28], { at: [-0.78, 0.5, 0], mat: "rock", color: [0.02, 0.02, 0.022], cap: 0.4 });
  m.rod(0.045, 0.05, { at: [0.66, 0.56, 0], turn: ALONG, mat: "lamp", color: [0.2, 0.2, 0.2], glow: 1, sides: 10 });
  wheels(m, [-0.08, 0.18, 0.44, -0.62, -0.94], 0.1);
  return m.build(44);
}

/** Light 1 is behind its windows. */
export function carriage() {
  const m = new Model();
  m.box([1.12, 0.06, 0.32], { at: [0, 0.2, 0], mat: "iron", color: TAR });
  m.box([1.04, 0.19, 0.4], { at: [0, 0.32, 0], color: RED });
  m.box([1.04, 0.05, 0.4], { at: [0, 0.6, 0], color: CREAM });
  for (let i = 0; i < 6; i++) m.box([0.04, 0.2, 0.4], { at: [-0.5 + i * 0.2, 0.5, 0], color: CREAM, bevel: 0.005 });
  m.box([1.0, 0.18, 0.37], { at: [0, 0.5, 0], mat: "glass", glow: 1, bevel: 0 });
  m.lathe([[0.235, -0.57], [0.235, 0.57]], { at: [0, 0.56, 0], turn: ALONG, scale: [0.55, 1, 1], color: TAR, cap: 1, sides: 10, from: Math.PI / 2, to: Math.PI * 1.5 });
  wheels(m, [-0.38, 0.38], 0.09);
  return m.build(40);
}

/** A long house with a gate at either end. Light 1 is everything that burns inside. */
export function hall() {
  const m = new Model(), L = 6, W = 1.25, up = 1.3, top = 2.35, slope = Math.atan2(top - up, W), side = Math.hypot(top - up, W) + 0.2;
  for (const s of [-1, 1]) {
    m.box([L, up, 0.1], { at: [0, up / 2, s * W], mat: "wood", color: TIMBER, size: 0.16, grain: "y" });
    m.slab([[-W, 0], [-0.55, 0], [-0.55, 1.05], [0.55, 1.05], [0.55, 0], [W, 0], [W, up], [0, top], [-W, up]], 0.1, { at: [(s * L) / 2, 0, 0], turn: [0, Math.PI / 2, 0], mat: "wood", color: TIMBER, size: 0.16 });
    m.group({ at: [0, (up + top) / 2 + 0.05, (s * W) / 2], turn: [s * slope, 0, 0] }, () => {
      m.box([L + 0.5, 0.09, side], { color: TAR, cap: 1, bevel: 0.03 });
      for (let i = 0; i < 7; i++) m.box([0.4, 0.05, 0.5], { at: [-2.4 + i * 0.8, 0.075, 0.1 * s], mat: "glass", glow: 1, bevel: 0.01 });
    });
  }
  m.box([L - 0.2, 0.03, 1.05], { at: [0, 0.03, 0], mat: "lamp", color: [0.3, 0.2, 0.1], glow: 1, bevel: 0 });
  m.box([L + 0.4, 0.12, 0.16], { at: [0, top + 0.1, 0], color: TAR, cap: 1 });
  return m.build(56);
}

/** From x = 0 to `span`, between two pairs of posts, with a flag at the end. Light 1 is in the eight lamps that were lit. */
export function bridge(span: number) {
  const m = new Model(), sag = (x: number) => -0.62 * (1 - Math.pow((2 * x) / span - 1, 2)), line = (y: number, z: number) => Array.from({ length: 15 }, (_, i): V3 => { const x = (i / 14) * span; return [x, sag(x) + y, z]; });
  const n = Math.round(span / 0.115);
  for (let i = 0; i < n; i++) if (i / n < 0.72 || i % 3) m.box([0.085, 0.025, 0.42], { at: [((i + 0.5) / n) * span, sag(((i + 0.5) / n) * span), 0], turn: [0.05 * Math.sin(i * 5), 0, 0.1 * Math.sin(i * 3)], mat: "wood", color: [0.22, 0.14, 0.08], bevel: 0.005, cap: 0.5 });
  for (const s of [-1, 1]) {
    m.tube(line(-0.03, s * 0.2), 0.012, { mat: "cloth", color: [0.2, 0.15, 0.09], sides: 4, size: 0.04 });
    m.tube(line(0.36, s * 0.25), 0.012, { mat: "cloth", color: [0.2, 0.15, 0.09], sides: 4, size: 0.04 });
    for (const x of [-0.06, span + 0.06]) m.rod(0.05, 1.25, { at: [x, -0.5, s * 0.27], mat: "wood", color: TIMBER, sides: 7, cap: 1 });
  }
  for (let i = 0; i < 8; i++) { const x = span * (0.06 + 0.088 * i); m.rod(0.045, 0.09, { at: [x, sag(x) + 0.24, 0.25], mat: "lamp", color: [0.3, 0.2, 0.1], glow: 1, sides: 6 }); }
  m.rod(0.02, 1.15, { at: [span * 0.76, sag(span * 0.76), -0.27], mat: "wood", color: TIMBER, sides: 5 });
  m.sheet((u, v) => [span * 0.76 + u * 0.58, sag(span * 0.76) + 1.13 - v * 0.36 - u * 0.05, -0.27 + 0.05 * Math.sin(u * 6)], 8, 3, { mat: "cloth", color: [0.62, 0.03, 0.02], both: true, size: 0.4 });
  return m.build(44);
}

/** The log house. Light 1 is behind its window, which looks towards z. */
export function hut() {
  const m = new Model(), w = 1.9, d = 1.35, up = 0.95, top = 1.62, slope = Math.atan2(top - up, d / 2), side = Math.hypot(top - up, d / 2) + 0.24;
  for (let i = 0; i < 7; i++) for (const s of [-1, 1]) {
    m.tube([[-w / 2 - 0.12, 0.07 + i * 0.137, (s * d) / 2], [w / 2 + 0.12, 0.07 + i * 0.137, (s * d) / 2]], 0.075, { mat: "wood", color: TIMBER, sides: 6 });
    m.tube([[(s * w) / 2, 0.13 + i * 0.137, -d / 2 - 0.12], [(s * w) / 2, 0.13 + i * 0.137, d / 2 + 0.12]], 0.075, { mat: "wood", color: TIMBER, sides: 6 });
  }
  for (const s of [-1, 1]) {
    m.slab([[-d / 2, up], [d / 2, up], [0, top]], 0.08, { at: [(s * w) / 2, 0, 0], turn: [0, Math.PI / 2, 0], mat: "wood", color: TIMBER, size: 0.12 });
    m.box([w + 0.46, 0.13, side], { at: [0, (up + top) / 2 + 0.07, (s * d) / 4 + s * 0.05], turn: [s * slope, 0, 0], color: TAR, cap: 1, bevel: 0.05 });
  }
  m.box([0.46, 0.4, 0.06], { at: [0.34, 0.52, d / 2 + 0.07], mat: "glass", glow: 1, bevel: 0 });
  m.box([0.26, 0.72, 0.26], { at: [-0.5, 1.5, -0.1], mat: "stone", color: [0.16, 0.15, 0.14], size: 0.1, cap: 1 });
  return m.build(48);
}
