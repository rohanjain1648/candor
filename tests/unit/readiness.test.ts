import { describe, expect, it } from 'vitest';
import { LM } from '@/lib/pose';
import { evaluateReadiness, supports, type ReadinessInput } from '@/lib/readiness';
import { FRAME, standingPose } from './pose-fixtures';

const base = (over: Partial<ReadinessInput> = {}): ReadinessInput => ({
  poses: [standingPose()],
  frame: FRAME,
  light: { subject: 120, background: 140 },
  sharpness: 120,
  source: 'camera',
  need: 'full',
  ...over,
});

const status = (r: ReturnType<typeof evaluateReadiness>, id: string) => r.checks.find((c) => c.id === id)?.status;

describe('readiness coach', () => {
  it('passes a full-length, frontal, well-lit photo', () => {
    const r = evaluateReadiness(base());
    expect(r.ready).toBe(true);
    expect(r.score).toBe(100);
    expect(r.framing).toBe('full');
    expect(r.primary).toBeNull();
    expect(r.personBox).not.toBeNull();
  });

  it('asks someone to step in when nobody is there', () => {
    const r = evaluateReadiness(base({ poses: [] }));
    expect(r.ready).toBe(false);
    expect(r.framing).toBe('none');
    expect(r.primary?.id).toBe('person');
    expect(r.primary?.voice).toMatch(/step into the frame/i);
  });

  it('rejects photos with more than one person', () => {
    const r = evaluateReadiness(base({ poses: [standingPose({ dx: -0.2 }), standingPose({ dx: 0.2 })] }));
    expect(r.ready).toBe(false);
    expect(r.primary?.hint).toMatch(/only one person/i);
  });

  it('fails crossed arms, which hide the garment', () => {
    const crossed = standingPose({
      override: { [LM.leftWrist]: { x: 0.46, y: 0.4 }, [LM.rightWrist]: { x: 0.54, y: 0.4 } },
    });
    const r = evaluateReadiness(base({ poses: [crossed] }));
    expect(status(r, 'arms')).toBe('fail');
    expect(r.ready).toBe(false);
    expect(r.primary?.id).toBe('arms');
  });

  it('warns when hands are hidden behind the back', () => {
    const hidden = standingPose({
      override: { [LM.leftWrist]: { visibility: 0.05 }, [LM.rightWrist]: { visibility: 0.05 } },
    });
    const r = evaluateReadiness(base({ poses: [hidden] }));
    expect(status(r, 'arms')).toBe('warn');
    expect(r.checks.find((c) => c.id === 'arms')?.hint).toMatch(/hands visible/i);
  });

  it('fails a body turned sideways', () => {
    const sideways = standingPose({
      override: { [LM.leftShoulder]: { x: 0.53 }, [LM.rightShoulder]: { x: 0.47 } },
    });
    const r = evaluateReadiness(base({ poses: [sideways] }));
    expect(status(r, 'facing')).toBe('fail');
    expect(r.ready).toBe(false);
  });

  it('accepts an upper-body photo for tops but not for dresses', () => {
    const upper = standingPose({
      override: { [LM.leftAnkle]: { visibility: 0.1 }, [LM.rightAnkle]: { visibility: 0.1 } },
    });
    const forTop = evaluateReadiness(base({ poses: [upper], need: 'upper' }));
    expect(forTop.framing).toBe('upper');
    expect(forTop.ready).toBe(true);
    expect(status(forTop, 'fullLength')).toBe('warn');

    const forDress = evaluateReadiness(base({ poses: [upper], need: 'full' }));
    expect(forDress.ready).toBe(false);
    expect(forDress.primary?.id).toBe('fullLength');

    expect(supports('upper', 'upper')).toBe(true);
    expect(supports('upper', 'full')).toBe(false);
    expect(supports('full', 'full')).toBe(true);
    expect(supports('none', 'upper')).toBe(false);
  });

  it("guides someone off-centre towards their own side", () => {
    // Standing on the image's left means stepping to the image's right, which is their left.
    const r = evaluateReadiness(base({ poses: [standingPose({ dx: -0.27 })] }));
    expect(status(r, 'centered')).toBe('warn');
    expect(r.checks.find((c) => c.id === 'centered')?.hint).toBe('Move a little to your left');
  });

  it('flags backlight and darkness', () => {
    const backlit = evaluateReadiness(base({ light: { subject: 100, background: 190 } }));
    expect(status(backlit, 'light')).toBe('warn');
    expect(backlit.checks.find((c) => c.id === 'light')?.hint).toMatch(/behind you/i);
    const dark = evaluateReadiness(base({ light: { subject: 30, background: 30 } }));
    expect(status(dark, 'light')).toBe('fail');
  });

  it('asks a person far from the camera to come closer', () => {
    const r = evaluateReadiness(base({ poses: [standingPose({ scale: 0.5 })] }));
    expect(status(r, 'size')).toBe('fail');
    expect(r.primary?.voice).toMatch(/closer/i);
  });

  it('checks resolution and body pixels for uploads', () => {
    const small = evaluateReadiness(base({ source: 'upload', frame: { width: 450, height: 600 } }));
    expect(status(small, 'resolution')).toBe('fail');
    expect(status(small, 'size')).not.toBe('pass');
    const fine = evaluateReadiness(base({ source: 'upload' }));
    expect(status(fine, 'resolution')).toBe('pass');
    expect(fine.checks.some((c) => c.id === 'centered')).toBe(false);
  });
});
