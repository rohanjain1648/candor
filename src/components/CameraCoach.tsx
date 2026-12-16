'use client';

import { useEffect, useRef, useState } from 'react';
import { measureLightAndFocus } from '@/client/assess';
import { captureFrame } from '@/client/image';
import { detectVideoPoses, preloadPose } from '@/client/vision';
import { VoiceCoach } from '@/client/voice';
import { evaluateReadiness, type Need, type ReadinessReport } from '@/lib/readiness';
import { cn } from '@/lib/cn';
import { CheckList } from './CheckList';
import { BONES } from './PoseOverlay';

type CamState = 'starting' | 'live' | 'denied' | 'missing' | 'error';

const HOLD_MS = 900;
const COUNT_STEP_MS = 750;

export function CameraCoach({
  need,
  onCapture,
  onCancel,
}: {
  need: Need;
  onCapture: (still: HTMLCanvasElement) => void;
  onCancel: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const [coach] = useState(() => new VoiceCoach());
  const latest = useRef<ReadinessReport | null>(null);
  const captureRef = useRef(onCapture);
  const [state, setState] = useState<CamState>('starting');
  const [report, setReport] = useState<ReadinessReport | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const [voiceOn, setVoiceOn] = useState(true);
  const [flash, setFlash] = useState(false);

  useEffect(() => {
    captureRef.current = onCapture;
  }, [onCapture]);

  useEffect(() => {
    coach.setEnabled(voiceOn);
  }, [coach, voiceOn]);

  // Camera.
  useEffect(() => {
    preloadPose('VIDEO');
    let stream: MediaStream | null = null;
    let cancelled = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 1080 }, height: { ideal: 1440 } },
          audio: false,
        });
        if (cancelled) return stream.getTracks().forEach((t) => t.stop());
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play();
        setState('live');
        coach.say(need === 'full' ? 'Prop your phone up and step back until I can see you from head to toe.' : 'Step back until I can see you down to your hips.');
      } catch (error) {
        const name = (error as DOMException)?.name;
        setState(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'missing' : 'error');
      }
    })();
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
      coach.stop();
    };
  }, [coach, need]);

  // Coaching loop: pose about ten times a second, light and focus twice a second.
  useEffect(() => {
    if (state !== 'live') return;
    let raf = 0;
    let busy = false;
    let last = 0;
    let lastPixels = 0;
    let pixels: { light: { subject: number; background: number } | null; sharpness: number | null } = { light: null, sharpness: null };
    let readySince: number | null = null;
    let countdown: ReturnType<typeof setTimeout>[] = [];
    let done = false;

    const cancelCountdown = () => {
      countdown.forEach(clearTimeout);
      countdown = [];
      setCount(null);
    };

    const capture = () => {
      const video = videoRef.current;
      if (!video || done) return;
      if (!latest.current?.ready) {
        cancelCountdown();
        return;
      }
      done = true;
      setFlash(true);
      coach.say('Got it.');
      const still = captureFrame(video);
      setTimeout(() => captureRef.current(still), 180);
    };

    const startCountdown = () => {
      coach.say('Perfect. Hold still: three, two, one.');
      setCount(3);
      countdown = [
        setTimeout(() => setCount(2), COUNT_STEP_MS),
        setTimeout(() => setCount(1), COUNT_STEP_MS * 2),
        setTimeout(capture, COUNT_STEP_MS * 3),
      ];
    };

    const tick = async (now: number) => {
      raf = requestAnimationFrame(tick);
      const video = videoRef.current;
      if (done || busy || now - last < 90 || !video || video.readyState < 2) return;
      busy = true;
      last = now;
      try {
        const poses = await detectVideoPoses(video);
        if (now - lastPixels > 450) {
          pixels = measureLightAndFocus(video, poses[0]);
          lastPixels = now;
        }
        const frame = { width: video.videoWidth, height: video.videoHeight };
        const r = evaluateReadiness({ poses, frame, source: 'camera', need, ...pixels });
        latest.current = r;
        setReport(r);
        draw(overlayRef.current, poses, frame, r.ready);
        if (r.ready) {
          readySince ??= now;
          if (now - readySince > HOLD_MS && countdown.length === 0) startCountdown();
        } else {
          readySince = null;
          if (countdown.length) cancelCountdown();
          coach.offer(r.primary?.voice ?? null, now);
        }
      } catch {
        // A dropped frame; the next one will do.
      } finally {
        busy = false;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      countdown.forEach(clearTimeout);
    };
  }, [state, need, coach]);

  if (state === 'denied' || state === 'missing' || state === 'error') {
    return (
      <div className="card max-w-xl p-6">
        <h2 className="text-xl font-bold">{state === 'missing' ? 'No camera found' : state === 'denied' ? 'Camera access is off' : "The camera didn't start"}</h2>
        <p className="mt-2 text-ink-soft">
          {state === 'denied'
            ? "Allow camera access for this site in your browser's settings, then try again. Or upload a photo instead."
            : 'Upload a photo instead, or try again on a device with a camera.'}
        </p>
        <button type="button" className="btn btn-line mt-5" onClick={onCancel}>
          Choose another way
        </button>
      </div>
    );
  }

  const primary = report?.primary;
  const instruction = count != null ? 'Hold still' : report?.ready ? 'Perfect. Hold still.' : (primary?.hint ?? 'Looking for you');

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.5fr)_minmax(18rem,1fr)]">
      <div className="relative overflow-hidden bg-ink" style={{ aspectRatio: '3 / 4', maxHeight: '78dvh' }}>
        <video ref={videoRef} playsInline muted className="size-full -scale-x-100 object-contain" aria-label="Your camera" />
        <canvas ref={overlayRef} aria-hidden className="pointer-events-none absolute inset-0 size-full -scale-x-100 object-contain" />
        {state === 'starting' && <p className="absolute inset-0 grid place-items-center text-white">Starting the camera</p>}
        {count != null && (
          <p aria-hidden className="figure absolute inset-0 grid place-items-center text-[9rem] font-[200] leading-none text-white drop-shadow-[0_2px_8px_rgb(0_0_0/0.5)]">
            {count}
          </p>
        )}
        <div className={cn('pointer-events-none absolute inset-0 bg-white transition-opacity duration-300', flash ? 'opacity-80' : 'opacity-0')} />
        {/* Readable from two metres away. */}
        <p className="absolute inset-x-0 bottom-0 bg-ink/75 px-4 py-3 text-center text-[clamp(1.25rem,1rem+1.6vw,2.25rem)] font-semibold text-white" aria-live="polite">
          {instruction}
        </p>
      </div>

      <div className="flex flex-col gap-5">
        <div>
          <p className="text-sm text-ink-soft">Photo readiness</p>
          <p className="figure text-reading font-[300]">{report?.score ?? 0}</p>
          <div aria-hidden className="mt-1 h-1.5 bg-well">
            <div className={cn('h-full transition-[width] duration-300', report?.ready ? 'bg-pass' : 'bg-ink')} style={{ width: `${report?.score ?? 0}%` }} />
          </div>
        </div>
        {report && <CheckList checks={report.checks} dense />}
        <div className="mt-auto flex flex-wrap gap-3">
          {VoiceCoach.supported() && (
            <button type="button" className="btn btn-line" aria-pressed={voiceOn} onClick={() => setVoiceOn((v) => !v)}>
              {voiceOn ? 'Mute the coach' : 'Turn the coach voice on'}
            </button>
          )}
          <button
            type="button"
            className="btn btn-ink"
            disabled={state !== 'live'}
            onClick={() => {
              const video = videoRef.current;
              if (video) onCapture(captureFrame(video));
            }}
          >
            Take it now
          </button>
          <button type="button" className="link px-2 py-2" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

function draw(canvas: HTMLCanvasElement | null, poses: { x: number; y: number; visibility?: number }[][], frame: { width: number; height: number }, ready: boolean) {
  if (!canvas) return;
  if (canvas.width !== frame.width || canvas.height !== frame.height) {
    canvas.width = frame.width;
    canvas.height = frame.height;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const scale = Math.max(frame.width, frame.height) / 640;
  for (const pose of poses) {
    const ok = (i: number) => (pose[i]?.visibility ?? 1) >= 0.4;
    for (const [color, width] of [['rgba(255,255,255,0.9)', 7], [ready ? '#1e6b47' : '#18213a', 3]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width * scale;
      ctx.lineCap = 'round';
      for (const [a, b] of BONES) {
        if (!ok(a) || !ok(b)) continue;
        ctx.beginPath();
        ctx.moveTo(pose[a].x * frame.width, pose[a].y * frame.height);
        ctx.lineTo(pose[b].x * frame.width, pose[b].y * frame.height);
        ctx.stroke();
      }
    }
  }
}
