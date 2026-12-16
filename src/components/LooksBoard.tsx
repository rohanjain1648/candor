'use client';

import Link from 'next/link';
import { useState } from 'react';
import { getRoom, useRoom } from '@/client/fitting-room';
import type { LookRecord } from '@/client/store';
import { getGarment } from '@/lib/catalog';
import { GRADE_LABEL } from '@/lib/fidelity';
import { formatMs, renderMs } from '@/lib/timing';
import { cn } from '@/lib/cn';
import { Swatch } from './LabDipCard';
import { LookTicket, lookHref } from './LookTicket';
import { useNow } from './useNow';

const GRADE_TEXT = { trustworthy: 'text-pass', mostly: 'text-close', check: 'text-check' } as const;

export function LooksBoard() {
  const room = useRoom();
  const [only, setOnly] = useState<'all' | 'keep'>('all');
  const [picked, setPicked] = useState<string[]>([]);
  const mine = room.looks.filter((l) => l.personHash === room.person?.personHash);
  const older = room.looks.filter((l) => l.personHash !== room.person?.personHash && l.status === 'ready');
  const inProgress = mine.filter((l) => l.status === 'queued' || l.status === 'rendering' || l.status === 'failed');
  const ready = mine.filter((l) => l.status === 'ready' && (only === 'all' || l.decision === 'keep'));
  const now = useNow(inProgress.some((l) => l.status !== 'failed'));
  const comparing = picked.map((k) => mine.find((l) => l.key === k)).filter((l): l is LookRecord => !!l && l.status === 'ready');

  const toggle = (key: string) => setPicked((p) => (p.includes(key) ? p.filter((k) => k !== key) : [...p, key].slice(-3)));

  if (!room.loaded) return <p className="text-ink-soft">Opening your fitting room</p>;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="wd-wide text-display font-[800]">Fitting room</h1>
          <p className="mt-3 max-w-[56ch] text-lede text-ink-soft">
            {mine.length ? 'Everything you’ve tried with this photo. Tick up to three to compare them side by side.' : 'Nothing tried on yet.'}
          </p>
        </div>
        {mine.length > 0 && (
          <div role="radiogroup" aria-label="Show" className="flex border-2 border-ink">
            {(['all', 'keep'] as const).map((v) => (
              <button key={v} type="button" role="radio" aria-checked={only === v} onClick={() => setOnly(v)} className={cn('px-4 py-2 font-semibold', only === v ? 'bg-ink text-white' : 'hover:bg-ink/5')}>
                {v === 'all' ? 'All looks' : 'Kept'}
              </button>
            ))}
          </div>
        )}
      </div>

      {!room.person && (
        <Link href="/fit" className="btn btn-primary mt-8">
          Add your photo
        </Link>
      )}
      {room.person && mine.length === 0 && (
        <Link href="/rack" className="btn btn-primary mt-8">
          Go to the rack
        </Link>
      )}

      {inProgress.length > 0 && (
        <section aria-labelledby="busy" className="mt-10">
          <h2 id="busy" className="text-lg font-bold">
            On its way
          </h2>
          <ul className="mt-3 flex flex-wrap gap-2.5">
            {inProgress.map((l) => (
              <li key={l.key}>
                <LookTicket look={l} garment={getRoom().garment(l.garmentId)} now={now} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {comparing.length >= 2 && (
        <section aria-labelledby="compare" className="mt-10">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="compare" className="wd-wide text-2xl font-bold">
              Side by side
            </h2>
            <button type="button" className="link text-sm" onClick={() => setPicked([])}>
              Clear
            </button>
          </div>
          <div className={cn('mt-4 grid gap-4', comparing.length === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2')}>
            {comparing.map((l) => (
              <CompareColumn key={l.key} look={l} url={room.urls[l.key]} />
            ))}
          </div>
        </section>
      )}

      {ready.length > 0 && (
        <section aria-labelledby="ready" className="mt-10">
          <h2 id="ready" className="text-lg font-bold">
            {only === 'keep' ? 'Kept' : 'Ready'}
          </h2>
          <ul className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {ready.map((l) => {
              const g = getRoom().garment(l.garmentId);
              const checked = picked.includes(l.key);
              return (
                <li key={l.key} className={cn('card overflow-hidden', checked && 'border-ink outline outline-2 outline-ink')}>
                  <Link href={lookHref(l.key)} className="block bg-well">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={room.urls[l.key]} alt={`AI-generated try-on: ${g?.name ?? 'item'}`} className="aspect-[3/4] w-full object-cover object-top" />
                  </Link>
                  <div className="grid gap-1 border-t border-rule p-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <Link href={lookHref(l.key)} className="truncate font-semibold hover:underline">
                        {g?.name ?? 'Item'}
                        {l.attempt > 0 && <span className="font-normal text-ink-soft"> (render {l.attempt + 1})</span>}
                      </Link>
                      {l.decision === 'keep' && <span className="text-sm text-pass">Kept</span>}
                    </div>
                    <p className={cn('figure text-sm', l.fidelity ? GRADE_TEXT[l.fidelity.grade] : 'text-ink-soft')}>
                      {l.fidelity ? `${l.fidelity.score} ${GRADE_LABEL[l.fidelity.grade]}` : l.fidelity === null ? 'Not measured' : 'Measuring'}
                    </p>
                    <label className="mt-1 flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={checked} onChange={() => toggle(l.key)} className="size-4 accent-ink" />
                      Compare
                    </label>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {older.length > 0 && (
        <details className="mt-12">
          <summary className="cursor-pointer font-semibold">Looks with an earlier photo ({older.length})</summary>
          <ul className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-8">
            {older.map((l) => (
              <li key={l.key}>
                <Link href={lookHref(l.key)} className="block bg-well">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={room.urls[l.key]} alt={`AI-generated try-on: ${getRoom().garment(l.garmentId)?.name ?? 'item'}`} className="aspect-[3/4] w-full object-cover object-top" />
                </Link>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function CompareColumn({ look, url }: { look: LookRecord; url?: string }) {
  const g = getRoom().garment(look.garmentId);
  const product = getGarment(look.garmentId);
  const f = look.fidelity;
  return (
    <article className="card overflow-hidden">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={`AI-generated try-on: ${g?.name ?? 'item'}`} className="block h-auto w-full bg-well" />
      <div className="grid gap-3 p-4">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="font-bold">{g?.name}</h3>
          {product && <span className="figure">${product.price}</span>}
        </div>
        {f ? (
          <>
            <p className={cn('figure text-lg font-semibold', GRADE_TEXT[f.grade])}>
              {f.score} {GRADE_LABEL[f.grade]}
            </p>
            {f.color && g?.signature && (
              <div className="grid grid-cols-2">
                <Swatch color={g.signature.swatch} label="Product" />
                <Swatch color={f.color.resultHex} label="Render" />
              </div>
            )}
            <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm">
              {f.dims.map((d) => (
                <div key={d.id} className="contents">
                  <dt className="text-ink-soft">{d.label}</dt>
                  <dd className="figure text-right">{d.score}</dd>
                </div>
              ))}
            </dl>
          </>
        ) : (
          <p className="text-sm text-ink-soft">{f === null ? 'Not measured' : 'Measuring'}</p>
        )}
        <p className="text-sm text-ink-soft">
          Rendered in <span className="figure text-ink">{formatMs(renderMs(look.timings))}</span>
        </p>
      </div>
    </article>
  );
}
