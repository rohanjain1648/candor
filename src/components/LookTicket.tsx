'use client';

import Link from 'next/link';
import type { GarmentInfo } from '@/client/fitting-room';
import type { LookRecord } from '@/client/store';
import { GRADE_LABEL } from '@/lib/fidelity';
import { formatMs } from '@/lib/timing';
import { cn } from '@/lib/cn';

export const lookHref = (key: string) => `/looks/${encodeURIComponent(key)}`;

export function lookStatusText(look: LookRecord, now: number): string {
  switch (look.status) {
    case 'queued':
      return look.error?.code === 'RATE_LIMITED' ? 'Queued for a moment' : 'Waiting to start';
    case 'rendering':
      return `Rendering ${formatMs(now - (look.timings.requestAt ?? look.timings.pickedAt))}`;
    case 'ready':
      return look.fidelity ? `${look.fidelity.score} ${GRADE_LABEL[look.fidelity.grade]}` : look.fidelity === null ? 'Ready' : 'Ready, measuring';
    case 'failed':
      return "Didn't finish";
  }
}

/** One look on the hook: what it is and where it's up to. */
export function LookTicket({ look, garment, now, resultUrl }: { look: LookRecord; garment: GarmentInfo | undefined; now: number; resultUrl?: string }) {
  const busy = look.status === 'queued' || look.status === 'rendering';
  return (
    <Link href={lookHref(look.key)} className="card group flex w-56 shrink-0 items-center gap-3 p-2 pr-3 hover:border-ink">
      <span className="relative block h-16 w-12 shrink-0 overflow-hidden bg-well">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={resultUrl ?? garment?.image} alt="" className={cn('size-full object-cover', !resultUrl && 'object-contain p-0.5', busy && 'opacity-60')} />
        {busy && <span aria-hidden className="absolute inset-x-0 bottom-0 h-1 animate-pulse bg-tape" />}
      </span>
      <span className="min-w-0">
        <span className="block truncate font-semibold">{garment?.name ?? 'Item'}</span>
        <span
          className={cn(
            'figure block text-sm',
            look.status === 'failed' ? 'text-check' : look.fidelity ? (look.fidelity.grade === 'trustworthy' ? 'text-pass' : look.fidelity.grade === 'mostly' ? 'text-close' : 'text-check') : 'text-ink-soft',
          )}
        >
          {lookStatusText(look, now)}
        </span>
      </span>
    </Link>
  );
}
