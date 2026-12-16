/**
 * Turns fidelity measurements into scores and plain-language notes a shopper can act on.
 *
 * Clothsy AI labels every result "Fit, colour and drape may differ from the real garment".
 * Candor measures how much the colour and pattern actually differ for each try-on, and says
 * so next to the image, instead of leaving the shopper to guess.
 */
import type { FidelityMeasurements } from './fidelity-measure';
import { chroma, deltaE2000, deltaE76, hexToLab } from './color';
import { comparePalettes } from './fidelity-measure';
import { clamp, interpolate, type ColorCluster } from './stats';

export type FidelityDimId = 'color' | 'pattern' | 'identity' | 'pose' | 'background';
export type FidelityGrade = 'trustworthy' | 'mostly' | 'check';

export interface FidelityDim {
  id: FidelityDimId;
  label: string;
  score: number;
  /** The raw measurement, formatted. */
  value: string;
  note: string;
}

export interface FidelityReport {
  score: number;
  grade: FidelityGrade;
  headline: string;
  dims: FidelityDim[];
  color: {
    garmentHex: string;
    resultHex: string;
    deltaE: number;
    note: string;
  } | null;
}

export const WEIGHTS: Record<FidelityDimId, number> = { color: 0.35, pattern: 0.2, identity: 0.2, pose: 0.1, background: 0.15 };

export const CURVES = {
  color: [[0, 100], [3, 97], [6, 88], [10, 72], [15, 55], [25, 25], [40, 5]] as const,
  pattern: [[0.3, 15], [0.5, 45], [0.7, 75], [0.85, 92], [1, 100]] as const,
  identity: [[0.4, 10], [0.6, 40], [0.75, 70], [0.85, 88], [0.95, 100]] as const,
  pose: [[0, 100], [0.03, 95], [0.08, 75], [0.15, 45], [0.3, 10]] as const,
  background: [[0, 100], [2, 98], [5, 85], [10, 60], [20, 25], [35, 5]] as const,
};

export function colorNote(dL: number, dC: number, deltaE: number, garmentL: number): string {
  if (deltaE < 3) return 'Colour matches the product photo.';
  const parts: string[] = [];
  const pct = Math.round((Math.abs(dL) / Math.max(10, garmentL)) * 100);
  if (Math.abs(dL) >= 3) parts.push(`${dL < 0 ? 'darker' : 'lighter'} (about ${pct}%)`);
  if (Math.abs(dC) >= 4) parts.push(dC < 0 ? 'less saturated' : 'more saturated');
  if (parts.length === 0) return 'Hue shifted slightly from the product photo.';
  return `Shown ${parts.join(' and ')} than the product photo. The swatch shows the real colour.`;
}

/**
 * How much a garment's colours vary within it: the expected CIE76 difference between two of its
 * pixels. Low for a solid fabric (shading only), high for stripes, checks and prints. A render
 * that makes the whole garment lighter or darker leaves this unchanged; one that washes a
 * stripe out to a single colour collapses it.
 */
export function dispersion(palette: readonly ColorCluster[]): number {
  let sum = 0;
  for (const x of palette) for (const y of palette) sum += x.weight * y.weight * deltaE76(x.lab, y.lab);
  return sum;
}

const logSimilarity = (a: number, b: number, offset: number) => 1 - Math.min(1, Math.abs(Math.log2((a + offset) / (b + offset))) / 2);

/** Pattern and texture, independent of overall colour (the colour score covers that). */
export function patternSimilarity(garment: { palette: readonly ColorCluster[]; edge: number }, result: { palette: readonly ColorCluster[]; edge: number }) {
  const plain = garment.edge < 0.03 && result.edge < 0.03;
  const ratio = (result.edge + 0.005) / (garment.edge + 0.005);
  const edgeSim = plain ? 1 : logSimilarity(result.edge, garment.edge, 0.005);
  const spreadSim = logSimilarity(dispersion(result.palette), dispersion(garment.palette), 4);
  return { similarity: 0.5 * edgeSim + 0.5 * spreadSim, edgeSim, spreadSim, plain, ratio };
}

