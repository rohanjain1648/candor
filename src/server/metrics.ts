import type { GarmentSource } from '@/lib/timing';
import { percentile } from '@/lib/stats';

export interface TryOnSample {
  at: number;
  totalMs: number;
  queueMs: number;
  apiMs: number;
  garmentMs: number;
  garmentSource: GarmentSource;
  cache: 'hit' | 'miss';
  outcome: 'success' | 'failed' | 'pending' | 'error';
  mode: 'live' | 'mock';
}

export interface UploadSample {
  at: number;
  ms: number;
  bytes: number;
}

const MAX = 300;
const tryOns: TryOnSample[] = [];
const uploads: UploadSample[] = [];

export function recordTryOn(sample: TryOnSample): void {
  tryOns.push(sample);
  if (tryOns.length > MAX) tryOns.shift();
}

export function recordUpload(sample: UploadSample): void {
  uploads.push(sample);
  if (uploads.length > MAX) uploads.shift();
}

const summary = (values: number[]) =>
  values.length === 0
    ? null
    : { n: values.length, p50: Math.round(percentile(values, 50)), p95: Math.round(percentile(values, 95)) };

/** Aggregate numbers for the Engine Room (this server instance, since it started). */
export function metricsSummary() {
  const renders = tryOns.filter((s) => s.cache === 'miss' && s.outcome === 'success');
  const hits = tryOns.filter((s) => s.cache === 'hit');
  return {
    since: tryOns[0]?.at ?? null,
    tryOns: tryOns.length,
    cacheHits: hits.length,
    failures: tryOns.filter((s) => s.outcome === 'failed' || s.outcome === 'error').length,
    apiMs: summary(renders.map((s) => s.apiMs)),
    serverOverheadMs: summary(renders.map((s) => s.totalMs - s.apiMs)),
    queueMs: summary(renders.map((s) => s.queueMs)),
    garmentSources: renders.reduce<Record<string, number>>((acc, s) => ((acc[s.garmentSource] = (acc[s.garmentSource] ?? 0) + 1), acc), {}),
    uploadMs: summary(uploads.map((u) => u.ms)),
    recent: tryOns.slice(-20).reverse(),
  };
}

export function resetMetrics(): void {
  tryOns.length = 0;
  uploads.length = 0;
}
