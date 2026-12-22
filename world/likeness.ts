import * as THREE from "three";
import { COMMON } from "./glsl";
import { Pass, target, type Uniforms } from "./passes";
import { UNGRADE } from "./photo";
import { NIGHT, smooth, type Air, type Frame, type Pose, type StageContext, type V3 } from "./types";

/**
 * A portrait made of snow. The storm carries tens of thousands of grains; called together, each one flies to its own spot,
 * and as they settle the photograph comes up in their place. It is the real photo, seen straight on: nothing bends it, nothing
 * lies over the face, and only its edges turn back into snow.
 */

/** Three panels side by side describe the portrait: how bright a grain is there, the cut-out, and the distance to the outline. */
const PORTRAIT = /* glsl */ `
uniform sampler2D uMap;
uniform vec4 uPlace;        // the middle of the picture in the world, and its width in metres
uniform vec3 uRight, uUp;   // it always faces whoever is looking
float panel(float i, vec2 uv) { vec2 q = clamp(uv, .002, .998); return textureLod(uMap, vec2((i + q.x) / 3., q.y), 0.).r; }
vec3 onFace(vec2 uv, float lift) { return uPlace.xyz + (uRight * (uv.x - .5) + uUp * (.5 - uv.y) + cross(uRight, uUp) * lift) * uPlace.w; }
/** Where the photograph ends and snow takes over: below the shoulders, unevenly, along the wind. */
float ends(vec2 uv) { return smoothstep(.92, .66, uv.y + (noise(vec2(uv.x * 5. + 3., uv.y * 11.)) - .5) * .13 + (noise(vec2(uv.x * 19., uv.y * 41.)) - .5) * .05 + abs(uv.x - .47) * .16); }
/** It comes up from the eyes outwards. */
float risen(vec2 uv, float shown) { return smoothstep(0., .30, shown * 1.12 - length((uv - vec2(.49, .30)) * vec2(1., .86)) + (noise(uv * 26.) - .5) * .05); }
`;

const FLY = /* glsl */ `
${COMMON}
${PORTRAIT}
in vec2 vUv;
layout(location = 0) out vec4 oPos;
layout(location = 1) out vec4 oVel;
uniform sampler2D uPos, uVel, uAim;
uniform float uDt, uTime, uGather, uFury, uStill;
uniform vec3 uGale, uBox;
uniform vec4 uHand;   // where the visitor points, and how hard they push
/** Turns without ever bunching up or thinning out. */
vec3 swirl(vec3 p) {
  vec2 a = noised(p.xy + uTime * .13).yz, b = noised(p.yz + 17.3 - uTime * .11).yz, c = noised(p.zx + 43.7 + uTime * .09).yz;
  return vec3(a.y - c.x, b.y - a.x, c.y - b.x);
}
void main() {
  ivec2 id = ivec2(gl_FragCoord.xy);
  vec4 P = texelFetch(uPos, id, 0), A = texelFetch(uAim, id, 0);   // aim: place in the picture, its turn, a random number
  vec3 p = P.xyz, v = texelFetch(uVel, id, 0).xyz, goal = onFace(A.xy, .004 + .010 * fract(A.w * 91.));
  float g = smoothstep(A.z * .60, A.z * .60 + .40, uGather);
  // along the outline the wind keeps taking grains away, a little at a time, and never across the face
  float edge = smoothstep(.10, .0, panel(2., A.xy) - .5), lee = smoothstep(.42, .62, A.x), low = smoothstep(.62, .80, A.y), loose = max(edge * lee * step(.45, A.w), low * step(.60, A.w)) * pow(A.w, 1.6);
  float age = fract(uTime * (.07 + .12 * fract(A.w * 37.)) + A.w * 13.);
  goal += (normalize(uGale) * vec3(1., 1., .3) + vec3(0., .30 * sin(age * 5. + A.w * 40.) * age + .05, 0.)) * loose * age * uPlace.w * .34;
  vec3 lo = uPlace.xyz - uBox * vec3(.5, .42, .5), r = h32(vec2(id) + 3.7);
  if (P.w < .5 || uStill > .5) {
    p = lo + fract(r + uGale * uTime * .02) * uBox; v = uGale;
    // a held picture has no past to fly from, so it is put where it would have got to
    float e = g * g * (3. - 2. * g); p = mix(p + swirl(p * .5) * .8, goal, uStill > .5 ? e : 0.);
  } else {
    vec3 storm = uGale * (.55 + .9 * A.w) + swirl(p * .42) * uFury;
    vec3 to = goal - p, call = to * mix(1.4, 9.5, g * g);
    call *= min(1., mix(6., 34., g) / max(length(call), 1e-3));
    call += vec3(-to.y, to.x, 0.) * 1.5 * (1. - g) + swirl(p * 1.9) * .05;        // they come in on a curve, and never quite stop
    vec3 want = mix(storm, call, g);
    vec3 off = p - uHand.xyz; float near = exp(-dot(off, off) / (uPlace.w * uPlace.w * .0095)) * uHand.w;
    want += (normalize(off + vec3(0., 0., .35)) * 7. + vec3(-off.y, off.x, 0.) * 9. + swirl(p * 1.1) * 5.) * near;
    v += (want - v) * (1. - exp(-uDt * mix(2.4, 12., g * (1. - near))));
    p += v * uDt;
    if (g < .01) p = lo + mod(p - lo, uBox);                                       // the storm has no end
  }
  oPos = vec4(p, 1.); oVel = vec4(v, 0.);
}
`;

