/**
 * Image maths on plain RGBA arrays. Isomorphic: browser ImageData, sharp raw buffers and
 * hand-built test images all fit the Raster shape.
 */
import { luma, rgbToLab, type Lab } from './color';

export interface Raster {
  width: number;
  height: number;
  /** RGBA, 4 bytes per pixel, row-major. */
  data: Uint8ClampedArray | Uint8Array;
}

export interface Point {
  x: number;
  y: number;
}

export type Polygon = Point[];

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Gray {
  width: number;
  height: number;
  data: Float32Array;
}

export function toGray(r: Raster): Gray {
  const out = new Float32Array(r.width * r.height);
  for (let i = 0, p = 0; i < out.length; i++, p += 4) out[i] = luma(r.data[p], r.data[p + 1], r.data[p + 2]);
  return { width: r.width, height: r.height, data: out };
}

/** Bilinear resample of a region of a grey image (whole image when rect is omitted). */
export function resampleGray(src: Gray, width: number, height: number, rect?: Rect): Gray {
  const rx = rect?.x ?? 0;
  const ry = rect?.y ?? 0;
  const rw = rect?.width ?? src.width;
  const rh = rect?.height ?? src.height;
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const sy = Math.min(src.height - 1, Math.max(0, ry + ((y + 0.5) * rh) / height - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(src.height - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < width; x++) {
      const sx = Math.min(src.width - 1, Math.max(0, rx + ((x + 0.5) * rw) / width - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(src.width - 1, x0 + 1);
      const fx = sx - x0;
      const top = src.data[y0 * src.width + x0] * (1 - fx) + src.data[y0 * src.width + x1] * fx;
      const bottom = src.data[y1 * src.width + x0] * (1 - fx) + src.data[y1 * src.width + x1] * fx;
      out[y * width + x] = top * (1 - fy) + bottom * fy;
    }
  }
  return { width, height, data: out };
}

/** Variance of the 4-neighbour Laplacian: a standard, cheap sharpness measure. */
export function laplacianVariance(g: Gray): number {
  const { width: w, height: h, data } = g;
  if (w < 3 || h < 3) return 0;
  let sum = 0;
  let sumSq = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = data[i - w] + data[i + w] + data[i - 1] + data[i + 1] - 4 * data[i];
      sum += lap;
      sumSq += lap * lap;
      n++;
    }
  }
  const m = sum / n;
  return sumSq / n - m * m;
}

/**
 * Mean structural similarity (Wang et al., 2004) over 8x8 windows with stride 4.
 * Both images must have the same size.
 */
export function ssim(a: Gray, b: Gray): number {
  if (a.width !== b.width || a.height !== b.height) throw new Error('ssim: images differ in size');
  const C1 = (0.01 * 255) ** 2;
  const C2 = (0.03 * 255) ** 2;
  const win = 8;
  const stride = 4;
  let total = 0;
  let count = 0;
  for (let y = 0; y + win <= a.height; y += stride) {
    for (let x = 0; x + win <= a.width; x += stride) {
      let ma = 0;
      let mb = 0;
      for (let j = 0; j < win; j++) {
        for (let i = 0; i < win; i++) {
          const k = (y + j) * a.width + x + i;
          ma += a.data[k];
          mb += b.data[k];
        }
      }
      const n = win * win;
      ma /= n;
      mb /= n;
      let va = 0;
      let vb = 0;
      let cov = 0;
      for (let j = 0; j < win; j++) {
        for (let i = 0; i < win; i++) {
          const k = (y + j) * a.width + x + i;
          const da = a.data[k] - ma;
          const db = b.data[k] - mb;
          va += da * da;
          vb += db * db;
          cov += da * db;
        }
      }
      va /= n - 1;
      vb /= n - 1;
      cov /= n - 1;
      total += ((2 * ma * mb + C1) * (2 * cov + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2));
      count++;
    }
  }
  return count === 0 ? 1 : total / count;
}

/** Share of pixels whose gradient magnitude exceeds a threshold: a texture / pattern energy measure. */
export function edgeDensity(g: Gray, inside?: (x: number, y: number) => boolean, threshold = 24): number {
  const { width: w, height: h, data } = g;
  let edges = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      if (inside && !inside(x, y)) continue;
      const i = y * w + x;
      const gx = data[i + 1] - data[i - 1];
      const gy = data[i + w] - data[i - w];
      if (Math.hypot(gx, gy) > threshold) edges++;
      n++;
    }
  }
  return n === 0 ? 0 : edges / n;
}

