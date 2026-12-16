'use client';

import { useId, useState } from 'react';

/**
 * The try-on over the original photo, with a divider to drag (or arrow-key) between them.
 * Images are plain <img> elements from local object URLs: the result's bytes are shown and
 * downloaded exactly as Clothsy returned them.
 */
export function BeforeAfter({ after, before, alt, beforeAlt }: { after: string; before: string | null; alt: string; beforeAlt: string }) {
  const [split, setSplit] = useState(100);
  const id = useId();
  return (
    <div>
      <div className="relative overflow-hidden bg-well">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={after} alt={alt} className="block h-auto w-full" />
        {before && split < 100 && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={before} alt={beforeAlt} className="absolute inset-0 size-full object-cover" style={{ clipPath: `inset(0 0 0 ${split}%)` }} />
            <div aria-hidden className="absolute inset-y-0 w-0.5 bg-white shadow-[0_0_0_1px_rgb(24_33_58/0.4)]" style={{ left: `${split}%` }} />
          </>
        )}
      </div>
      {before && (
        <div className="mt-3 flex items-center gap-3">
          <label htmlFor={id} className="shrink-0 text-sm font-semibold">
            Compare with your photo
          </label>
          <input
            id={id}
            type="range"
            min={0}
            max={100}
            value={split}
            onChange={(e) => setSplit(Number(e.target.value))}
            className="w-full accent-ink"
            aria-valuetext={split >= 100 ? 'Showing the try-on' : split <= 0 ? 'Showing your photo' : `Your photo from ${split}% across`}
          />
        </div>
      )}
    </div>
  );
}