const GRAIN_VERT = /* glsl */ `
${COMMON}
${PORTRAIT}
in vec3 position;
uniform mat4 viewMatrix, projectionMatrix;
uniform vec3 cameraPosition, uMoonCol, uMoonAt, uAmbient, uLanternCol;
uniform vec4 uLantern;
uniform sampler2D uPos, uAim, uPhoto;
uniform float uScale, uGrain, uShown, uFade, uDisc;
uniform int uSide;
out vec4 vCol;
void main() {
  ivec2 id = ivec2(gl_VertexID % uSide, gl_VertexID / uSide);
  vec3 p = texelFetch(uPos, id, 0).xyz; vec4 A = texelFetch(uAim, id, 0);
  float dist = distance(cameraPosition, p), home = smoothstep(.10, .010, distance(p, onFace(A.xy, .009)) / uPlace.w);
  float tone = panel(0., A.xy);
  // every grain has the colour of its spot in the photograph, so nothing jumps when the photograph comes up
  vec3 own = pow(textureLod(uPhoto, A.xy, 1.).rgb, vec3(2.2)); own *= (pow(tone, 1.75) * 1.05 + .012) / max(dot(own, vec3(.2126, .7152, .0722)), .02);
  own = mix(own, dot(own, vec3(.2126, .7152, .0722)) * vec3(.80, 1., 1.30), .42);
  vec3 loose = uAmbient * 2.6 + uMoonCol * .22;
  if (uLantern.w > 0.) { vec3 l = uLantern.xyz - p; float q = dot(l, l); loose += uLanternCol * .34 / (.5 + q) * smoothstep(uLantern.w * 2.6, .3, sqrt(q)); }
  // against the moon they are shadows, like anything that flies past it
  float across = smoothstep(uDisc * 1.02, uDisc * .97, acos(clamp(dot(normalize(p - cameraPosition), uMoonAt), -1., 1.)));
  loose = mix(loose, uAmbient * .55, across * .9);
  // where the photograph is, the snow has gone. That holds for every grain in front of it, also one that is still on its way: the face is clear the moment it is there
  vec3 axis = cross(uRight, uUp), ray = p - cameraPosition; ray *= dot(uPlace.xyz - cameraPosition, axis) / dot(ray, axis);
  vec3 seen = (cameraPosition + ray - uPlace.xyz) / uPlace.w; vec2 at = vec2(dot(seen, uRight), -dot(seen, uUp)) + .5, within = step(abs(at - .5), vec2(.5));
  float gone = risen(at, uShown) * ends(at) * smoothstep(.496, .512, panel(2., at)) * within.x * within.y;
  float a = mix(.55, .95 * smoothstep(.88, .66, A.y + .10 * (fract(A.w * 53.) - .5)), home) * (1. - gone) * uFade * smoothstep(.8, 3., dist);
  float size = uScale * uGrain * uPlace.w * mix(.75 + 1.3 * A.w * A.w, .86 + .28 * A.w, home) / dist;
  a *= min(1., size * size / 1.4);
  vCol = vec4(mix(loose, own, home), a);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
  gl_PointSize = clamp(size, 1.2, 16.);
  if (a < .004) gl_Position = vec4(2., 2., 2., 1.);
}
`;

