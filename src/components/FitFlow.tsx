'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useId, useState } from 'react';
import { api, ApiFailure } from '@/client/api';
import { assessStill, type Assessment } from '@/client/assess';
import { getRoom, useRoom } from '@/client/fitting-room';
import { decodeImage, PhotoError, preparePhoto } from '@/client/image';
import type { PhotoSource } from '@/client/store';
import { detectPoses, preloadPose } from '@/client/vision';
import { CATALOG } from '@/lib/catalog';
import { DEMO_MODELS, SYNTHETIC_LABEL, type DemoModel } from '@/lib/models';
import { supports, type Need } from '@/lib/readiness';
import { cn } from '@/lib/cn';
import { CameraCoach } from './CameraCoach';
import { CheckList } from './CheckList';
import { PoseOverlay } from './PoseOverlay';

type Step = 'choose' | 'camera' | 'upload' | 'models' | 'review' | 'consent' | 'sending';

interface Candidate {
  source: PhotoSource;
  image: ImageBitmap | HTMLCanvasElement;
  url: string;
  assessment: Assessment;
  model?: DemoModel;
}

interface Prepared {
  blob: Blob;
  url: string;
  width: number;
  height: number;
}

const toUrl = (image: ImageBitmap | HTMLCanvasElement) =>
  new Promise<string>((resolve) => {
    const canvas = image instanceof HTMLCanvasElement ? image : Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
    if (!(image instanceof HTMLCanvasElement)) canvas.getContext('2d')!.drawImage(image, 0, 0);
    canvas.toBlob((b) => resolve(URL.createObjectURL(b!)), 'image/jpeg', 0.9);
  });

