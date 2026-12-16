// Generates the demo assets: AI-generated product photos of fictional garments (no people)
// and synthetic models (people who do not exist), through public Hugging Face Spaces running
// Apache-2.0 models (FLUX.1-schnell, Qwen-Image). Then run `pnpm assets:prep`.
//
//   node scripts/generate-assets.mjs <spec.json> <outDir> [id,id2] [--force]
//
// Set HF_TOKEN to use your own Hugging Face GPU quota (anonymous quota is small).
// Existing files are skipped unless --force is given.
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const args = process.argv.slice(2);
const force = args.includes('--force');
const [specPath, outDir, only] = args.filter((a) => !a.startsWith('--'));
if (!specPath || !outDir) {
  console.error('usage: node scripts/generate-assets.mjs <spec.json> <outDir> [id,id2] [--force]');
  process.exit(1);
}
const spec = JSON.parse(await readFile(specPath, 'utf8'));
const onlyIds = only ? new Set(only.split(',')) : null;
const auth = process.env.HF_TOKEN ? { Authorization: `Bearer ${process.env.HF_TOKEN}` } : {};

const SPACES = {
  flux: {
    base: 'https://evalstate-flux1-schnell.hf.space',
    api: 'infer',
    data: (it) => [it.prompt, it.seed, false, it.width ?? 1024, it.height ?? 1536, it.steps ?? 4],
  },
  qwen: {
    base: 'https://mcp-tools-qwen-image-fast.hf.space',
    api: 'generate_image',
    data: (it) => [it.prompt, it.seed, false, it.aspect ?? '3:4', 1.0, it.steps ?? 8],
  },
};

const target = (it) => path.join(outDir, it.kind === 'model' ? 'models' : 'garments', `${it.id}.webp`);

async function generate(it) {
  const space = SPACES[it.space ?? 'flux'];
  const start = await fetch(`${space.base}/gradio_api/call/${space.api}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...auth },
    body: JSON.stringify({ data: space.data(it) }),
  });
  if (!start.ok) throw new Error(`start ${start.status}: ${await start.text()}`);
  const { event_id } = await start.json();
  const sse = await fetch(`${space.base}/gradio_api/call/${space.api}/${event_id}`, { headers: auth });
  const text = await sse.text();
  const complete = text.split('event: complete')[1];
  if (!complete) throw new Error(`no result (GPU quota?): ${text.slice(-200).replace(/\s+/g, ' ')}`);
  const json = JSON.parse(complete.slice(complete.indexOf('data:') + 5).trim().split('\n')[0]);
  const url = json[0]?.url;
  if (!url) throw new Error('no image url in result');
  const img = await fetch(url, { headers: auth });
  if (!img.ok) throw new Error(`download ${img.status}`);
  const bytes = Buffer.from(await img.arrayBuffer());
  await mkdir(path.dirname(target(it)), { recursive: true });
  await writeFile(target(it), bytes);
  return bytes.length;
}

const exists = (file) => access(file).then(() => true, () => false);
const queue = [];
for (const it of spec) {
  if (onlyIds && !onlyIds.has(it.id)) continue;
  if (!force && (await exists(target(it)))) continue;
  queue.push(it);
}
console.log(`${queue.length} to generate${process.env.HF_TOKEN ? ' (with HF_TOKEN)' : ' (anonymous quota)'}`);

let next = 0;
let failed = 0;
async function worker() {
  while (next < queue.length) {
    const it = queue[next++];
    for (let attempt = 1; attempt <= 3; attempt++) {
      const t0 = Date.now();
      try {
        const bytes = await generate(it);
        console.log(`ok   ${it.id} ${(bytes / 1024).toFixed(0)} KB ${((Date.now() - t0) / 1000).toFixed(1)}s`);
        break;
      } catch (err) {
        console.log(`fail ${it.id} (attempt ${attempt}): ${String(err.message).slice(0, 160)}`);
        if (attempt === 3) failed++;
        else await new Promise((r) => setTimeout(r, 4000 * attempt));
      }
    }
  }
}
await Promise.all([worker(), worker()]);
console.log(failed ? `done, ${failed} failed` : 'done');
process.exit(failed ? 1 : 0);
