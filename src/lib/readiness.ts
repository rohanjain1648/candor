/**
 * Try-on readiness: is this photo going to give an accurate try-on?
 *
 * The rules turn Clothsy AI's own photo guidance ("Just you in the shot, with your face fully
 * visible. Stand upright, facing the camera. Show the part of your body the garment covers")
 * into measurable checks on pose landmarks, light and sharpness. Each failing check carries a
 * written fix and a spoken line, so the coach can talk someone through a full-length photo
 * from two metres away, where the screen is too small to read.
 */
import { bodyPoints, LM, personBox, visible, type Frame, type Landmark } from './pose';
import { pointInPolygon, scalePolygon, type Rect } from './raster';

export type CheckStatus = 'pass' | 'warn' | 'fail';
export type Framing = 'full' | 'upper' | 'none';
export type Need = 'upper' | 'full';

export type CheckId =
  | 'person'
  | 'face'
  | 'framing'
  | 'fullLength'
  | 'facing'
  | 'arms'
  | 'upright'
  | 'size'
  | 'centered'
  | 'light'
  | 'sharp'
  | 'resolution';

export interface Check {
  id: CheckId;
  label: string;
  status: CheckStatus;
  /** What to do, in a few words. Empty when passing. */
  hint: string;
  /** What the voice coach says. Empty when passing. */
  voice: string;
  critical: boolean;
  weight: number;
}

export interface ReadinessInput {
  poses: Landmark[][];
  frame: Frame;
  /** Mean luma (0-255) on the person and on the rest of the frame. */
  light?: { subject: number; background: number } | null;
  /** Laplacian variance of the frame resampled to 256 px tall. */
  sharpness?: number | null;
  source: 'camera' | 'upload';
  need: Need;
}

export interface ReadinessReport {
  score: number;
  ready: boolean;
  framing: Framing;
  checks: Check[];
  /** The most important thing to fix next, if anything. */
  primary: Check | null;
  /** Where the person is, padded, in pixels: used to crop uploads around them. */
  personBox: Rect | null;
}

export const THRESHOLDS = {
  facingPass: 0.55,
  facingWarn: 0.4,
  tiltPass: 5,
  tiltWarn: 10,
  leanPass: 7,
  leanWarn: 12,
  armGap: 0.05,
  fullFillPass: 0.6,
  fullFillWarn: 0.45,
  upperFillPass: 0.22,
  upperFillWarn: 0.15,
  bodyPxPass: 700,
  bodyPxWarn: 450,
  lumaLow: 70,
  lumaLowFail: 45,
  lumaHigh: 200,
  lumaHighFail: 225,
  backlight: 55,
  sharpPass: 60,
  sharpWarn: 25,
  longSidePass: 1000,
  longSideWarn: 640,
} as const;

function check(
  id: CheckId,
  label: string,
  status: CheckStatus,
  critical: boolean,
  weight: number,
  hint = '',
  voice = '',
): Check {
  return { id, label, status, critical, weight, hint: status === 'pass' ? '' : hint, voice: status === 'pass' ? '' : voice || hint };
}

const angleFromHorizontal = (dx: number, dy: number) => (Math.atan2(Math.abs(dy), Math.abs(dx)) * 180) / Math.PI;

