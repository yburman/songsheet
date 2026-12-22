// Background thread for chords, beats and strumming.
import * as ort from "onnxruntime-web/wasm";
import { setUp } from "./runtime.js";
import { BINS, estimateTuning, spectrogram } from "./cqt.js";
import { decode, findKey, snap } from "./chords.js";
import { hearBeats } from "./beatnet.js";
import { countBeats } from "./beats.js";
import { strumming } from "./strumming.js";

let chords = null, beats = null;

const jobs = {
  async load({ engine, model }) {
    setUp(ort.env.wasm, engine);
    chords = await ort.InferenceSession.create(model);
    return [true];
  },
  tune: ({ y, sr }) => [estimateTuning(y, sr)],
  /** Chord probabilities for one piece. `y` starts `skip` frames early, so the first notes are not cut off. */
  async hear({ y, sr, tuning, skip, frames }) {
    const cqt = spectrogram(y, sr, tuning).data.slice(skip * BINS, (skip + frames) * BINS);
    const { probs } = await chords.run({ cqt: new ort.Tensor("float32", cqt, [1, frames, BINS]) });
    return [probs.data];
  },
  /** The chords so far, without timing. */
  sketch: ({ probs, frames }) => [decode(probs, frames)],
  async finish({ y, sr, probs, frames, beatModel, filters }) {
    beats ??= await ort.InferenceSession.create(beatModel);
    const heard = await hearBeats(y, filters, async (x) => {
      const out = await beats.run({ x: new ort.Tensor("float32", x, [1, 1500, 128]) });
      return { beat: out.beat.data, downbeat: out.downbeat.data };
    });
    const duration = y.length / sr, count = countBeats(heard, duration), found = snap(decode(probs, frames), count.beats, duration);
    return [{ ...count, chords: found, key: findKey(found), strum: found.length ? strumming(y, sr, count) : null }];
  },
  strum: ({ y, sr, count }) => [strumming(y, sr, count)],
};

onmessage = async ({ data: { id, job, input } }) => {
  try {
    const [output, moved = []] = await jobs[job](input);
    postMessage({ id, output }, moved);
  } catch (e) {
    postMessage({ id, error: String(e?.message || e) });
  }
};
