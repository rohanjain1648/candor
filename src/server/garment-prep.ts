/**
 * Garment photos are prepared before Clothsy AI sees them: any format in (WebP, AVIF, HEIC
 * where supported), JPEG out, EXIF rotation applied, transparency flattened onto white, long
 * side at most 1600 px, 4:4:4 chroma so fine stripes and checks keep their colour. The same
 * code prepares the demo rack and shopper-supplied garments, and measures the colour
 * signature the fidelity check compares against.
 */
import type { GarmentSignatureData } from '@/lib/catalog';
import { analyzeGarment } from '@/lib/fidelity-measure';

export const GARMENT_MAX_SIDE = 1600;
const SIGNATURE_SIDE = 512;

export interface PreparedGarment {
  jpeg: Uint8Array;
  width: number;
  height: number;
}

export async function prepareGarmentImage(input: Uint8Array, maxSide = GARMENT_MAX_SIDE): Promise<PreparedGarment> {
  const sharp = (await import('sharp')).default;
  const { data, info } = await sharp(input, { failOn: 'error' })
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 90, chromaSubsampling: '4:4:4', mozjpeg: true })
    .toBuffer({ resolveWithObject: true });
  return { jpeg: new Uint8Array(data), width: info.width, height: info.height };
}

/** Colour and texture signature of a prepared garment photo. */
export async function garmentSignature(jpeg: Uint8Array): Promise<GarmentSignatureData> {
  const sharp = (await import('sharp')).default;
  const { data, info } = await sharp(jpeg)
    .resize({ width: SIGNATURE_SIDE, height: SIGNATURE_SIDE, fit: 'inside' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const sig = analyzeGarment({ width: info.width, height: info.height, data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.length) });
  const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d;
  return {
    palette: sig.palette.map((c) => ({ lab: { L: round(c.lab.L), a: round(c.lab.a), b: round(c.lab.b) }, weight: round(c.weight, 4) })),
    hist: sig.hist.map((v) => round(v, 4)),
    edge: round(sig.edge, 4),
    swatch: sig.swatch,
    width: info.width,
    height: info.height,
  };
}
