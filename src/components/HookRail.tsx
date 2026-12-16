'use client';

import Link from 'next/link';
import { getRoom, useRoom } from '@/client/fitting-room';
import { LookTicket } from './LookTicket';
import { useNow } from './useNow';

/** The looks you've taken into the fitting room, pinned along the bottom of the rack. */
export function HookRail() {
  const room = useRoom();
  const looks = room.looks.filter((l) => l.personHash === room.person?.personHash).slice(0, 12);
  const busy = looks.some((l) => l.status === 'queued' || l.status === 'rendering');
  const now = useNow(busy);
  if (!room.person || looks.length === 0) return null;
  const rendering = looks.filter((l) => l.status === 'queued' || l.status === 'rendering').length;
  return (
    <aside aria-label="In the fitting room" className="fixed inset-x-0 bottom-0 z-20 border-t border-rule bg-booth/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-2.5 sm:px-6">
        <div className="hidden shrink-0 sm:block">
          <p className="font-semibold">Fitting room</p>
          <p className="figure text-sm text-ink-soft" aria-live="polite">
            {rendering ? `${rendering} rendering` : `${looks.length} ${looks.length === 1 ? 'look' : 'looks'}`}
          </p>
        </div>
        <ul className="flex flex-1 gap-2.5 overflow-x-auto pb-0.5">
          {looks.map((look) => (
            <li key={look.key}>
              <LookTicket look={look} garment={getRoom().garment(look.garmentId)} now={now} resultUrl={room.urls[look.key]} />
            </li>
          ))}
        </ul>
        <Link href="/looks" className="btn btn-line hidden shrink-0 md:inline-flex">
          Compare looks
        </Link>
      </div>
    </aside>
  );
}
