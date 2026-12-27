// Background thread for chords and beats on the graphics chip.
import * as ort from "../../node_modules/onnxruntime-web/dist/ort.webgpu.min.mjs";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import mjs from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";
import { listen } from "./music.js";

listen({ ort, device: "webgpu", ready() { ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = { wasm, mjs }; } });
