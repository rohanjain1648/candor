/**
 * Geometry on MediaPipe Pose landmarks (33 points, x/y normalised to the image).
 * "Left" and "right" are the person's own sides, so for a person facing the camera
 * their left shoulder (11) appears on the right of the image.
 */
import type { Point, Polygon, Rect } from './raster';

export interface Landmark {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
}

export const LM = {
  nose: 0,
  leftEye: 2,
  rightEye: 5,
  leftEar: 7,
  rightEar: 8,
  mouthLeft: 9,
  mouthRight: 10,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
  leftHeel: 29,
  rightHeel: 30,
  leftFoot: 31,
  rightFoot: 32,
} as const;

export type GarmentRegion = 'top' | 'outerwear' | 'dress' | 'bottom';

export interface Frame {
  width: number;
  height: number;
}

export const visible = (lm: Landmark | undefined, min = 0.5) => !!lm && (lm.visibility ?? 1) >= min;

export function toPx(lm: Landmark, frame: Frame): Point {
  return { x: lm.x * frame.width, y: lm.y * frame.height };
}

const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const lerp = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export interface BodyPoints {
  ls: Point;
  rs: Point;
  lh: Point;
  rh: Point;
  le: Point;
  re: Point;
  lk: Point;
  rk: Point;
  la: Point;
  ra: Point;
  nose: Point;
  shoulderMid: Point;
  hipMid: Point;
  torsoLength: number;
  shoulderWidth: number;
}

export function bodyPoints(pose: Landmark[], frame: Frame): BodyPoints {
  const p = (i: number) => toPx(pose[i], frame);
  const ls = p(LM.leftShoulder);
  const rs = p(LM.rightShoulder);
  const lh = p(LM.leftHip);
  const rh = p(LM.rightHip);
  const shoulderMid = mid(ls, rs);
  const hipMid = mid(lh, rh);
  return {
    ls,
    rs,
    lh,
    rh,
    le: p(LM.leftElbow),
    re: p(LM.rightElbow),
    lk: p(LM.leftKnee),
    rk: p(LM.rightKnee),
    la: p(LM.leftAnkle),
    ra: p(LM.rightAnkle),
    nose: p(LM.nose),
    shoulderMid,
    hipMid,
    torsoLength: dist(shoulderMid, hipMid),
    shoulderWidth: dist(ls, rs),
  };
}

/** Torso quadrilateral: shoulders to hips. */
export function torsoPolygon(b: BodyPoints): Polygon {
  return [b.rs, b.ls, b.lh, b.rh];
}

/** A strip of the given half-width along a limb segment. */
function limbPolygon(from: Point, to: Point, halfWidth: number): Polygon {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * halfWidth;
  const ny = (dx / len) * halfWidth;
  return [
    { x: from.x + nx, y: from.y + ny },
    { x: to.x + nx, y: to.y + ny },
    { x: to.x - nx, y: to.y - ny },
    { x: from.x - nx, y: from.y - ny },
  ];
}

/**
 * Where a garment of the given kind sits on the body, as polygons in pixels. The fidelity
 * check samples the try-on result inside these regions, shrunk away from the edges so that
 * hair, arms and background stay out of the measurement.
 */
export function garmentRegions(b: BodyPoints, kind: GarmentRegion): Polygon[] {
  const torso = torsoPolygon(b);
  const hipWidth = dist(b.lh, b.rh);
  const legHalf = Math.max(4, hipWidth * 0.22);
  // A point on the torso: t runs across (right shoulder to left shoulder), v runs down.
  const at = (t: number, v: number) => lerp(lerp(b.rs, b.ls, t), lerp(b.rh, b.lh, t), v);
  const panel = (t0: number, t1: number): Polygon => [at(t0, 0.15), at(t1, 0.15), at(t1, 0.85), at(t0, 0.85)];
  // Upper chest to mid torso: the part of a top least likely to be covered by hair or hands.
  const chest = panel(0, 1);
  switch (kind) {
    case 'top':
      return [chest];
    case 'outerwear':
      // Jackets are often worn open, showing what's underneath down the centre front, so
      // measure the side panels and the sleeves instead.
      return [panel(0, 0.32), panel(0.68, 1), limbPolygon(b.ls, b.le, legHalf * 0.6), limbPolygon(b.rs, b.re, legHalf * 0.6)];
    case 'dress': {
      const skirt: Polygon = [b.rh, b.lh, lerp(b.lh, b.lk, 0.85), lerp(b.rh, b.rk, 0.85)];
      return [chest, skirt];
    }
    case 'bottom':
      return [
        limbPolygon(lerp(b.lh, b.lk, 0.1), lerp(b.lk, b.la, 0.3), legHalf),
        limbPolygon(lerp(b.rh, b.rk, 0.1), lerp(b.rk, b.ra, 0.3), legHalf),
      ];
    default:
      return [torso];
  }
}

/** A square box around the face, from the head landmarks. */
export function faceBox(pose: Landmark[], frame: Frame): Rect | null {
  const head = [LM.nose, LM.leftEye, LM.rightEye, LM.leftEar, LM.rightEar, LM.mouthLeft, LM.mouthRight]
    .map((i) => pose[i])
    .filter((lm) => visible(lm, 0.4))
    .map((lm) => toPx(lm, frame));
  if (head.length < 4) return null;
  const xs = head.map((p) => p.x);
  const ys = head.map((p) => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const size = Math.max(Math.max(...xs) - Math.min(...xs), 1) * 1.5;
  return { x: cx - size / 2, y: cy - size * 0.55, width: size, height: size };
}

/** Bounding box of the whole body, padded; pixels outside it count as background. */
export function personBox(pose: Landmark[], frame: Frame, pad = 0.08): Rect {
  const pts = pose.filter((lm) => visible(lm, 0.3)).map((lm) => toPx(lm, frame));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const w = maxX - minX;
  const h = maxY - minY;
  // The head extends above the eyes and nose; the landmarks stop short of the hair.
  const headroom = h * 0.12;
  return {
    x: minX - w * pad - w * 0.15,
    y: minY - headroom - h * pad,
    width: w * (1 + 2 * pad + 0.3),
    height: h * (1 + 2 * pad) + headroom,
  };
}
