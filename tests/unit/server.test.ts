import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ClothsyError, RateLimitError } from 'clothsy-ai';
import { composeTitle } from '@/lib/catalog';
import { idempotencyKey, IDEMPOTENCY_KEY_RE, lookKey, sha256Hex } from '@/lib/ids';
import { formatMs, overheadMs, perceivedWaitMs, renderMs } from '@/lib/timing';
import { resetServerEnv } from '@/server/env';
import { toApiError } from '@/server/errors';
import { sniffImage } from '@/server/http';
import { RateLimitedError, TokenBucket } from '@/server/rate-limit';
import { allowedResultUrl } from '@/server/result-proxy';
import { TtlCache } from '@/server/ttl-cache';
import { checkBudget, newVisitorCookie, readVisitor, refund, resetBudgets, spend } from '@/server/visitor';

describe('token bucket (12 try-on starts a minute)', () => {
  it('allows a burst up to capacity, then refills over time', () => {
    let now = 0;
    const bucket = new TokenBucket(12, 12 / 60_000, () => now);
    for (let i = 0; i < 12; i++) expect(bucket.tryTake()).toBe(true);
    expect(bucket.tryTake()).toBe(false);
    expect(bucket.msUntilNext()).toBe(5000);
    now += 5000;
    expect(bucket.tryTake()).toBe(true);
  });

  it('waits its turn within the limit and refuses beyond it', async () => {
    let now = 0;
    const bucket = new TokenBucket(1, 1 / 1000, () => now);
    const sleep = async (ms: number) => {
      now += ms;
    };
    expect(await bucket.take(5000, sleep)).toBe(0);
    expect(await bucket.take(5000, sleep)).toBe(1000);
    await expect(bucket.take(10, sleep)).rejects.toBeInstanceOf(RateLimitedError);
  });
});

describe('ttl cache', () => {
  it('expires entries and evicts the oldest past capacity', () => {
    let now = 0;
    const cache = new TtlCache<string>(2, () => now);
    cache.set('a', '1', 100);
    cache.set('b', '2', 100);
    cache.set('c', '3', 100);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('c')).toBe('3');
    now = 150;
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('c')).toBeUndefined();
  });
});

