'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useMemo } from 'react';
import { useRoom } from '@/client/fitting-room';
import { cn } from '@/lib/cn';

const NAV = [
  { href: '/rack', label: 'Rack' },
  { href: '/looks', label: 'Fitting room' },
  { href: '/engine', label: 'Engine room' },
];

export function Header() {
  const pathname = usePathname();
  const room = useRoom();
  const current = room.looks.filter((l) => l.personHash === room.person?.personHash);
  const rendering = current.filter((l) => l.status === 'queued' || l.status === 'rendering').length;
  const photoUrl = usePhotoUrl(room.person?.photo);

  return (
    <header className="border-b border-rule">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-8 gap-y-2 px-4 py-3 sm:px-6">
        <Link href="/" className="wd-expanded text-[1.375rem] font-[800] tracking-[0.01em]" aria-label="Candor home">
          candor
        </Link>
        <nav aria-label="Main" className="order-3 flex w-full gap-5 text-[0.9375rem] sm:order-none sm:w-auto">
          {NAV.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn('py-1 text-ink-soft hover:text-ink', active && 'font-semibold text-ink underline decoration-tape decoration-[3px] underline-offset-[7px]')}
              >
                {item.label}
                {item.href === '/looks' && current.length > 0 && (
                  <span className="figure ml-1.5 text-ink-soft">
                    {current.length}
                    {rendering > 0 && <span className="sr-only">, {rendering} rendering</span>}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
        <Link href="/fit" className="ml-auto flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-[0.9375rem] hover:bg-ink/5">
          {photoUrl ? (
            // Object URL of the shopper's own photo; next/image can't optimise blob URLs.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photoUrl} alt="" className="size-8 rounded-full bg-well object-cover object-top" />
          ) : (
            <span aria-hidden className="size-8 rounded-full border border-dashed border-ink-soft" />
          )}
          <span>{room.person ? 'Your photo' : 'Add your photo'}</span>
        </Link>
      </div>
    </header>
  );
}

/** An object URL for a stored photo, released when the photo changes or the component goes. */
export function usePhotoUrl(photo: Blob | undefined): string | null {
  const url = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);
  return url;
}
