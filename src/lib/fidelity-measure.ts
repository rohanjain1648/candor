/**
 * Measurements for the fidelity check, computed on plain RGBA rasters plus pose landmarks.
 *
 * The dimensions follow recent virtual try-on evaluation work (OpenVTON-Bench, VTBench and
 * dimension-wise garment fidelity, 2025-26), which score garment colour, garment texture,
 * identity, pose and background separately instead of one realism number:
 *  - colour:     CIEDE2000 between the garment's palette and the palette where it sits on the body
 *  - pattern:    Lab histogram overlap plus edge-energy ratio at matched physical scale
 *  - identity:   SSIM of the face, normalised for exposure
 *  - pose:       landmark drift after removing translation and scale
 *  - background: CIEDE2000 between the photo and the result outside the person
 */
import { chroma, deltaE2000, deltaE76, labToHex, type Lab } from './color';
import { bodyPoints, faceBox, garmentRegions, personBox, visible, type GarmentRegion, type Landmark } from './pose';
import {
  clampRect,
  edgeDensity,
  pixelLab,
  pointInPolygon,
  resampleGray,
  sampleLab,
  ssim,
  toGray,
  type Gray,
  type Polygon,
  type Raster,
  type Rect,
} from './raster';
import { kmeansLab, median, type ColorCluster } from './stats';

export interface ColorSignature {
  palette: ColorCluster[];
  /** Normalised Lab histogram (4 x 6 x 6 bins). */
  hist: number[];
  /** Edge density at a fixed physical scale. */
  edge: number;
  swatch: string;
  samples: number;
}

export interface GarmentSignature extends ColorSignature {
  /** Share of the product photo covered by the garment. */
  coverage: number;
  /** Garment bounding box in pixels, used as its physical scale. */
  bounds: Rect;
}

const HIST_L = 4;
const HIST_AB = 6;
const AB_RANGE = 60;

export function labHistogram(pixels: readonly Lab[]): number[] {
  const hist = new Array(HIST_L * HIST_AB * HIST_AB).fill(0);
  if (pixels.length === 0) return hist;
  const bin = (v: number, lo: number, hi: number, n: number) =>
    Math.min(n - 1, Math.max(0, Math.floor(((v - lo) / (hi - lo)) * n)));
  for (const p of pixels) {
    const l = bin(p.L, 0, 100, HIST_L);
    const a = bin(p.a, -AB_RANGE, AB_RANGE, HIST_AB);
    const b = bin(p.b, -AB_RANGE, AB_RANGE, HIST_AB);
    hist[(l * HIST_AB + a) * HIST_AB + b]++;
  }
  return hist.map((v) => v / pixels.length);
}

export function histogramIntersection(h1: readonly number[], h2: readonly number[]): number {
  let sum = 0;
  for (let i = 0; i < h1.length; i++) sum += Math.min(h1[i], h2[i]);
  return sum;
}

/** Grey image of a rectangle, resampled so that `scaleRefPx` source pixels become 256 pixels. */
function scaledRegion(gray: Gray, rect: Rect, scaleRefPx: number): { g: Gray; sx: number; sy: number } {
  const factor = 256 / Math.max(1, scaleRefPx);
  const width = Math.max(8, Math.round(rect.width * factor));
  const height = Math.max(8, Math.round(rect.height * factor));
  return { g: resampleGray(gray, width, height, rect), sx: rect.width / width, sy: rect.height / height };
}

const PRODUCT_BORDER = 0.03;
const MANNEQUIN_MAX_SHARE = 0.35;
const isMannequinLike = (p: Lab) => p.L > 78 && chroma(p) < 8;

/** Per-channel median: a swatch that represents the cloth, not its shadow side or highlights. */
export function medianLab(pixels: readonly Lab[]): Lab {
  return { L: median(pixels.map((p) => p.L)), a: median(pixels.map((p) => p.a)), b: median(pixels.map((p) => p.b)) };
}

