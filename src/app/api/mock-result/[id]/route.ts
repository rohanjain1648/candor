import type { NextRequest } from 'next/server';
import { mockStore } from '@/server/mock-render';

/** Simulated results in mock mode (labelled as simulated inside the image). */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const bytes = mockStore.getResult(id);
  if (!bytes) return Response.json({ error: { code: 'RESULT_EXPIRED', message: 'This simulated result is gone (the dev server restarted).' } }, { status: 410 });
  return new Response(new Uint8Array(bytes), {
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' },
  });
}
