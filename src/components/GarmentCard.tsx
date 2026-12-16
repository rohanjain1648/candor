'use client';

import Image from 'next/image';
import Link from 'next/link';
import type { LookRecord } from '@/client/store';
import type { Garment } from '@/lib/catalog';
import { formatMs } from '@/lib/timing';
import { lookHref } from './LookTicket';

export function GarmentCard({
  garment,
  look,
  canWear,
  hasPhoto,
  now,
  onTry,
}: {
  garment: Garment;
  look: LookRecord | undefined;
  canWear: boolean;
  hasPhoto: boolean;
  now: number;
  onTry: () => void;
}) {
  const busy = look?.status === 'queued' || look?.status === 'rendering';
  return (
    <article className="card flex flex-col overflow-hidden" data-garment={garment.id}>
      <Image
        src={garment.image}
        alt={`Product photo: ${garment.colorName.toLowerCase()} ${garment.name.toLowerCase()}`}
        width={garment.signature?.width ?? 768}
        height={garment.signature?.height ?? 1020}
        sizes="(min-width: 1280px) 22vw, (min-width: 640px) 30vw, 46vw"
        className="aspect-[3/4] w-full bg-white object-contain"
      />
      <div className="flex flex-1 flex-col gap-1 border-t border-rule p-3.5">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="font-semibold leading-tight">{garment.name}</h3>
          <p className="figure text-[1.0625rem]">${garment.price}</p>
        </div>
        <p className="flex items-center gap-2 text-sm text-ink-soft">
          {garment.signature && <span aria-hidden className="size-3 border border-black/15" style={{ background: garment.signature.swatch }} />}
          {garment.colorName}, {garment.material.toLowerCase()}
        </p>
        <div className="mt-auto pt-3">
          {!hasPhoto ? (
            <Link href="/fit" className="btn btn-line w-full">
              Add your photo to try it
            </Link>
          ) : !canWear ? (
            <p className="text-sm text-ink-soft">
              Needs a full-length photo.{' '}
              <Link href="/fit" className="link text-ink">
                Retake
              </Link>
            </p>
          ) : look?.status === 'ready' ? (
            <Link href={lookHref(look.key)} className="btn btn-ink w-full">
              See the look
            </Link>
          ) : busy ? (
            <Link href={lookHref(look!.key)} className="btn btn-line w-full" aria-live="polite">
              <span className="figure">
                {look!.status === 'queued' ? 'Waiting to start' : `Rendering ${formatMs(now - (look!.timings.requestAt ?? look!.timings.pickedAt))}`}
              </span>
            </Link>
          ) : (
            <button type="button" className="btn btn-primary w-full" onClick={onTry}>
              {look?.status === 'failed' ? 'Try it on again' : 'Try it on'}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