/** Dominant colours and texture of a garment product photo on a plain background. */
export function analyzeGarment(r: Raster): GarmentSignature {
  const bw = Math.max(2, Math.round(r.width * PRODUCT_BORDER));
  const bh = Math.max(2, Math.round(r.height * PRODUCT_BORDER));
  const inBorder = (x: number, y: number) => x < bw || y < bh || x >= r.width - bw || y >= r.height - bh;

  const border = sampleLab(r, inBorder, 600);
  const bg: Lab = { L: median(border.map((p) => p.L)), a: median(border.map((p) => p.a)), b: median(border.map((p) => p.b)) };
  const noise = border.length ? border.reduce((s, p) => s + deltaE76(p, bg), 0) / border.length : 0;
  const threshold = Math.max(5, noise * 3 + 2);
  let isGarment = (x: number, y: number) => !inBorder(x, y) && deltaE76(pixelLab(r, x, y), bg) > threshold;

  let pixels = sampleLab(r, isGarment, 3000);
  const all = sampleLab(r, (x, y) => !inBorder(x, y), 3000);
  let coverage = all.length ? pixels.length / all.length : 0;
  if (coverage < 0.03) {
    // The garment is nearly the background colour (white on white): fall back to the centre.
    isGarment = (x, y) => x > r.width * 0.3 && x < r.width * 0.7 && y > r.height * 0.25 && y < r.height * 0.75;
    pixels = sampleLab(r, isGarment, 3000);
    coverage = 0.16;
  } else {
    // A ghost mannequin, dress form or white lining showing through a coloured garment is not
    // the garment. Drop light near-neutral pixels when they are a minority; a white garment
    // keeps them because there they are the majority.
    const share = pixels.filter(isMannequinLike).length / Math.max(1, pixels.length);
    if (share > 0 && share < MANNEQUIN_MAX_SHARE) {
      const base = isGarment;
      isGarment = (x, y) => base(x, y) && !isMannequinLike(pixelLab(r, x, y));
      pixels = pixels.filter((p) => !isMannequinLike(p));
      coverage *= 1 - share;
    }
  }

  // Bounds of the garment, from a coarse grid.
  let minX = r.width;
  let minY = r.height;
  let maxX = 0;
  let maxY = 0;
  const step = Math.max(2, Math.round(Math.min(r.width, r.height) / 120));
  for (let y = 0; y < r.height; y += step) {
    for (let x = 0; x < r.width; x += step) {
      if (!isGarment(x, y)) continue;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  const bounds = clampRect({ x: minX, y: minY, width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY) }, r.width, r.height);

  const { g, sx, sy } = scaledRegion(toGray(r), bounds, bounds.height);
  const edge = edgeDensity(g, (x, y) => isGarment(bounds.x + x * sx, bounds.y + y * sy));
  const palette = kmeansLab(pixels, 3);
  return {
    palette,
    hist: labHistogram(pixels),
    edge,
    swatch: pixels.length ? labToHex(medianLab(pixels)) : '#888888',
    samples: pixels.length,
    coverage,
    bounds,
  };
}

/** The garment's physical length on the body, in pixels, to match the product photo's scale. */
export function bodyScale(pose: Landmark[], frame: { width: number; height: number }, kind: GarmentRegion): number {
  const b = bodyPoints(pose, frame);
  switch (kind) {
    case 'dress':
      return Math.max(b.torsoLength * 1.9, (b.lk.y + b.rk.y) / 2 - b.shoulderMid.y);
    case 'bottom':
      return Math.max(b.torsoLength * 1.6, (b.la.y + b.ra.y) / 2 - b.hipMid.y);
    case 'outerwear':
      return b.torsoLength * 1.15;
    default:
      return b.torsoLength;
  }
}

/** Colours and texture where the garment sits in the try-on result. */
export function analyzeRegion(r: Raster, polygons: Polygon[], scaleRefPx: number): ColorSignature {
  const inside = (x: number, y: number) => polygons.some((poly) => pointInPolygon({ x, y }, poly));
  const pixels = sampleLab(r, inside, 3000);
  const xs = polygons.flat().map((p) => p.x);
  const ys = polygons.flat().map((p) => p.y);
  const rect = clampRect(
    { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) },
    r.width,
    r.height,
  );
  const { g, sx, sy } = scaledRegion(toGray(r), rect, scaleRefPx);
  const edge = edgeDensity(g, (x, y) => inside(rect.x + x * sx, rect.y + y * sy));
  const palette = kmeansLab(pixels, 3);
  return { palette, hist: labHistogram(pixels), edge, swatch: pixels.length ? labToHex(medianLab(pixels)) : '#888888', samples: pixels.length };
}

export interface PaletteComparison {
  /** Weighted CIEDE2000 (kL = 2) between garment and result palettes. */
  deltaE: number;
  /** Share of the measured region whose colour belongs to the garment (within ΔE 18: a darker or
   *  duller shade still counts as the garment; skin, a white tee or the background don't). */
  coverage: number;
  /** Main colour: the garment's largest cluster and its closest match in the result. */
  main: { garment: Lab; result: Lab; dL: number; dC: number; deltaE: number };
}

const COVERAGE_DELTA_E = 18;

export function comparePalettes(garment: readonly ColorCluster[], result: readonly ColorCluster[]): PaletteComparison | null {
  if (garment.length === 0 || result.length === 0) return null;
  const d = (x: Lab, y: Lab) => deltaE2000(x, y, 2, 1, 1);
  const nearest = (lab: Lab, set: readonly ColorCluster[]) =>
    set.reduce((best, c) => (d(lab, c.lab) < d(lab, best.lab) ? c : best), set[0]);
  // Forward: do the garment's colours appear where it sits? Backward: is what sits there the
  // garment's colour? Backward counts more, so a render that only partly covers the body (or
  // misses it) can't pass on a few matching pixels.
  const forward = garment.reduce((s, c) => s + c.weight * d(c.lab, nearest(c.lab, result).lab), 0);
  const backward = result.reduce((s, c) => s + c.weight * d(c.lab, nearest(c.lab, garment).lab), 0);
  const coverage = result.reduce((s, c) => s + (d(c.lab, nearest(c.lab, garment).lab) <= COVERAGE_DELTA_E ? c.weight : 0), 0);
  const main = garment[0].lab;
  const match = nearest(main, result).lab;
  return {
    deltaE: 0.4 * forward + 0.6 * backward,
    coverage,
    main: {
      garment: main,
      result: match,
      dL: match.L - main.L,
      dC: Math.hypot(match.a, match.b) - Math.hypot(main.a, main.b),
      deltaE: d(main, match),
    },
  };
}

