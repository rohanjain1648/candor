/**
 * Prepares the demo assets:
 *   assets/raw/garments/<id>.(webp|png|jpg) -> public/catalog/<id>.jpg + colour signature
 *   assets/raw/models/<id>.(webp|png|jpg)   -> public/models/<id>.jpg
 * and writes src/lib/catalog-signatures.json and src/lib/models-manifest.json.
 *
 * Usage: pnpm assets:prep
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { garmentSignature, prepareGarmentImage } from '../src/server/garment-prep';

const root = path.resolve(import.meta.dirname, '..');
const RAW = path.join(root, 'assets', 'raw');
const IMAGE = /\.(webp|png|jpe?g)$/i;
const MODEL_MAX_SIDE = 1536;

async function list(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir)).filter((f) => IMAGE.test(f)).sort();
  } catch {
    return [];
  }
}

const sorted = <T,>(record: Record<string, T>) =>
  Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));

async function garments() {
  const out = path.join(root, 'public', 'catalog');
  await mkdir(out, { recursive: true });
  const signatures: Record<string, unknown> = {};
  for (const file of await list(path.join(RAW, 'garments'))) {
    const id = file.replace(IMAGE, '');
    const prepared = await prepareGarmentImage(new Uint8Array(await readFile(path.join(RAW, 'garments', file))));
    await writeFile(path.join(out, `${id}.jpg`), prepared.jpeg);
    const sig = await garmentSignature(prepared.jpeg);
    signatures[id] = sig;
    console.log(`garment ${id.padEnd(18)} ${prepared.width}x${prepared.height} ${(prepared.jpeg.length / 1024).toFixed(0)} KB  swatch ${sig.swatch}  edge ${sig.edge}`);
  }
  await writeFile(path.join(root, 'src', 'lib', 'catalog-signatures.json'), JSON.stringify(sorted(signatures), null, 1) + '\n');
}

async function models() {
  const out = path.join(root, 'public', 'models');
  await mkdir(out, { recursive: true });
  const sizes: Record<string, { width: number; height: number }> = {};
  for (const file of await list(path.join(RAW, 'models'))) {
    const id = file.replace(IMAGE, '');
    const { data, info } = await sharp(await readFile(path.join(RAW, 'models', file)))
      .rotate()
      .resize({ width: MODEL_MAX_SIDE, height: MODEL_MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 90, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    await writeFile(path.join(out, `${id}.jpg`), data);
    sizes[id] = { width: info.width, height: info.height };
    console.log(`model   ${id.padEnd(18)} ${info.width}x${info.height} ${(data.length / 1024).toFixed(0)} KB`);
  }
  await writeFile(path.join(root, 'src', 'lib', 'models-manifest.json'), JSON.stringify(sorted(sizes), null, 1) + '\n');
}

await garments();
await models();
const { PENDING_GARMENTS } = await import('../src/lib/catalog');
if (PENDING_GARMENTS.length) console.log(`\nStill missing images: ${PENDING_GARMENTS.join(', ')} (see scripts/generate-assets.mjs)`);
