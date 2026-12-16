/**
 * The fitting room engine. Picking a garment starts its render at once, while the shopper
 * keeps browsing; a few render side by side; each finished image is downloaded once, kept on
 * the device and checked for fidelity in idle time. Retries reuse the same idempotency key,
 * so a reload or a flaky network never pays for the same look twice.
 */
import { useSyncExternalStore } from 'react';
import type { ApiErrorBody } from '@/lib/api-types';
import { getGarment, type Category, type GarmentSignatureData } from '@/lib/catalog';
import { lookKey } from '@/lib/ids';
import type { LookTimings } from '@/lib/timing';
import { api, ApiFailure, displayUrl } from './api';
import { measureLook } from './fidelity-runner';
import { store, type CustomGarment, type LookRecord, type PersonRecord } from './store';

export interface RoomSnapshot {
  loaded: boolean;
  person: PersonRecord | null;
  looks: LookRecord[];
  custom: CustomGarment[];
  /** Object URLs of downloaded results, by look key. */
  urls: Record<string, string>;
  budget: { visitorLeft: number; dayLeft: number } | null;
  /** False when this browser can't keep looks between visits. */
  persistent: boolean;
}

const EMPTY: RoomSnapshot = { loaded: false, person: null, looks: [], custom: [], urls: {}, budget: null, persistent: true };
const MAX_CONCURRENT = 3;
const POLL_MS = 1500;
const POLL_TIMEOUT_MS = 120_000;
const MAX_TRANSIENT_RETRIES = 4;
/** Re-send the photo a little before Clothsy's 24-hour image id runs out. */
const REUPLOAD_BEFORE_MS = 10 * 60_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const idle = () =>
  new Promise<void>((resolve) =>
    'requestIdleCallback' in window ? window.requestIdleCallback(() => resolve(), { timeout: 1500 }) : setTimeout(resolve, 50),
  );

export interface GarmentInfo {
  id: string;
  name: string;
  category: Category;
  signature: GarmentSignatureData | null;
  image: string;
  title: string;
  custom?: CustomGarment;
}

class Room {
  private snap: RoomSnapshot = EMPTY;
  private listeners = new Set<() => void>();
  private queue: string[] = [];
  private running = 0;
  private loading: Promise<void> | null = null;
  private retries = new Map<string, number>();
  private fidelityQueue: string[] = [];
  private fidelityBusy = false;
  private reuploading: Promise<void> | null = null;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getSnapshot = () => this.snap;
  getServerSnapshot = () => EMPTY;

  private update(patch: Partial<RoomSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    for (const l of this.listeners) l();
  }

  private find(key: string) {
    return this.snap.looks.find((l) => l.key === key);
  }

  private patchLook(key: string, patch: Partial<Omit<LookRecord, 'timings'>> & { timings?: Partial<LookTimings> }) {
    const looks = this.snap.looks.map((l) => (l.key === key ? { ...l, ...patch, timings: { ...l.timings, ...patch.timings } } : l));
    this.update({ looks });
    void store.setLooks(looks);
  }

  load(): Promise<void> {
    this.loading ??= this.restore().catch(() => {
      // Never leave the room stuck loading; start empty instead.
      this.update({ loaded: true, persistent: false });
    });
    return this.loading;
  }

  private async restore(): Promise<void> {
    {
      const [person, looks, custom] = await Promise.all([store.getPerson(), store.getLooks(), store.getCustom()]);
      const urls: Record<string, string> = {};
      for (const look of looks) {
        if (look.status !== 'ready') continue;
        const blob = await store.getResult(look.key);
        if (blob) urls[look.key] = URL.createObjectURL(blob);
      }
      // Renders cut off by a reload carry on with the same idempotency key: Clothsy hands back
      // the try-on that was already running instead of starting (and charging) a new one.
      const resumed = looks.map((l) => (l.status === 'rendering' ? { ...l, status: 'queued' as const } : l));
      this.update({ loaded: true, person: person ?? null, looks: resumed, custom, urls, persistent: store.isPersistent() });
      for (const look of resumed) {
        if (look.status === 'queued' && person && look.personHash === person.personHash) this.enqueue(look.key);
        if (look.status === 'ready' && look.fidelity === undefined && urls[look.key]) this.scheduleFidelity(look.key);
      }
    }
  }

  async setPerson(person: PersonRecord) {
    await store.setPerson(person);
    this.update({ persistent: store.isPersistent() });
    // Picks waiting for the previous photo will never run; drop them.
    const looks = this.snap.looks.filter((l) => l.status !== 'queued' || l.personHash === person.personHash);
    this.queue = this.queue.filter((k) => looks.some((l) => l.key === k));
    this.update({ person, looks });
    await store.setLooks(looks);
  }

