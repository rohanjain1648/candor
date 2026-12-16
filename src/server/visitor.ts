/**
 * Anonymous visitors and credit budgets. Candor has no accounts; a signed cookie identifies a
 * browser so one visitor can't spend the whole credit balance, and a daily cap protects the
 * rest. Cached looks never count.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { serverEnv } from './env';

export const VISITOR_COOKIE = 'cdr_v';

function sign(id: string): string {
  return createHmac('sha256', serverEnv().sessionSecret).update(id).digest('base64url').slice(0, 22);
}

/** Returns the visitor id from a signed cookie value, or null when missing or tampered with. */
export function readVisitor(cookie: string | undefined | null): string | null {
  if (!cookie) return null;
  const [id, mac] = cookie.split('.');
  if (!id || !mac || !/^[a-f0-9]{32}$/.test(id)) return null;
  const expected = sign(id);
  if (expected.length !== mac.length) return null;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(mac)) ? id : null;
}

export function newVisitorCookie(): { id: string; value: string } {
  const id = randomBytes(16).toString('hex');
  return { id, value: `${id}.${sign(id)}` };
}

const day = () => new Date().toISOString().slice(0, 10);
const perVisitor = new Map<string, { day: string; used: number }>();
let global = { day: day(), used: 0 };

export interface Budget {
  allowed: boolean;
  visitorLeft: number;
  dayLeft: number;
}

export function checkBudget(visitorId: string): Budget {
  const { budgetPerVisitor, budgetPerDay } = serverEnv();
  if (global.day !== day()) global = { day: day(), used: 0 };
  const v = perVisitor.get(visitorId);
  const used = v && v.day === day() ? v.used : 0;
  const visitorLeft = Math.max(0, budgetPerVisitor - used);
  const dayLeft = Math.max(0, budgetPerDay - global.used);
  return { allowed: visitorLeft > 0 && dayLeft > 0, visitorLeft, dayLeft };
}

/** Counts a started render; call `refund` if it fails (Clothsy returns the credit too). */
export function spend(visitorId: string): void {
  const v = perVisitor.get(visitorId);
  perVisitor.set(visitorId, { day: day(), used: (v && v.day === day() ? v.used : 0) + 1 });
  global.used++;
}

export function refund(visitorId: string): void {
  const v = perVisitor.get(visitorId);
  if (v && v.used > 0) v.used--;
  if (global.used > 0) global.used--;
}

export function resetBudgets(): void {
  perVisitor.clear();
  global = { day: day(), used: 0 };
}
