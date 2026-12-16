import { CATALOG } from '@/lib/catalog';
import { serverEnv } from '@/server/env';

export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json({ ok: true, mode: serverEnv().mode, garments: CATALOG.length }, { headers: { 'Cache-Control': 'no-store' } });
}
