'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { getRoom, useRoom } from '@/client/fitting-room';
import { getGarment } from '@/lib/catalog';
import { DEMO_MODELS } from '@/lib/models';
import { formatMs } from '@/lib/timing';
import { cn } from '@/lib/cn';
import { BeforeAfter } from './BeforeAfter';
import { usePhotoUrl } from './Header';
import { LabDipCard } from './LabDipCard';
import { lookHref } from './LookTicket';
import { TapeTimeline } from './TapeTimeline';
import { useNow } from './useNow';

export function LookView({ lookKey }: { lookKey: string }) {
  const room = useRoom();
  const router = useRouter();
  const look = room.looks.find((l) => l.key === lookKey);
  const garmentInfo = look ? getRoom().garment(look.garmentId) : undefined;
  const product = look ? getGarment(look.garmentId) : undefined;
  const busy = look?.status === 'queued' || look?.status === 'rendering';
  const now = useNow(busy, 100);
  const photoUrl = usePhotoUrl(room.person?.personHash === look?.personHash ? room.person?.photo : undefined);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (look) getRoom().viewed(look.key);
  }, [look]);

  if (!room.loaded) return <p className="text-ink-soft">Opening your fitting room</p>;
  if (!look) {
    return (
      <div className="max-w-xl">
        <h1 className="wd-wide text-3xl font-bold">This look isn&apos;t here</h1>
        <p className="mt-3 text-ink-soft">Looks are kept in the browser that made them. It may have been deleted, or made on another device.</p>
        <Link href="/rack" className="btn btn-primary mt-6">
          Go to the rack
        </Link>
      </div>
    );
  }

  const name = garmentInfo?.name ?? 'this item';
  const fullName = product ? `${product.colorName.toLowerCase()} ${product.name.toLowerCase()}` : name;
  const model = room.person?.source === 'model' ? DEMO_MODELS.find((m) => m.id === room.person?.modelId) : undefined;
  const wearer = model ? model.name : 'you';
  const resultUrl = room.urls[look.key];
  const elapsed = now - (look.timings.requestAt ?? look.timings.pickedAt);

  async function again() {
    const key = getRoom().again(lookKey);
    if (key) router.push(lookHref(key));
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(20rem,1fr)] lg:gap-12">
      <div>
        <Link href="/rack" className="link text-sm">
          Back to the rack
        </Link>
        <div className="mt-3">
          {look.status === 'ready' && resultUrl ? (
            <figure>
              <BeforeAfter
                after={resultUrl}
                before={photoUrl}
                alt={`AI-generated preview of ${wearer} wearing the ${fullName}`}
                beforeAlt={model ? `${model.name}'s original photo` : 'Your original photo'}
              />
              <figcaption className="mt-3 text-sm text-ink-soft">
                AI-generated try-on by Clothsy AI. Fit, colour and drape may differ from the real garment; the reading shows by how much.
              </figcaption>
            </figure>
          ) : (
            <div className="relative grid aspect-[3/4] place-items-center overflow-hidden bg-well">
              {garmentInfo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={garmentInfo.image} alt="" className="absolute inset-0 size-full object-contain p-10 opacity-25" />
              )}
              <div className="relative px-6 text-center" role="status" aria-live="polite">
                {busy ? (
                  <>
                    <p className="figure text-[clamp(3rem,2rem+4vw,5.5rem)] font-[200] leading-none">{formatMs(elapsed)}</p>
                    <p className="mt-3 text-lg font-semibold">{look.status === 'queued' ? 'Waiting for a free slot' : `Rendering ${wearer === 'you' ? 'you' : wearer} in the ${name.toLowerCase()}`}</p>
                    <p className="mt-1 text-ink-soft">Keep browsing; it&apos;ll be ready when you come back.</p>
                  </>
                ) : look.status === 'failed' ? (
                  <>
                    <p className="text-xl font-bold">This one didn&apos;t finish</p>
                    <p className="mx-auto mt-2 max-w-[40ch] text-ink-soft">{look.error?.message}</p>
                    <div className="mt-5 flex flex-wrap justify-center gap-3">
                      {look.error?.fix === 'retake-photo' ? (
                        <Link href="/fit" className="btn btn-primary">
                          Retake my photo
                        </Link>
                      ) : look.error?.code !== 'BUDGET_EXCEEDED' ? (
                        <button type="button" className="btn btn-primary" onClick={() => getRoom().retry(look.key)}>
                          Try again
                        </button>
                      ) : null}
                      <Link href="/rack" className="btn btn-line">
                        Pick something else
                      </Link>
                    </div>
                  </>
                ) : (
                  <p>Loading the image</p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="grid content-start gap-6">
        <div>
          <h1 className="wd-wide text-3xl font-bold">{name}</h1>
          {product && (
            <p className="mt-1 text-ink-soft">
              {product.colorName}, {product.material.toLowerCase()}, {product.fit.toLowerCase()} fit. <span className="figure text-ink">${product.price}</span>
            </p>
          )}
        </div>

        {look.status === 'ready' && (
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              aria-pressed={look.decision === 'keep'}
              className={cn('btn', look.decision === 'keep' ? 'btn-ink' : 'btn-line')}
              onClick={() => getRoom().decide(look.key, look.decision === 'keep' ? undefined : 'keep')}
            >
              {look.decision === 'keep' ? 'Kept' : 'Keep'}
            </button>
            <button
              type="button"
              aria-pressed={look.decision === 'skip'}
              className={cn('btn', look.decision === 'skip' ? 'btn-ink' : 'btn-line')}
              onClick={() => getRoom().decide(look.key, look.decision === 'skip' ? undefined : 'skip')}
            >
              {look.decision === 'skip' ? 'Passed' : 'Pass'}
            </button>
            <button type="button" className="btn btn-line" onClick={again}>
              Render again
            </button>
            {resultUrl && (
              <a
                href={resultUrl}
                download={`candor-ai-try-on-${look.garmentId}.jpg`}
                className="btn btn-line"
                onClick={() => {
                  setDownloading(true);
                  setTimeout(() => setDownloading(false), 1200);
                }}
              >
                {downloading ? 'Downloading' : 'Download'}
              </a>
            )}
          </div>
        )}

        {(look.status === 'ready' || look.fidelity) && (
          <LabDipCard garmentName={name} standard={garmentInfo?.signature?.swatch ?? null} report={look.fidelity} />
        )}

        {look.status === 'ready' && <TapeTimeline timings={look.timings} />}

        {product && look.status !== 'ready' && (
          <div className="card flex gap-4 p-4">
            <Image src={product.image} alt="" width={120} height={160} className="h-32 w-24 bg-white object-contain" />
            <p className="text-sm text-ink-soft">{product.blurb}</p>
          </div>
        )}
      </div>
    </div>
  );
}
