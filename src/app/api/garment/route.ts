import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { createBackend } from '@/server/backend';
import { toApiError } from '@/server/errors';
import { garmentSignature, prepareGarmentImage } from '@/server/garment-prep';
import { badRequest, fail, forbidden, ok, sameOrigin, visitorFrom } from '@/server/http';
import { recordUpload } from '@/server/metrics';
import { imageUploads } from '@/server/rate-limit';

export const maxDuration = 30;

const MAX_INPUT_BYTES = 12 * 1024 * 1024;
const Fields = z.object({
  title: z.string().trim().min(2, 'Describe the item in a few words.').max(120),
  category: z.enum(['top', 'outerwear', 'dress', 'bottom']),
});

/**
 * Bring your own garment: POST multipart `file` (a product photo in any common format),
 * `title` and `category`. Returns a Clothsy image id plus the colour signature.
 */
export async function POST(request: NextRequest) {
  const visitor = visitorFrom(request);
  if (!sameOrigin(request)) return fail(forbidden, request, visitor);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail(badRequest('Send the product photo as multipart form data.'), request, visitor);
  }
  const fields = Fields.safeParse({ title: form.get('title'), category: form.get('category') });
  if (!fields.success) return fail(badRequest(fields.error.issues[0]?.message ?? 'Invalid item details.'), request, visitor);
  const file = form.get('file');
  if (!(file instanceof Blob)) return fail(badRequest('Attach the product photo in the `file` field.'), request, visitor);
  if (file.size > MAX_INPUT_BYTES) return fail({ status: 413, code: 'IMAGE_TOO_LARGE', message: 'Use a product photo under 12 MB.', retryable: false, fix: 'pick-another' }, request, visitor);

  const t0 = performance.now();
  let prepared;
  let signature;
  try {
    prepared = await prepareGarmentImage(new Uint8Array(await file.arrayBuffer()));
    signature = await garmentSignature(prepared.jpeg);
  } catch {
    return fail({ status: 415, code: 'UNSUPPORTED_IMAGE', message: 'That file could not be read as an image.', retryable: false, fix: 'pick-another' }, request, visitor);
  }
  const prepMs = Math.round(performance.now() - t0);

  try {
    await imageUploads.take(10_000);
    const t1 = performance.now();
    const { id, expiresAt } = await createBackend().uploadImage(prepared.jpeg, 'image/jpeg');
    const uploadMs = Math.round(performance.now() - t1);
    recordUpload({ at: Date.now(), ms: uploadMs, bytes: prepared.jpeg.length });
    return ok(
      { imageId: id, expiresAt, ...fields.data, signature, prepMs, uploadMs, bytes: prepared.jpeg.length, width: prepared.width, height: prepared.height },
      request,
      visitor,
    );
  } catch (error) {
    return fail(toApiError(error), request, visitor);
  }
}
