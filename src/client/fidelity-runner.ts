/**
 * Runs the fidelity check in the browser once a look is ready: pose on the result, then the
 * colour, pattern, identity, pose and background measurements against the shopper's photo
 * and the garment's signature. Nothing is uploaded; it all happens on this device.
 */
import type { GarmentSignatureData, Category } from '@/lib/catalog';
import { scoreFidelity, type FidelityReport } from '@/lib/fidelity';
import { measureTryOn } from '@/lib/fidelity-measure';
import type { Landmark } from '@/lib/pose';
import type { Raster } from '@/lib/raster';
import { decodeImage, rasterOf } from './image';
import type { PersonRecord } from './store';
import { detectPoses } from './vision';

const ANALYSIS_SIDE = 768;
let personCache: { hash: string; raster: Raster; pose: Landmark[] | null } | null = null;

async function personInputs(person: PersonRecord) {
  if (personCache?.hash === person.personHash) return personCache;
  const bmp = await decodeImage(person.photo);
  const raster = rasterOf(bmp, ANALYSIS_SIDE);
  const pose = person.pose ?? (await detectPoses(bmp))[0] ?? null;
  bmp.close();
  personCache = { hash: person.personHash, raster, pose };
  return personCache;
}

export async function measureLook(
  person: PersonRecord,
  result: Blob,
  garment: { category: Category; signature: GarmentSignatureData },
): Promise<FidelityReport> {
  const { raster: personRaster, pose: personPose } = await personInputs(person);
  const bmp = await decodeImage(result);
  const resultRaster = rasterOf(bmp, ANALYSIS_SIDE);
  const resultPose = (await detectPoses(bmp))[0] ?? null;
  bmp.close();
  const measurements = measureTryOn({
    kind: garment.category,
    garment: garment.signature,
    person: personRaster,
    personPose,
    result: resultRaster,
    resultPose,
  });
  return scoreFidelity(measurements);
}
