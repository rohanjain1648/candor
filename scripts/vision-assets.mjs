// Copies the MediaPipe Tasks Vision runtime from node_modules into public/, so the pose coach
// loads from this origin (no third-party CDN at runtime). Runs before `dev` and `build`.
// The pose model (public/mediapipe/models/pose_landmarker_lite.task, Apache-2.0) is committed;
// if it is missing this script downloads the pinned version from Google's model bucket.
import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wasmSrc = path.join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const wasmDst = path.join(root, 'public', 'mediapipe', 'wasm');
const FILES = ['vision_wasm_internal.js', 'vision_wasm_internal.wasm'];

const MODEL = path.join(root, 'public', 'mediapipe', 'models', 'pose_landmarker_lite.task');
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
const MODEL_SHA256 = '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a';

const size = (file) => stat(file).then((s) => s.size, () => -1);

await mkdir(wasmDst, { recursive: true });
for (const file of FILES) {
  const from = path.join(wasmSrc, file);
  const to = path.join(wasmDst, file);
  if ((await size(from)) !== (await size(to))) await copyFile(from, to);
}

if ((await size(MODEL)) <= 0) {
  console.log('vision-assets: downloading pose model');
  const res = await fetch(MODEL_URL);
  if (!res.ok) throw new Error(`pose model download failed: ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  await mkdir(path.dirname(MODEL), { recursive: true });
  await writeFile(MODEL, bytes);
}
const digest = createHash('sha256').update(await readFile(MODEL)).digest('hex');
if (digest !== MODEL_SHA256) throw new Error(`pose model checksum mismatch: ${digest}`);
