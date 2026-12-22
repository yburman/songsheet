// Points the model runtime at our own copy of its files instead of a third-party server.
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import loader from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";

const CHORD_MODEL = `${import.meta.env.BASE_URL}models/chords-v1.onnx`;

async function bytes(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`could not load ${url}`);
  return r.arrayBuffer();
}
/** Fetched once and handed to every worker, so they don't all download the same files. */
export async function musicFiles() {
  const [engine, model] = await Promise.all([bytes(wasm), bytes(CHORD_MODEL)]);
  return { engine, model };
}

export function setUp(settings, engine) {
  settings.numThreads = 1; // threads would need page isolation, which breaks the YouTube player
  settings.wasmPaths = { wasm, mjs: loader };
  if (engine) settings.wasmBinary = engine;
}
