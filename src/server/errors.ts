/**
 * Maps Clothsy AI errors to what the shopper should do next. A rejected photo points back to
 * the readiness coach instead of a dead end.
 */
import { ClothsyError, RateLimitError } from 'clothsy-ai';
import { RateLimitedError } from './rate-limit';

export interface ApiError {
  status: number;
  code: string;
  message: string;
  retryable: boolean;
  retryAfterMs?: number;
  /** Which part of the flow can fix it. */
  fix?: 'retake-photo' | 'pick-another' | 'wait';
}

const MESSAGES: Record<string, Omit<ApiError, 'code'>> = {
  PERSON_PHOTO_REJECTED: { status: 422, message: 'Clothsy could not use this photo. Retake it with the coach: just you, facing the camera, in good light.', retryable: false, fix: 'retake-photo' },
  IMAGE_REJECTED: { status: 422, message: 'This photo or item is not available for virtual try-on.', retryable: false, fix: 'retake-photo' },
  GARMENT_REJECTED: { status: 422, message: "This item isn't available for virtual try-on. Try another piece.", retryable: false, fix: 'pick-another' },
  IMAGE_TOO_LARGE: { status: 413, message: 'That image is too large. Use a JPEG or PNG under 4 MB.', retryable: false, fix: 'retake-photo' },
  UNSUPPORTED_IMAGE: { status: 415, message: 'Use a JPEG or PNG image.', retryable: false, fix: 'retake-photo' },
  INVALID_IMAGE_ID: { status: 410, message: 'Your photo expired after 24 hours. It will be sent again.', retryable: true, fix: 'retake-photo' },
  INSUFFICIENT_CREDITS: { status: 503, message: 'The demo has used up its try-on credits for now. Saved looks still work.', retryable: false, fix: 'wait' },
  RATE_LIMITED: { status: 429, message: 'Lots of people are trying things on. Your look is queued.', retryable: true, fix: 'wait' },
  BUDGET_EXCEEDED: { status: 429, message: "You've reached today's free try-ons on this demo. Your saved looks are still here.", retryable: false, fix: 'wait' },
  INVALID_API_KEY: { status: 503, message: 'Try-on is not available right now.', retryable: false },
  CONSENT_REQUIRED: { status: 400, message: 'Please confirm you agree to your photo being processed.', retryable: false, fix: 'retake-photo' },
};

const FALLBACK: Omit<ApiError, 'code'> = { status: 503, message: 'Try-on is busy right now. Trying again usually works.', retryable: true, fix: 'wait' };

export function toApiError(error: unknown): ApiError {
  if (error instanceof RateLimitedError) {
    return { code: 'RATE_LIMITED', ...MESSAGES.RATE_LIMITED, retryAfterMs: error.retryAfterMs };
  }
  if (error instanceof RateLimitError) {
    return { code: 'RATE_LIMITED', ...MESSAGES.RATE_LIMITED, retryAfterMs: (error.retryAfter ?? 5) * 1000 };
  }
  if (error instanceof ClothsyError) {
    const known = MESSAGES[error.code];
    if (known) return { code: error.code, ...known };
    if (error.status && error.status >= 500) return { code: error.code, ...FALLBACK };
    return { code: error.code || 'ERROR', ...FALLBACK, retryable: false };
  }
  const code = (error as { code?: string })?.code;
  if (code && MESSAGES[code]) return { code, ...MESSAGES[code] };
  return { code: 'ERROR', ...FALLBACK };
}

export function errorJson(error: ApiError): Response {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  if (error.retryAfterMs) headers['Retry-After'] = String(Math.ceil(error.retryAfterMs / 1000));
  return new Response(JSON.stringify({ error }), { status: error.status, headers });
}

export function budgetError(): ApiError {
  return { code: 'BUDGET_EXCEEDED', ...MESSAGES.BUDGET_EXCEEDED };
}
