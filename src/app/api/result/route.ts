import type { NextRequest } from 'next/server';
import { allowedResultUrl, proxyResult } from '@/server/result-proxy';

export const maxDuration = 30;

/** GET /api/result?u=<Clothsy resultUrl>: the try-on image, byte for byte, from this origin. */
export async function GET(request: NextRequest) {
  const url = allowedResultUrl(request.nextUrl.searchParams.get('u'));
  if (!url) {
    return Response.json({ error: { code: 'BAD_REQUEST', message: 'Not a Clothsy AI result URL.' } }, { status: 400 });
  }
  return proxyResult(url);
}
