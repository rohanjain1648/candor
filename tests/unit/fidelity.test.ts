import { describe, expect, it } from 'vitest';
import { hexToLab, rgbToLab } from '@/lib/color';
import {
  analyzeGarment,
  analyzeRegion,
  backgroundDelta,
  comparePalettes,
  labHistogram,
  measureTryOn,
  poseDrift,
} from '@/lib/fidelity-measure';
import { dispersion, patternSimilarity, scoreFidelity } from '@/lib/fidelity';
import { bodyPoints, garmentRegions } from '@/lib/pose';
import { fillRect, pointInPolygon, solidRaster, type Raster } from '@/lib/raster';
import { FRAME, standingPose } from './pose-fixtures';

function product(rgb: [number, number, number], extra?: (r: Raster) => void): Raster {
  const r = solidRaster(300, 400, [255, 255, 255]);
  fillRect(r, { x: 75, y: 80, width: 150, height: 240 }, rgb);
  extra?.(r);
  return r;
}

describe('garment signature', () => {
  it('finds the garment on a white background', () => {
    const sig = analyzeGarment(product([200, 30, 40]));
    const red = rgbToLab(200, 30, 40);
    expect(sig.palette[0].lab.L).toBeCloseTo(red.L, 0);
    expect(sig.coverage).toBeGreaterThan(0.25);
    expect(sig.coverage).toBeLessThan(0.4);
    expect(sig.swatch).toBe('#c81e28');
    expect(sig.bounds.width).toBeGreaterThan(130);
  });

  it('ignores a ghost mannequin showing through an open jacket', () => {
    const sig = analyzeGarment(
      product([80, 90, 50], (r) => fillRect(r, { x: 130, y: 90, width: 40, height: 200 }, [225, 226, 228])),
    );
    expect(sig.palette.every((c) => c.lab.L < 70)).toBe(true);
  });

  it('keeps a white garment that is mostly near-neutral', () => {
    const sig = analyzeGarment(product([236, 233, 225], (r) => fillRect(r, { x: 140, y: 100, width: 20, height: 200 }, [180, 175, 165])));
    expect(sig.palette[0].lab.L).toBeGreaterThan(85);
  });
});

describe('palette comparison', () => {
  const navy = { lab: hexToLab('#1f2a44'), weight: 1 };
  it('is near zero for the same colour and grows with drift', () => {
    expect(comparePalettes([navy], [navy])!.deltaE).toBeCloseTo(0, 5);
    const lighter = { lab: { ...navy.lab, L: navy.lab.L + 12 }, weight: 1 };
    const cmp = comparePalettes([navy], [lighter])!;
    expect(cmp.deltaE).toBeGreaterThan(3);
    expect(cmp.main.dL).toBeCloseTo(12, 5);
    expect(comparePalettes([], [navy])).toBeNull();
  });
});

describe('pattern similarity', () => {
  const solid = [{ lab: rgbToLab(80, 90, 50), weight: 0.7 }, { lab: rgbToLab(60, 70, 40), weight: 0.3 }];
  const stripe = [{ lab: rgbToLab(20, 30, 70), weight: 0.5 }, { lab: rgbToLab(245, 245, 245), weight: 0.5 }];

  it('treats two plain fabrics as matching texture', () => {
    const p = patternSimilarity({ palette: solid, edge: 0.01 }, { palette: solid, edge: 0.02 });
    expect(p.plain).toBe(true);
    expect(p.similarity).toBeCloseTo(1, 5);
  });

  it('ignores an overall shift in lightness', () => {
    const lighter = solid.map((c) => ({ ...c, lab: { ...c.lab, L: c.lab.L + 15 } }));
    expect(patternSimilarity({ palette: solid, edge: 0.2 }, { palette: lighter, edge: 0.2 }).similarity).toBeCloseTo(1, 5);
  });

  it('catches a stripe washed out to one colour', () => {
    const washed = [{ lab: rgbToLab(130, 135, 155), weight: 1 }];
    const p = patternSimilarity({ palette: stripe, edge: 0.4 }, { palette: washed, edge: 0.05 });
    expect(p.spreadSim).toBeLessThan(0.2);
    expect(p.edgeSim).toBeLessThan(0.5);
    expect(dispersion(stripe)).toBeGreaterThan(dispersion(solid) * 3);
  });
});

describe('pose drift and background', () => {
  it('is zero for the same pose, translated and scaled', () => {
    const a = standingPose();
    const b = standingPose({ dx: 0.05, scale: 0.9 });
    expect(poseDrift(a, b, 0.75)).toBeLessThan(1e-6);
    const moved = standingPose({ override: { 15: { x: 0.5, y: 0.3 }, 16: { x: 0.5, y: 0.3 } } });
    expect(poseDrift(a, moved, 0.75)!).toBeGreaterThan(0.1);
  });

  it('measures background change outside the person', () => {
    const photo = solidRaster(FRAME.width / 3, FRAME.height / 3, [200, 205, 210]);
    const same = solidRaster(FRAME.width / 3, FRAME.height / 3, [200, 205, 210]);
    const changed = solidRaster(FRAME.width / 3, FRAME.height / 3, [150, 120, 90]);
    const pose = standingPose();
    expect(backgroundDelta(photo, pose, same)).toBeCloseTo(0, 5);
    expect(backgroundDelta(photo, pose, changed)!).toBeGreaterThan(15);
    expect(backgroundDelta(photo, pose, solidRaster(400, 300, [0, 0, 0]))).toBeNull();
  });
});

