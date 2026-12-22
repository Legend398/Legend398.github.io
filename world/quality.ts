export type Tier = "high" | "mid" | "low";

export type Quality = {
  tier: Tier;
  field: number;
  light: number;
  trail: number;
  steps: number;
  lampSteps: number;
  segments: number;
  ridge: [number, number];
  dust: number;
  grains: number;
  flakes: number;
  lens: boolean;
  samples: number;
  bloom: number;
  /** Pixels drawn per frame, at most, and the sharpest scale worth drawing at. */
  pixels: number;
  maxDpr: number;
};

const TIERS: Record<Tier, Omit<Quality, "tier">> = {
  high: { field: 1024, light: 768, trail: 512, steps: 34, lampSteps: 14, segments: 420, ridge: [512, 192], dust: 60000, grains: 208, flakes: 8000, lens: true, samples: 4, bloom: 6, pixels: 2.6e6, maxDpr: 2 },
  mid: { field: 1024, light: 512, trail: 384, steps: 28, lampSteps: 10, segments: 320, ridge: [384, 144], dust: 30000, grains: 144, flakes: 4500, lens: true, samples: 0, bloom: 6, pixels: 1.5e6, maxDpr: 2 },
  low: { field: 768, light: 384, trail: 256, steps: 24, lampSteps: 8, segments: 224, ridge: [256, 96], dust: 12000, grains: 88, flakes: 2000, lens: false, samples: 0, bloom: 5, pixels: 0.72e6, maxDpr: 1.5 },
};

export const quality = (tier: Tier): Quality => ({ tier, ...TIERS[tier] });

/** Software renderers can draw the world, but not at a speed anyone should have to sit through. */
export function isSoftware(gl: WebGL2RenderingContext) {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  return /swiftshader|llvmpipe|softpipe|software|microsoft basic render/i.test(name);
}

/** Browsers hide or round what they say about the hardware, so this is only where to start. The frame times decide the rest. */
export const firstTier = (): Tier => (matchMedia("(pointer: coarse)").matches ? "low" : "mid");
