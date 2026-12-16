import { after, type NextRequest } from 'next/server';
import { z } from 'zod';
import { getGarment } from '@/lib/catalog';
import { createBackend } from '@/server/backend';
import { warmGarments } from '@/server/garments';
import { badRequest, fail, forbidden, ok, sameOrigin } from '@/server/http';

export const maxDuration = 30;

const Body = z.object({ ids: z.array(z.string().regex(/^[a-z0-9-]{2,40}$/)).min(1).max(6) });

/** Uploads garments the shopper is looking at (free), so picking one starts rendering at once. */
export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return fail(forbidden, request);
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(badRequest('Send { ids: [...] } with up to 6 garment ids.'), request);
  const garments = parsed.data.ids.map(getGarment).filter((g) => g !== undefined);
  after(() => warmGarments(createBackend(), garments, garments.length).then(() => undefined));
  return ok({ queued: garments.map((g) => g.id) }, request, undefined, 202);
}
