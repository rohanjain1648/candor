import { Check as CheckIcon, Minus, X } from 'lucide-react';
import type { Check } from '@/lib/readiness';
import { cn } from '@/lib/cn';

const ICON = { pass: CheckIcon, warn: Minus, fail: X } as const;
const INK = { pass: 'text-pass', warn: 'text-close', fail: 'text-check' } as const;
const SAID = { pass: 'passes', warn: 'could be better', fail: 'needs fixing' } as const;

/** The readiness checks, worst first; passing checks collapse to their label. */
export function CheckList({ checks, className, dense }: { checks: Check[]; className?: string; dense?: boolean }) {
  const order = { fail: 0, warn: 1, pass: 2 } as const;
  const sorted = [...checks].filter((c) => c.weight > 0 || c.status !== 'pass').sort((a, b) => order[a.status] - order[b.status]);
  return (
    <ul className={cn('grid', dense ? 'gap-1' : 'gap-2', className)}>
      {sorted.map((c) => {
        const Icon = ICON[c.status];
        return (
          <li key={c.id} className="flex items-start gap-2.5">
            <Icon aria-hidden className={cn('mt-0.5 size-4 shrink-0', INK[c.status])} strokeWidth={3} />
            <span className={cn('leading-snug', dense && 'text-sm')}>
              <span className={cn(c.status === 'pass' ? 'text-ink-soft' : 'font-semibold')}>{c.label}</span>
              <span className="sr-only">: {SAID[c.status]}</span>
              {c.hint && <span className="block text-sm text-ink-soft">{c.hint}</span>}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
