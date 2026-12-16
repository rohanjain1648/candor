/**
 * Where one look's time went, drawn over a tape measure: seconds instead of centimetres.
 * Segments come from the browser's clock (picked, sent, answered, ready) and the server's
 * own breakdown (waiting for a rate-limit slot, garment upload, Clothsy's render).
 */
import { useId } from 'react';
import { formatMs, perceivedWaitMs, renderMs, type LookTimings } from '@/lib/timing';
import { cn } from '@/lib/cn';

interface Segment {
  label: string;
  ms: number;
  className: string;
}

export function segmentsOf(t: LookTimings): Segment[] {
  const total = renderMs(t);
  if (total == null) return [];
  const s = t.server;
  const sent = Math.max(0, (t.requestAt ?? t.pickedAt) - t.pickedAt);
  const answered = t.respondedAt != null ? t.respondedAt - t.pickedAt : total;
  const out: Segment[] = [];
  if (sent > 30) out.push({ label: 'Waiting for a free slot in this browser', ms: sent, className: 'bg-well' });
  if (s && s.cache === 'hit') {
    out.push({ label: 'Served from the look cache', ms: Math.max(1, answered - sent), className: 'bg-pass' });
  } else if (s) {
    const network = Math.max(0, answered - sent - s.totalMs);
    if (s.queueMs > 0) out.push({ label: 'Queued for the API rate limit', ms: s.queueMs, className: 'bg-close/70' });
    if (s.garmentMs > 0) out.push({ label: 'Sending the garment to Clothsy', ms: s.garmentMs, className: 'bg-ink-soft' });
    out.push({ label: "Clothsy's render", ms: s.apiMs, className: 'bg-ink' });
    const other = Math.max(0, s.totalMs - s.queueMs - s.garmentMs - s.apiMs) + network;
    if (other > 0) out.push({ label: 'Network to and from our server', ms: other, className: 'bg-tape-deep' });
  } else {
    out.push({ label: 'Request', ms: Math.max(0, answered - sent), className: 'bg-ink' });
  }
  const download = Math.max(0, total - answered);
  if (download > 0) out.push({ label: 'Downloading the image', ms: download, className: 'bg-tape' });
  return out;
}

export function TapeTimeline({ timings, className }: { timings: LookTimings; className?: string }) {
  const titleId = useId();
  const total = renderMs(timings);
  if (total == null) return null;
  const segments = segmentsOf(timings);
  const waited = perceivedWaitMs(timings);
  const seconds = Math.max(1, Math.ceil(total / 1000));
  const step = seconds > 40 ? 10 : seconds > 16 ? 5 : seconds > 6 ? 2 : 1;
  const ticks = Array.from({ length: Math.floor(seconds / step) + 1 }, (_, i) => i * step);
  const span = seconds * 1000;
  const viewedAt = timings.viewedAt != null ? timings.viewedAt - timings.pickedAt : null;

  return (
    <section aria-labelledby={titleId} className={cn('card p-5 sm:p-6', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id={titleId} className="wd-wide text-lg font-bold">
          Time
        </h2>
        <p className="figure text-[1.375rem] leading-none">{formatMs(total)}</p>
      </div>
      <p className="mt-2 text-[0.9375rem] text-ink-soft">
        {waited == null
          ? 'From picking this garment to the finished image.'
          : waited === 0
            ? 'It was ready before you opened it, so you waited no time at all.'
            : `You opened it early and waited ${formatMs(waited)} for it.`}
      </p>

      <div className="relative mt-6" aria-hidden>
        <div className="flex h-5 overflow-hidden">
          {segments.map((s, i) => (
            <div key={i} className={cn('h-full border-r border-card last:border-r-0', s.className)} style={{ width: `${(s.ms / span) * 100}%` }} />
          ))}
        </div>
        {viewedAt != null && viewedAt < total && (
          <div className="absolute -top-2 bottom-0 w-0.5 bg-check" style={{ left: `${(viewedAt / span) * 100}%` }} title="You opened the look" />
        )}
        {/* The tape. */}
        <div className="relative mt-1 h-8 bg-tape">
          {ticks.map((sec) => (
            <div key={sec} className="absolute top-0 h-full" style={{ left: `${((sec * 1000) / span) * 100}%` }}>
              <div className="h-3 w-px bg-ink" />
              <span className="figure absolute left-1 top-2.5 text-[0.75rem] font-semibold text-ink">{sec}</span>
            </div>
          ))}
        </div>
      </div>

      <ul className="mt-4 grid gap-1.5 text-[0.875rem]">
        {segments.map((s, i) => (
          <li key={i} className="flex items-center gap-2.5">
            <span aria-hidden className={cn('size-3 shrink-0', s.className)} />
            <span className="flex-1">{s.label}</span>
            <span className="figure">{formatMs(s.ms)}</span>
          </li>
        ))}
        {viewedAt != null && viewedAt < total && (
          <li className="flex items-center gap-2.5">
            <span aria-hidden className="h-3 w-0.5 shrink-0 bg-check" />
            <span className="flex-1">You opened the look</span>
            <span className="figure">{formatMs(viewedAt)}</span>
          </li>
        )}
      </ul>
    </section>
  );
}
