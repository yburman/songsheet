// Background thread for chords, tempo and strumming.
import * as ort from "onnxruntime-web/wasm";
import { setUp } from "./runtime.js";
import { BINS, spectrogram } from "./cqt.js";
import { decode, findKey, snap } from "./chords.js";
import { trackBeats } from "./beats.js";
import { strumming } from "./strumming.js";

let model = null;

const jobs = {
  async load({ engine, model: file }) {
    setUp(ort.env.wasm, engine);
    model = await ort.InferenceSession.create(file);
    return [true];
  },
  spectrogram({ y, sr }, progress) {
    const s = spectrogram(y, sr, progress);
    return [s, [s.data.buffer]];
  },
  async infer({ data, frames }) {
    const { probs } = await model.run({ cqt: new ort.Tensor("float32", data, [1, frames, BINS]) });
    return [probs.data];
  },
  finish({ y, sr, probs, frames }) {
    const raw = decode(probs, frames), duration = y.length / sr;
    const { bpm, beats } = trackBeats(y, sr, raw.filter((s) => s.chord).map((s) => s.start));
    const chords = snap(raw, beats, duration);
    return [{ bpm, beats, chords, key: findKey(chords), strum: chords.length ? strumming(y, sr, beats, chords.map((c) => c.start)) : null }];
  },
};

onmessage = async ({ data: { id, job, input } }) => {
  try {
    const [output, moved = []] = await jobs[job](input, (progress) => postMessage({ id, progress }));
    postMessage({ id, output }, moved);
  } catch (e) {
    postMessage({ id, error: String(e?.message || e) });
  }
};