/** SSIM between the face in the photo and in the result, after normalising exposure. */
export function faceSimilarity(person: Raster, personPose: Landmark[], result: Raster, resultPose: Landmark[]): number | null {
  const a = faceBox(personPose, person);
  const b = faceBox(resultPose, result);
  if (!a || !b) return null;
  const crop = (r: Raster, rect: Rect) => normalise(resampleGray(toGray(r), 64, 64, clampRect(rect, r.width, r.height)));
  return ssim(crop(person, a), crop(result, b));
}

function normalise(g: Gray): Gray {
  const n = g.data.length;
  let m = 0;
  for (let i = 0; i < n; i++) m += g.data[i];
  m /= n;
  let v = 0;
  for (let i = 0; i < n; i++) v += (g.data[i] - m) ** 2;
  const sd = Math.sqrt(v / n) || 1;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.min(255, Math.max(0, 128 + 40 * ((g.data[i] - m) / sd)));
  return { width: g.width, height: g.height, data: out };
}

const POSE_POINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

/** Mean landmark displacement after aligning translation and scale, in units of body size. */
export function poseDrift(personPose: Landmark[], resultPose: Landmark[], aspect = 1): number | null {
  const pairs = POSE_POINTS.filter((i) => visible(personPose[i], 0.6) && visible(resultPose[i], 0.6)).map((i) => [
    { x: personPose[i].x * aspect, y: personPose[i].y },
    { x: resultPose[i].x * aspect, y: resultPose[i].y },
  ]);
  if (pairs.length < 4) return null;
  const centre = (pts: { x: number; y: number }[]) => ({
    x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
    y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
  });
  const norm = (pts: { x: number; y: number }[]) => {
    const c = centre(pts);
    const centred = pts.map((p) => ({ x: p.x - c.x, y: p.y - c.y }));
    const rms = Math.sqrt(centred.reduce((s, p) => s + p.x * p.x + p.y * p.y, 0) / centred.length) || 1;
    return centred.map((p) => ({ x: p.x / rms, y: p.y / rms }));
  };
  const a = norm(pairs.map(([p]) => p));
  const b = norm(pairs.map(([, q]) => q));
  return a.reduce((s, p, i) => s + Math.hypot(p.x - b[i].x, p.y - b[i].y), 0) / a.length;
}

/** Mean CIEDE2000 between photo and result away from the person. Null when the framing differs. */
export function backgroundDelta(person: Raster, personPose: Landmark[], result: Raster): number | null {
  const arP = person.width / person.height;
  const arR = result.width / result.height;
  if (Math.abs(arP - arR) > 0.02) return null;
  const box = personBox(personPose, person);
  const values: number[] = [];
  const cols = 24;
  const rows = 36;
  for (let j = 1; j < rows; j++) {
    for (let i = 1; i < cols; i++) {
      const nx = i / cols;
      const ny = j / rows;
      const px = nx * person.width;
      const py = ny * person.height;
      if (px > box.x && px < box.x + box.width && py > box.y && py < box.y + box.height) continue;
      if (nx < 0.03 || nx > 0.97 || ny < 0.03 || ny > 0.97) continue;
      values.push(deltaE2000(pixelLab(person, px, py), pixelLab(result, nx * (result.width - 1), ny * (result.height - 1))));
    }
  }
  if (values.length < 12) return null;
  return median(values);
}

export interface FidelityMeasurements {
  kind: GarmentRegion;
  garment: Pick<ColorSignature, 'palette' | 'hist' | 'edge' | 'swatch'>;
  result: ColorSignature | null;
  faceSsim: number | null;
  poseDrift: number | null;
  backgroundDelta: number | null;
  resultSize: { width: number; height: number };
}

/** Runs every measurement for one try-on. Landmarks come from the browser's pose model. */
export function measureTryOn(input: {
  kind: GarmentRegion;
  garment: Pick<ColorSignature, 'palette' | 'hist' | 'edge' | 'swatch'>;
  person: Raster;
  personPose: Landmark[] | null;
  result: Raster;
  resultPose: Landmark[] | null;
}): FidelityMeasurements {
  const { kind, garment, person, personPose, result, resultPose } = input;
  let region: ColorSignature | null = null;
  if (resultPose) {
    const polygons = garmentRegions(bodyPoints(resultPose, result), kind);
    region = analyzeRegion(result, polygons, bodyScale(resultPose, result, kind));
  }
  return {
    kind,
    garment,
    result: region,
    faceSsim: personPose && resultPose ? faceSimilarity(person, personPose, result, resultPose) : null,
    poseDrift: personPose && resultPose ? poseDrift(personPose, resultPose, result.width / result.height) : null,
    backgroundDelta: personPose ? backgroundDelta(person, personPose, result) : null,
    resultSize: { width: result.width, height: result.height },
  };
}
