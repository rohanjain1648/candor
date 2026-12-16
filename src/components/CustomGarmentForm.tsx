'use client';

import { useId, useState } from 'react';
import { api, ApiFailure } from '@/client/api';
import { getRoom } from '@/client/fitting-room';
import { thumbnail } from '@/client/image';
import { CATEGORY_LABEL, type Category } from '@/lib/catalog';

/** Try on any product photo: it's converted, measured and sent like a rack item. */
export function CustomGarmentForm() {
  const id = useId();
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<Category>('top');
  const [state, setState] = useState<'idle' | 'sending'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setState('sending');
    setError(null);
    setAdded(null);
    try {
      const [res, thumb] = await Promise.all([api.uploadGarment(file, title.trim(), category), thumbnail(file)]);
      const garmentId = `custom-${res.imageId.replace(/^img_/, '').slice(0, 24).toLowerCase()}`;
      await getRoom().addCustom({
        id: garmentId,
        imageId: res.imageId,
        expiresAt: res.expiresAt,
        title: res.title,
        category: res.category,
        signature: res.signature,
        thumbnail: thumb,
      });
      setFile(null);
      setTitle('');
      setAdded(res.title);
    } catch (err) {
      setError(err instanceof ApiFailure ? err.body.message : "That image couldn't be used. Try another product photo.");
    } finally {
      setState('idle');
    }
  }

  return (
    <form onSubmit={submit} className="card grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-[1.2fr_1.6fr_1fr_auto] lg:items-end">
      <div className="sm:col-span-2 lg:col-span-4">
        <h2 className="wd-wide text-xl font-bold">Bring your own garment</h2>
        <p className="mt-1 max-w-[70ch] text-sm text-ink-soft">
          Any product photo works, from any shop, in any format. Clean shots on a plain background give the most accurate result.
        </p>
      </div>
      <label className="grid gap-1.5 text-sm font-semibold">
        Product photo
        <input type="file" accept="image/*" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm font-normal file:btn file:btn-line file:mr-3 file:min-h-0 file:py-1.5" />
      </label>
      <label className="grid gap-1.5 text-sm font-semibold" htmlFor={`${id}-title`}>
        What is it?
        <input
          id={`${id}-title`}
          required
          minLength={2}
          maxLength={120}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Rust linen shirt, short sleeves"
          className="border border-rule bg-card px-3 py-2 text-base font-normal"
        />
      </label>
      <label className="grid gap-1.5 text-sm font-semibold">
        Kind
        <select value={category} onChange={(e) => setCategory(e.target.value as Category)} className="border border-rule bg-card px-3 py-2 text-base font-normal">
          {(Object.keys(CATEGORY_LABEL) as Category[]).map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABEL[c]}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="btn btn-ink" disabled={!file || title.trim().length < 2 || state === 'sending'}>
        {state === 'sending' ? 'Adding it' : 'Add to the rack'}
      </button>
      {error && (
        <p role="alert" className="text-sm text-check sm:col-span-2 lg:col-span-4">
          {error}
        </p>
      )}
      {added && (
        <p role="status" className="text-sm text-pass sm:col-span-2 lg:col-span-4">
          Added {added} to your items above.
        </p>
      )}
      <p className="text-xs text-ink-soft sm:col-span-2 lg:col-span-4">The title helps Clothsy place the garment: name the colour, the garment and its length or sleeves.</p>
    </form>
  );
}
