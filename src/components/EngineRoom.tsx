'use client';

import { useEffect, useState } from 'react';
import { api } from '@/client/api';
import { useRoom } from '@/client/fitting-room';
import type { EngineSnapshot } from '@/lib/api-types';
import { CATALOG } from '@/lib/catalog';
import { median } from '@/lib/stats';
import { formatDuration, formatMs, perceivedWaitMs, renderMs } from '@/lib/timing';
import { cn } from '@/lib/cn';

function useEngine(intervalMs = 4000) {
  const [snap, setSnap] = useState<EngineSnapshot | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const next = await api.engine();
        if (alive) {
          setSnap(next);
          setError(false);
        }
      } catch {
        if (alive) setError(true);
      }
      if (alive) timer = setTimeout(load, document.visibilityState === 'visible' ? intervalMs : intervalMs * 4);
    };
    void load();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [intervalMs]);
  return { snap, error };
}

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="border-t-2 border-ink pt-2.5">
      <dt className="text-sm text-ink-soft">{label}</dt>
      <dd className="figure text-[2.25rem] font-[300] leading-tight">{value}</dd>
      {note && <dd className="text-sm text-ink-soft">{note}</dd>}
    </div>
  );
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const p = (s: { p50: number; p95: number } | null | undefined) => (s ? `${formatMs(s.p50)} / ${formatMs(s.p95)}` : '–');