const GRAIN_FRAG = /* glsl */ `
precision highp float;
in vec4 vCol; layout(location = 0) out vec4 o;
void main() {
  vec2 q = gl_PointCoord * 2. - 1.; float r = dot(q, q); if (r > 1.) discard;
  o = vec4(vCol.rgb, vCol.a * exp(-r * 1.8));
}
`;

const PHOTO_VERT = /* glsl */ `
${COMMON}
${PORTRAIT}
in vec2 uv;
uniform mat4 viewMatrix, projectionMatrix;
out vec2 vUv; out vec3 vP;
void main() { vUv = uv; vP = onFace(uv, 0.); gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.); }
`;

const PHOTO_FRAG = /* glsl */ `
${COMMON}
${PORTRAIT}
${UNGRADE}
in vec2 vUv; in vec3 vP;
layout(location = 0) out vec4 o;
uniform sampler2D uPhoto;
uniform vec4 uHand;
uniform vec2 uFilm, uRes;
uniform float uShown, uUnder, uFade, uDisc;
uniform vec3 cameraPosition, uMoonAt;
/** Sharper than the usual blend of four pixels when a big screen shows the picture larger than it is. */
vec3 crisp(vec2 uv) {
  vec2 n = vec2(textureSize(uPhoto, 0)), x = uv * n, c = floor(x - .5) + .5, f = x - c, w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f), w = w1 + w2;
  vec2 a = (c - 1.) / n, b = (c + w2 / w) / n, d = (c + 2.) / n;
  vec3 s = texture(uPhoto, vec2(b.x, a.y)).rgb * w.x * w0.y + texture(uPhoto, vec2(a.x, b.y)).rgb * w0.x * w.y + texture(uPhoto, b).rgb * w.x * w.y + texture(uPhoto, vec2(d.x, b.y)).rgb * w3.x * w.y + texture(uPhoto, vec2(b.x, d.y)).rgb * w.x * w3.y;
  return clamp(s / (w.x * w0.y + w0.x * w.y + w.x * w.y + w3.x * w.y + w.x * w3.y), 0., 1.);
}
void main() {
  // first only its shape and its shadows, for the snow to settle on; then the whole of it
  float lit = risen(vUv, uShown), a = panel(1., vUv) * max(lit, risen(vUv, uUnder) * .97) * ends(vUv) * uFade;
  if (a < .004) discard;
  vec3 c = crisp(vUv), off = vP - uHand.xyz;
  c *= mix(vec3(.60, .66, .78), vec3(1.), lit);
  // the moon behind them bleeds a little around hair and shoulders, as bright things do
  float behind = smoothstep(uDisc * 1.2, uDisc * .8, acos(clamp(dot(normalize(vP - cameraPosition), uMoonAt), -1., 1.))), rim = exp(-max(panel(2., vUv) - .5, 0.) * 30.);
  c += (1. - c) * vec3(.50, .57, .68) * rim * behind * .55;
  // the visitor's hand carries a little light across it, and nothing else
  c *= 1. + vec3(.22, .17, .11) * exp(-dot(off, off) / (uPlace.w * uPlace.w * .022)) * uHand.w;
  o = vec4(ungrade(min(c, .985), uFilm, gl_FragCoord.xy / uRes - .5), a);
}
`;

/** Snow in the air gives way to whatever is nearer. Calling the picture near keeps every flake off the face. */
const CLEAR_FRAG = /* glsl */ `
${COMMON}
${PORTRAIT}
in vec2 vUv; in vec3 vP;
layout(location = 0) out vec4 o;
uniform float uShown, uFade;
void main() {
  if (panel(1., vUv) * risen(vUv, uShown) * smoothstep(.70, .60, vUv.y) * uFade < .55) discard;
  o = vec4(0., 0., 0., .3);
}
`;

/** Grains on a side, by how much the machine can draw. */
const SIDE = { high: 400, mid: 300, low: 200 } as const;

