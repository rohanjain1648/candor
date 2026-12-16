import type { NextRequest } from 'next/server';
import { fail, ok } from '@/server/http';
import { statusPolls } from '@/server/rate-limit';
import { pollTryOn } from '@/server/tryon-service';

export const maxDuration = 20;

/** Status of a try-on that was still rendering when POST /api/tryon answered. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[A-Za-z0-9_-]{4,128}$/.test(id)) {
    return fail({ status: 400, code: 'BAD_REQUEST', message: 'Unknown try-on id.', retryable: false }, request);
  }
  if (!statusPolls.tryTake()) {
    return fail({ status: 429, code: 'RATE_LIMITED', message: 'Checking too often; slowing down.', retryable: true, retryAfterMs: statusPolls.msUntilNext(), fix: 'wait' }, request);
  }
  const result = await pollTryOn(id);
  return result.ok ? ok(result.body, request) : fail(result.error, request);
}
