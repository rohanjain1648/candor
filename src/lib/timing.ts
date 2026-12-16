/**
 * Latency accounting for one try-on, from the moment a shopper picks a garment to the moment
 * they see it on themselves. Candor reports both the render time and the wait the shopper
 * actually felt, which pipelining (rendering while they browse) brings close to zero.
 */

export type GarmentSource = 'id' | 'url' | 'upload';

export interface ServerTimings {
  /** Whole request inside our server. */
  totalMs: number;
  /** Waiting for a slot under Clothsy AI's 12 starts-per-minute limit. */
  queueMs: number;
  /** The Clothsy AI call itself (sync endpoint, or start plus polls). */
  apiMs: number;
  /** Uploading the garment, when it was not already uploaded. */
  garmentMs: number;
  garmentSource: GarmentSource;
  cache: 'hit' | 'miss';
  /** Network round trips to Clothsy AI made for this look. */
  apiCalls: number;
}

export interface LookTimings {
  /** When the shopper picked the garment (epoch ms, client clock). */
  pickedAt: number;
  requestAt?: number;
  respondedAt?: number;
  /** Result bytes downloaded and decoded, ready to show. */
  readyAt?: number;
  /** When the shopper first opened the look. */
  viewedAt?: number;
  server?: ServerTimings;
}

/** End-to-end render time: picked to ready. */
export function renderMs(t: LookTimings): number | null {
  return t.readyAt != null ? t.readyAt - t.pickedAt : null;
}

/** What the shopper waited for, staring at a spinner: 0 when the look was ready before they opened it. */
export function perceivedWaitMs(t: LookTimings): number | null {
  if (t.viewedAt == null || t.readyAt == null) return null;
  return Math.max(0, t.readyAt - t.viewedAt);
}

/** Time spent outside Clothsy AI's renderer: our network, queueing and downloads. */
export function overheadMs(t: LookTimings): number | null {
  const total = renderMs(t);
  if (total == null || !t.server) return null;
  return Math.max(0, total - t.server.apiMs);
}

export function formatMs(ms: number | null | undefined): string {
  if (ms == null || Number.isNaN(ms)) return '–';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 100_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
  return formatDuration(ms);
}

/** Long spans, for lifetimes: "23 h 41 min", "12 min". */
export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}