describe('fidelity score', () => {
  it('rates a faithful render as trustworthy', () => {
    // Paint the garment where it sits on the body in the "result".
    const pose = standingPose();
    const result = solidRaster(FRAME.width, FRAME.height, [200, 205, 210]);
    const garmentRgb: [number, number, number] = [200, 30, 40];
    const regions = garmentRegions(bodyPoints(pose, FRAME), 'top');
    for (const poly of regions) {
      const xs = poly.map((p) => p.x);
      const ys = poly.map((p) => p.y);
      fillRect(result, { x: Math.min(...xs) - 20, y: Math.min(...ys) - 20, width: Math.max(...xs) - Math.min(...xs) + 40, height: Math.max(...ys) - Math.min(...ys) + 40 }, garmentRgb);
    }
    const garment = analyzeGarment(product(garmentRgb));
    const m = measureTryOn({ kind: 'top', garment, person: solidRaster(FRAME.width, FRAME.height, [200, 205, 210]), personPose: pose, result, resultPose: pose });
    expect(m.result).not.toBeNull();
    const report = scoreFidelity({ ...m, faceSsim: 0.93 });
    expect(report.dims.find((d) => d.id === 'color')!.score).toBeGreaterThan(95);
    expect(report.grade).toBe('trustworthy');
    expect(report.color?.note).toBe('Colour matches the product photo.');
  });

  it('explains a darker, duller render in plain words', () => {
    const garment = analyzeGarment(product([200, 30, 40]));
    const dull = rgbToLab(120, 40, 45);
    const report = scoreFidelity({
      kind: 'top',
      garment,
      result: { palette: [{ lab: dull, weight: 1 }], hist: labHistogram([dull]), edge: garment.edge, swatch: '#782d2d', samples: 500 },
      faceSsim: 0.9,
      poseDrift: 0.02,
      backgroundDelta: 1,
      resultSize: { width: 768, height: 1024 },
    });
    expect(report.color!.note).toMatch(/darker .* less saturated/);
    // kL = 2 halves the weight of lightness, but a duller red still loses a third of the score.
    expect(report.dims.find((d) => d.id === 'color')!.score).toBeLessThan(70);
    expect(report.grade).not.toBe('trustworthy');
  });

  it('says so when nothing could be measured', () => {
    const report = scoreFidelity({
      kind: 'top',
      garment: { palette: [], hist: [], edge: 0, swatch: '#888888' },
      result: null,
      faceSsim: null,
      poseDrift: null,
      backgroundDelta: null,
      resultSize: { width: 1, height: 1 },
    });
    expect(report.dims).toHaveLength(0);
    expect(report.headline).toMatch(/could not measure/i);
  });

  it('samples the result inside the body regions only', () => {
    const pose = standingPose();
    const result = solidRaster(FRAME.width, FRAME.height, [255, 255, 255]);
    const sig = analyzeRegion(result, garmentRegions(bodyPoints(pose, FRAME), 'bottom'), 300);
    expect(sig.samples).toBeGreaterThan(50);
    expect(sig.palette[0].lab.L).toBeGreaterThan(99);
  });
});

describe('measurement regions', () => {
  it('measures jackets on the side panels and sleeves, not the open front', () => {
    const b = bodyPoints(standingPose(), FRAME);
    const regions = garmentRegions(b, 'outerwear');
    expect(regions).toHaveLength(4);
    const centre = { x: (b.shoulderMid.x + b.hipMid.x) / 2, y: (b.shoulderMid.y + b.hipMid.y) / 2 };
    expect(regions.some((poly) => pointInPolygon(centre, poly))).toBe(false);
    expect(garmentRegions(b, 'top').some((poly) => pointInPolygon(centre, poly))).toBe(true);
  });

  it('flags a render that covers only part of the body', () => {
    const garment = analyzeGarment(product([200, 30, 40]));
    const red = rgbToLab(200, 30, 40);
    const white = rgbToLab(245, 245, 245);
    const cmp = comparePalettes(garment.palette, [
      { lab: white, weight: 0.7 },
      { lab: red, weight: 0.3 },
    ])!;
    expect(cmp.coverage).toBeCloseTo(0.3, 5);
    const report = scoreFidelity({
      kind: 'top',
      garment,
      result: { palette: [{ lab: white, weight: 0.7 }, { lab: red, weight: 0.3 }], hist: labHistogram([white, red]), edge: 0.1, swatch: '#f5f5f5', samples: 400 },
      faceSsim: 0.95,
      poseDrift: 0.01,
      backgroundDelta: 0.5,
      resultSize: { width: 768, height: 1024 },
    });
    expect(report.color!.note).toMatch(/Only about 30%/);
    expect(report.dims.find((d) => d.id === 'color')!.score).toBeLessThan(50);
  });
});

describe('verdict gates', () => {
  it("won't call a look trustworthy when its colour is off, however good the rest", () => {
    const garment = analyzeGarment(product([200, 30, 40]));
    const dull = rgbToLab(150, 45, 50);
    const report = scoreFidelity({
      kind: 'top',
      garment,
      result: { palette: [{ lab: dull, weight: 1 }], hist: labHistogram([dull]), edge: garment.edge, swatch: '#962d32', samples: 500 },
      faceSsim: 0.97,
      poseDrift: 0.0,
      backgroundDelta: 0,
      resultSize: { width: 768, height: 1024 },
    });
    expect(report.score).toBeLessThanOrEqual(79);
    expect(report.grade).not.toBe('trustworthy');
    expect(report.headline).toMatch(/colour/);
  });
});