export function scoreFidelity(m: FidelityMeasurements): FidelityReport {
  const dims: FidelityDim[] = [];
  let color: FidelityReport['color'] = null;

  if (m.result) {
    const cmp = comparePalettes(m.garment.palette, m.result.palette);
    if (cmp) {
      // Describe the shift between the two swatches the shopper sees (median colours), so the
      // words always agree with the picture; the score itself compares whole palettes.
      const g = hexToLab(m.garment.swatch);
      const r = hexToLab(m.result.swatch);
      const note =
        cmp.coverage < 0.5
          ? `Only about ${Math.round(cmp.coverage * 100)}% of where the garment should be shows its colour. The render may have missed part of it.`
          : colorNote(r.L - g.L, chroma(r) - chroma(g), deltaE2000(g, r, 2, 1, 1), g.L);
      // CIEDE2000 flattens out for large differences, so a render that leaves much of the body
      // uncovered is scored down directly: full marks need at least 80% coverage.
      const coverageFactor = clamp(cmp.coverage / 0.8, 0, 1);
      dims.push({
        id: 'color',
        label: 'Garment colour',
        score: Math.round(interpolate(cmp.deltaE, CURVES.color) * coverageFactor),
        value: `ΔE₀₀ ${cmp.deltaE.toFixed(1)}`,
        note,
      });
      color = { garmentHex: m.garment.swatch, resultHex: m.result.swatch, deltaE: cmp.deltaE, note };
    }
    const p = patternSimilarity(m.garment, m.result);
    dims.push({
      id: 'pattern',
      label: 'Pattern and texture',
      score: Math.round(interpolate(p.similarity, CURVES.pattern)),
      value: `${Math.round(p.similarity * 100)}% match`,
      note: p.spreadSim < 0.5
        ? 'The pattern lost its contrast: stripes or prints may have blurred into one colour.'
        : p.plain
          ? 'Plain fabric, rendered with consistent texture.'
          : p.edgeSim < 0.5
            ? `Texture looks ${p.ratio < 1 ? 'smoother' : 'busier'} than the product photo.`
            : 'Pattern and texture carried through from the product photo.',
    });
  }

  if (m.faceSsim != null) {
    const s = clamp(m.faceSsim, 0, 1);
    dims.push({
      id: 'identity',
      label: 'Still you',
      score: Math.round(interpolate(s, CURVES.identity)),
      value: `SSIM ${s.toFixed(2)}`,
      note: s >= 0.85 ? 'Your face is unchanged.' : s >= 0.7 ? 'Your face was lightly retouched by the render.' : 'Your face changed noticeably in this render.',
    });
  }

  if (m.poseDrift != null) {
    dims.push({
      id: 'pose',
      label: 'Same pose',
      score: Math.round(interpolate(m.poseDrift, CURVES.pose)),
      value: `drift ${(m.poseDrift * 100).toFixed(1)}%`,
      note: m.poseDrift <= 0.05 ? 'Same pose and proportions as your photo.' : 'Your pose or proportions shifted a little.',
    });
  }

  if (m.backgroundDelta != null) {
    dims.push({
      id: 'background',
      label: 'Background',
      score: Math.round(interpolate(m.backgroundDelta, CURVES.background)),
      value: `ΔE₀₀ ${m.backgroundDelta.toFixed(1)}`,
      note: m.backgroundDelta <= 5 ? 'Background untouched.' : 'The background was altered.',
    });
  }

  const weight = dims.reduce((s, d) => s + WEIGHTS[d.id], 0);
  let score = weight > 0 ? Math.round(dims.reduce((s, d) => s + d.score * WEIGHTS[d.id], 0) / weight) : 0;
  // Colour and identity are what a shopper is really asking about, so neither can be averaged
  // away: a look is only as trustworthy as the weaker of the two.
  const gate = dims.filter((d) => d.id === 'color' || d.id === 'identity').sort((x, y) => x.score - y.score)[0];
  if (gate && gate.score < 80) score = Math.min(score, gate.score < 62 ? 61 : 79);
  const capped = gate && gate.score < 80 && score <= 79 ? gate.id : null;
  const grade: FidelityGrade = score >= 80 ? 'trustworthy' : score >= 62 ? 'mostly' : 'check';
  const headline =
    dims.length === 0
      ? 'We could not measure this one.'
      : grade === 'trustworthy'
        ? 'Faithful to the garment and to you.'
        : capped === 'color'
          ? grade === 'mostly'
            ? 'Close, but the colour is a little off. Trust the swatch.'
            : 'The colour is off in this render. Trust the swatch, not the picture.'
          : capped === 'identity'
            ? 'The garment reads well, but the render changed your face.'
            : grade === 'mostly'
              ? 'Close, with small differences noted below.'
              : 'This render drifted. Treat it as a rough idea.';
  return { score, grade, headline, dims, color };
}

export const GRADE_LABEL: Record<FidelityGrade, string> = {
  trustworthy: 'Trustworthy',
  mostly: 'Mostly faithful',
  check: 'Check details',
};
