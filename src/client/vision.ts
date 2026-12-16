/**
 * MediaPipe Pose Landmarker, loaded on demand from this origin (no third-party CDN). One
 * instance tracks the live camera; another reads still photos and try-on results.
 */
import type { PoseLandmarker } from '@mediapipe/tasks-vision';
import type { Landmark } from '@/lib/pose';

const WASM = '/mediapipe/wasm';
const MODEL = '/mediapipe/models/pose_landmarker_lite.task';

type Mode = 'IMAGE' | 'VIDEO';
const instances: Partial<Record<Mode, Promise<PoseLandmarker>>> = {};

async function create(runningMode: Mode): Promise<PoseLandmarker> {
  const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision');
  const fileset = await FilesetResolver.forVisionTasks(WASM);
  const options = (delegate: 'GPU' | 'CPU') => ({
    baseOptions: { modelAssetPath: MODEL, delegate },
    runningMode,
    // Two, so the coach can tell when someone else is in the shot.
    numPoses: 2,
    minPoseDetectionConfidence: 0.5,
    minPosePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5,
  });
  try {
    return await PoseLandmarker.createFromOptions(fileset, options('GPU'));
  } catch {
    return PoseLandmarker.createFromOptions(fileset, options('CPU'));
  }
}

function landmarker(mode: Mode): Promise<PoseLandmarker> {
  const existing = instances[mode];
  if (existing) return existing;
  const created = create(mode).catch((error) => {
    delete instances[mode];
    throw error;
  });
  instances[mode] = created;
  return created;
}

const toLandmarks = (poses: { x: number; y: number; z: number; visibility: number }[][]): Landmark[][] =>
  poses.map((pose) => pose.map(({ x, y, z, visibility }) => ({ x, y, z, visibility })));

/** Poses in a still image (a photo or a try-on result). */
export async function detectPoses(image: ImageBitmap | HTMLCanvasElement | HTMLImageElement): Promise<Landmark[][]> {
  const pose = await landmarker('IMAGE');
  return toLandmarks(pose.detect(image).landmarks);
}

let lastVideoTs = 0;
/** Poses in the current camera frame. */
export async function detectVideoPoses(video: HTMLVideoElement): Promise<Landmark[][]> {
  const pose = await landmarker('VIDEO');
  // Timestamps must increase strictly.
  const ts = Math.max(performance.now(), lastVideoTs + 1);
  lastVideoTs = ts;
  return toLandmarks(pose.detectForVideo(video, ts).landmarks);
}

/** Start downloading the model early, while the shopper reads the intro. */
export function preloadPose(mode: Mode = 'VIDEO'): void {
  void landmarker(mode).catch(() => undefined);
}
