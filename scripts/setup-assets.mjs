// Vendors the MediaPipe hand-tracking runtime into public/ so the app runs
// fully offline. Runs automatically on `npm install` (postinstall).
//
// - WASM runtime: copied from the installed @mediapipe/tasks-vision package
//   (no network needed).
// - Hand-landmark model: committed to the repo. If it is ever missing, we try a
//   one-time download; after that the app never needs the network again.

import { existsSync, mkdirSync, copyFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const wasmSrc = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const wasmDst = join(root, 'public', 'mediapipe-wasm');
const modelDir = join(root, 'public', 'models');
const modelPath = join(modelDir, 'hand_landmarker.task');
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

const WASM_FILES = [
  'vision_wasm_internal.js',
  'vision_wasm_internal.wasm',
  'vision_wasm_nosimd_internal.js',
  'vision_wasm_nosimd_internal.wasm',
];

function ensureDir(p) {
  if (!existsSync(p)) mkdirSync(p, { recursive: true });
}

function copyWasm() {
  if (!existsSync(wasmSrc)) {
    console.warn('[setup-assets] @mediapipe/tasks-vision not installed yet — skipping WASM copy.');
    return;
  }
  ensureDir(wasmDst);
  for (const f of WASM_FILES) {
    const src = join(wasmSrc, f);
    const dst = join(wasmDst, f);
    if (existsSync(src)) copyFileSync(src, dst);
  }
  console.log('[setup-assets] MediaPipe WASM runtime vendored to public/mediapipe-wasm/');
}

async function ensureModel() {
  ensureDir(modelDir);
  if (existsSync(modelPath) && statSync(modelPath).size > 1_000_000) {
    console.log('[setup-assets] Hand-landmark model present.');
    return;
  }
  try {
    console.log('[setup-assets] Downloading hand-landmark model (one-time)…');
    const res = await fetch(MODEL_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const { writeFileSync } = await import('node:fs');
    writeFileSync(modelPath, buf);
    console.log('[setup-assets] Model saved to public/models/hand_landmarker.task');
  } catch (err) {
    console.warn(
      `[setup-assets] Could not fetch the model (${err.message}). ` +
        'Hand tracking will be unavailable until the model exists at ' +
        'public/models/hand_landmarker.task — Demo mode still works.',
    );
  }
}

copyWasm();
await ensureModel();
