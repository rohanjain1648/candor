/**
 * Photos in the browser: decode with EXIF rotation applied, read pixels for analysis, and
 * prepare the JPEG that goes to Clothsy AI: cropped around the person (Clothsy asks you to
 * "fill most of the frame"), long side at most 1536 px, and well under the 4 MB limit.
 */
import type { Raster, Rect } from '@/lib/raster';

export const UPLOAD_MAX_SIDE = 1536;
const MAX_BYTES = 3.6 * 1024 * 1024;

export class PhotoError extends Error {}

export async function decodeImage(source: Blob | string): Promise<ImageBitmap> {
  const blob = typeof source === 'string' ? await (await fetch(source)).blob() : source;
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch {
    throw new PhotoError("This photo couldn't be opened here. Use a JPEG or PNG.");
  }
}

type Drawable = ImageBitmap | HTMLVideoElement | HTMLCanvasElement | HTMLImageElement;

const sizeOf = (s: Drawable) =>
  s instanceof HTMLVideoElement ? { width: s.videoWidth, height: s.videoHeight } : { width: s.width, height: s.height };

function canvas(width: number, height: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

/** Pixels of a source scaled so its long side is at most maxSide. */
export function rasterOf(source: Drawable, maxSide = 512, crop?: Rect): Raster {
  const full = sizeOf(source);
  const region = crop ?? { x: 0, y: 0, width: full.width, height: full.height };
  const scale = Math.min(1, maxSide / Math.max(region.width, region.height));
  const width = Math.max(1, Math.round(region.width * scale));
  const height = Math.max(1, Math.round(region.height * scale));
  const c = canvas(width, height);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, region.x, region.y, region.width, region.height, 0, 0, width, height);
  return { width, height, data: ctx.getImageData(0, 0, width, height).data };
}

/** A full-resolution still from a live video frame, unmirrored. */
export function captureFrame(video: HTMLVideoElement): HTMLCanvasElement {
  const c = canvas(video.videoWidth, video.videoHeight);
  c.getContext('2d')!.drawImage(video, 0, 0);
  return c;
}

/**
 * Crop to the person with breathing room, keep a portrait aspect when possible, and encode a
 * JPEG Clothsy AI accepts. Returns the bytes and their size.
 */
export async function preparePhoto(source: ImageBitmap | HTMLCanvasElement, personBox: Rect | null): Promise<{ blob: Blob; width: number; height: number }> {
  const full = { width: source.width, height: source.height };
  let crop: Rect = { x: 0, y: 0, ...full };
  if (personBox) {
    // Widen to at least 3:4 so the result has room around the body, then clamp to the photo.
    let w = personBox.width * 1.1;
    const h = personBox.height * 1.06;
    if (w / h < 0.75) w = h * 0.75;
    const cx = personBox.x + personBox.width / 2;
    const cy = personBox.y + personBox.height / 2;
    const x = Math.max(0, cx - w / 2);
    const y = Math.max(0, cy - h / 2);
    crop = { x, y, width: Math.min(full.width - x, w), height: Math.min(full.height - y, h) };
    // Only crop when it removes a meaningful amount of empty frame.
    if (crop.width * crop.height > full.width * full.height * 0.85) crop = { x: 0, y: 0, ...full };
  }
  const scale = Math.min(1, UPLOAD_MAX_SIDE / Math.max(crop.width, crop.height));
  const width = Math.round(crop.width * scale);
  const height = Math.round(crop.height * scale);
  const c = canvas(width, height);
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height);
  for (const quality of [0.92, 0.86, 0.78, 0.7]) {
    const blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/jpeg', quality));
    if (blob && blob.size <= MAX_BYTES) return { blob, width, height };
  }
  throw new PhotoError('This photo is too large to send. Try a smaller one.');
}

export async function sha256Blob(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** A small JPEG data URL, for thumbnails kept in IndexedDB. */
export async function thumbnail(source: Blob, maxSide = 240): Promise<string> {
  const bmp = await decodeImage(source);
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const c = canvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c.toDataURL('image/jpeg', 0.8);
}