export function evaluateReadiness(input: ReadinessInput): ReadinessReport {
  const { poses, frame, source, need } = input;
  const checks: Check[] = [];

  if (poses.length !== 1) {
    const none = poses.length === 0;
    checks.push(
      check(
        'person',
        'Just you in the shot',
        'fail',
        true,
        20,
        none ? 'Step into the frame' : 'Only one person in the photo',
        none ? "I can't see you yet. Step into the frame." : 'I can see more than one person. Make sure it is just you.',
      ),
    );
    return finish(checks, 'none', null);
  }

  const pose = poses[0];
  const b = bodyPoints(pose, frame);
  checks.push(check('person', 'Just you in the shot', 'pass', true, 20));

  // Face: Clothsy asks for the face to be fully visible.
  const faceOk = visible(pose[LM.nose], 0.6) && visible(pose[LM.leftEye], 0.5) && visible(pose[LM.rightEye], 0.5);
  checks.push(check('face', 'Face visible', faceOk ? 'pass' : 'fail', true, 10, 'Face the camera so your face is visible', 'Turn your face toward the camera.'));

  // Framing: shoulders and hips are needed for any garment; feet for dresses and trousers.
  const shouldersIn = [LM.leftShoulder, LM.rightShoulder].every((i) => visible(pose[i]) && pose[i].y > 0.01);
  const hipsIn = [LM.leftHip, LM.rightHip].every((i) => visible(pose[i]) && pose[i].y < 0.98);
  const headTop = b.nose.y - 0.75 * (b.shoulderMid.y - b.nose.y);
  const headIn = headTop > frame.height * 0.01;
  let framingStatus: CheckStatus = 'pass';
  let framingHint = '';
  let framingVoice = '';
  if (!shouldersIn || !hipsIn) {
    framingStatus = 'fail';
    framingHint = 'Step back so your upper body and hips are in the frame';
    framingVoice = 'Step back a little. I need to see you from your head down to your hips.';
  } else if (!headIn) {
    framingStatus = 'warn';
    framingHint = 'Leave a little space above your head';
    framingVoice = 'Tilt the camera up a little. Your head is touching the top of the frame.';
  }
  checks.push(check('framing', 'Upper body in frame', framingStatus, true, 15, framingHint, framingVoice));

  const anklesIn = [LM.leftAnkle, LM.rightAnkle].every((i) => visible(pose[i], 0.5) && pose[i].y < 0.97);
  const framing: Framing = shouldersIn && hipsIn ? (anklesIn ? 'full' : 'upper') : 'none';
  if (need === 'full') {
    checks.push(
      check('fullLength', 'Head to feet in frame', anklesIn ? 'pass' : 'fail', true, 15, 'Step back until your feet are in the frame', 'Step back a little more, so I can see your feet.'),
    );
  } else {
    checks.push(
      check('fullLength', 'Full length (unlocks dresses and trousers)', anklesIn ? 'pass' : 'warn', false, 0, 'A full-length photo also lets you try dresses and trousers', 'If you can, step back so your feet are in the frame too.'),
    );
  }

  // Facing the camera: a frontal torso is wide relative to its length; a turned one is narrow.
  const facingRatio = b.torsoLength > 0 ? b.shoulderWidth / b.torsoLength : 0;
  const facingStatus: CheckStatus =
    facingRatio >= THRESHOLDS.facingPass ? 'pass' : facingRatio >= THRESHOLDS.facingWarn ? 'warn' : 'fail';
  checks.push(check('facing', 'Facing the camera', facingStatus, facingStatus === 'fail', 8, 'Turn to face the camera square-on', 'Turn your body to face the camera.'));

  // Arms: away from the torso so the garment is unobstructed, hands visible.
  const torso = scalePolygon([b.rs, b.ls, b.lh, b.rh], 0.92);
  const wrists = [pose[LM.leftWrist], pose[LM.rightWrist]];
  const hipMinX = Math.min(b.lh.x, b.rh.x);
  const hipMaxX = Math.max(b.lh.x, b.rh.x);
  let armsStatus: CheckStatus = 'pass';
  let armsHint = '';
  let armsVoice = '';
  for (const wrist of wrists) {
    if (!visible(wrist, 0.3)) {
      if (armsStatus === 'pass') {
        armsStatus = 'warn';
        armsHint = 'Keep your hands visible, not behind you or in pockets';
        armsVoice = 'Let your hands hang by your sides where I can see them.';
      }
      continue;
    }
    const wp = { x: wrist.x * frame.width, y: wrist.y * frame.height };
    if (pointInPolygon(wp, torso)) {
      armsStatus = 'fail';
      armsHint = 'Move your arms away from your body so the clothes are visible';
      armsVoice = 'Uncross your arms and let them hang by your sides.';
      break;
    }
    const gap = Math.min(Math.abs(wp.x - hipMinX), Math.abs(wp.x - hipMaxX)) / (b.torsoLength || 1);
    const besideHips = wp.x > hipMinX && wp.x < hipMaxX;
    if ((besideHips || gap < THRESHOLDS.armGap) && armsStatus === 'pass') {
      armsStatus = 'warn';
      armsHint = 'Leave a little gap between your arms and your body';
      armsVoice = 'Lovely. Now let your arms hang a little away from your body.';
    }
  }
  checks.push(check('arms', 'Arms relaxed, away from body', armsStatus, armsStatus === 'fail', 10, armsHint, armsVoice));

  // Upright: level shoulders and a vertical torso.
  const tilt = angleFromHorizontal(b.ls.x - b.rs.x, b.ls.y - b.rs.y);
  const lean = 90 - angleFromHorizontal(b.shoulderMid.x - b.hipMid.x, b.shoulderMid.y - b.hipMid.y);
  const uprightStatus: CheckStatus =
    tilt <= THRESHOLDS.tiltPass && lean <= THRESHOLDS.leanPass
      ? 'pass'
      : tilt <= THRESHOLDS.tiltWarn && lean <= THRESHOLDS.leanWarn
        ? 'warn'
        : 'fail';
  checks.push(check('upright', 'Standing upright', uprightStatus, false, 6, 'Stand up straight with your shoulders level', 'Stand up straight, with your shoulders level.'));

  // Size: big enough in the frame (camera) or enough pixels on the body (upload, which we crop).
  const feetY = Math.max(b.la.y, b.ra.y);
  const bodyHeightPx = (framing === 'full' ? feetY : b.hipMid.y) - headTop;
  if (source === 'camera') {
    const fill = framing === 'full' ? bodyHeightPx / frame.height : b.torsoLength / frame.height;
    const pass = framing === 'full' ? THRESHOLDS.fullFillPass : THRESHOLDS.upperFillPass;
    const warn = framing === 'full' ? THRESHOLDS.fullFillWarn : THRESHOLDS.upperFillWarn;
    const status: CheckStatus = fill >= pass ? 'pass' : fill >= warn ? 'warn' : 'fail';
    checks.push(check('size', 'Filling the frame', status, false, 8, 'Step a little closer to the camera', 'Come a little closer to the camera.'));
  } else {
    const status: CheckStatus =
      bodyHeightPx >= THRESHOLDS.bodyPxPass ? 'pass' : bodyHeightPx >= THRESHOLDS.bodyPxWarn ? 'warn' : 'fail';
    checks.push(check('size', 'Enough detail on you', status, false, 8, 'Use a sharper, higher-resolution photo of you'));
  }

  if (source === 'camera') {
    const cx = b.shoulderMid.x / frame.width;
    // Person faces the camera: the image's left is their right.
    const status: CheckStatus = cx >= 0.3 && cx <= 0.7 ? 'pass' : 'warn';
    const towards = cx < 0.3 ? 'left' : 'right';
    checks.push(check('centered', 'Centred', status, false, 3, `Move a little to your ${towards}`, `Move a little to your ${towards}.`));
  }

  if (input.light) {
    const { subject, background } = input.light;
    let status: CheckStatus = 'pass';
    let hint = '';
    let voice = '';
    if (subject < THRESHOLDS.lumaLowFail || subject > THRESHOLDS.lumaHighFail) status = 'fail';
    else if (subject < THRESHOLDS.lumaLow || subject > THRESHOLDS.lumaHigh) status = 'warn';
    if (status !== 'pass') {
      const dark = subject < THRESHOLDS.lumaLow;
      hint = dark ? 'Find more light, facing a window or lamp' : 'Too bright: step out of direct light';
      voice = dark ? "It's a bit dark. Turn on a light or face a window." : "It's very bright. Step out of the direct light.";
    } else if (background - subject > THRESHOLDS.backlight) {
      status = 'warn';
      hint = 'The light is behind you: turn to face it';
      voice = 'The light is behind you. Turn around to face it.';
    }
    checks.push(check('light', 'Even light on you', status, false, 8, hint, voice));
  }

  if (input.sharpness != null) {
    const s = input.sharpness;
    const status: CheckStatus = s >= THRESHOLDS.sharpPass ? 'pass' : s >= THRESHOLDS.sharpWarn ? 'warn' : 'fail';
    checks.push(
      check('sharp', 'Sharp, not blurry', status, false, 5, source === 'camera' ? 'Hold still for a moment' : 'This photo looks blurry', 'Hold still for a moment.'),
    );
  }

  if (source === 'upload') {
    const longSide = Math.max(frame.width, frame.height);
    const status: CheckStatus =
      longSide >= THRESHOLDS.longSidePass ? 'pass' : longSide >= THRESHOLDS.longSideWarn ? 'warn' : 'fail';
    checks.push(check('resolution', 'Photo resolution', status, false, 5, 'Use a photo at least 1000 px tall'));
  }

  return finish(checks, framing, personBox(pose, frame));
}

