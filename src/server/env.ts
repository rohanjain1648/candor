// Server modules only: the API key never reaches the browser (nothing here is NEXT_PUBLIC_).
export type ClothsyMode = 'live' | 'mock';

export interface ServerEnv {
  mode: ClothsyMode;
  apiKey: string | null;
  budgetPerVisitor: number;
  budgetPerDay: number;
  sessionSecret: string;
  publicBaseUrl: string | null;
  mockRenderMs: number;
}

const int = (value: string | undefined, fallback: number) => {
  const n = Number.parseInt(value ?? '', 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

let cached: ServerEnv | null = null;

/** Reads configuration once. Mock mode is the default without a key, so nothing ever spends credits by accident. */
export function serverEnv(): ServerEnv {
  if (cached) return cached;
  const apiKey = process.env.CLOTHSY_API_KEY?.trim() || null;
  const requested = process.env.CLOTHSY_MODE?.trim().toLowerCase();
  const mode: ClothsyMode = requested === 'mock' || !apiKey ? 'mock' : 'live';
  const base = process.env.PUBLIC_BASE_URL?.trim().replace(/\/+$/, '') || null;
  cached = {
    mode,
    apiKey,
    budgetPerVisitor: int(process.env.TRYON_BUDGET_PER_VISITOR, 12),
    budgetPerDay: int(process.env.TRYON_BUDGET_PER_DAY, 80),
    sessionSecret: process.env.SESSION_SECRET?.trim() || 'candor-dev-secret-change-me',
    publicBaseUrl: base && base.startsWith('https://') ? base : null,
    mockRenderMs: int(process.env.MOCK_RENDER_MS, 2500),
  };
  return cached;
}

/** Tests change the environment between cases. */
export function resetServerEnv(): void {
  cached = null;
}
