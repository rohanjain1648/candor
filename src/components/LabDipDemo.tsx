'use client';

/**
 * The landing page's demonstration: drag to make a render drift from the product colour and
 * watch the reading respond. It runs Candor's real scoring (CIEDE2000 with the textile
 * lightness weight, and the same score curve) on a simulated render colour.
 */
import { useId, useMemo, useState } from 'react';
import { chroma, deltaE2000, hexToLab, labToHex } from '@/lib/color';
import { colorNote, CURVES } from '@/lib/fidelity';
import { interpolate } from '@/lib/stats';
import { Swatch, Verdict, gradeOf } from './LabDipCard';

export function LabDipDemo({ standard, garmentName }: { standard: string; garmentName: string }) {
  const [drift, setDrift] = useState(34);
  const sliderId = useId();

  const reading = useMemo(() => {
    const lab = hexToLab(standard);
    const t = drift / 100;
    // A typical render drift: darker, flatter, a little hue shift.
    const c = chroma(lab);
    const hue = Math.atan2(lab.b, lab.a) + t * 0.35;
    const sample = { L: lab.L - 22 * t, a: Math.cos(hue) * c * (1 - 0.55 * t), b: Math.sin(hue) * c * (1 - 0.55 * t) };
    const deltaE = deltaE2000(lab, sample, 2, 1, 1);
    const score = Math.round(interpolate(deltaE, CURVES.color));
    return {
      hex: labToHex(sample),
      deltaE,
      score,
      note: colorNote(sample.L - lab.L, chroma(sample) - c, deltaE, lab.L),
    };
  }, [drift, standard]);

  return (
    <div className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <p className="wd-wide text-lg font-bold">Reading</p>
        <p className="text-sm text-ink-soft">{garmentName}</p>
      </div>
      <div className="mt-4 grid grid-cols-2">
        <Swatch color={standard} label="Product photo" />
        <Swatch color={reading.hex} label="In the render" />
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Verdict score={reading.score} grade={gradeOf(reading.score)} />
        <p className="figure text-[1.0625rem]">
          ΔE<sub>00</sub> {reading.deltaE.toFixed(1)}
        </p>
      </div>
      <p className="mt-3 min-h-[3em] text-[0.9375rem] text-ink-soft" aria-live="polite">
        {reading.note}
      </p>
      <label htmlFor={sliderId} className="mt-4 block text-sm font-semibold">
        Drag to make the render drift
      </label>
      <input
        id={sliderId}
        type="range"
        min={0}
        max={100}
        value={drift}
        onChange={(e) => setDrift(Number(e.target.value))}
        className="mt-2 w-full accent-ink"
        aria-valuetext={`Colour difference ${reading.deltaE.toFixed(1)}, score ${reading.score}`}
      />
      <p className="mt-3 text-[0.8125rem] text-ink-soft">
        A simulated render colour, scored with the same measurement every real look gets.
      </p>
    </div>
  );
}
