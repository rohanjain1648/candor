/**
 * Demo models: AI-generated people who do not exist, so anyone can try Candor without
 * uploading a photo of themselves. Each is labelled as synthetic wherever it appears.
 */
import manifest from './models-manifest.json';

export interface DemoModel {
  id: string;
  name: string;
  description: string;
  image: string;
  width: number;
  height: number;
  /** Shown in the coach to demonstrate what it catches; not offered as a ready photo. */
  coachExample?: boolean;
}

const DEFS: Omit<DemoModel, 'image' | 'width' | 'height'>[] = [
  { id: 'asha', name: 'Asha', description: 'Long dark hair, slim build' },
  { id: 'kofi', name: 'Kofi', description: 'Short hair, athletic build' },
  { id: 'mei', name: 'Mei', description: 'Shoulder-length bob, average build' },
  { id: 'daniel', name: 'Daniel', description: 'Grey hair, broad build' },
  { id: 'lucia', name: 'Lucía', description: 'Curly dark hair, plus-size' },
  { id: 'coach-example', name: 'Coach example', description: 'Arms tucked behind the back, so the coach asks for a gap', coachExample: true },
];

const SIZES = manifest as Record<string, { width: number; height: number }>;

export const DEMO_MODELS: DemoModel[] = DEFS.filter((d) => SIZES[d.id]).map((d) => ({
  ...d,
  image: `/models/${d.id}.jpg`,
  width: SIZES[d.id].width,
  height: SIZES[d.id].height,
}));

export const SYNTHETIC_LABEL = 'AI-generated model, not a real person';
