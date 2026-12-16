import type { NextRequest } from 'next/server';
import { CATALOG } from '@/lib/catalog';
import { createBackend } from '@/server/backend';
import { serverEnv } from '@/server/env';
import { garmentCacheStatus } from '@/server/garments';
import { ok } from '@/server/http';
import { metricsSummary } from '@/server/metrics';
import { imageUploads, statusPolls, tryOnStarts } from '@/server/rate-limit';
import { lookCacheSize } from '@/server/tryon-service';
import { checkBudget, readVisitor, VISITOR_COOKIE } from '@/server/visitor';

export const dynamic = 'force-dynamic';

/** GET /account is free: it doubles as a round-trip probe from this server to Clothsy AI. */
const probe = { credits: null as number | null, rttMs: null as number | null, at: 0, error: null as string | null };
const PROBE_EVERY_MS = 30_000;

async function refreshProbe() {
  if (Date.now() - probe.at < PROBE_EVERY_MS) return;
  probe.at = Date.now();
  const t0 = performance.now();
  try {
    probe.credits = await createBackend().credits();
    probe.rttMs = Math.round(performance.now() - t0);
    probe.error = null;
  } catch (error) {
    probe.error = (error as { code?: string })?.code ?? 'UNREACHABLE';
  }
}

/** Live numbers for the Engine Room page. Nothing secret: no key, no ids, no photos. */
export async function GET(request: NextRequest) {
  const env = serverEnv();
  await refreshProbe();
  const visitorId = readVisitor(request.cookies.get(VISITOR_COOKIE)?.value);
  const bucket = (b: typeof tryOnStarts) => ({ capacity: b.capacity, available: b.available(), msUntilNext: b.msUntilNext() });
  return ok(
    {
      mode: env.mode,
      region: process.env.VERCEL_REGION ?? null,
      node: process.version,
      clothsy: { credits: probe.credits, rttMs: env.mode === 'live' ? probe.rttMs : null, checkedAt: probe.at, error: probe.error },
      limits: { tryOnStarts: bucket(tryOnStarts), uploads: bucket(imageUploads), polls: bucket(statusPolls) },
      garments: garmentCacheStatus(env.mode, CATALOG),
      looksCached: lookCacheSize(),
      metrics: metricsSummary(),
      budget: visitorId ? checkBudget(visitorId) : null,
      budgets: { perVisitor: env.budgetPerVisitor, perDay: env.budgetPerDay },
    },
    request,
  );
}
