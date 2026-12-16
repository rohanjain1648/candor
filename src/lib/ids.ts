/**
 * Content hashes and idempotency keys.
 *
 * Idempotency keys are derived from (photo, garment, attempt) instead of being random. A
 * reload, a retried request or a second tab asking for the same look reuses the same key, so
 * Clothsy AI returns the try-on already running instead of charging a second credit.
 * "Try again" bumps the attempt number to get a fresh render on purpose.
 */

const toHex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

export async function sha256Hex(data: ArrayBuffer | Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data instanceof Uint8Array ? data : new Uint8Array(data);
  return toHex(await globalThis.crypto.subtle.digest('SHA-256', bytes as BufferSource));
}

export const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9_-]{8,128}$/;

export async function idempotencyKey(personHash: string, garmentKey: string, attempt: number): Promise<string> {
  const digest = await sha256Hex(`candor:v1:${personHash}:${garmentKey}:${attempt}`);
  return `cdr_${digest.slice(0, 40)}`;
}

/** Cache key for a finished look: same photo and same garment means the same result. */
export function lookKey(personHash: string, garmentKey: string, attempt: number): string {
  return `${personHash.slice(0, 24)}:${garmentKey}:${attempt}`;
}
