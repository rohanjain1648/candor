/**
 * Turns a camera frame or a photo into a readiness report: pose landmarks from MediaPipe,
 * plus light on the person versus the background and sharpness, measured on a small copy.
 */
import { personBox, type Landmark } from '@/lib/pose';
import { laplacianVariance, lumaStats, resampleGray, toGray } from '@/lib/raster';
import { evaluateReadiness, type Need, type ReadinessReport } from '@/lib/readiness';
import { detectPoses, detectVideoPoses } from './vision';
import { rasterOf } from './image';

type Source = HTMLVideoElement | ImageBitmap | HTMLCanvasElement;

const frameOf = (s: Source) =>
  s instanceof HTMLVideoElement ? { width: s.videoWidth, height: s.videoHeight } : { width: s.width, height: s.height };

/** Mean luma on the person and on the background, and a sharpness score. */
export function measureLightAndFocus(source: Source, pose: Landmark[] | undefined) {
  const frame = frameOf(source);
  const small = rasterOf(source, 256);
  const sx = small.width / frame.width;
  const sy = small.height / frame.height;
  let light = null;
  if (pose) {
    const box = personBox(pose, frame, 0);
    const inBox = (x: number, y: number) => x >= box.x * sx && x <= (box.x + box.width) * sx && y >= box.y * sy && y <= (box.y + box.height) * sy;
    const subject = lumaStats(small, inBox);
    const background = lumaStats(small, (x, y) => !inBox(x, y));
    // A person filling the whole frame leaves no background to compare against.
    light = { subject: subject.mean, background: background.samples > 20 ? background.mean : subject.mean };
  }
  const gray = toGray(small);
  const sharpness = laplacianVariance(resampleGray(gray, Math.round((gray.width / gray.height) * 256), 256));
  return { light, sharpness };
}

export interface Assessment {
  report: ReadinessReport;
  poses: Landmark[][];
  frame: { width: number; height: number };
}

export async function assessVideo(video: HTMLVideoElement, need: Need, withPixels: boolean): Promise<Assessment> {
  const poses = await detectVideoPoses(video);
  const frame = frameOf(video);
  const extra = withPixels ? measureLightAndFocus(video, poses[0]) : { light: null, sharpness: null };
  return { report: evaluateReadiness({ poses, frame, source: 'camera', need, ...extra }), poses, frame };
}

export async function assessStill(image: ImageBitmap | HTMLCanvasElement, need: Need, source: 'camera' | 'upload'): Promise<Assessment> {
  const poses = await detectPoses(image);
  const frame = frameOf(image);
  const extra = measureLightAndFocus(image, poses[0]);
  return { report: evaluateReadiness({ poses, frame, source, need, ...extra }), poses, frame };
}
