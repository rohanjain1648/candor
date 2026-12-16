/** Shapes of the JSON the API routes return, shared by the server and the browser. */
import type { Category, GarmentSignatureData } from './catalog';
import type { ServerTimings } from './timing';

export interface ApiErrorBody {
  status: number;
  code: string;
  message: string;
  retryable: boolean;
  retryAfterMs?: number;
  fix?: 'retake-photo' | 'pick-another' | 'wait';
}

export interface PersonUploadResponse {
  imageId: string;
  expiresAt: string;
  personHash: string;
  uploadMs: number;
  reused: boolean;
  width: number;
  height: number;
}

export type TryOnStatus = 'pending' | 'success' | 'failed';

export interface TryOnResponse {
  tryOnId: string;
  status: TryOnStatus;
  resultUrl: string | null;
  message?: string;
  idempotencyKey: string;
  timings: ServerTimings;
  budget: { visitorLeft: number; dayLeft: number };
}

export interface PollResponse {
  id: string;
  status: TryOnStatus;
  resultUrl: string | null;
  message?: string;
  apiMs: number;
}

export interface GarmentUploadResponse {
  imageId: string;
  expiresAt: string;
  title: string;
  category: Category;
  signature: GarmentSignatureData;
  prepMs: number;
  uploadMs: number;
  bytes: number;
  width: number;
  height: number;
}

interface Summary {
  n: number;
  p50: number;
  p95: number;
}

interface Bucket {
  capacity: number;
  available: number;
  msUntilNext: number;
}

export interface EngineSnapshot {
  mode: 'live' | 'mock';
  region: string | null;
  node: string;
  clothsy: { credits: number | null; rttMs: number | null; checkedAt: number; error: string | null };
  limits: { tryOnStarts: Bucket; uploads: Bucket; polls: Bucket };
  garments: { id: string; ready: boolean; ttlMs: number }[];
  looksCached: number;
  metrics: {
    since: number | null;
    tryOns: number;
    cacheHits: number;
    failures: number;
    apiMs: Summary | null;
    serverOverheadMs: Summary | null;
    queueMs: Summary | null;
    garmentSources: Record<string, number>;
    uploadMs: Summary | null;
    recent: {
      at: number;
      totalMs: number;
      queueMs: number;
      apiMs: number;
      garmentMs: number;
      garmentSource: string;
      cache: 'hit' | 'miss';
      outcome: string;
      mode: string;
    }[];
  };
  budget: { allowed: boolean; visitorLeft: number; dayLeft: number } | null;
  budgets: { perVisitor: number; perDay: number };
}
