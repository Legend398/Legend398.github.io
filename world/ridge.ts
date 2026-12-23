import * as THREE from "three";
import { COMMON, SKY } from "./glsl";
import { Pass, target, type Uniforms } from "./passes";
import { FOG } from "./terrain";

/** The Dhauladhar range, from open elevation data. 58 km wide, 30 km deep. */
export const RIDGE = { width: 330, depth: 168, near: -112, height: 40, base: -4.5, texW: 1024, texH: 384 };

const DECODE = /* glsl */ `
${COMMON}
in vec2 vUv; out vec4 o;
uniform sampler2D uSrc;
uniform vec3 uSize; // width, depth, height
float H(ivec2 c) { c = clamp(c, ivec2(0), ivec2(${RIDGE.texW - 1}, ${RIDGE.texH - 1})); vec3 t = texelFetch(uSrc, c, 0).rgb * 255.; return (floor(t.r + .5) * 256. + floor(t.g + .5)) / 65535.; }
void main() {
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec2 cell = uSize.xy / vec2(${RIDGE.texW}., ${RIDGE.texH}.);
  float gx = (H(c + ivec2(1, 0)) - H(c - ivec2(1, 0))) * uSize.z / (2. * cell.x);
  float gz = (H(c + ivec2(0, 1)) - H(c - ivec2(0, 1))) * uSize.z / (2. * cell.y);
  o = vec4(H(c), gx, gz, texelFetch(uSrc, c, 0).b);
}
`;

const SHADOW = /* glsl */ `
${COMMON}
in vec2 vUv; out vec4 o;
uniform sampler2D uRidge;
uniform vec3 uSize;
uniform vec3 uMoonDir;
void main() {
  float h0 = texture(uRidge, vUv).r * uSize.z;
  vec2 dir = uMoonDir.xz; float len = max(length(dir), 1e-4); dir /= len;
  float rise = uMoonDir.y / len, j = ign(gl_FragCoord.xy), s = 1.;
  for (int i = 0; i < 28; i++) {
    float f = (float(i) + .3 + .7 * j) / 28.;
    float t = f * f * 90. + .4;
    vec2 q = vUv + vec2(dir.x, -dir.y) * t / uSize.xy;
    if (q.x < 0. || q.y < 0. || q.x > 1. || q.y > 1.) break;
    s = min(s, .5 + (h0 + .1 + rise * t - texture(uRidge, q).r * uSize.z) / (.05 * t + .25));
    if (s <= 0.) break;
  }
  o = vec4(sat(s));
}
`;

const VERT = /* glsl */ `
${COMMON}
in vec3 position; in vec2 uv;
uniform mat4 viewMatrix, projectionMatrix;
uniform vec2 uCarry;  // the range is far away, so it moves with the camera almost completely
uniform sampler2D uRidge;
uniform vec3 uSize;
uniform vec3 uPlace; // z of near edge, base height
uniform float uWide;  // drawn out sideways, for screens that would see past its ends
out vec3 vP; out vec2 vUv;
void main() {
  vUv = uv;
  float h = textureLod(uRidge, uv, 0.).r;
  vP = vec3((uv.x - .5) * uSize.x * uWide + uCarry.x, uPlace.y + h * uSize.z, uPlace.x - uv.y * uSize.y + uCarry.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.);
}
`;

const FRAG = /* glsl */ `
${COMMON}
${SKY}
${FOG}
in vec3 vP; in vec2 vUv;
layout(location = 0) out vec4 o;
uniform vec3 cameraPosition;
uniform vec3 uAmbient;
uniform sampler2D uRidge, uRidgeShadow;
uniform vec3 uSunCol;
void main() {
  vec4 t = texture(uRidge, vUv);
  vec3 N = normalize(vec3(-t.y, 1., t.z));
  float rough = fbm(vP.xz * 1.7) - .5;
  float alt = t.r + rough * .05;
  // snow holds on gentle, high ground; steep faces stay rock
  float hold = smoothstep(.30, .62, N.y + rough * .16 + (alt - .45) * .30);
  float snow = smoothstep(.10, .42, alt) * mix(.30, 1., hold);
  vec3 rock = vec3(.075, .088, .115) * (.75 + rough);
  vec3 albedo = mix(rock, vec3(.88, .92, .97), snow);
  float shadow = texture(uRidgeShadow, vUv).r * sunlit(vP);
  float diff = sat((dot(N, uMoonDir) + .06) / 1.06) * shadow;
  float ao = pow(t.a * 1.45, 1.9);
  vec3 side = normalize(vec3(uMoonDir.x * .9 - .35, .55, .75));
  vec3 fill = mix(uHorizon * .5, uAmbient, sat(N.y * .5 + .5)) * (.18 + 1.25 * pow(sat(dot(N, side)), 1.6));
  // the first sun on the peaks has come through more air than the sun on the plain
  vec3 sun = uMoonCol * (uDawn.w > 0. ? vec3(1.12, .90, .72) : vec3(1.));
  vec3 c = albedo * (sun * diff * 1.05 + fill * ao);
  // crest light when the moon is behind
  vec3 V = normalize(cameraPosition - vP);
  float rim = pow(1. - sat(dot(N, V)), 4.) * pow(sat(dot(-V, uMoonDir)), 6.);
  c += uMoonCol * rim * snow * .5 * smoothstep(.45, .8, t.r);
  o = vec4(airlight(c, vP, cameraPosition), distance(vP, cameraPosition));
}
`;

export class Ridge {
  readonly mesh: THREE.Mesh;
  private data = target(RIDGE.texW, RIDGE.texH, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 });
  private shadow = target(512, 192, { type: THREE.UnsignedByteType });
  private decode: Pass;
  private shadowPass: Pass;
  /** Where the range has been carried to, x and z. */
  readonly carry = new THREE.Vector2();
  readonly wide = { value: 1 };
  private lastDir = new THREE.Vector3();
  private ready = false;

  constructor(source: THREE.Texture, shared: Uniforms, segments: [number, number]) {
    const uSize = { value: new THREE.Vector3(RIDGE.width, RIDGE.depth, RIDGE.height) };
    this.decode = new Pass(DECODE, { uSrc: { value: source }, uSize });
    this.shadowPass = new Pass(SHADOW, { uRidge: { value: this.data.texture }, uSize, uMoonDir: shared.uMoonDir });
    const geometry = new THREE.PlaneGeometry(1, 1, segments[0], segments[1]);
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: VERT,
        fragmentShader: FRAG,
        side: THREE.DoubleSide,
        uniforms: {
          ...shared,
          uSize,
          uCarry: { value: this.carry },
          uWide: this.wide,
          uPlace: { value: new THREE.Vector3(RIDGE.near, RIDGE.base, 0) },
          uRidge: { value: this.data.texture },
          uRidgeShadow: { value: this.shadow.texture },
        },
      }),
    );
    this.mesh.frustumCulled = false;
  }

  render(renderer: THREE.WebGLRenderer, moonDir: THREE.Vector3) {
    if (!this.ready) {
      this.decode.render(renderer, this.data);
      this.ready = true;
    }
    if (this.lastDir.distanceToSquared(moonDir) > 1e-6) {
      this.shadowPass.render(renderer, this.shadow);
      this.lastDir.copy(moonDir);
    }
  }
}