describe('idempotency keys', () => {
  it('are deterministic per photo, garment and attempt, and valid for Clothsy', async () => {
    const photo = await sha256Hex('photo-bytes');
    const a = await idempotencyKey(photo, 'field-parka', 0);
    expect(a).toBe(await idempotencyKey(photo, 'field-parka', 0));
    expect(a).not.toBe(await idempotencyKey(photo, 'field-parka', 1));
    expect(a).not.toBe(await idempotencyKey(photo, 'camel-trench', 0));
    expect(a).toMatch(IDEMPOTENCY_KEY_RE);
    expect(a).toMatch(/^cdr_[a-f0-9]{40}$/);
    expect(lookKey(photo, 'field-parka', 0)).toBe(`${photo.slice(0, 24)}:field-parka:0`);
  });

  it('hashes like SHA-256', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('error mapping', () => {
  it('turns Clothsy errors into next steps for the shopper', () => {
    const rejected = toApiError(new ClothsyError('nope', { code: 'PERSON_PHOTO_REJECTED', status: 422 }));
    expect(rejected.code).toBe('PERSON_PHOTO_REJECTED');
    expect(rejected.fix).toBe('retake-photo');
    const limited = toApiError(new RateLimitedError(2500));
    expect(limited).toMatchObject({ code: 'RATE_LIMITED', status: 429, retryAfterMs: 2500 });
    expect(toApiError(new Error('socket hang up'))).toMatchObject({ code: 'ERROR', retryable: true });
    expect(toApiError(Object.assign(new Error('x'), { code: 'INVALID_IMAGE_ID' })).fix).toBe('retake-photo');
  });

  it('honours Retry-After from the SDK', () => {
    const err = new RateLimitError('slow down', { code: 'RATE_LIMITED', status: 429, retryAfter: 7 });
    expect(toApiError(err).retryAfterMs).toBe(7000);
  });
});

describe('visitor cookie and budgets', () => {
  beforeEach(() => {
    process.env.TRYON_BUDGET_PER_VISITOR = '2';
    process.env.TRYON_BUDGET_PER_DAY = '3';
    resetServerEnv();
    resetBudgets();
  });
  afterEach(() => {
    delete process.env.TRYON_BUDGET_PER_VISITOR;
    delete process.env.TRYON_BUDGET_PER_DAY;
    resetServerEnv();
  });

  it('signs and verifies visitor ids', () => {
    const { id, value } = newVisitorCookie();
    expect(readVisitor(value)).toBe(id);
    expect(readVisitor(`${id}.AAAAAAAAAAAAAAAAAAAAAA`)).toBeNull();
    expect(readVisitor('garbage')).toBeNull();
    expect(readVisitor(undefined)).toBeNull();
  });

  it('caps renders per visitor and per day, and refunds failures', () => {
    expect(checkBudget('a')).toMatchObject({ allowed: true, visitorLeft: 2, dayLeft: 3 });
    spend('a');
    spend('a');
    expect(checkBudget('a').allowed).toBe(false);
    refund('a');
    expect(checkBudget('a').visitorLeft).toBe(1);
    spend('b');
    spend('b');
    expect(checkBudget('c')).toMatchObject({ allowed: false, dayLeft: 0 });
  });
});

describe('input guards', () => {
  it('recognises JPEG and PNG by their bytes', () => {
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe('image/jpeg');
    expect(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe('image/png');
    expect(sniffImage(new TextEncoder().encode('RIFF....WEBP'))).toBeNull();
  });

  it('only proxies https result URLs on Clothsy hosts', () => {
    expect(allowedResultUrl('https://api.clothsyai.fabricvton.com/i/abc.jpg')).not.toBeNull();
    expect(allowedResultUrl('https://fabricvton.com/x.png')).not.toBeNull();
    expect(allowedResultUrl('http://api.clothsyai.fabricvton.com/i/abc.jpg')).toBeNull();
    expect(allowedResultUrl('https://evilfabricvton.com/x.jpg')).toBeNull();
    expect(allowedResultUrl('https://api.clothsyai.fabricvton.com:8443/x.jpg')).toBeNull();
    expect(allowedResultUrl('https://169.254.169.254/latest/meta-data')).toBeNull();
    expect(allowedResultUrl('not a url')).toBeNull();
    expect(allowedResultUrl(null)).toBeNull();
  });
});

describe('titles and timings', () => {
  it('composes precise titles within 120 characters', () => {
    expect(composeTitle({ color: '', garment: 'sage green hooded parka jacket', details: ['long sleeves'] })).toBe('sage green hooded parka jacket, long sleeves');
    const long = composeTitle({ color: 'Navy', garment: 'x'.repeat(200) });
    expect(long.length).toBeLessThanOrEqual(120);
  });

  it('separates render time from what the shopper actually waited', () => {
    const t = { pickedAt: 0, requestAt: 50, respondedAt: 9050, readyAt: 9300, viewedAt: 4000 };
    expect(renderMs(t)).toBe(9300);
    expect(perceivedWaitMs(t)).toBe(5300);
    expect(overheadMs({ ...t, server: { totalMs: 8800, queueMs: 0, apiMs: 8500, garmentMs: 0, garmentSource: 'id', cache: 'miss', apiCalls: 1 } })).toBeGreaterThanOrEqual(0);
    expect(formatMs(9300)).toBe('9.3 s');
    expect(formatMs(null)).toBe('–');
  });
});

describe('durations', () => {
  it('reads long lifetimes in hours and minutes', async () => {
    const { formatDuration } = await import('@/lib/timing');
    expect(formatDuration(85_315_000)).toBe('23 h 42 min');
    expect(formatDuration(12 * 60_000)).toBe('12 min');
    expect(formatDuration(2 * 3600_000)).toBe('2 h');
    expect(formatMs(85_315_000)).toBe('23 h 42 min');
    expect(formatMs(42_000)).toBe('42 s');
  });
});