export function pixelLab(r: Raster, x: number, y: number): Lab {
  const px = Math.min(r.width - 1, Math.max(0, Math.round(x)));
  const py = Math.min(r.height - 1, Math.max(0, Math.round(y)));
  const p = (py * r.width + px) * 4;
  return rgbToLab(r.data[p], r.data[p + 1], r.data[p + 2]);
}

/** Lab samples on a regular grid, keeping the points the predicate accepts. */
export function sampleLab(r: Raster, accept: (x: number, y: number) => boolean, maxSamples = 2500): Lab[] {
  const step = Math.max(1, Math.floor(Math.sqrt((r.width * r.height) / maxSamples)));
  const out: Lab[] = [];
  for (let y = Math.floor(step / 2); y < r.height; y += step) {
    for (let x = Math.floor(step / 2); x < r.width; x += step) {
      if (accept(x, y)) out.push(pixelLab(r, x, y));
    }
  }
  return out;
}

export function lumaStats(r: Raster, accept?: (x: number, y: number) => boolean, maxSamples = 4000) {
  const step = Math.max(1, Math.floor(Math.sqrt((r.width * r.height) / maxSamples)));
  const values: number[] = [];
  for (let y = 0; y < r.height; y += step) {
    for (let x = 0; x < r.width; x += step) {
      if (accept && !accept(x, y)) continue;
      const p = (y * r.width + x) * 4;
      values.push(luma(r.data[p], r.data[p + 1], r.data[p + 2]));
    }
  }
  values.sort((a, b) => a - b);
  const pick = (q: number) => (values.length ? values[Math.min(values.length - 1, Math.floor(q * values.length))] : 0);
  const avg = values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0;
  return { mean: avg, p5: pick(0.05), p95: pick(0.95), samples: values.length };
}

export function pointInPolygon(p: Point, poly: Polygon): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function polygonCentroid(poly: Polygon): Point {
  const sx = poly.reduce((s, p) => s + p.x, 0);
  const sy = poly.reduce((s, p) => s + p.y, 0);
  return { x: sx / poly.length, y: sy / poly.length };
}

/** Scales a polygon about its centroid (factor < 1 shrinks it, keeping clear of edges). */
export function scalePolygon(poly: Polygon, factor: number): Polygon {
  const c = polygonCentroid(poly);
  return poly.map((p) => ({ x: c.x + (p.x - c.x) * factor, y: c.y + (p.y - c.y) * factor }));
}

export function polygonBounds(poly: Polygon): Rect {
  const xs = poly.map((p) => p.x);
  const ys = poly.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

export function clampRect(r: Rect, width: number, height: number): Rect {
  const x = Math.max(0, Math.min(width - 1, r.x));
  const y = Math.max(0, Math.min(height - 1, r.y));
  return {
    x,
    y,
    width: Math.max(1, Math.min(width - x, r.width)),
    height: Math.max(1, Math.min(height - y, r.height)),
  };
}

/** Builds a solid-colour raster, handy for tests and placeholders. */
export function solidRaster(width: number, height: number, rgb: [number, number, number]): Raster {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = rgb[0];
    data[i + 1] = rgb[1];
    data[i + 2] = rgb[2];
    data[i + 3] = 255;
  }
  return { width, height, data };
}

export function fillRect(r: Raster, rect: Rect, rgb: [number, number, number]): void {
  // Round first: typed arrays silently ignore writes at fractional indices.
  const x0 = Math.max(0, Math.round(rect.x));
  const y0 = Math.max(0, Math.round(rect.y));
  const x1 = Math.min(r.width, Math.round(rect.x + rect.width));
  const y1 = Math.min(r.height, Math.round(rect.y + rect.height));
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const p = (y * r.width + x) * 4;
      r.data[p] = rgb[0];
      r.data[p + 1] = rgb[1];
      r.data[p + 2] = rgb[2];
      r.data[p + 3] = 255;
    }
  }
}
