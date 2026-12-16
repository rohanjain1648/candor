/**
 * One try-on, end to end on the server:
 *   look cache -> visitor budget -> garment id -> rate-limit slot -> Clothsy sync render
 * with every step timed, so the Engine Room can show where the time went.
 */
import { getGarment } from '@/lib/catalog';
import { idempotencyKey, lookKey } from '@/lib/ids';
import type { ServerTimings } from '@/lib/timing';
import { createBackend, type CallLog, type TryOnState } from './backend';
import { budgetError, toApiError, type ApiError } from './errors';
import { forgetGarment, resolveGarment, type ResolvedGarment } from './garments';
import { recordTryOn } from './metrics';
import { forgetPerson } from './person';
import { tryOnStarts } from './rate-limit';
import { TtlCache } from './ttl-cache';
import { checkBudget, refund, spend } from './visitor';

export interface TryOnRequest {
  visitorId: string;
  personImageId: string;
  personHash: string;
  garmentId?: string;
  custom?: { imageId: string; title: string };
  attempt: number;
}

export interface TryOnResponse {
  tryOnId: string;
  status: TryOnState['status'];
  resultUrl: string | null;
  message?: string;
  idempotencyKey: string;
  timings: ServerTimings;
  budget: { visitorLeft: number; dayLeft: number };
}

export type Outcome<T> = { ok: true; body: T } | { ok: false; error: ApiError };

/** Finished looks by (photo, garment, attempt). Clothsy result URLs last 24 h; we stop an hour early. */
const looks = new TtlCache<TryOnState>(2000);
const LOOK_TTL_MS = 23 * 3600_000;
const pending = new Map<string, { lookKey: string; visitorId: string }>();
/** Identical requests in flight (double click, second tab) share one render and one credit. */
const inflight = new Map<string, Promise<Outcome<TryOnResponse>>>();

/** Longest a request waits for a rate-limit slot before telling the browser to come back. */
const MAX_QUEUE_MS = 20_000;

export async function startTryOn(req: TryOnRequest): Promise<Outcome<TryOnResponse>> {
  const garment = req.garmentId ? getGarment(req.garmentId) : undefined;
  if (!garment && !req.custom) {
    return { ok: false, error: { status: 404, code: 'GARMENT_NOT_FOUND', message: 'That item is no longer on the rack.', retryable: false, fix: 'pick-another' } };
  }
  const garmentKey = garment ? garment.id : `custom:${req.custom!.imageId}`;
  const lk = lookKey(req.personHash, garmentKey, req.attempt);
  const running = inflight.get(lk);
  if (running) return running;
  const task = runTryOn(req, garment, garmentKey, lk).finally(() => inflight.delete(lk));
  inflight.set(lk, task);
  return task;
}

async function runTryOn(
  req: TryOnRequest,
  garment: ReturnType<typeof getGarment>,
  garmentKey: string,
  lk: string,
): Promise<Outcome<TryOnResponse>> {
  const t0 = performance.now();
  const key = await idempotencyKey(req.personHash, garmentKey, req.attempt);
  const before = checkBudget(req.visitorId);

  const hit = looks.get(lk);
  if (hit) {
    const timings: ServerTimings = { totalMs: Math.round(performance.now() - t0), queueMs: 0, apiMs: 0, garmentMs: 0, garmentSource: 'id', cache: 'hit', apiCalls: 0 };
    recordTryOn({ at: Date.now(), ...timings, outcome: 'success', mode: createBackend().mode });
    return { ok: true, body: { tryOnId: hit.id, status: hit.status, resultUrl: hit.resultUrl, idempotencyKey: key, timings, budget: before } };
  }

  if (!before.allowed) return { ok: false, error: budgetError() };

  const log: CallLog = { calls: [] };
  const backend = createBackend(log);
  let spent = false;
  let resolved: ResolvedGarment = { ref: { imageId: req.custom?.imageId ?? '' }, source: 'id', ms: 0 };
  let queueMs = 0;
  try {
    if (garment) resolved = await resolveGarment(backend, garment);
    queueMs = await tryOnStarts.take(MAX_QUEUE_MS);
    spend(req.visitorId);
    spent = true;

    const tApi = performance.now();
    const state = await backend.runSync({
      personImageId: req.personImageId,
      garment: resolved.ref,
      title: garment?.title ?? req.custom?.title,
      idempotencyKey: key,
    });
    const apiMs = Math.round(performance.now() - tApi);

    if (state.status === 'success') looks.set(lk, state, LOOK_TTL_MS);
    else if (state.status === 'failed') refund(req.visitorId);
    else pending.set(state.id, { lookKey: lk, visitorId: req.visitorId });

    const timings: ServerTimings = {
      totalMs: Math.round(performance.now() - t0),
      queueMs: Math.round(queueMs),
      apiMs,
      garmentMs: resolved.ms,
      garmentSource: resolved.source,
      cache: 'miss',
      apiCalls: log.calls.length,
    };
    recordTryOn({ at: Date.now(), ...timings, outcome: state.status, mode: backend.mode });
    return {
      ok: true,
      body: {
        tryOnId: state.id,
        status: state.status,
        resultUrl: state.resultUrl,
        message: state.message,
        idempotencyKey: key,
        timings,
        budget: checkBudget(req.visitorId),
      },
    };
  } catch (error) {
    if (spent) refund(req.visitorId);
    const apiError = toApiError(error);
    if (apiError.code === 'INVALID_IMAGE_ID') {
      // Clothsy doesn't say which id expired: forget both, the client uploads its photo again.
      if (garment) forgetGarment(backend.mode, garment.id);
      forgetPerson(backend.mode, req.personHash);
    }
    recordTryOn({
      at: Date.now(),
      totalMs: Math.round(performance.now() - t0),
      queueMs: Math.round(queueMs),
      apiMs: 0,
      garmentMs: resolved.ms,
      garmentSource: resolved.source,
      cache: 'miss',
      outcome: 'error',
      mode: backend.mode,
    });
    return { ok: false, error: apiError };
  }
}

/** Checks a try-on that was still rendering when the sync endpoint returned. */
export async function pollTryOn(id: string): Promise<Outcome<TryOnState & { apiMs: number }>> {
  const backend = createBackend();
  const t0 = performance.now();
  try {
    const state = await backend.retrieve(id);
    const p = pending.get(id);
    if (p && state.status !== 'pending') {
      pending.delete(id);
      if (state.status === 'success') looks.set(p.lookKey, state, LOOK_TTL_MS);
      else refund(p.visitorId);
    }
    return { ok: true, body: { ...state, apiMs: Math.round(performance.now() - t0) } };
  } catch (error) {
    return { ok: false, error: toApiError(error) };
  }
}

export function lookCacheSize(): number {
  return looks.size;
}
