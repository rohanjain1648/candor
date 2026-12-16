/**
 * The try-on backend: Clothsy AI through its official SDK (live), or a local simulation that
 * never spends a credit (mock). Both expose the same calls, so every route and test runs in
 * either mode.
 */
import { Clothsy, TryOnFailedError, TryOnTimeoutError } from 'clothsy-ai';
import { serverEnv } from './env';
import { simulateRender, mockStore } from './mock-render';

export type TryOnStatus = 'pending' | 'success' | 'failed';

export interface TryOnState {
  id: string;
  status: TryOnStatus;
  resultUrl: string | null;
  message?: string;
}

export type GarmentRef = { imageId: string } | { url: string };

export interface StartParams {
  personImageId: string;
  garment: GarmentRef;
  title?: string;
  idempotencyKey: string;
}

/** Every request this backend made to Clothsy AI, with timings. */
export interface CallLog {
  calls: { method: string; path: string; status: number; ms: number }[];
}

export interface TryOnBackend {
  readonly mode: 'live' | 'mock';
  uploadImage(bytes: Uint8Array, contentType: 'image/jpeg' | 'image/png'): Promise<{ id: string; expiresAt: string }>;
  /**
   * Starts a try-on on the sync endpoint, which holds the request until the image is ready
   * (about 45 s at most). Resolves with the final state, or `pending` if it is still rendering.
   */
  runSync(params: StartParams): Promise<TryOnState>;
  retrieve(id: string): Promise<TryOnState>;
  credits(): Promise<number | null>;
}

function timedFetch(log: CallLog): typeof fetch {
  return async (input, init) => {
    const t0 = performance.now();
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const response = await fetch(input, init);
    log.calls.push({
      method: init?.method ?? 'GET',
      path: new URL(url).pathname.replace(/^\/api\/v1/, ''),
      status: response.status,
      ms: Math.round(performance.now() - t0),
    });
    return response;
  };
}

class LiveBackend implements TryOnBackend {
  readonly mode = 'live' as const;
  private readonly client: Clothsy;

  constructor(apiKey: string, log: CallLog) {
    // One retry for network blips and 5xx; rate limits are queued by our own token bucket.
    this.client = new Clothsy({ apiKey, fetch: timedFetch(log), maxRetries: 1, timeoutMs: 60_000 });
  }

  uploadImage(bytes: Uint8Array, contentType: 'image/jpeg' | 'image/png') {
    return this.client.images.upload(bytes, { contentType, filename: contentType === 'image/png' ? 'photo.png' : 'photo.jpg' });
  }

  async runSync(params: StartParams): Promise<TryOnState> {
    try {
      // timeoutMs 0: if the sync endpoint answers 202 (still rendering), check once and hand
      // the id back instead of polling inside this request. The browser polls from there.
      const done = await this.client.tryons.run(
        {
          person: { imageId: params.personImageId },
          garment: params.garment,
          title: params.title,
          consent: true,
          idempotencyKey: params.idempotencyKey,
        },
        { timeoutMs: 0 },
      );
      return { id: done.id, status: 'success', resultUrl: done.resultUrl };
    } catch (error) {
      if (error instanceof TryOnFailedError) return { id: error.tryOnId, status: 'failed', resultUrl: null, message: error.message };
      if (error instanceof TryOnTimeoutError) return { id: error.tryOnId, status: 'pending', resultUrl: null };
      throw error;
    }
  }

  async retrieve(id: string): Promise<TryOnState> {
    const t = await this.client.tryons.retrieve(id);
    return { id: t.id, status: t.status, resultUrl: t.resultUrl, message: t.message };
  }

  credits() {
    return this.client.account.credits();
  }
}

class MockBackend implements TryOnBackend {
  readonly mode = 'mock' as const;

  constructor(private readonly log: CallLog) {}

  private note(method: string, path: string, t0: number, status = 200) {
    this.log.calls.push({ method, path, status, ms: Math.round(performance.now() - t0) });
  }

  async uploadImage(bytes: Uint8Array) {
    const t0 = performance.now();
    const id = mockStore.putImage(bytes);
    this.note('POST', '/images', t0, 201);
    return { id, expiresAt: new Date(Date.now() + 24 * 3600_000).toISOString() };
  }

  async runSync(params: StartParams): Promise<TryOnState> {
    const t0 = performance.now();
    const state = await simulateRender(params, serverEnv().mockRenderMs);
    this.note('POST', '/tryons/sync', t0, 200);
    return state;
  }

  async retrieve(id: string): Promise<TryOnState> {
    const t0 = performance.now();
    const state = mockStore.getTryOn(id);
    this.note('GET', `/tryons/${id}`, t0, state ? 200 : 404);
    if (!state) throw Object.assign(new Error('Not found'), { code: 'NOT_FOUND', status: 404 });
    return state;
  }

  async credits() {
    return 999;
  }
}

export function createBackend(log: CallLog = { calls: [] }): TryOnBackend {
  const env = serverEnv();
  return env.mode === 'live' && env.apiKey ? new LiveBackend(env.apiKey, log) : new MockBackend(log);
}