const PRIORITY: CheckId[] = [
  'person',
  'face',
  'framing',
  'fullLength',
  'facing',
  'arms',
  'size',
  'centered',
  'light',
  'upright',
  'sharp',
  'resolution',
];

function finish(checks: Check[], framing: Framing, box: Rect | null): ReadinessReport {
  const totalWeight = checks.reduce((s, c) => s + c.weight, 0);
  const earned = checks.reduce((s, c) => s + c.weight * (c.status === 'pass' ? 1 : c.status === 'warn' ? 0.5 : 0), 0);
  const score = totalWeight > 0 ? Math.round((earned / totalWeight) * 100) : 0;
  const criticalFail = checks.some((c) => c.critical && c.status === 'fail');
  const ordered = [...checks].sort((x, y) => PRIORITY.indexOf(x.id) - PRIORITY.indexOf(y.id));
  const primary =
    ordered.find((c) => c.status === 'fail') ?? ordered.find((c) => c.status === 'warn' && c.weight > 0) ?? null;
  return { score, ready: !criticalFail && score >= 72, framing, checks: ordered, primary, personBox: box };
}

/** Whether a photo with this framing can wear a garment that needs the given framing. */
export function supports(framing: Framing, need: Need): boolean {
  return need === 'upper' ? framing !== 'none' : framing === 'full';
}
