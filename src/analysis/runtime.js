// Points the model runtime at our own copy of its files instead of a third-party server.
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import loader from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";

const own = (name) => `${import.meta.env.BASE_URL}models/${name}`;

async function bytes(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`could not load ${url}`);
  return r.arrayBuffer();
}
/** Fetched once and handed to every worker, so they don't all download the same files. */
export async function musicFiles() {
  const [engine, beats, mel] = await Promise.all([bytes(wasm), bytes(own("beats-v1.onnx")), bytes(own("beats-mel.json"))]);
  return { engine, beats, filters: JSON.parse(new TextDecoder().decode(mel)) };
}
/** The chord network. One of them was taught with music played at double speed and slowed down again, which sounds a little different. */
export const chordModel = (speed) => bytes(own(speed >= 1.75 ? "chords-fast-v1.onnx" : "chords-v2.onnx"));

export function setUp(settings, engine) {
  settings.numThreads = 1; // threads would need page isolation, which GitHub Pages can't set
  settings.wasmPaths = { wasm, mjs: loader };
  if (engine) settings.wasmBinary = engine;
}
