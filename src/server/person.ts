/**
 * The shopper's photo goes to Clothsy AI once. Every try-on after that refers to it by id,
 * so a look never waits for a 1-2 MB upload. The same bytes uploaded again (a reload, a
 * second tab) reuse the id they already have.
 */
import { sha256Hex } from '@/lib/ids';
import { createBackend, type CallLog } from './backend';
import { toApiError } from './errors';
import { recordUpload } from './metrics';
import { imageUploads } from './rate-limit';
import type { Outcome } from './tryon-service';
import { TtlCache } from './ttl-cache';

export interface PersonUpload {
  imageId: string;
  expiresAt: string;
  personHash: string;
  uploadMs: number;
  reused: boolean;
  width: number;
  height: number;
}

const people = new TtlCache<{ imageId: string; expiresAt: string }>(1000);
const SAFETY_MS = 15 * 60_000;
export const MIN_PHOTO_SIDE = 320;

export async function uploadPerson(bytes: Uint8Array, contentType: 'image/jpeg' | 'image/png'): Promise<Outcome<PersonUpload>> {
  let width = 0;
  let height = 0;
  try {
    const sharp = (await import('sharp')).default;
    const meta = await sharp(bytes).metadata();
    width = meta.width ?? 0;
    height = meta.height ?? 0;
  } catch {
    return { ok: false, error: { status: 415, code: 'UNSUPPORTED_IMAGE', message: 'That file could not be read as a photo. Use a JPEG or PNG.', retryable: false, fix: 'retake-photo' } };
  }
  if (Math.min(width, height) < MIN_PHOTO_SIDE) {
    return { ok: false, error: { status: 422, code: 'PHOTO_TOO_SMALL', message: `This photo is only ${width}x${height}. Use one at least ${MIN_PHOTO_SIDE} pixels on its short side.`, retryable: false, fix: 'retake-photo' } };
  }

  const personHash = await sha256Hex(bytes);
  const log: CallLog = { calls: [] };
  const backend = createBackend(log);
  const key = `${backend.mode}:${personHash}`;
  const known = people.get(key);
  if (known) return { ok: true, body: { ...known, personHash, uploadMs: 0, reused: true, width, height } };

  try {
    await imageUploads.take(10_000);
    const t0 = performance.now();
    const { id, expiresAt } = await backend.uploadImage(bytes, contentType);
    const uploadMs = Math.round(performance.now() - t0);
    recordUpload({ at: Date.now(), ms: uploadMs, bytes: bytes.length });
    const expires = Date.parse(expiresAt);
    const ttl = Number.isFinite(expires) ? expires - Date.now() - SAFETY_MS : 24 * 3600_000 - SAFETY_MS;
    people.set(key, { imageId: id, expiresAt }, Math.max(60_000, ttl));
    return { ok: true, body: { imageId: id, expiresAt, personHash, uploadMs, reused: false, width, height } };
  } catch (error) {
    return { ok: false, error: toApiError(error) };
  }
}

/** Forget an id Clothsy no longer recognises (it reported INVALID_IMAGE_ID). */
export function forgetPerson(mode: 'live' | 'mock', personHash: string): void {
  people.delete(`${mode}:${personHash}`);
}
