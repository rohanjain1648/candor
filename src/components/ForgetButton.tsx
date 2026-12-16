'use client';

import { useState } from 'react';
import { getRoom } from '@/client/fitting-room';

export function ForgetButton() {
  const [state, setState] = useState<'idle' | 'confirm' | 'done'>('idle');
  if (state === 'done') {
    return (
      <p role="status" className="mt-4 font-semibold text-pass">
        Deleted. Nothing from Candor is left in this browser.
      </p>
    );
  }
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      {state === 'idle' ? (
        <button type="button" className="btn btn-line" onClick={() => setState('confirm')}>
          Delete my photo and looks
        </button>
      ) : (
        <>
          <button
            type="button"
            className="btn bg-check text-white hover:bg-check/90"
            onClick={async () => {
              await getRoom().forgetEverything();
              setState('done');
            }}
          >
            Yes, delete them
          </button>
          <button type="button" className="btn btn-line" onClick={() => setState('idle')}>
            Keep them
          </button>
          <p className="w-full text-sm text-ink-soft">This can&apos;t be undone.</p>
        </>
      )}
    </div>
  );
}
