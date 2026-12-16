import type { Landmark } from '@/lib/pose';

/** Body lines that matter for placing clothes: shoulders, arms, torso, legs. */
export const BONES: [number, number][] = [
  [11, 12],
  [11, 13],
  [13, 15],
  [12, 14],
  [14, 16],
  [11, 23],
  [12, 24],
  [23, 24],
  [23, 25],
  [25, 27],
  [24, 26],
  [26, 28],
];

/** Landmarks over a still image, in an SVG sized to the image (viewBox 0..1). */
export function PoseOverlay({ pose, aspect }: { pose: Landmark[]; aspect: number }) {
  const ok = (i: number) => (pose[i]?.visibility ?? 1) >= 0.4;
  return (
    <svg aria-hidden viewBox={`0 0 ${aspect} 1`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full">
      {BONES.filter(([a, b]) => ok(a) && ok(b)).map(([a, b]) => (
        <g key={`${a}-${b}`}>
          <line x1={pose[a].x * aspect} y1={pose[a].y} x2={pose[b].x * aspect} y2={pose[b].y} stroke="#fff" strokeWidth={0.012} strokeLinecap="round" />
          <line x1={pose[a].x * aspect} y1={pose[a].y} x2={pose[b].x * aspect} y2={pose[b].y} stroke="#18213a" strokeWidth={0.005} strokeLinecap="round" />
        </g>
      ))}
      {[0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28].filter(ok).map((i) => (
        <circle key={i} cx={pose[i].x * aspect} cy={pose[i].y} r={0.009} fill="#f2c230" stroke="#18213a" strokeWidth={0.003} />
      ))}
    </svg>
  );
}
