import { deltaE76, type Lab } from './color';

export function mean(values: readonly number[]): number {
  if (values.length === 0) return NaN;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

/** Linear-interpolated percentile, p in [0, 100]. */
export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((x, y) => x - y);
  const rank = (Math.min(100, Math.max(0, p)) / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
}

export const median = (values: readonly number[]) => percentile(values, 50);

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Piecewise-linear interpolation through (x, y) points sorted by x. */
export function interpolate(x: number, points: ReadonlyArray<readonly [number, number]>): number {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i];
    if (x <= x1) {
      const [x0, y0] = points[i - 1];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return points[points.length - 1][1];
}

/** Small deterministic PRNG (mulberry32) so clustering is reproducible in tests and in the UI. */
export function seededRandom(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export interface ColorCluster {
  lab: Lab;
  /** Share of the sampled pixels in this cluster, 0..1. */
  weight: number;
}

/**
 * k-means in CIELAB with k-means++ seeding. Returns clusters sorted by weight, largest first.
 * Lab is close enough to perceptually uniform for picking a garment's dominant colours.
 */
export function kmeansLab(pixels: readonly Lab[], k: number, iterations = 12, seed = 7): ColorCluster[] {
  if (pixels.length === 0) return [];
  const kk = Math.min(k, pixels.length);
  const rand = seededRandom(seed);

  const centers: Lab[] = [pixels[Math.floor(rand() * pixels.length)]];
  while (centers.length < kk) {
    const d2 = pixels.map((p) => Math.min(...centers.map((c) => deltaE76(p, c) ** 2)));
    const total = d2.reduce((s, v) => s + v, 0);
    if (total === 0) break;
    let pick = rand() * total;
    let index = 0;
    for (; index < d2.length - 1 && pick > d2[index]; index++) pick -= d2[index];
    centers.push(pixels[index]);
  }

  const assignment = new Int32Array(pixels.length);
  for (let iter = 0; iter < iterations; iter++) {
    let moved = false;
    for (let i = 0; i < pixels.length; i++) {
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < centers.length; c++) {
        const d = deltaE76(pixels[i], centers[c]);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      if (assignment[i] !== best) moved = true;
      assignment[i] = best;
    }
    const sums = centers.map(() => ({ L: 0, a: 0, b: 0, n: 0 }));
    for (let i = 0; i < pixels.length; i++) {
      const s = sums[assignment[i]];
      s.L += pixels[i].L;
      s.a += pixels[i].a;
      s.b += pixels[i].b;
      s.n++;
    }
    sums.forEach((s, c) => {
      if (s.n > 0) centers[c] = { L: s.L / s.n, a: s.a / s.n, b: s.b / s.n };
    });
    if (!moved && iter > 0) break;
  }

  const counts = new Array(centers.length).fill(0);
  for (let i = 0; i < pixels.length; i++) counts[assignment[i]]++;
  return centers
    .map((lab, c) => ({ lab, weight: counts[c] / pixels.length }))
    .filter((cluster) => cluster.weight > 0)
    .sort((x, y) => y.weight - x.weight);
}
