// Background thread for chords, beats and strumming, on the processor.
import * as ort from "onnxruntime-web/wasm";
import { listen } from "./music.js";
import { setUp } from "./runtime.js";

listen({ ort, device: "wasm", ready: (engine) => setUp(ort.env.wasm, engine) });
