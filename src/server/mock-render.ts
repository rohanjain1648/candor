/**
 * Mock mode: a stand-in for Clothsy AI that never spends a credit. It keeps uploaded images
 * in memory, waits a realistic render time, and returns a clearly labelled composite (the
 * garment laid over the photo), so the whole app and its tests run without an API key.
 */
import type { StartParams, TryOnState } from './backend';

const images = new Map<string, Uint8Array>();
const tryOns = new Map<string, TryOnState>();
const renders = new Map<string, Promise<TryOnState>>();
const results = new Map<string, Uint8Array>();

let counter = 0;

export const mockStore = {
  putImage(bytes: Uint8Array): string {
    const id = `img_mock_${Date.now().toString(36)}_${(counter++).toString(36)}`;
    images.set(id, bytes);
    return id;
  },
  getImage(id: string) {
    return images.get(id);
  },
  getTryOn(id: string) {
    return tryOns.get(id);
  },
  getResult(id: string) {
    return results.get(id);
  },
  reset() {
    images.clear();
    tryOns.clear();
    renders.clear();
    results.clear();
  },
};

async function compose(person: Uint8Array, garment: Uint8Array): Promise<Uint8Array> {
  const sharp = (await import('sharp')).default;
  const base = sharp(person);
  const { width = 768, height = 1024 } = await base.metadata();
  const gw = Math.round(width * 0.42);
  const overlay = await sharp(garment).resize({ width: gw }).flatten({ background: '#ffffff' }).toBuffer();
  const ribbon = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="56"><rect width="100%" height="56" fill="#111" fill-opacity="0.72"/>` +
      `<text x="20" y="36" font-family="Arial, sans-serif" font-size="24" fill="#fff">SIMULATED TRY-ON (mock mode, no API call)</text></svg>`,
  );
  const out = await base
    .composite([
      { input: overlay, top: Math.round(height * 0.2), left: Math.round((width - gw) / 2), blend: 'multiply' },
      { input: ribbon, top: height - 56, left: 0 },
    ])
    .jpeg({ quality: 86 })
    .toBuffer();
  return new Uint8Array(out);
}

async function garmentBytes(ref: StartParams['garment']): Promise<Uint8Array | undefined> {
  if ('imageId' in ref) return images.get(ref.imageId);
  const res = await fetch(ref.url);
  return res.ok ? new Uint8Array(await res.arrayBuffer()) : undefined;
}

export function simulateRender(params: StartParams, renderMs: number): Promise<TryOnState> {
  // Same idempotency key, same try-on: retries never start a second render.
  const id = `mock_${params.idempotencyKey.replace(/^cdr_/, '').slice(0, 24)}`;
  const running = renders.get(id);
  if (running) return running;
  // Like the real API: an unknown or expired image id is refused before any render starts.
  const unknownImage =
    !images.has(params.personImageId) || ('imageId' in params.garment && !images.has(params.garment.imageId));
  if (unknownImage) {
    return Promise.reject(Object.assign(new Error('Unknown image id'), { code: 'INVALID_IMAGE_ID', status: 400 }));
  }

  const render = (async (): Promise<TryOnState> => {
    tryOns.set(id, { id, status: 'pending', resultUrl: null });
    const jitter = renderMs * (0.8 + Math.random() * 0.4);
    await new Promise((r) => setTimeout(r, jitter));
    const person = images.get(params.personImageId);
    const garment = await garmentBytes(params.garment);
    let state: TryOnState;
    if (!person || !garment) {
      state = { id, status: 'failed', resultUrl: null, message: 'That try-on did not finish. Your credit has been returned.' };
    } else {
      results.set(id, await compose(person, garment));
      state = { id, status: 'success', resultUrl: `/api/mock-result/${id}` };
    }
    tryOns.set(id, state);
    return state;
  })();
  renders.set(id, render);
  return render;
}