  garment(id: string): GarmentInfo | undefined {
    const g = getGarment(id);
    if (g) return { id: g.id, name: g.name, category: g.category, signature: g.signature, image: g.image, title: g.title };
    const c = this.snap.custom.find((x) => x.id === id);
    if (c) return { id: c.id, name: c.title, category: c.category, signature: c.signature, image: c.thumbnail, title: c.title, custom: c };
    return undefined;
  }

  async addCustom(item: CustomGarment) {
    const custom = [item, ...this.snap.custom.filter((c) => c.id !== item.id)];
    this.update({ custom });
    await store.setCustom(custom);
  }

  /** Starts a render for this garment (or returns the look already made or on its way). */
  pick(garmentId: string, attempt = 0): string | null {
    const person = this.snap.person;
    if (!person) return null;
    const key = lookKey(person.personHash, garmentId, attempt);
    const existing = this.find(key);
    if (existing && existing.status !== 'failed') return key;
    const now = Date.now();
    const look: LookRecord = { key, personHash: person.personHash, garmentId, attempt, status: 'queued', timings: { pickedAt: now }, createdAt: now };
    const looks = [look, ...this.snap.looks.filter((l) => l.key !== key)];
    this.update({ looks });
    void store.setLooks(looks);
    this.retries.delete(key);
    this.enqueue(key);
    return key;
  }

  /** A fresh render of the same garment (a new attempt, so a new idempotency key). */
  again(key: string): string | null {
    const look = this.find(key);
    if (!look) return null;
    const attempts = this.snap.looks.filter((l) => l.garmentId === look.garmentId && l.personHash === look.personHash).map((l) => l.attempt);
    return this.pick(look.garmentId, Math.max(...attempts) + 1);
  }

  /** Retry after an error: same attempt when it never started, a new one when it failed. */
  retry(key: string): string | null {
    const look = this.find(key);
    if (!look) return null;
    if (look.error?.code === 'TRYON_FAILED') return this.again(key);
    this.retries.delete(key);
    this.patchLook(key, { status: 'queued', error: undefined, timings: { pickedAt: Date.now() } });
    this.enqueue(key);
    return key;
  }

  viewed(key: string) {
    const look = this.find(key);
    if (look && look.timings.viewedAt == null) this.patchLook(key, { timings: { viewedAt: Date.now() } });
  }

  decide(key: string, decision: 'keep' | 'skip' | undefined) {
    this.patchLook(key, { decision });
  }

  async remove(key: string) {
    const url = this.snap.urls[key];
    if (url) URL.revokeObjectURL(url);
    const urls = { ...this.snap.urls };
    delete urls[key];
    const looks = this.snap.looks.filter((l) => l.key !== key);
    this.update({ looks, urls });
    await Promise.all([store.setLooks(looks), store.deleteResult(key)]);
  }

  async resultBlob(key: string): Promise<Blob | undefined> {
    return store.getResult(key);
  }

  async forgetEverything() {
    for (const url of Object.values(this.snap.urls)) URL.revokeObjectURL(url);
    this.queue = [];
    await store.clearAll();
    this.update({ ...EMPTY, loaded: true, persistent: store.isPersistent() });
  }

  private enqueue(key: string) {
    if (!this.queue.includes(key)) this.queue.push(key);
    this.pump();
  }

  private pump() {
    while (this.running < MAX_CONCURRENT && this.queue.length) {
      const key = this.queue.shift()!;
      this.running++;
      void this.render(key).finally(() => {
        this.running--;
        this.pump();
      });
    }
  }

  private reuploadPerson(): Promise<void> {
    this.reuploading ??= (async () => {
      const person = this.snap.person;
      if (!person) return;
      // The shopper agreed to this photo being processed when they first sent it; this sends
      // the same photo again because Clothsy forgets image ids after 24 hours.
      const res = await api.uploadPerson(person.photo);
      const next = { ...person, imageId: res.imageId, expiresAt: res.expiresAt };
      await store.setPerson(next);
      this.update({ person: next });
    })().finally(() => {
      this.reuploading = null;
    });
    return this.reuploading;
  }

