/** Typed calls to Candor's own API. The Clothsy AI key never reaches the browser. */
import type {
  ApiErrorBody,
  EngineSnapshot,
  GarmentUploadResponse,
  PersonUploadResponse,
  PollResponse,
  TryOnResponse,
} from '@/lib/api-types';
import type { Category } from '@/lib/catalog';

export class ApiFailure extends Error {
  constructor(readonly body: ApiErrorBody) {
    super(body.message);
  }
}

const OFFLINE: ApiErrorBody = {
  status: 0,
  code: 'OFFLINE',
  message: "Can't reach Candor. Check your connection; your looks will carry on when it's back.",
  retryable: true,
  fix: 'wait',
};

async function call<T>(input: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(input, { ...init, credentials: 'same-origin' });
  } catch {
    throw new ApiFailure(OFFLINE);
  }
  const body = (await res.json().catch(() => null)) as { error?: ApiErrorBody } | null;
  if (!res.ok) {
    throw new ApiFailure(
      body?.error ?? { status: res.status, code: 'ERROR', message: 'Something went wrong on our side. Try again.', retryable: res.status >= 500 },
    );
  }
  return body as T;
}

const json = (data: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(data),
});

export const api = {
  uploadPerson(photo: Blob, warm: string[] = []) {
    const form = new FormData();
    form.append('file', photo, 'photo.jpg');
    form.append('consent', 'true');
    if (warm.length) form.append('warm', warm.join(','));
    return call<PersonUploadResponse>('/api/person', { method: 'POST', body: form });
  },
  tryOn(body: {
    personImageId: string;
    personHash: string;
    garmentId?: string;
    custom?: { imageId: string; title: string };
    attempt: number;
  }) {
    return call<TryOnResponse>('/api/tryon', json(body));
  },
  poll(id: string) {
    return call<PollResponse>(`/api/tryon/${encodeURIComponent(id)}`);
  },
  uploadGarment(file: Blob, title: string, category: Category) {
    const form = new FormData();
    form.append('file', file, 'garment');
    form.append('title', title);
    form.append('category', category);
    return call<GarmentUploadResponse>('/api/garment', { method: 'POST', body: form });
  },
  warm(ids: string[]) {
    return call<{ queued: string[] }>('/api/warm', json({ ids: ids.slice(0, 6) }));
  },
  engine() {
    return call<EngineSnapshot>('/api/engine', { cache: 'no-store' });
  },
};

/**
 * Where the browser loads a result from: mock results are already same-origin; Clothsy
 * results go through our pass-through proxy so their pixels can be measured.
 */
export function displayUrl(resultUrl: string): string {
  return resultUrl.startsWith('/') ? resultUrl : `/api/result?u=${encodeURIComponent(resultUrl)}`;
}
