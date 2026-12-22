import * as THREE from "three";

export type Uniforms = Record<string, THREE.IUniform>;

const VERT = /* glsl */ `
in vec3 position;
out vec2 vUv;
void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }
`;

const triangle = () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  return g;
};

/** A full-target shader pass. */
export class Pass {
  private static geometry: THREE.BufferGeometry | null = null;
  private static all = new Set<Pass>();
  private static camera = new THREE.Camera();
  readonly material: THREE.RawShaderMaterial;
  private scene = new THREE.Scene();

  constructor(fragmentShader: string, readonly uniforms: Uniforms, options: Partial<THREE.ShaderMaterialParameters> = {}) {
    Pass.geometry ??= triangle();
    this.material = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
      ...options,
    });
    const mesh = new THREE.Mesh(Pass.geometry, this.material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    Pass.all.add(this);
  }

  /** Resolves once the shader is linked. Browsers that can do this off the main thread will. */
  compile(renderer: THREE.WebGLRenderer) {
    return renderer.compileAsync(this.scene, Pass.camera);
  }

  static compileAll(renderer: THREE.WebGLRenderer) {
    return [...Pass.all].map((pass) => pass.compile(renderer));
  }

  render(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null) {
    renderer.setRenderTarget(target);
    renderer.render(this.scene, Pass.camera);
  }

  dispose() {
    Pass.all.delete(this);
    this.material.dispose();
  }
}

export function target(w: number, h: number, options: THREE.RenderTargetOptions = {}) {
  return new THREE.WebGLRenderTarget(w, h, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.ClampToEdgeWrapping,
    wrapT: THREE.ClampToEdgeWrapping,
    depthBuffer: false,
    stencilBuffer: false,
    generateMipmaps: false,
    colorSpace: THREE.NoColorSpace,
    ...options,
  });
}
