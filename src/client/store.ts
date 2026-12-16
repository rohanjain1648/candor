/**
 * What Candor keeps on this device (IndexedDB): the shopper's photo and its Clothsy image id,
 * the looks, and each result image so saved looks outlive Clothsy's 24-hour result links.
 * Nothing here leaves the browser except the photo upload the shopper agreed to.
 */
import { clear, createStore, del, get, set, type UseStore } from 'idb-keyval';
import type { GarmentSignatureData, Category } from '@/lib/catalog';
import type { FidelityReport } from '@/lib/fidelity';
import type { Landmark } from '@/lib/pose';
import type { Framing } from '@/lib/readiness';
import type { LookTimings } from '@/lib/timing';
import type { ApiErrorBody } from '@/lib/api-types';

export type PhotoSource = 'camera' | 'upload' | 'model';

export interface PersonRecord {
  photo: Blob;
  width: number;
  height: number;
  personHash: string;
  imageId: string;
  expiresAt: string;
  source: PhotoSource;
  modelId?: string;
  framing: Framing;
  pose: Landmark[] | null;
  readiness: number;
  savedAt: number;
}

export interface CustomGarment {
  id: string;
  imageId: string;
  expiresAt: string;
  title: string;
  category: Category;
  signature: GarmentSignatureData;
  thumbnail: string;
}

export type LookStatus = 'queued' | 'rendering' | 'ready' | 'failed';

export interface LookRecord {
  key: string;
  personHash: string;
  garmentId: string;
  attempt: number;
  status: LookStatus;
  tryOnId?: string;
  resultUrl?: string;
  idempotencyKey?: string;
  timings: LookTimings;
  fidelity?: FidelityReport | null;
  decision?: 'keep' | 'skip';
  error?: ApiErrorBody;
  createdAt: number;
}

const PERSON = 'person';
const LOOKS = 'looks';
const CUSTOM = 'custom-garments';
const RESULT = (key: string) => `result:${key}`;

/**
 * IndexedDB can be unavailable (some private modes, a full disk, a damaged profile). Every
 * value is mirrored in memory, and the first failure switches to memory only for the rest of
 * the visit, so Candor keeps working; it just forgets everything when the tab closes.
 */
const memory = new Map<string, unknown>();
let db: UseStore | null | undefined;
let persistent = true;

function idb(): UseStore | null {
  if (db !== undefined) return db;
  db = null;
  if (typeof indexedDB !== 'undefined') {
    try {
      db = createStore('candor', 'kv');
    } catch {
      db = null;
    }
  }
  persistent = db !== null;
  return db;
}

async function read<T>(key: string): Promise<T | undefined> {
  const store = persistent ? idb() : null;
  if (store) {
    try {
      const value = await get<T>(key, store);
      if (value !== undefined) memory.set(key, value);
      return value ?? (memory.get(key) as T | undefined);
    } catch {
      persistent = false;
    }
  }
  return memory.get(key) as T | undefined;
}

async function write(key: string, value: unknown): Promise<void> {
  memory.set(key, value);
  const store = persistent ? idb() : null;
  if (!store) return;
  try {
    await set(key, value, store);
  } catch {
    persistent = false;
  }
}

async function remove(key: string): Promise<void> {
  memory.delete(key);
  const store = persistent ? idb() : null;
  if (!store) return;
  try {
    await del(key, store);
  } catch {
    persistent = false;
  }
}

export const store = {
  getPerson: () => read<PersonRecord>(PERSON),
  setPerson: (p: PersonRecord) => write(PERSON, p),
  getLooks: async () => (await read<LookRecord[]>(LOOKS)) ?? [],
  setLooks: (looks: LookRecord[]) => write(LOOKS, looks),
  getCustom: async () => (await read<CustomGarment[]>(CUSTOM)) ?? [],
  setCustom: (items: CustomGarment[]) => write(CUSTOM, items),
  getResult: (key: string) => read<Blob>(RESULT(key)),
  setResult: (key: string, blob: Blob) => write(RESULT(key), blob),
  deleteResult: (key: string) => remove(RESULT(key)),
  /** False when this browser can't keep data between visits. */
  isPersistent: () => persistent && idb() !== null,
  /** Everything Candor stored on this device, gone. */
  async clearAll(): Promise<void> {
    memory.clear();
    const store = persistent ? idb() : null;
    if (!store) return;
    try {
      await clear(store);
    } catch {
      persistent = false;
    }
  },
};
