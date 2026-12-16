import { describe, expect, it } from 'vitest';
import { chroma, deltaE2000, deltaE76, hexToLab, hexToRgb, labToHex, labToRgb, rgbToHex, rgbToLab } from '@/lib/color';

describe('sRGB to CIELAB (D65)', () => {
  it('matches reference values for primaries and neutrals', () => {
    const red = rgbToLab(255, 0, 0);
    expect(red.L).toBeCloseTo(53.24, 1);
    expect(red.a).toBeCloseTo(80.09, 1);
    expect(red.b).toBeCloseTo(67.2, 1);
    const white = rgbToLab(255, 255, 255);
    expect(white.L).toBeCloseTo(100, 1);
    expect(Math.abs(white.a)).toBeLessThan(0.01);
    expect(Math.abs(white.b)).toBeLessThan(0.01);
    expect(rgbToLab(0, 0, 0).L).toBeCloseTo(0, 5);
  });

  it('round-trips through Lab and hex', () => {
    for (const hex of ['#be8a59', '#4d543e', '#1f2a44', '#ffffff', '#000000', '#c81e3c']) {
      expect(labToHex(hexToLab(hex))).toBe(hex);
    }
    expect(rgbToHex(hexToRgb('#0a7f3c'))).toBe('#0a7f3c');
    const rgb = labToRgb(rgbToLab(12, 200, 99));
    expect(Math.round(rgb.r)).toBe(12);
    expect(Math.round(rgb.g)).toBe(200);
    expect(Math.round(rgb.b)).toBe(99);
  });

  it('computes chroma and CIE76', () => {
    expect(chroma({ L: 50, a: 3, b: 4 })).toBeCloseTo(5, 10);
    expect(deltaE76({ L: 50, a: 0, b: 0 }, { L: 53, a: 4, b: 0 })).toBeCloseTo(5, 10);
  });
});

describe('CIEDE2000 (Sharma, Wu and Dalal 2005 test data)', () => {
  const cases: [number, number, number, number, number, number, number][] = [
    [50, 2.6772, -79.7751, 50, 0, -82.7485, 2.0425],
    [50, 3.1571, -77.2803, 50, 0, -82.7485, 2.8615],
    [50, 0, 0, 50, -1, 2, 2.3669],
    [50, 2.49, -0.001, 50, -2.49, 0.0009, 7.1792],
    [50, 2.5, 0, 50, 0, -2.5, 4.3065],
    [50, 2.5, 0, 73, 25, -18, 27.1492],
    [50, 2.5, 0, 61, -5, 29, 22.8977],
    [50, 2.5, 0, 50, 3.1736, 0.5854, 1.0],
    [60.2574, -34.0099, 36.2677, 60.4626, -34.1751, 39.4387, 1.2644],
    [63.0109, -31.0961, -5.8663, 62.8187, -29.7946, -4.0864, 1.263],
    [22.7233, 20.0904, -46.694, 23.0331, 14.973, -42.5619, 2.0373],
    [90.9257, -0.5406, -0.9208, 88.6381, -0.8985, -0.7239, 1.5381],
    [2.0776, 0.0795, -1.135, 0.9033, -0.0636, -0.5514, 0.9082],
  ];

  it.each(cases)('(%f, %f, %f) vs (%f, %f, %f) = %f', (L1, a1, b1, L2, a2, b2, expected) => {
    expect(deltaE2000({ L: L1, a: a1, b: b1 }, { L: L2, a: a2, b: b2 })).toBeCloseTo(expected, 4);
  });

  it('is symmetric and zero for identical colours', () => {
    const x = { L: 41, a: 12, b: -30 };
    const y = { L: 55, a: -4, b: 18 };
    expect(deltaE2000(x, y)).toBeCloseTo(deltaE2000(y, x), 10);
    expect(deltaE2000(x, x)).toBe(0);
  });

  it('down-weights lightness with kL = 2 (the textile setting)', () => {
    const x = { L: 40, a: 10, b: 10 };
    const y = { L: 50, a: 10, b: 10 };
    expect(deltaE2000(x, y, 2)).toBeLessThan(deltaE2000(x, y, 1));
  });
});