export function EngineRoom() {
  const { snap, error } = useEngine();
  const room = useRoom();

  const done = room.looks.filter((l) => l.status === 'ready' && l.timings.server?.cache === 'miss');
  const renders = done.map((l) => renderMs(l.timings)).filter((v): v is number => v != null);
  const waits = done.map((l) => perceivedWaitMs(l.timings)).filter((v): v is number => v != null);
  const early = waits.filter((w) => w === 0).length;
  const scores = room.looks.map((l) => l.fidelity?.score).filter((v): v is number => v != null);

  return (
    <div>
      <h1 className="wd-wide text-display font-[800]">Engine room</h1>
      <p className="mt-3 max-w-[60ch] text-lede text-ink-soft">
        Live numbers from this server and this browser. Clothsy AI does the rendering; these show what everything around it adds, and
        what you actually waited.
      </p>

      {error && !snap && (
        <p role="alert" className="mt-6 border-l-4 border-check bg-card px-4 py-3">
          The engine numbers didn&apos;t load. Retrying every few seconds.
        </p>
      )}

      {snap && (
        <ul className="mt-8 flex flex-wrap gap-2.5 text-[0.9375rem]">
          <li className={cn('border-2 px-3 py-1.5 font-semibold', snap.mode === 'live' ? 'border-pass text-pass' : 'border-close text-close')}>
            {snap.mode === 'live' ? 'Live: calling the Clothsy AI API' : 'Simulated: no API calls, no credits used'}
          </li>
          <li className="card px-3 py-1.5">
            Server region <span className="figure font-semibold">{snap.region ?? 'local'}</span>
          </li>
          {snap.clothsy.rttMs != null && (
            <li className="card px-3 py-1.5">
              Round trip to Clothsy <span className="figure font-semibold">{formatMs(snap.clothsy.rttMs)}</span>
            </li>
          )}
          {snap.mode === 'live' && snap.clothsy.credits != null && (
            <li className="card px-3 py-1.5">
              Credits left <span className="figure font-semibold">{snap.clothsy.credits}</span>
            </li>
          )}
        </ul>
      )}

      <section aria-labelledby="yours" className="mt-12">
        <h2 id="yours" className="wd-wide text-2xl font-bold">
          Your looks, in this browser
        </h2>
        {done.length === 0 ? (
          <p className="mt-3 text-ink-soft">Try something on and the numbers appear here.</p>
        ) : (
          <dl className="mt-5 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            <Figure label="Pick to finished image, median" value={formatMs(median(renders))} note={`${plural(renders.length, 'look')} rendered`} />
            <Figure label="Wait you actually saw, median" value={formatMs(waits.length ? median(waits) : null)} note="Time between opening a look and it being ready" />
            <Figure label="Ready before you opened them" value={`${early} of ${waits.length}`} />
            <Figure label="Fidelity score, median" value={scores.length ? String(Math.round(median(scores))) : '–'} note="Out of 100, measured on this device" />
          </dl>
        )}
      </section>

      {snap && (
        <>
          <section aria-labelledby="server" className="mt-14">
            <h2 id="server" className="wd-wide text-2xl font-bold">
              This server, since it started
            </h2>
            <dl className="mt-5 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              <Figure label="Clothsy render, median / 95th" value={p(snap.metrics.apiMs)} note={plural(snap.metrics.apiMs?.n ?? 0, 'render')} />
              <Figure label="Our overhead, median / 95th" value={p(snap.metrics.serverOverheadMs)} note="Server time outside Clothsy's render" />
              <Figure label="Rate-limit queue, median / 95th" value={p(snap.metrics.queueMs)} />
              <Figure label="Photo upload, median / 95th" value={p(snap.metrics.uploadMs)} note="Paid once per photo, not per look" />
              <Figure label="Looks served from cache" value={String(snap.metrics.cacheHits)} note="Same photo, same garment: no second render" />
              <Figure label="Failures" value={String(snap.metrics.failures)} note="Failed renders refund their credit" />
              <Figure
                label="Garment sent by id"
                value={`${snap.metrics.garmentSources.id ?? 0} of ${Object.values(snap.metrics.garmentSources).reduce((a, b) => a + b, 0)}`}
                note="Renders that didn't wait for a garment upload"
              />
              <Figure label="Finished looks cached" value={String(snap.looksCached)} />
            </dl>
          </section>

          <section aria-labelledby="limits" className="mt-14 grid gap-10 lg:grid-cols-2">
            <div>
              <h2 id="limits" className="wd-wide text-2xl font-bold">
                Rate limits
              </h2>
              <p className="mt-2 max-w-[52ch] text-ink-soft">
                Clothsy allows 12 try-on starts a minute. Instead of letting a burst come back as errors, requests wait their turn here, and
                the wait shows in each look&apos;s timeline.
              </p>
              <p className="mt-5 text-sm font-semibold">Try-on starts free right now</p>
              <ul aria-label={`${snap.limits.tryOnStarts.available} of ${snap.limits.tryOnStarts.capacity} free`} className="mt-2 flex gap-1.5">
                {Array.from({ length: snap.limits.tryOnStarts.capacity }, (_, i) => (
                  <li key={i} aria-hidden className={cn('h-10 w-5 rounded-t-full border-2', i < snap.limits.tryOnStarts.available ? 'border-ink bg-tape' : 'border-rule')} />
                ))}
              </ul>
              <dl className="mt-5 grid grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-ink-soft">Image uploads free</dt>
                  <dd className="figure text-lg">
                    {snap.limits.uploads.available} of {snap.limits.uploads.capacity}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-soft">Status checks free</dt>
                  <dd className="figure text-lg">
                    {snap.limits.polls.available} of {snap.limits.polls.capacity}
                  </dd>
                </div>
              </dl>
            </div>
            <div>
              <h2 className="wd-wide text-2xl font-bold">Garments already with Clothsy</h2>
              <p className="mt-2 max-w-[52ch] text-ink-soft">Uploaded ahead of time and reused by id for up to a day, so no render waits for a product photo.</p>
              <ul className="mt-4 grid gap-1.5 text-sm">
                {snap.garments.map((g) => (
                  <li key={g.id} className="flex items-center justify-between gap-3 border-b border-rule pb-1.5">
                    <span>{CATALOG.find((c) => c.id === g.id)?.name ?? g.id}</span>
                    <span className={cn('figure', g.ready ? 'text-pass' : 'text-ink-soft')}>{g.ready ? `ready for ${formatDuration(g.ttlMs)}` : 'sent on first use'}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {snap.metrics.recent.length > 0 && (
            <section aria-labelledby="recent" className="mt-14">
              <h2 id="recent" className="wd-wide text-2xl font-bold">
                Recent requests
              </h2>
              <div className="mt-4 overflow-x-auto">
                <table className="figure w-full min-w-[40rem] text-left text-sm">
                  <thead>
                    <tr className="border-b-2 border-ink">
                      <th className="py-2 pr-4 font-semibold">When</th>
                      <th className="py-2 pr-4 font-semibold">Outcome</th>
                      <th className="py-2 pr-4 font-semibold">Cache</th>
                      <th className="py-2 pr-4 font-semibold">Garment</th>
                      <th className="py-2 pr-4 text-right font-semibold">Queue</th>
                      <th className="py-2 pr-4 text-right font-semibold">Clothsy</th>
                      <th className="py-2 text-right font-semibold">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {snap.metrics.recent.map((r, i) => (
                      <tr key={i} className="border-b border-rule">
                        <td className="py-1.5 pr-4">{new Date(r.at).toLocaleTimeString()}</td>
                        <td className={cn('py-1.5 pr-4', r.outcome === 'success' ? 'text-pass' : r.outcome === 'pending' ? 'text-close' : 'text-check')}>{r.outcome}</td>
                        <td className="py-1.5 pr-4">{r.cache}</td>
                        <td className="py-1.5 pr-4">{r.cache === 'hit' ? '–' : r.garmentSource}</td>
                        <td className="py-1.5 pr-4 text-right">{formatMs(r.queueMs)}</td>
                        <td className="py-1.5 pr-4 text-right">{formatMs(r.apiMs)}</td>
                        <td className="py-1.5 text-right">{formatMs(r.totalMs)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
