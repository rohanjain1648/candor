'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef } from 'react';
import { api } from '@/client/api';
import { getRoom, useRoom } from '@/client/fitting-room';
import type { LookRecord } from '@/client/store';
import { CATALOG, CATEGORY_LABEL, needsFor, type Category, type Garment } from '@/lib/catalog';
import { supports } from '@/lib/readiness';
import { CustomGarmentForm } from './CustomGarmentForm';
import { GarmentCard } from './GarmentCard';
import { usePhotoUrl } from './Header';
import { HookRail } from './HookRail';
import { lookHref } from './LookTicket';
import { useNow } from './useNow';

const ORDER: Category[] = ['top', 'outerwear', 'dress', 'bottom'];
const warmed = new Set<string>();

/** The newest look per garment for this photo. */
function latestLooks(looks: LookRecord[], personHash: string | undefined) {
  const map = new Map<string, LookRecord>();
  for (const look of looks) {
    if (look.personHash !== personHash) continue;
    const seen = map.get(look.garmentId);
    if (!seen || look.attempt > seen.attempt) map.set(look.garmentId, look);
  }
  return map;
}

export function Rack() {
  const room = useRoom();
  const person = room.person;
  const latest = useMemo(() => latestLooks(room.looks, person?.personHash), [room.looks, person?.personHash]);
  const busy = [...latest.values()].some((l) => l.status === 'queued' || l.status === 'rendering');
  const now = useNow(busy);
  const photoUrl = usePhotoUrl(person?.photo);
  const gridRef = useRef<HTMLDivElement>(null);

  // Upload garments as they scroll into view (free), so picking one starts rendering at once.
  useEffect(() => {
    if (!person || !gridRef.current) return;
    const visible = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      const ids = [...visible].filter((id) => !warmed.has(id)).slice(0, 6);
      if (!ids.length) return;
      ids.forEach((id) => warmed.add(id));
      void api.warm(ids).catch(() => ids.forEach((id) => warmed.delete(id)));
    };
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.garment;
          if (!id) continue;
          if (entry.isIntersecting) visible.add(id);
          else visible.delete(id);
        }
        clearTimeout(timer);
        timer = setTimeout(flush, 700);
      },
      { rootMargin: '200px 0px' },
    );
    gridRef.current.querySelectorAll('[data-garment]').forEach((el) => observer.observe(el));
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  }, [person]);

  const byCategory = ORDER.map((c) => [c, CATALOG.filter((g) => g.category === c)] as const).filter(([, list]) => list.length > 0);
  const tryOn = (garment: Pick<Garment, 'id'>) => getRoom().pick(garment.id);

  return (
    <div className="pb-32">
      <div className="mx-auto max-w-7xl px-4 pt-10 sm:px-6">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-[44rem]">
            <h1 className="wd-wide text-display font-[800]">The rack</h1>
            <p className="mt-3 text-lede text-ink-soft">
              {person
                ? 'Pick as many as you like. Each starts rendering straight away; keep browsing while they do.'
                : 'Add a photo of yourself to try these on. Everything on the rack is an AI-generated product.'}
            </p>
          </div>
          {room.loaded && (
            <div className="flex items-center gap-4">
              {person && photoUrl ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={photoUrl} alt="Your photo" className="h-20 w-16 bg-well object-cover object-top" />
                  <div className="text-sm">
                    <p className="font-semibold">{person.framing === 'full' ? 'Full-length photo' : 'Waist-up photo'}</p>
                    <p className="text-ink-soft">Readiness {person.readiness}</p>
                    <Link href="/fit" className="link">
                      Change photo
                    </Link>
                  </div>
                </>
              ) : (
                <Link href="/fit" className="btn btn-primary">
                  Add your photo
                </Link>
              )}
            </div>
          )}
        </div>
        {room.loaded && !room.persistent && (
          <p className="mt-6 text-sm text-ink-soft">This browser isn&apos;t letting Candor save anything, so your photo and looks last until you close this tab.</p>
        )}
        {room.budget && room.budget.visitorLeft <= 3 && (
          <p className="mt-6 text-sm text-ink-soft">
            {room.budget.visitorLeft === 0
              ? "You've used today's free try-ons on this demo. Your saved looks are all still here."
              : `${room.budget.visitorLeft} free ${room.budget.visitorLeft === 1 ? 'try-on' : 'try-ons'} left today on this demo.`}
          </p>
        )}
      </div>

      <div ref={gridRef} className="mx-auto mt-10 grid max-w-7xl gap-14 px-4 sm:px-6">
        {byCategory.map(([category, garments]) => (
          <section key={category} aria-labelledby={`cat-${category}`}>
            <h2 id={`cat-${category}`} className="wd-wide border-b border-rule pb-2 text-2xl font-bold">
              {CATEGORY_LABEL[category]}
            </h2>
            <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
              {garments.map((g) => (
                <GarmentCard
                  key={g.id}
                  garment={g}
                  look={latest.get(g.id)}
                  canWear={!person || supports(person.framing, g.needs)}
                  hasPhoto={!!person}
                  now={now}
                  onTry={() => tryOn(g)}
                />
              ))}
            </div>
          </section>
        ))}

        {room.custom.length > 0 && (
          <section aria-labelledby="cat-custom">
            <h2 id="cat-custom" className="wd-wide border-b border-rule pb-2 text-2xl font-bold">
              Your items
            </h2>
            <ul className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
              {room.custom.map((c) => {
                const look = latest.get(c.id);
                const expired = Date.parse(c.expiresAt) < now;
                const rendering = look?.status === 'queued' || look?.status === 'rendering';
                const wearable = !!person && supports(person.framing, needsFor(c.category));
                return (
                  <li key={c.id} className="card overflow-hidden">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={c.thumbnail} alt={`Your item: ${c.title}`} className="aspect-[3/4] w-full bg-white object-contain" />
                    <div className="border-t border-rule p-3.5">
                      <p className="font-semibold leading-tight">{c.title}</p>
                      <p className="text-sm text-ink-soft">{CATEGORY_LABEL[c.category]}</p>
                      <div className="pt-3">
                        {expired ? (
                          <p className="text-sm text-ink-soft">Expired after 24 hours. Add it again to keep trying it.</p>
                        ) : look?.status === 'ready' ? (
                          <Link href={lookHref(look.key)} className="btn btn-ink w-full">
                            See the look
                          </Link>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-primary w-full"
                            disabled={!wearable || rendering}
                            onClick={() => tryOn(c)}
                          >
                            {rendering ? 'Rendering' : wearable ? 'Try it on' : 'Needs a full-length photo'}
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {person && <CustomGarmentForm />}
      </div>

      <HookRail />
    </div>
  );
}
