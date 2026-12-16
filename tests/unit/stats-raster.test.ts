import { describe, expect, it } from 'vitest';
import { rgbToLab } from '@/lib/color';
import {
  edgeDensity,
  fillRect,
  laplacianVariance,
  pixelLab,
  pointInPolygon,
  polygonBounds,
  resampleGray,
  scalePolygon,
  solidRaster,
  ssim,
  toGray,
  type Raster,
} from '@/lib/raster';
import { clamp, interpolate, kmeansLab, mean, median, percentile, seededRandom } from '@/lib/stats';

function stripes(width: number, height: number, period: number): Raster {
  const r = solidRaster(width, height, [255, 255, 255]);
  for (let y = 0; y < height; y++) if (Math.floor(y / period) % 2 === 0) fillRect(r, { x: 0, y, width, height: 1 }, [20, 30, 70]);
  return r;
}

describe('stats', () => {
  it('summarises numbers', () => {
    expect(mean([1, 2, 3, 4])).toBe(2.5);
    expect(median([5, 1, 3])).toBe(3);
    expect(percentile([10, 20, 30, 40, 50], 50)).toBe(30);
    expect(percentile([10, 20, 30, 40, 50], 100)).toBe(50);
    expect(clamp(12, 0, 10)).toBe(10);
  });

  it('interpolates piecewise-linear curves and clamps at the ends', () => {
    const curve = [[0, 100], [10, 50], [20, 0]] as const;
    expect(interpolate(5, curve)).toBe(75);
    expect(interpolate(-3, curve)).toBe(100);
    expect(interpolate(99, curve)).toBe(0);
  });

  it('is deterministic for a seed', () => {
    const a = seededRandom(42);
    const b = seededRandom(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });

  it('finds colour clusters, heaviest first', () => {
    const red = rgbToLab(200, 30, 40);
    const navy = rgbToLab(20, 30, 80);
    const pixels = [...Array(300).fill(red), ...Array(100).fill(navy)];
    const clusters = kmeansLab(pixels, 2);
    expect(clusters).toHaveLength(2);
    expect(clusters[0].weight).toBeCloseTo(0.75, 2);
    expect(clusters[0].lab.L).toBeCloseTo(red.L, 1);
    expect(clusters[1].lab.L).toBeCloseTo(navy.L, 1);
  });
});

describe('raster', () => {
  it('reads pixels in Lab and clamps sub-pixel coordinates at the edges', () => {
    const r = solidRaster(4, 4, [255, 0, 0]);
    fillRect(r, { x: 3, y: 3, width: 1, height: 1 }, [0, 0, 255]);
    expect(pixelLab(r, 3.4, 3.4).b).toBeLessThan(-50);
    expect(Number.isFinite(pixelLab(r, 3.6, 3.6).L)).toBe(true);
    expect(pixelLab(r, 99, 99).b).toBeLessThan(-50);
    expect(pixelLab(r, -5, -5).a).toBeGreaterThan(50);
  });

  it('scores identical images as SSIM 1 and different ones lower', () => {
    const g = toGray(stripes(64, 64, 4));
    expect(ssim(g, g)).toBeCloseTo(1, 5);
    expect(ssim(g, toGray(stripes(64, 64, 9)))).toBeLessThan(0.6);
  });

  it('measures sharpness and edge density', () => {
    const sharp = toGray(stripes(128, 128, 3));
    const flat = toGray(solidRaster(128, 128, [128, 128, 128]));
    expect(laplacianVariance(sharp)).toBeGreaterThan(100);
    expect(laplacianVariance(flat)).toBe(0);
    expect(edgeDensity(sharp)).toBeGreaterThan(0.2);
    expect(edgeDensity(flat)).toBe(0);
    const small = resampleGray(sharp, 32, 32);
    expect(small.width).toBe(32);
    expect(small.data).toHaveLength(32 * 32);
  });

  it('fills rectangles with fractional coordinates', () => {
    const r = solidRaster(10, 10, [0, 0, 0]);
    fillRect(r, { x: 2.4, y: 2.6, width: 3.2, height: 3.1 }, [255, 255, 255]);
    expect(pixelLab(r, 3, 4).L).toBeGreaterThan(99);
    expect(pixelLab(r, 8, 8).L).toBeLessThan(1);
  });

  it('does polygon geometry', () => {
    const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
    expect(pointInPolygon({ x: 5, y: 5 }, square)).toBe(true);
    expect(pointInPolygon({ x: 11, y: 5 }, square)).toBe(false);
    const inner = scalePolygon(square, 0.5);
    expect(polygonBounds(inner)).toEqual({ x: 2.5, y: 2.5, width: 5, height: 5 });
  });
});
