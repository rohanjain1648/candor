/**
 * The reading for one try-on, laid out like a textile lab dip: the approved standard (the
 * product photo's colour) beside the sample (the colour where the garment sits in the render),
 * the CIEDE2000 difference between them, and a verdict.
 */
import { useId } from 'react';
import type { FidelityGrade, FidelityReport } from '@/lib/fidelity';
import { GRADE_LABEL } from '@/lib/fidelity';
import { cn } from '@/lib/cn';

const GRADE_INK: Record<FidelityGrade, string> = {
  trustworthy: 'text-pass border-pass',
  mostly: 'text-close border-close',
  check: 'text-check border-check',
};

export function gradeOf(score: number): FidelityGrade {
  return score >= 80 ? 'trustworthy' : score >= 62 ? 'mostly' : 'check';
}

export function Swatch({ color, label, pending, className }: { color?: string; label: string; pending?: boolean; className?: string }) {
  return (
    <figure className={cn('flex flex-col', className)}>
      <div
        className={cn('relative h-24 border border-black/10 sm:h-28', pending && 'bg-well')}
        style={color && !pending ? { background: color } : undefined}
        role="img"
        aria-label={pending ? `${label}: measuring` : `${label}: ${color}`}
      >
        {pending && <div aria-hidden className="absolute inset-0 animate-pulse bg-[repeating-linear-gradient(135deg,transparent_0_6px,rgb(0_0_0/0.06)_6px_7px)]" />}
      </div>
      <figcaption className="mt-1.5 pr-3 text-[0.8125rem] leading-tight text-ink-soft">
        <span className="block">{label}</span>
        <span className="figure block uppercase">{color && !pending ? color.replace('#', '') : '\u00a0'}</span>
      </figcaption>
    </figure>
  );
}

export function Verdict({ score, grade, className }: { score: number; grade: FidelityGrade; className?: string }) {
  return (
    <span className={cn('inline-flex items-baseline gap-2 border-2 px-2.5 py-1 font-semibold', GRADE_INK[grade], className)}>
      <span className="figure text-[1.375rem] leading-none">{score}</span>
      <span className="text-[0.9375rem] leading-none">{GRADE_LABEL[grade]}</span>
    </span>
  );
}

export function LabDipCard({
  garmentName,
  standard,
  report,
  className,
}: {
  garmentName: string;
  standard: string | null;
  /** undefined while measuring; null when the look couldn't be measured. */
  report: FidelityReport | null | undefined;
  className?: string;
}) {
  const measuring = report === undefined;
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className={cn('card p-5 sm:p-6', className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={titleId} className="wd-wide text-lg font-bold">
          Reading
        </h2>
        <p className="text-sm text-ink-soft">{garmentName}</p>
      </div>

      <div className="mt-4 grid grid-cols-2">
        <Swatch color={standard ?? undefined} label="Product photo" pending={!standard} />
        <Swatch color={report?.color?.resultHex} label="In this render" pending={measuring || !report?.color} />
      </div>

      {measuring && (
        <p className="mt-5 text-[0.9375rem] text-ink-soft" role="status">
          Measuring colour, pattern, face and pose on this device.
        </p>
      )}

      {report === null && (
        <p className="mt-5 text-[0.9375rem] text-ink-soft">
          This look couldn&apos;t be measured: the body wasn&apos;t clear enough in the render to find where the garment sits.
        </p>
      )}

      {report && (
        <>
          <div className="mt-5 flex flex-wrap items-start gap-x-4 gap-y-3">
            <Verdict score={report.score} grade={report.grade} />
            <p className="min-w-[16ch] flex-1 text-[0.9375rem] leading-snug">{report.headline}</p>
          </div>
          {report.color && <p className="mt-3 text-[0.9375rem] text-ink-soft">{report.color.note}</p>}
          <dl className="mt-5 divide-y divide-rule border-t border-rule">
            {report.dims.map((dim) => (
              <div key={dim.id} className="grid grid-cols-[1fr_auto] gap-x-4 py-2.5">
                <dt className="font-semibold">{dim.label}</dt>
                <dd className="figure row-span-2 self-center text-right text-[1.375rem] leading-none">{dim.score}</dd>
                <dd className="text-[0.8125rem] leading-snug text-ink-soft">
                  {dim.note} <span className="figure whitespace-nowrap">({dim.value})</span>
                </dd>
                <dd aria-hidden className="col-span-2 mt-1.5 h-[3px] bg-well">
                  <div className={cn('h-full', dim.score >= 80 ? 'bg-pass' : dim.score >= 62 ? 'bg-close' : 'bg-check')} style={{ width: `${dim.score}%` }} />
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </section>
  );
}