export function FitFlow({ start }: { start: Step }) {
  const router = useRouter();
  const room = useRoom();
  const [step, setStep] = useState<Step>(start);
  const [need, setNeed] = useState<Need>('full');
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);

  useEffect(() => {
    preloadPose('IMAGE');
  }, []);

  useEffect(() => {
    return () => {
      if (candidate) URL.revokeObjectURL(candidate.url);
    };
  }, [candidate]);

  const review = useCallback(
    async (source: PhotoSource, image: ImageBitmap | HTMLCanvasElement, model?: DemoModel) => {
      setError(null);
      setWorking('Checking the photo');
      try {
        const assessment = await assessStill(image, need, source === 'camera' ? 'camera' : 'upload');
        setCandidate({ source, image, url: await toUrl(image), assessment, model });
        setStep('review');
      } catch {
        setError("The pose model couldn't load. Check your connection and try again.");
      } finally {
        setWorking(null);
      }
    },
    [need],
  );

  const onCapture = useCallback((still: HTMLCanvasElement) => void review('camera', still), [review]);

  async function onFile(file: File | undefined) {
    if (!file) return;
    try {
      await review('upload', await decodeImage(file));
    } catch (e) {
      setError(e instanceof PhotoError ? e.message : "This photo couldn't be opened. Use a JPEG or PNG.");
    }
  }

  async function onModel(model: DemoModel) {
    try {
      await review('model', await decodeImage(model.image), model);
    } catch {
      setError("That model photo didn't load. Try again.");
    }
  }

  async function accept() {
    if (!candidate) return;
    setWorking('Preparing the photo');
    try {
      const { blob, width, height } = await preparePhoto(candidate.image, candidate.assessment.report.personBox);
      const next = { blob, width, height, url: URL.createObjectURL(blob) };
      setPrepared(next);
      if (candidate.source === 'model') await send(next);
      else setStep('consent');
    } catch (e) {
      setError(e instanceof PhotoError ? e.message : "The photo couldn't be prepared. Try another.");
    } finally {
      setWorking(null);
    }
  }

  async function send(photo: Prepared) {
    if (!candidate) return;
    setStep('sending');
    setError(null);
    try {
      const framing = candidate.assessment.report.framing;
      const warm = CATALOG.filter((g) => supports(framing, g.needs)).slice(0, 4).map((g) => g.id);
      const [res, pose] = await Promise.all([
        api.uploadPerson(photo.blob, warm),
        decodeImage(photo.blob).then(async (bmp) => {
          const poses = await detectPoses(bmp);
          bmp.close();
          return poses[0] ?? null;
        }),
      ]);
      await getRoom().setPerson({
        photo: photo.blob,
        width: photo.width,
        height: photo.height,
        personHash: res.personHash,
        imageId: res.imageId,
        expiresAt: res.expiresAt,
        source: candidate.source,
        modelId: candidate.model?.id,
        framing,
        pose,
        readiness: candidate.assessment.report.score,
        savedAt: Date.now(),
      });
      router.push('/rack');
    } catch (e) {
      setError(e instanceof ApiFailure ? e.body.message : "The photo didn't send. Try again.");
      setStep(candidate.source === 'model' ? 'review' : 'consent');
    }
  }

  return (
    <div>
      {error && (
        <p role="alert" className="mb-6 border-l-4 border-check bg-card px-4 py-3">
          {error}
        </p>
      )}

      {step === 'choose' && <Choose need={need} setNeed={setNeed} onPick={setStep} hasPhoto={!!room.person} />}

      {step === 'camera' && <CameraCoach need={need} onCapture={onCapture} onCancel={() => setStep('choose')} />}

      {step === 'upload' && <Upload onFile={onFile} onBack={() => setStep('choose')} working={working} />}

      {step === 'models' && <Models onPick={onModel} onBack={() => setStep('choose')} working={working} />}

      {step === 'review' && candidate && (
        <Review candidate={candidate} need={need} working={working} onAccept={accept} onRetake={() => setStep(candidate.source === 'camera' ? 'camera' : candidate.source === 'model' ? 'models' : 'upload')} />
      )}

      {step === 'consent' && prepared && <Consent photo={prepared} onSend={() => send(prepared)} onBack={() => setStep('review')} />}

      {step === 'sending' && (
        <div className="max-w-xl" role="status">
          <h1 className="wd-wide text-3xl font-bold">Sending your photo</h1>
          <p className="mt-3 text-ink-soft">It goes to Clothsy AI once. Every look after this reuses it.</p>
          <div aria-hidden className="mt-6 h-1 overflow-hidden bg-well">
            <div className="h-full w-1/3 animate-[slide_1.2s_ease-in-out_infinite] bg-ink" />
          </div>
        </div>
      )}
    </div>
  );
}

