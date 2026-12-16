'use client';

/**
 * The measurement bench: read any try-on (a photo, its result, and the garment) with the
 * same code the fitting room uses, and see every raw number behind the score.
 */
import { useId, useState } from 'react';
import { decodeImage, rasterOf } from '@/client/image';
import { detectPoses } from '@/client/vision';
import { CATALOG, getGarment } from '@/lib/catalog';
import { chroma, deltaE2000, hexToLab } from '@/lib/color';
import { scoreFidelity, type FidelityReport } from '@/lib/fidelity';
import { comparePalettes, measureTryOn, type FidelityMeasurements } from '@/lib/fidelity-measure';
import { LabDipCard } from './LabDipCard';

const SAMPLE = { person: '/models/coach-example.jpg', result: '/samples/coach-example--camel-trench.jpg', garment: 'camel-trench' };

export function Lab() {
  const id = useId();
  const [garmentId, setGarmentId] = useState(SAMPLE.garment);
  const [person, setPerson] = useState<string>(SAMPLE.person);
  const [result, setResult] = useState<string>(SAMPLE.result);
  const [report, setReport] = useState<FidelityReport | null | undefined>(null);
  const [raw, setRaw] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const garment = getGarment(garmentId);

  async function measure() {
    if (!garment?.signature) return;
    setBusy(true);
    setReport(undefined);
    try {
      const [pb, rb] = await Promise.all([decodeImage(person), decodeImage(result)]);
      const [personPoses, resultPoses] = [await detectPoses(pb), await detectPoses(rb)];
      const m: FidelityMeasurements = measureTryOn({
        kind: garment.category,
        garment: garment.signature,
        person: rasterOf(pb, 768),
        personPose: personPoses[0] ?? null,
        result: rasterOf(rb, 768),
        resultPose: resultPoses[0] ?? null,
      });
      pb.close();
      rb.close();
      const cmp = m.result ? comparePalettes(garment.signature.palette, m.result.palette) : null;
      const g = hexToLab(garment.signature.swatch);
      const r = m.result ? hexToLab(m.result.swatch) : null;
      const swatches = r ? { deltaE: deltaE2000(g, r, 2, 1, 1), dL: r.L - g.L, dC: chroma(r) - chroma(g) } : null;
      const scored = scoreFidelity(m);
      setReport(scored);
      setSaved(
        JSON.stringify(
          { garment: garment.id, person, result, measuredAt: new Date().toISOString(), report: scored, swatches, coverage: cmp?.coverage ?? null, faceSsim: m.faceSsim, poseDrift: m.poseDrift, backgroundDelta: m.backgroundDelta },
          null,
          2,
        ),
      );
      setRaw({
        'People found (photo, result)': `${personPoses.length}, ${resultPoses.length}`,
        'Colour ΔE00 (kL 2), weighted': cmp ? cmp.deltaE.toFixed(2) : '–',
        'Swatch ΔE00 (kL 2)': swatches ? swatches.deltaE.toFixed(2) : '–',
        'Swatch ΔL, ΔC (render minus product)': swatches ? `${swatches.dL.toFixed(1)}, ${swatches.dC.toFixed(1)}` : '–',
        'Garment coverage of the region': cmp ? `${Math.round(cmp.coverage * 100)}%` : '–',
        'Edge density (product, render)': m.result ? `${garment.signature.edge.toFixed(3)}, ${m.result.edge.toFixed(3)}` : '–',
        'Face SSIM': m.faceSsim != null ? m.faceSsim.toFixed(3) : '–',
        'Pose drift': m.poseDrift != null ? m.poseDrift.toFixed(3) : '–',
        'Background ΔE00, median': m.backgroundDelta != null ? m.backgroundDelta.toFixed(2) : '–',
        'Result size': `${m.resultSize.width}x${m.resultSize.height}`,
      });
    } catch {
      setReport(null);
    } finally {
      setBusy(false);
    }
  }

  const fileTo = (set: (url: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) set(URL.createObjectURL(file));
  };

  return (
    <div>
      <h1 className="wd-wide text-display font-[800]">Measurement bench</h1>
      <p className="mt-3 max-w-[64ch] text-lede text-ink-soft">
        Read any try-on with the same code the fitting room uses, and see every number behind the score. It opens on a real Clothsy AI
        render of an AI-generated model; swap in your own files to test others. Nothing is uploaded.
      </p>

      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <label className="grid gap-1.5 text-sm font-semibold">
          Garment
          <select value={garmentId} onChange={(e) => setGarmentId(e.target.value)} className="border border-rule bg-card px-3 py-2 text-base font-normal">
            {CATALOG.map((g) => (
              <option key={g.id} value={g.id}>
                {g.colorName} {g.name.toLowerCase()}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1.5 text-sm font-semibold" htmlFor={`${id}-p`}>
          Original photo
          <input id={`${id}-p`} type="file" accept="image/*" onChange={fileTo(setPerson)} className="text-sm font-normal" />
        </label>
        <label className="grid gap-1.5 text-sm font-semibold" htmlFor={`${id}-r`}>
          Try-on result
          <input id={`${id}-r`} type="file" accept="image/*" onChange={fileTo(setResult)} className="text-sm font-normal" />
        </label>
      </div>
      <button type="button" className="btn btn-primary mt-5" onClick={measure} disabled={busy || !garment?.signature}>
        {busy ? 'Measuring' : 'Measure'}
      </button>

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(20rem,1.1fr)]">
        <figure>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={person} alt="Original photo. AI-generated model, not a real person." className="w-full bg-well" />
          <figcaption className="mt-2 text-sm text-ink-soft">Original photo</figcaption>
        </figure>
        <figure>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={result} alt={`AI-generated try-on of the ${garment?.name.toLowerCase() ?? 'garment'}`} className="w-full bg-well" />
          <figcaption className="mt-2 text-sm text-ink-soft">AI-generated try-on</figcaption>
        </figure>
        <div className="grid content-start gap-6">
          {report !== null || busy ? (
            <LabDipCard garmentName={garment?.name ?? ''} standard={garment?.signature?.swatch ?? null} report={report} />
          ) : (
            <p className="text-ink-soft">Press Measure to read this try-on.</p>
          )}
          {saved && (
            <a className="link text-sm" download="candor-reading.json" href={`data:application/json;charset=utf-8,${encodeURIComponent(saved)}`}>
              Download this reading as JSON
            </a>
          )}
          {raw && (
            <section aria-labelledby="raw" className="card p-5">
              <h2 id="raw" className="wd-wide text-lg font-bold">
                Raw measurements
              </h2>
              <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-sm">
                {Object.entries(raw).map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-ink-soft">{k}</dt>
                    <dd className="figure text-right">{v}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
