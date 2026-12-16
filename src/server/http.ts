/** Small helpers shared by the API routes: visitor cookie, same-origin check, JSON replies. */
import { NextResponse, type NextRequest } from 'next/server';
import type { ApiError } from './errors';
import { newVisitorCookie, readVisitor, VISITOR_COOKIE } from './visitor';

export interface Visitor {
  id: string;
  /** Signed cookie value to set when the visitor is new. */
  setCookie?: string;
}

export function visitorFrom(request: NextRequest): Visitor {
  const id = readVisitor(request.cookies.get(VISITOR_COOKIE)?.value);
  if (id) return { id };
  const fresh = newVisitorCookie();
  return { id: fresh.id, setCookie: fresh.value };
}

const isHttps = (request: NextRequest) =>
  request.nextUrl.protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https';

/**
 * Browsers send Origin on cross-site POSTs. Refusing foreign origins keeps other sites from
 * spending this demo's credits through a visitor's browser.
 */
export function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function attach(response: NextResponse, request: NextRequest, visitor?: Visitor): NextResponse {
  if (visitor?.setCookie) {
    response.cookies.set(VISITOR_COOKIE, visitor.setCookie, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 30,
      secure: isHttps(request),
    });
  }
  return response;
}

export function ok(body: unknown, request: NextRequest, visitor?: Visitor, status = 200): NextResponse {
  return attach(NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } }), request, visitor);
}

export function fail(error: ApiError, request: NextRequest, visitor?: Visitor): NextResponse {
  const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
  if (error.retryAfterMs) headers['Retry-After'] = String(Math.max(1, Math.ceil(error.retryAfterMs / 1000)));
  return attach(NextResponse.json({ error }, { status: error.status, headers }), request, visitor);
}

export const badRequest = (message: string, code = 'BAD_REQUEST'): ApiError => ({ status: 400, code, message, retryable: false });

export const forbidden: ApiError = { status: 403, code: 'FORBIDDEN', message: 'Requests must come from this site.', retryable: false };

/** JPEG or PNG by magic bytes; the only formats Clothsy AI accepts. */
export function sniffImage(bytes: Uint8Array): 'image/jpeg' | 'image/png' | null {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  return null;
}

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