function Choose({ need, setNeed, onPick, hasPhoto }: { need: Need; setNeed: (n: Need) => void; onPick: (s: Step) => void; hasPhoto: boolean }) {
  const id = useId();
  return (
    <div className="grid gap-12 lg:grid-cols-[1.1fr_1fr]">
      <div className="max-w-[40rem]">
        <h1 className="wd-wide text-display font-[800]">{hasPhoto ? 'Change your photo' : 'Start with a photo of you'}</h1>
        <p className="mt-5 text-lede text-ink-soft">
          Clothsy AI places clothes best on a photo of just you, upright and facing the camera, with the part of your body the garment
          covers in view. The coach gets you there.
        </p>

        <fieldset className="mt-8">
          <legend className="font-semibold">What would you like to try on?</legend>
          <div className="mt-3 flex flex-wrap gap-2">
            {(
              [
                ['full', 'Everything', 'A full-length photo'],
                ['upper', 'Tops and jackets', 'Waist up is enough'],
              ] as const
            ).map(([value, label, hint]) => (
              <label
                key={value}
                className={cn('cursor-pointer border-2 px-4 py-2.5', need === value ? 'border-ink bg-card' : 'border-rule hover:border-ink-soft')}
              >
                <input type="radio" name={`${id}-need`} value={value} checked={need === value} onChange={() => setNeed(value)} className="sr-only" />
                <span className="block font-semibold">{label}</span>
                <span className="block text-sm text-ink-soft">{hint}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      <div className="grid content-start gap-3">
        <button type="button" onClick={() => onPick('camera')} className="card group p-5 text-left hover:border-ink">
          <span className="block text-xl font-bold">Use my camera</span>
          <span className="mt-1 block text-ink-soft">
            Prop your phone or laptop up and step back. The coach talks you into position and takes the photo itself.
          </span>
        </button>
        <button type="button" onClick={() => onPick('upload')} className="card p-5 text-left hover:border-ink">
          <span className="block text-xl font-bold">Upload a photo</span>
          <span className="mt-1 block text-ink-soft">The coach checks it and crops it around you before anything is sent.</span>
        </button>
        <button type="button" onClick={() => onPick('models')} className="card p-5 text-left hover:border-ink">
          <span className="block text-xl font-bold">Use a demo model</span>
          <span className="mt-1 block text-ink-soft">AI-generated people who don&apos;t exist, if you&apos;d rather not use your own photo.</span>
        </button>
      </div>
    </div>
  );
}

function Upload({ onFile, onBack, working }: { onFile: (f: File | undefined) => void; onBack: () => void; working: string | null }) {
  const id = useId();
  return (
    <div className="max-w-xl">
      <h1 className="wd-wide text-3xl font-bold">Upload a photo</h1>
      <p className="mt-3 text-ink-soft">
        Just you, standing upright and facing the camera, arms relaxed at your sides, in even light. A full-length photo lets you try
        dresses and trousers too.
      </p>
      <label htmlFor={id} className="btn btn-primary mt-6">
        {working ?? 'Choose a photo'}
      </label>
      <input id={id} type="file" accept="image/jpeg,image/png,image/webp,image/*" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} disabled={!!working} />
      <button type="button" className="link ml-4" onClick={onBack}>
        Back
      </button>
    </div>
  );
}

function Models({ onPick, onBack, working }: { onPick: (m: DemoModel) => void; onBack: () => void; working: string | null }) {
  const models = DEMO_MODELS.filter((m) => !m.coachExample);
  const example = DEMO_MODELS.find((m) => m.coachExample);
  return (
    <div>
      <h1 className="wd-wide text-3xl font-bold">Choose a demo model</h1>
      <p className="mt-3 max-w-[60ch] text-ink-soft">AI-generated people who don&apos;t exist, made for this demo. Their photos go through the same checks as yours would.</p>
      {models.length === 0 && (
        <p className="mt-6 max-w-[60ch]">
          The demo models are still being generated. {example ? 'Meanwhile, see what the coach makes of a photo that needs work:' : 'Use your camera or upload a photo instead.'}
        </p>
      )}
      <ul className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        {[...models, ...(example ? [example] : [])].map((m) => (
          <li key={m.id}>
            <button type="button" onClick={() => onPick(m)} disabled={!!working} className="card group block w-full overflow-hidden text-left hover:border-ink">
              <Image src={m.image} alt={`${m.name}, ${m.description.toLowerCase()}. ${SYNTHETIC_LABEL}.`} width={m.width} height={m.height} sizes="(min-width: 1024px) 20vw, 45vw" className="aspect-[2/3] w-full bg-well object-cover object-top" />
              <span className="block px-3 py-2.5">
                <span className="block font-semibold">{m.name}</span>
                <span className="block text-sm text-ink-soft">{m.description}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {working && (
        <p className="mt-6" role="status">
          {working}
        </p>
      )}
      <button type="button" className="link mt-8" onClick={onBack}>
        Back
      </button>
    </div>
  );
}

function Review({ candidate, need, working, onAccept, onRetake }: { candidate: Candidate; need: Need; working: string | null; onAccept: () => void; onRetake: () => void }) {
  const { report, poses, frame } = candidate.assessment;
  const blocking = report.checks.filter((c) => c.critical && c.status === 'fail');
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,1fr)]">
      <div className="relative mx-auto w-full max-w-[34rem] bg-well">
        {/* The shopper's own photo, shown from a local object URL. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={candidate.url} alt={candidate.model ? `${candidate.model.name}. ${SYNTHETIC_LABEL}.` : 'Your photo'} className="block h-auto w-full" />
        {poses[0] && <PoseOverlay pose={poses[0]} aspect={frame.width / frame.height} />}
      </div>
      <div>
        <h1 className="wd-wide text-3xl font-bold">{report.ready ? 'This photo will work' : blocking.length ? 'This photo needs another go' : 'Nearly there'}</h1>
        <p className="mt-2 text-ink-soft">
          {report.ready
            ? report.framing === 'full'
              ? 'Full length, so everything on the rack will fit.'
              : 'Waist up: tops and jackets will work. Dresses and trousers need a full-length photo.'
            : (report.primary?.hint ?? 'Try another photo.')}
        </p>
        <p className="mt-6 text-sm text-ink-soft">Photo readiness</p>
        <p className="figure text-reading font-[300]">{report.score}</p>
        <CheckList checks={report.checks} className="mt-4" />
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-primary" onClick={onAccept} disabled={!!working || blocking.length > 0}>
            {working ?? 'Use this photo'}
          </button>
          <button type="button" className="btn btn-line" onClick={onRetake} disabled={!!working}>
            {candidate.source === 'camera' ? 'Retake' : 'Choose another'}
          </button>
        </div>
        {blocking.length > 0 && <p className="mt-3 text-sm text-ink-soft">Clothsy AI is likely to reject this photo or place clothes badly, so it isn&apos;t sent.</p>}
        {need === 'full' && report.framing === 'upper' && report.ready && (
          <p className="mt-3 text-sm text-ink-soft">You asked for everything; this one is waist up. It still works for tops and jackets.</p>
        )}
      </div>
    </div>
  );
}

function Consent({ photo, onSend, onBack }: { photo: Prepared; onSend: () => void; onBack: () => void }) {
  const [me, setMe] = useState(false);
  const [send, setSend] = useState(false);
  return (
    <div className="grid gap-8 md:grid-cols-[minmax(0,16rem)_1fr]">
      <div className="bg-well">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photo.url} alt="The photo that will be sent" className="block h-auto w-full" />
        <p className="figure px-2 py-1.5 text-sm text-ink-soft">
          {photo.width}x{photo.height}, {(photo.blob.size / 1024).toFixed(0)} KB
        </p>
      </div>
      <form
        className="max-w-[38rem]"
        onSubmit={(e) => {
          e.preventDefault();
          if (me && send) onSend();
        }}
      >
        <h1 className="wd-wide text-3xl font-bold">Before your photo leaves this device</h1>
        <p className="mt-3 text-ink-soft">
          This cropped copy is all that&apos;s sent. Clothsy AI uses it to make your try-on images on servers in the US and keeps uploaded
          photos for up to 35 days. Candor&apos;s own server doesn&apos;t store it.
        </p>
        <div className="mt-6 grid gap-3">
          <label className="flex items-start gap-3">
            <input type="checkbox" checked={me} onChange={(e) => setMe(e.target.checked)} className="mt-1 size-5 accent-ink" />
            <span>This is a photo of me, and I&apos;m 18 or older.</span>
          </label>
          <label className="flex items-start gap-3">
            <input type="checkbox" checked={send} onChange={(e) => setSend(e.target.checked)} className="mt-1 size-5 accent-ink" />
            <span>Send it to Clothsy AI to make try-on images of me.</span>
          </label>
        </div>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-primary" disabled={!me || !send}>
            Send my photo
          </button>
          <button type="button" className="btn btn-line" onClick={onBack}>
            Back
          </button>
          <Link href="/privacy" className="link ml-1 text-sm" target="_blank">
            Privacy notes
          </Link>
        </div>
      </form>
    </div>
  );
}
