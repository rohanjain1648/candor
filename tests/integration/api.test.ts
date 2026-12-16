/**
 * The API routes, called as Next.js route handlers in mock mode (no network, no credits).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { deltaE2000, hexToLab } from '@/lib/color';
import { POST as postPerson } from '@/app/api/person/route';
import { POST as postTryOn } from '@/app/api/tryon/route';
import { GET as getTryOn } from '@/app/api/tryon/[id]/route';
import { GET as getMockResult } from '@/app/api/mock-result/[id]/route';
import { GET as getEngine } from '@/app/api/engine/route';
import { GET as getResult } from '@/app/api/result/route';
import { GET as getHealth } from '@/app/api/health/route';
import { POST as postGarment } from '@/app/api/garment/route';
import { resetServerEnv } from '@/server/env';
import { mockStore } from '@/server/mock-render';
import { resetMetrics } from '@/server/metrics';
import { resetBudgets } from '@/server/visitor';

const ORIGIN = 'http://localhost:3200';

function req(path: string, init: { method?: string; body?: BodyInit; json?: unknown; cookie?: string; origin?: string } = {}) {
  const headers = new Headers({ host: 'localhost:3200' });
  if (init.cookie) headers.set('cookie', init.cookie);
  if (init.origin) headers.set('origin', init.origin);
  let body = init.body;
  if (init.json !== undefined) {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(init.json);
  }
  return new NextRequest(`${ORIGIN}${path}`, { method: init.method ?? (body ? 'POST' : 'GET'), headers, body });
}

const params = <T>(p: T) => ({ params: Promise.resolve(p) });

async function photo(width = 600, height = 900, hue = 0): Promise<Uint8Array> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="hsl(${hue},10%,80%)"/>
    <ellipse cx="${width / 2}" cy="${height * 0.15}" rx="${width * 0.08}" ry="${height * 0.07}" fill="#a0785a"/>
    <rect x="${width * 0.35}" y="${height * 0.24}" width="${width * 0.3}" height="${height * 0.6}" fill="#f4f4f4"/></svg>`;
  return new Uint8Array(await sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer());
}

function personForm(bytes: Uint8Array, opts: { consent?: boolean; type?: string } = {}) {
  const fd = new FormData();
  fd.append('file', new Blob([bytes as BlobPart], { type: opts.type ?? 'image/jpeg' }), 'me.jpg');
  if (opts.consent !== false) fd.append('consent', 'true');
  return fd;
}

const cookieOf = (res: Response) => res.headers.get('set-cookie')?.split(';')[0] ?? '';

beforeAll(() => {
  process.env.CLOTHSY_MODE = 'mock';
  process.env.MOCK_RENDER_MS = '40';
  process.env.TRYON_BUDGET_PER_VISITOR = '4';
  process.env.TRYON_BUDGET_PER_DAY = '50';
  resetServerEnv();
});

afterAll(() => {
  for (const k of ['CLOTHSY_MODE', 'MOCK_RENDER_MS', 'TRYON_BUDGET_PER_VISITOR', 'TRYON_BUDGET_PER_DAY']) delete process.env[k];
  resetServerEnv();
});

beforeEach(() => {
  resetBudgets();
  resetMetrics();
});

describe('health', () => {
  it('reports mock mode and the rack size', async () => {
    const body = await getHealth().json();
    expect(body).toMatchObject({ ok: true, mode: 'mock' });
    expect(body.garments).toBeGreaterThan(0);
  });
});

describe('POST /api/person', () => {
  it('requires consent', async () => {
    const res = await postPerson(req('/api/person', { body: personForm(await photo(), { consent: false }) }));
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('CONSENT_REQUIRED');
  });

  it('refuses formats Clothsy cannot read and photos that are too small', async () => {
    const webp = new Uint8Array(await sharp(await photo()).webp().toBuffer());
    const bad = await postPerson(req('/api/person', { body: personForm(webp, { type: 'image/webp' }) }));
    expect(bad.status).toBe(415);
    const tiny = await postPerson(req('/api/person', { body: personForm(await photo(200, 300)) }));
    expect(tiny.status).toBe(422);
    expect((await tiny.json()).error.code).toBe('PHOTO_TOO_SMALL');
  });

  it('uploads once and reuses the id for the same bytes', async () => {
    const bytes = await photo(600, 900, 40);
    const first = await postPerson(req('/api/person', { body: personForm(bytes) }));
    expect(first.status).toBe(200);
    expect(cookieOf(first)).toMatch(/^cdr_v=[a-f0-9]{32}\./);
    const a = await first.json();
    expect(a.imageId).toMatch(/^img_mock_/);
    expect(a.personHash).toMatch(/^[a-f0-9]{64}$/);
    expect(a.reused).toBe(false);
    const b = await (await postPerson(req('/api/person', { body: personForm(bytes) }))).json();
    expect(b).toMatchObject({ imageId: a.imageId, reused: true, uploadMs: 0 });
  });

  it('refuses uploads posted from another site', async () => {
    const res = await postPerson(req('/api/person', { body: personForm(await photo()), origin: 'https://elsewhere.example' }));
    expect(res.status).toBe(403);
  });
});

describe('try-on flow', () => {
  let person: { imageId: string; personHash: string };
  let cookie: string;

  beforeAll(async () => {
    const res = await postPerson(req('/api/person', { body: personForm(await photo(600, 900, 200)) }));
    cookie = cookieOf(res);
    person = await res.json();
  });

  const tryOn = (json: Record<string, unknown>, extra: { origin?: string } = {}) =>
    postTryOn(req('/api/tryon', { json: { personImageId: person.imageId, personHash: person.personHash, ...json }, cookie, ...extra }));

  it('renders, then serves the same look from cache without an API call', async () => {
    const first = await tryOn({ garmentId: 'camel-trench' });
    expect(first.status).toBe(200);
    const a = await first.json();
    expect(a.status).toBe('success');
    expect(a.resultUrl).toMatch(/^\/api\/mock-result\/mock_/);
    expect(a.idempotencyKey).toMatch(/^cdr_[a-f0-9]{40}$/);
    expect(a.timings).toMatchObject({ cache: 'miss' });
    expect(a.timings.apiCalls).toBeGreaterThanOrEqual(1);
    expect(a.budget.visitorLeft).toBe(3);

    const b = await (await tryOn({ garmentId: 'camel-trench' })).json();
    expect(b).toMatchObject({ tryOnId: a.tryOnId, resultUrl: a.resultUrl, idempotencyKey: a.idempotencyKey });
    expect(b.timings).toMatchObject({ cache: 'hit', apiCalls: 0 });
    expect(b.budget.visitorLeft).toBe(3);

    const image = await getMockResult(req(a.resultUrl), params({ id: a.tryOnId }));
    expect(image.headers.get('content-type')).toBe('image/jpeg');
    const meta = await sharp(Buffer.from(await image.arrayBuffer())).metadata();
    expect(meta.width).toBe(600);

    const status = await (await getTryOn(req(`/api/tryon/${a.tryOnId}`), params({ id: a.tryOnId }))).json();
    expect(status).toMatchObject({ id: a.tryOnId, status: 'success' });
  });

  it('reuses the uploaded garment id for the next try-on', async () => {
    const first = await (await tryOn({ garmentId: 'field-parka' })).json();
    expect(first.timings.garmentSource).toMatch(/upload|id/);
    const again = await (await tryOn({ garmentId: 'field-parka', attempt: 1 })).json();
    expect(again.timings).toMatchObject({ garmentSource: 'id', garmentMs: 0, cache: 'miss' });
    expect(again.idempotencyKey).not.toBe(first.idempotencyKey);
  });

  it('shares one render and one credit between identical requests in flight', async () => {
    const [x, y] = await Promise.all([tryOn({ garmentId: 'olive-bomber' }), tryOn({ garmentId: 'olive-bomber' })]);
    const [a, b] = [await x.json(), await y.json()];
    expect(a.tryOnId).toBe(b.tryOnId);
    expect(a.budget.visitorLeft).toBe(3);
  });

  it('stops at the visitor budget but keeps serving saved looks', async () => {
    for (let attempt = 0; attempt < 4; attempt++) {
      expect((await tryOn({ garmentId: 'camel-trench', attempt: attempt + 5 })).status).toBe(200);
    }
    const over = await tryOn({ garmentId: 'camel-trench', attempt: 20 });
    expect(over.status).toBe(429);
    expect((await over.json()).error.code).toBe('BUDGET_EXCEEDED');
    expect((await tryOn({ garmentId: 'camel-trench', attempt: 5 })).status).toBe(200);
  });

  it('asks for the photo again when its id has expired', async () => {
    const res = await postTryOn(
      req('/api/tryon', { json: { personImageId: 'img_mock_expired', personHash: person.personHash, garmentId: 'camel-trench', attempt: 9 }, cookie }),
    );
    expect(res.status).toBe(410);
    expect((await res.json()).error).toMatchObject({ code: 'INVALID_IMAGE_ID', fix: 'retake-photo', retryable: true });
  });

  it('validates input and origin', async () => {
    expect((await tryOn({ garmentId: 'no-such-thing' })).status).toBe(404);
    expect((await tryOn({})).status).toBe(400);
    expect((await tryOn({ garmentId: 'camel-trench', custom: { imageId: 'img_x1', title: 'shirt' } })).status).toBe(400);
    expect((await tryOn({ garmentId: 'camel-trench' }, { origin: 'https://elsewhere.example' })).status).toBe(403);
    expect((await postTryOn(req('/api/tryon', { body: 'not json', cookie }))).status).toBe(400);
  });

  it('exposes engine metrics without secrets', async () => {
    await tryOn({ garmentId: 'camel-trench' });
    const engine = await (await getEngine(req('/api/engine', { cookie }))).json();
    expect(engine.mode).toBe('mock');
    expect(engine.metrics.tryOns).toBeGreaterThan(0);
    expect(engine.limits.tryOnStarts.capacity).toBe(12);
    expect(engine.budget).not.toBeNull();
    expect(JSON.stringify(engine)).not.toMatch(/clothsy_live_|img_mock_/);
  });
});

describe('bring your own garment', () => {
  it('converts any format to JPEG, measures it and uploads it', async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="650"><rect width="100%" height="100%" fill="#fff"/><rect x="120" y="100" width="260" height="420" fill="#1f6f5c"/></svg>`;
    const webp = await sharp(Buffer.from(svg)).webp().toBuffer();
    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array(webp)], { type: 'image/webp' }), 'shirt.webp');
    fd.append('title', 'teal button-down shirt, long sleeves');
    fd.append('category', 'top');
    const res = await postGarment(req('/api/garment', { body: fd }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.imageId).toMatch(/^img_mock_/);
    // Lossy WebP in, JPEG out: within a just-noticeable difference of the true colour.
    expect(deltaE2000(hexToLab(body.signature.swatch), hexToLab('#1f6f5c'))).toBeLessThan(1.5);
    expect(body).toMatchObject({ category: 'top', width: 500, height: 650 });
    expect(mockStore.getImage(body.imageId)?.[0]).toBe(0xff);
  });

  it('needs a category and a title', async () => {
    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array(4)]), 'x');
    fd.append('category', 'hat');
    expect((await postGarment(req('/api/garment', { body: fd }))).status).toBe(400);
  });
});

describe('result proxy', () => {
  it('refuses anything that is not a Clothsy result URL', async () => {
    expect((await getResult(req('/api/result?u=http%3A%2F%2F169.254.169.254%2F'))).status).toBe(400);
    expect((await getResult(req('/api/result'))).status).toBe(400);
  });
});
