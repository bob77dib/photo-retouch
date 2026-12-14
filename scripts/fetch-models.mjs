// Downloads the on-device AI models into public/models/ (skips files already present and valid)
// and copies the MediaPipe WASM runtime next to them, so the app never calls an external host at runtime.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'models');
mkdirSync(out, { recursive: true });

const MODELS = [
  ['pose_landmarker_lite.task', 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task', '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a'],
  ['face_landmarker.task', 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task', '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff'],
  ['selfie_multiclass_256x256.tflite', 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite', 'c6748b1253a99067ef71f7e26ca71096cd449baefa8f101900ea23016507e0e0'],
];

const sha = (buf) => createHash('sha256').update(buf).digest('hex');

for (const [name, url, hash] of MODELS) {
  const dest = join(out, name);
  if (existsSync(dest) && sha(readFileSync(dest)) === hash) continue;
  console.log('downloading', name);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (sha(buf) !== hash) throw new Error(`${name}: checksum mismatch`);
  writeFileSync(dest, buf);
}

const wasmSrc = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
if (!existsSync(wasmSrc)) throw new Error('run npm install first (missing @mediapipe/tasks-vision)');
cpSync(wasmSrc, join(out, 'wasm'), { recursive: true });
console.log('models ready in public/models');
