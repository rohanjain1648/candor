import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { badRequest, fail, forbidden, ok, sameOrigin, visitorFrom } from '@/server/http';
import { startTryOn } from '@/server/tryon-service';

/** The sync endpoint holds a request for up to ~45 s while the image renders. */
export const maxDuration = 60;

const imageId = z.string().regex(/^img_[A-Za-z0-9_-]{2,120}$/, 'Unknown photo id');

const Body = z
  .object({
    personImageId: imageId,
    personHash: z.string().regex(/^[a-f0-9]{64}$/, 'Unknown photo'),
    garmentId: z.string().regex(/^[a-z0-9-]{2,40}$/).optional(),
    custom: z.object({ imageId, title: z.string().trim().min(2).max(120) }).optional(),
    attempt: z.number().int().min(0).max(20).default(0),
  })
  .refine((b) => Boolean(b.garmentId) !== Boolean(b.custom), { message: 'Pick exactly one garment.' });

export async function POST(request: NextRequest) {
  const visitor = visitorFrom(request);
  if (!sameOrigin(request)) return fail(forbidden, request, visitor);

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return fail(badRequest('Send a JSON body.'), request, visitor);
  }
  const parsed = Body.safeParse(json);
  if (!parsed.success) return fail(badRequest(parsed.error.issues[0]?.message ?? 'Invalid request.'), request, visitor);

  const result = await startTryOn({ visitorId: visitor.id, ...parsed.data });
  return result.ok ? ok(result.body, request, visitor) : fail(result.error, request, visitor);
}