export class Likeness {
  readonly object = new THREE.Group();
  private fly!: Pass;
  private a!: THREE.WebGLRenderTarget;
  private b!: THREE.WebGLRenderTarget;
  private grains!: Uniforms;
  private photo!: Uniforms;
  private plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private hit = new THREE.Vector3();
  private right = new THREE.Vector3(1, 0, 0);
  private up = new THREE.Vector3(0, 1, 0);
  private film = new THREE.Vector2(0.42, 1);
  private hand = new THREE.Vector4(0, 0, 0, 0);
  private place = new THREE.Vector4();
  private seeded = false;

  async load(context: StageContext) {
    const [photo, map] = await Promise.all([context.texture("you.webp"), context.texture("you-map.webp")]);
    const side = SIDE[context.quality.tier], shared = context.shared;
    const portrait: Uniforms = { uMap: { value: map }, uPlace: { value: this.place }, uRight: { value: this.right }, uUp: { value: this.up } };
    const aim = new THREE.DataTexture(spots(map.image as CanvasImageSource & { width: number; height: number }, side), side, side, THREE.RGBAFormat, THREE.FloatType);
    aim.needsUpdate = true;
    const options: THREE.RenderTargetOptions = { count: 2, type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter };
    this.a = target(side, side, options);
    this.b = target(side, side, options);
    this.fly = new Pass(FLY, {
      ...portrait, uPos: { value: null }, uVel: { value: null }, uAim: { value: aim }, uDt: { value: 0 }, uTime: shared.uTime, uGather: { value: 0 }, uFury: { value: 5 }, uStill: { value: 0 },
      uGale: { value: new THREE.Vector3(9, -0.6, 3) }, uBox: { value: new THREE.Vector3(27, 11, 10) }, uHand: { value: this.hand },
    });
    const points = new THREE.BufferGeometry();
    points.setAttribute("position", new THREE.BufferAttribute(new Float32Array(side * side * 3), 3));
    this.grains = { ...shared, ...portrait, uPos: { value: null }, uAim: { value: aim }, uScale: { value: 900 }, uPhoto: { value: photo }, uGrain: { value: 0.0027 * Math.sqrt(300 / side) }, uShown: { value: 0 }, uFade: { value: 1 }, uDisc: { value: 0.05 }, uSide: { value: side } };
    this.photo = { ...portrait, uPhoto: { value: photo }, uHand: { value: this.hand }, uShown: this.grains.uShown, uUnder: { value: 0 }, uFade: this.grains.uFade, uDisc: this.grains.uDisc, uMoonAt: shared.uMoonAt, uRes: shared.uRes, uFilm: { value: this.film } };
    // the picture's own distance channel is left as it was, so the lens keeps seeing the snow behind
    const over: THREE.ShaderMaterialParameters = {
      glslVersion: THREE.GLSL3, transparent: true, depthWrite: false, blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    };
    const picture = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.RawShaderMaterial({ ...over, vertexShader: PHOTO_VERT, fragmentShader: PHOTO_FRAG, uniforms: this.photo, side: THREE.DoubleSide }));
    // three measures v from the bottom, the maps from the top
    const uv = picture.geometry.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    const snow = new THREE.Points(points, new THREE.RawShaderMaterial({ ...over, vertexShader: GRAIN_VERT, fragmentShader: GRAIN_FRAG, uniforms: this.grains }));
    const clear = new THREE.Mesh(picture.geometry, new THREE.RawShaderMaterial({ ...over, vertexShader: PHOTO_VERT, fragmentShader: CLEAR_FRAG, uniforms: this.photo, side: THREE.DoubleSide, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.ZeroFactor }));
    picture.renderOrder = 8;
    snow.renderOrder = 9;
    clear.renderOrder = 10;
    picture.frustumCulled = snow.frustumCulled = clear.frustumCulled = false;
    snow.onBeforeRender = (renderer, _scene, camera) => {
      const height = renderer.getRenderTarget()?.height ?? 900;
      this.grains.uScale.value = (height * camera.projectionMatrix.elements[5]) / 2;
    };
    this.object.add(picture, snow, clear);
    await this.fly.compile(context.renderer);
  }

  /** `gather` 0 to 1 calls the grains together, `shown` brings up the photograph. `seen` is where it is looked at from, `air` the light of this shot. */
  set(renderer: THREE.WebGLRenderer, frame: Frame, at: V3, width: number, gather: number, shown: number, seen: Pose, air: Partial<Air>, gale: V3, fury: number) {
    const { uniforms } = this.fly, dt = Math.min(frame.dt, 1 / 24), { pos, look } = seen, ahead = this.plane.normal;
    this.place.set(at[0], at[1], at[2], width);
    // parallel to the screen: a photograph seen at an angle is a different face
    ahead.set(look[0] - pos[0], look[1] - pos[1], look[2] - pos[2]).normalize();
    this.right.set(-ahead.z, 0, ahead.x).normalize();
    this.up.crossVectors(this.right, ahead);
    this.film.set(air.contrast ?? NIGHT.contrast, air.exposure ?? NIGHT.exposure);
    this.plane.setFromNormalAndCoplanarPoint(ahead.negate(), this.hit.set(at[0], at[1], at[2]));
    const push = frame.hand && !frame.still && frame.hand.ray.intersectPlane(this.plane, this.hit) ? frame.hand.live : 0;
    if (push > 0.01) this.hand.set(this.hit.x, this.hit.y, this.hit.z, push);
    else this.hand.w = 0;
    this.grains.uShown.value = shown;
    this.grains.uDisc.value = THREE.MathUtils.degToRad(air.moonSize ?? NIGHT.moonSize);
    this.photo.uUnder.value = smooth(0.5, 0.96, gather);
    uniforms.uGather.value = gather;
    uniforms.uFury.value = fury;
    (uniforms.uGale.value as THREE.Vector3).set(gale[0], gale[1], gale[2]);
    uniforms.uStill.value = frame.still ? 1 : 0;
    if (!this.seeded) {
      const color = new THREE.Color(), alpha = renderer.getClearAlpha();
      renderer.getClearColor(color);
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(this.a);
      renderer.clear(true, false, false);
      renderer.setClearColor(color, alpha);
      this.seeded = true;
    }
    uniforms.uPos.value = this.a.textures[0];
    uniforms.uVel.value = this.a.textures[1];
    uniforms.uDt.value = dt;
    this.fly.render(renderer, this.b);
    [this.a, this.b] = [this.b, this.a];
    this.grains.uPos.value = this.a.textures[0];
  }

  dispose() {
    this.a?.dispose();
    this.b?.dispose();
    this.fly?.dispose();
  }
}

