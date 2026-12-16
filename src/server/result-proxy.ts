/**
 * Try-on results are served through this origin so the browser can read their pixels for the
 * fidelity check (canvas reads need same-origin images). Bytes pass through unchanged: no
 * re-encoding, so the AI-generated label Clothsy embeds in the file metadata survives.
 */
const DEFAULT_HOSTS = ['fabricvton.com'];
export const MAX_RESULT_BYTES = 20 * 1024 * 1024;

function allowedHosts(): string[] {
  const extra = (process.env.RESULT_HOSTS ?? '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return [...DEFAULT_HOSTS, ...extra];
}

/** Only https URLs on Clothsy's own domain (or hosts added in RESULT_HOSTS) are fetched. */
export function allowedResultUrl(raw: string | null): URL | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  return allowedHosts().some((h) => host === h || host.endsWith(`.${h}`)) ? url : null;
}

export async function proxyResult(url: URL): Promise<Response> {
  let upstream: Response;
  try {
    upstream = await fetch(url, { signal: AbortSignal.timeout(20_000), cache: 'no-store' });
  } catch {
    return Response.json({ error: { code: 'RESULT_UNREACHABLE', message: 'Could not load the try-on image.' } }, { status: 502 });
  }
  if (upstream.status === 403 || upstream.status === 404 || upstream.status === 410) {
    return Response.json({ error: { code: 'RESULT_EXPIRED', message: 'This try-on image has expired (they last 24 hours).' } }, { status: 410 });
  }
  const type = upstream.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
  const length = Number(upstream.headers.get('content-length') ?? 0);
  if (!upstream.ok || !upstream.body || !/^image\/(jpeg|png|webp)$/.test(type) || length > MAX_RESULT_BYTES) {
    return Response.json({ error: { code: 'RESULT_INVALID', message: 'The try-on image could not be used.' } }, { status: 502 });
  }
  const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
  const headers: Record<string, string> = {
    'Content-Type': type,
    'Cache-Control': 'private, max-age=86400, immutable',
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': `inline; filename="candor-ai-try-on.${ext}"`,
  };
  if (length) headers['Content-Length'] = String(length);
  return new Response(upstream.body, { status: 200, headers });
}
