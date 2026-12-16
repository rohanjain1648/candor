/**
 * One live try-on against the Clothsy AI API, timed step by step. Spends one credit.
 *
 *   pnpm clothsy:smoke [personImage] [garmentId]
 *
 * Uses an AI-generated model photo (no real person) and a garment from the rack. Writes the
 * result, unchanged, to assets/live/ and prints where the time went. Never prints the key.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Clothsy, ClothsyError } from 'clothsy-ai';
import { getGarment } from '../src/lib/catalog';
import { idempotencyKey, sha256Hex } from '../src/lib/ids';

const root = path.resolve(import.meta.dirname, '..');
const personPath = process.argv[2] ?? path.join(root, 'public', 'models', 'coach-example.jpg');
const garment = getGarment(process.argv[3] ?? 'camel-trench');
const apiKey = process.env.CLOTHSY_API_KEY;

if (!apiKey) throw new Error('Set CLOTHSY_API_KEY (in .env)');
if (!garment) throw new Error('Unknown garment id');

const calls: { what: string; ms: number; status?: number }[] = [];
const client = new Clothsy({
  apiKey,
  maxRetries: 0,
  fetch: async (input, init) => {
    const t0 = performance.now();
    const res = await fetch(input, init);
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    calls.push({ what: `${init?.method ?? 'GET'} ${url.pathname.replace('/api/v1', '')}`, ms: Math.round(performance.now() - t0), status: res.status });
    return res;
  },
});

const time = async <T,>(label: string, fn: () => Promise<T>) => {
  const t0 = performance.now();
  const value = await fn();
  console.log(`${label.padEnd(34)} ${Math.round(performance.now() - t0)} ms`);
  return value;
};

try {
  const before = await time('credits (free)', () => client.account.credits());
  console.log(`  credits before: ${before}`);
  const person = new Uint8Array(await readFile(personPath));
  const garmentBytes = new Uint8Array(await readFile(path.join(root, 'public', garment.image)));
  const [p, g] = await time('upload photo + garment (parallel)', () =>
    Promise.all([
      client.images.upload(person, { contentType: 'image/jpeg', filename: 'person.jpg' }),
      client.images.upload(garmentBytes, { contentType: 'image/jpeg', filename: `${garment.id}.jpg` }),
    ]),
  );
  const key = await idempotencyKey(await sha256Hex(person), garment.id, Number(process.env.SMOKE_ATTEMPT ?? 0));
  console.log(`  title: "${garment.title}"`);
  const result = await time('try-on (sync endpoint, then poll)', () =>
    client.tryons.run(
      { person: { imageId: p.id }, garment: { imageId: g.id }, title: garment.title, consent: true, idempotencyKey: key },
      { timeoutMs: 120_000, intervalMs: 1500, onStatus: (s) => console.log(`  status: ${s.status}`) },
    ),
  );
  const resultUrl = new URL(result.resultUrl);
  console.log(`  result host: ${resultUrl.host}  path starts: ${resultUrl.pathname.slice(0, 4)}`);
  const download = await time('download result', async () => {
    const res = await fetch(resultUrl);
    return { type: res.headers.get('content-type'), cors: res.headers.get('access-control-allow-origin'), bytes: new Uint8Array(await res.arrayBuffer()) };
  });
  console.log(`  content-type: ${download.type}, ${download.bytes.length} bytes, CORS: ${download.cors ?? 'none'}`);
  const outDir = path.join(root, 'assets', 'live');
  await mkdir(outDir, { recursive: true });
  const ext = download.type?.includes('png') ? 'png' : 'jpg';
  const out = path.join(outDir, `${path.basename(personPath, path.extname(personPath))}--${garment.id}.${ext}`);
  await writeFile(out, download.bytes);
  console.log(`  saved: ${path.relative(root, out)}`);
  const after = await client.account.credits();
  console.log(`  credits after: ${after}`);
  console.log('\nAPI calls:');
  for (const c of calls) console.log(`  ${c.what.padEnd(26)} ${String(c.status).padEnd(4)} ${c.ms} ms`);
} catch (error) {
  if (error instanceof ClothsyError) console.error(`Clothsy error ${error.status ?? ''} ${error.code}: ${error.message}`);
  else console.error(error);
  console.log('\nAPI calls:');
  for (const c of calls) console.log(`  ${c.what.padEnd(26)} ${String(c.status).padEnd(4)} ${c.ms} ms`);
  process.exitCode = 1;
}
