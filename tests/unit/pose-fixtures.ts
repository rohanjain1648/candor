import type { Landmark } from '@/lib/pose';

/**
 * A person 1.7 m tall standing square to the camera in a 900 x 1200 frame, arms relaxed a
 * little away from the body. Positions follow average adult proportions, in normalised
 * image coordinates (the person's left side appears on the image's right).
 */
export const FRAME = { width: 900, height: 1200 };

type Pt = [number, number];
const BASE: Record<number, Pt> = {
  0: [0.5, 0.157],
  1: [0.51, 0.146],
  2: [0.52, 0.147],
  3: [0.53, 0.146],
  4: [0.49, 0.146],
  5: [0.48, 0.147],
  6: [0.47, 0.146],
  7: [0.547, 0.15],
  8: [0.453, 0.15],
  9: [0.516, 0.171],
  10: [0.484, 0.171],
  11: [0.619, 0.246],
  12: [0.381, 0.246],
  13: [0.651, 0.4],
  14: [0.349, 0.4],
  15: [0.676, 0.514],
  16: [0.324, 0.514],
  17: [0.68, 0.53],
  18: [0.32, 0.53],
  19: [0.675, 0.535],
  20: [0.325, 0.535],
  21: [0.67, 0.525],
  22: [0.33, 0.525],
  23: [0.557, 0.477],
  24: [0.443, 0.477],
  25: [0.557, 0.674],
  26: [0.443, 0.674],
  27: [0.557, 0.868],
  28: [0.443, 0.868],
  29: [0.555, 0.878],
  30: [0.445, 0.878],
  31: [0.565, 0.89],
  32: [0.435, 0.89],
};

export interface PoseOptions {
  dx?: number;
  dy?: number;
  scale?: number;
  visibility?: number;
  override?: Record<number, Partial<Landmark>>;
}

export function standingPose(opts: PoseOptions = {}): Landmark[] {
  const { dx = 0, dy = 0, scale = 1, visibility = 0.98, override = {} } = opts;
  return Array.from({ length: 33 }, (_, i) => {
    const [x, y] = BASE[i];
    const lm: Landmark = { x: 0.5 + (x - 0.5) * scale + dx, y: 0.5 + (y - 0.5) * scale + dy, z: 0, visibility };
    return { ...lm, ...override[i] };
  });
}