/** A place in the picture for every grain: more where it is bright, none outside the outline, fewer towards the chest. */
function spots(image: CanvasImageSource & { width: number; height: number }, side: number) {
  const { width, height } = image, size = height, canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext("2d", { willReadFrequently: true })!;
  pen.drawImage(image, 0, 0);
  const { data } = pen.getImageData(0, 0, width, height), out = new Float32Array(side * side * 4), count = side * side;
  const read = (panel: number, x: number, y: number) => data[(y * width + panel * size + x) * 4] / 255, fract = (n: number) => n - Math.floor(n);
  let seed = 20261222, n = 0;
  const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  // a sequence that fills the square evenly instead of at random, so skin looks smooth and not grainy
  for (let i = 1; n < count; i++) {
    const u = fract(0.5 + i * 0.8191725134), v = fract(0.5 + i * 0.6710436067), w = fract(0.5 + i * 0.5497004779), x = (u * size) | 0, y = (v * size) | 0;
    if (i < count * 60 && read(1, x, y) < 0.4) continue;
    const chest = 1 - Math.min(1, Math.max(0, (v - 0.60) / 0.34));
    if (i < count * 60 && w > (0.05 + 1.15 * read(0, x, y)) * (0.10 + 0.90 * chest * chest)) continue;
    // the face first, from the eyes outwards; the shoulders last
    const turn = Math.min(1, Math.hypot(u - 0.49, (v - 0.3) * 0.9) * 1.5) * 0.7 + random() * 0.3;
    out.set([u + (random() - 0.5) * 0.0022, v + (random() - 0.5) * 0.0022, turn, random()], n++ * 4);
  }
  return out;
}
