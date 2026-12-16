import { after, type NextRequest } from 'next/server';
import { getGarment } from '@/lib/catalog';
import { createBackend } from '@/server/backend';
import { warmGarments } from '@/server/garments';
import { badRequest, fail, forbidden, MAX_IMAGE_BYTES, ok, sameOrigin, sniffImage, visitorFrom } from '@/server/http';
import { uploadPerson } from '@/server/person';

export const maxDuration = 30;

/**
 * POST multipart: `file` (JPEG/PNG, at most 4 MB), `consent` = "true", optional `warm`
 * (comma-separated garment ids to upload ahead of the first try-on).
 */
export async function POST(request: NextRequest) {
  const visitor = visitorFrom(request);
  if (!sameOrigin(request)) return fail(forbidden, request, visitor);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return fail(badRequest('Send the photo as multipart form data.'), request, visitor);
  }
  if (form.get('consent') !== 'true') {
    return fail({ status: 400, code: 'CONSENT_REQUIRED', message: 'Please confirm you are 18 or over and agree to your photo being processed.', retryable: false, fix: 'retake-photo' }, request, visitor);
  }
  const file = form.get('file');
  if (!(file instanceof Blob)) return fail(badRequest('Attach a photo in the `file` field.'), request, visitor);
  if (file.size > MAX_IMAGE_BYTES) {
    return fail({ status: 413, code: 'IMAGE_TOO_LARGE', message: 'That photo is over 4 MB. Candor resizes photos before sending; try again from the coach.', retryable: false, fix: 'retake-photo' }, request, visitor);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffImage(bytes);
  if (!type) return fail({ status: 415, code: 'UNSUPPORTED_IMAGE', message: 'Use a JPEG or PNG photo.', retryable: false, fix: 'retake-photo' }, request, visitor);

  const result = await uploadPerson(bytes, type);
  if (!result.ok) return fail(result.error, request, visitor);

  // Garments the shopper is likely to try first: upload them now (free) so their first
  // try-on doesn't wait for it.
  const warm = String(form.get('warm') ?? '')
    .split(',')
    .map((id) => getGarment(id.trim()))
    .filter((g) => g !== undefined)
    .slice(0, 6);
  if (warm.length) after(() => warmGarments(createBackend(), warm, warm.length).then(() => undefined));

  return ok(result.body, request, visitor);
}
