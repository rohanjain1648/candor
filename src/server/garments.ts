/**
 * Catalog garments are uploaded to Clothsy AI once and reused by id for 24 hours, so a
 * try-on never waits for Clothsy to download the product photo. On a deployed site with a
 * public https origin, the first try-on of a garment can use its URL while the upload
 * happens in the background.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Garment } from '@/lib/catalog';
import type { GarmentSource } from '@/lib/timing';
import type { GarmentRef, TryOnBackend } from './backend';
import { serverEnv } from './env';
import { recordUpload } from './metrics';
import { TtlCache } from './ttl-cache';

const ids = new TtlCache<string>(200);
const inflight = new Map<string, Promise<string>>();
/** Ids expire after 24 h; stop using one when it has less than this left. */
const SAFETY_MS = 15 * 60_000;
const ID_LIFETIME_MS = 24 * 3600_000;

export async function readGarmentBytes(garment: Garment): Promise<Uint8Array> {
  return new Uint8Array(await readFile(path.join(process.cwd(), 'public', garment.image)));
}

async function upload(backend: TryOnBackend, garment: Garment): Promise<string> {
  const key = `${backend.mode}:${garment.id}`;
  const running = inflight.get(key);
  if (running) return running;
  const task = (async () => {
    const bytes = await readGarmentBytes(garment);
    const t0 = performance.now();
    const { id, expiresAt } = await backend.uploadImage(bytes, 'image/jpeg');
    recordUpload({ at: Date.now(), ms: Math.round(performance.now() - t0), bytes: bytes.length });
    const lifetime = Number.isFinite(Date.parse(expiresAt)) ? Date.parse(expiresAt) - Date.now() : ID_LIFETIME_MS;
    ids.set(key, id, Math.max(60_000, lifetime - SAFETY_MS));
    return id;
  })().finally(() => inflight.delete(key));
  inflight.set(key, task);
  return task;
}

export interface ResolvedGarment {
  ref: GarmentRef;
  source: GarmentSource;
  ms: number;
}

export async function resolveGarment(backend: TryOnBackend, garment: Garment): Promise<ResolvedGarment> {
  const cached = ids.get(`${backend.mode}:${garment.id}`);
  if (cached) return { ref: { imageId: cached }, source: 'id', ms: 0 };

  const base = serverEnv().publicBaseUrl;
  if (base && backend.mode === 'live') {
    // Clothsy can fetch our CDN directly; upload in the background for the next try-on.
    void upload(backend, garment).catch(() => undefined);
    return { ref: { url: `${base}${garment.image}` }, source: 'url', ms: 0 };
  }

  const t0 = performance.now();
  const id = await upload(backend, garment);
  return { ref: { imageId: id }, source: 'upload', ms: Math.round(performance.now() - t0) };
}

/** Uploads garments ahead of time (free calls), a few at a time under the 30 uploads/min limit. */
export async function warmGarments(backend: TryOnBackend, garments: Garment[], limit = 8): Promise<number> {
  let warmed = 0;
  for (const g of garments.slice(0, limit)) {
    if (ids.get(`${backend.mode}:${g.id}`)) continue;
    try {
      await upload(backend, g);
      warmed++;
    } catch {
      break;
    }
  }
  return warmed;
}

export function garmentCacheStatus(mode: 'live' | 'mock', garments: Garment[]) {
  return garments.map((g) => ({ id: g.id, ready: ids.ttl(`${mode}:${g.id}`) > 0, ttlMs: ids.ttl(`${mode}:${g.id}`) }));
}

/** Drop a cached id Clothsy no longer recognises, so the next try-on uploads again. */
export function forgetGarment(mode: 'live' | 'mock', garmentId: string): void {
  ids.delete(`${mode}:${garmentId}`);
}