  private async render(key: string, reuploaded = false): Promise<void> {
    const look = this.find(key);
    let person = this.snap.person;
    const garment = look && this.garment(look.garmentId);
    if (!look || !person || look.personHash !== person.personHash) return;
    if (!garment) {
      this.patchLook(key, { status: 'failed', error: { status: 404, code: 'GARMENT_NOT_FOUND', message: 'That item is no longer on the rack.', retryable: false } });
      return;
    }
    this.patchLook(key, { status: 'rendering', error: undefined, timings: { requestAt: Date.now() } });
    try {
      if (Date.parse(person.expiresAt) - Date.now() < REUPLOAD_BEFORE_MS) {
        await this.reuploadPerson();
        person = this.snap.person!;
      }
      const res = await api.tryOn({
        personImageId: person.imageId,
        personHash: person.personHash,
        ...(garment.custom ? { custom: { imageId: garment.custom.imageId, title: garment.custom.title } } : { garmentId: garment.id }),
        attempt: look.attempt,
      });
      this.update({ budget: res.budget });
      this.patchLook(key, { tryOnId: res.tryOnId, idempotencyKey: res.idempotencyKey, timings: { respondedAt: Date.now(), server: res.timings } });

      let { status, resultUrl, message } = res;
      const started = Date.now();
      while (status === 'pending') {
        if (Date.now() - started > POLL_TIMEOUT_MS) {
          throw new ApiFailure({ status: 504, code: 'TIMEOUT', message: 'This one is taking unusually long. Try again in a moment.', retryable: true });
        }
        await sleep(POLL_MS);
        try {
          const p = await api.poll(res.tryOnId);
          ({ status, resultUrl, message } = p);
        } catch (error) {
          if (!(error instanceof ApiFailure) || !error.body.retryable) throw error;
        }
      }
      if (status === 'failed' || !resultUrl) {
        this.patchLook(key, {
          status: 'failed',
          error: { status: 422, code: 'TRYON_FAILED', message: message || "That try-on didn't finish. No credit was used.", retryable: true },
        });
        return;
      }

      const response = await fetch(displayUrl(resultUrl));
      if (!response.ok) throw new ApiFailure({ status: response.status, code: 'RESULT_UNAVAILABLE', message: "The finished image couldn't be downloaded. Try again.", retryable: true });
      const blob = await response.blob();
      await store.setResult(key, blob);
      this.update({ urls: { ...this.snap.urls, [key]: URL.createObjectURL(blob) } });
      this.patchLook(key, { status: 'ready', resultUrl, timings: { readyAt: Date.now() } });
      this.scheduleFidelity(key);
    } catch (error) {
      const body: ApiErrorBody =
        error instanceof ApiFailure ? error.body : { status: 0, code: 'ERROR', message: 'Something went wrong. Try again.', retryable: true };
      if (body.code === 'INVALID_IMAGE_ID' && !reuploaded) {
        try {
          await this.reuploadPerson();
          return this.render(key, true);
        } catch {
          // fall through to the error below
        }
      }
      const tries = (this.retries.get(key) ?? 0) + 1;
      if ((body.code === 'RATE_LIMITED' || body.code === 'OFFLINE' || body.status >= 500) && body.retryable && tries <= MAX_TRANSIENT_RETRIES) {
        this.retries.set(key, tries);
        this.patchLook(key, { status: 'queued', error: body });
        setTimeout(() => this.enqueue(key), body.retryAfterMs ?? 2000 * 2 ** (tries - 1));
        return;
      }
      this.patchLook(key, { status: 'failed', error: body });
    }
  }

  private scheduleFidelity(key: string) {
    if (!this.fidelityQueue.includes(key)) this.fidelityQueue.push(key);
    void this.drainFidelity();
  }

  private async drainFidelity() {
    if (this.fidelityBusy) return;
    this.fidelityBusy = true;
    try {
      while (this.fidelityQueue.length) {
        const key = this.fidelityQueue.shift()!;
        await idle();
        const look = this.find(key);
        const person = this.snap.person;
        const garment = look && this.garment(look.garmentId);
        const blob = await store.getResult(key);
        if (!look || !person || !garment?.signature || !blob || person.personHash !== look.personHash) {
          if (look) this.patchLook(key, { fidelity: null });
          continue;
        }
        const report = await measureLook(person, blob, { category: garment.category, signature: garment.signature }).catch(() => null);
        this.patchLook(key, { fidelity: report });
      }
    } finally {
      this.fidelityBusy = false;
    }
  }
}

let instance: Room | null = null;

export function getRoom(): Room {
  instance ??= new Room();
  return instance;
}

export function useRoom(): RoomSnapshot {
  const room = getRoom();
  return useSyncExternalStore(room.subscribe, room.getSnapshot, room.getServerSnapshot);
}
