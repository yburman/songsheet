// AI step: NVIDIA's Parakeet writes down the singing, with the time of every word.
import * as ort from "onnxruntime-web/wasm";
import { download } from "./download.js";
import { setUp } from "./runtime.js";

const FROM = "https://huggingface.co/istupakov/parakeet-tdt-0.6b-";
const MODELS = {
  english: { at: `${FROM}v2-onnx/resolve/5493f90c6c3e427f793f61f4529a9d4038c54ca6/`, encoder: 636386400, decoder: 9716793, vocab: 9384 },
  european: { at: `${FROM}v3-onnx/resolve/2b137ccbd5ba5421c1e1391a227af0ab94a9beb5/`, encoder: 636386400, decoder: 23543873, vocab: 93939 },
};
const STEP = 0.08; // seconds per answer
const STATE = [2, 1, 640];

export async function loadParakeet(which, progress) {
  setUp(ort.env.wasm);
  const { at, ...sizes } = MODELS[which], got = {}, all = Object.values(sizes).reduce((a, b) => a + b, 0) + 138778;
  const get = (key, file, size) => download(at + file, size, (n) => { got[key] = n; progress(Object.values(got).reduce((a, b) => a + b, 0) / all); });
  const vocab = new TextDecoder().decode(await get("vocab", "vocab.txt", sizes.vocab));
  const open = async (key, file, size) => ort.InferenceSession.create(await get(key, file, size));
  const ears = await open("ears", "nemo128.onnx", 138778), decoder = await open("decoder", "decoder_joint-model.int8.onnx", sizes.decoder), encoder = await open("encoder", "encoder-model.int8.onnx", sizes.encoder);
  const pieces = vocab.split("\n").filter(Boolean).map((l) => l.slice(0, l.lastIndexOf(" "))), blank = pieces.indexOf("<blk>");

  /** [{ w, t, e }] for 16 kHz sound. */
  return async function listen(audio) {
    const f32 = (data, dims) => new ort.Tensor("float32", data, dims), one = new ort.Tensor("int32", [1], [1]);
    const { features, features_lens } = await ears.run({ waveforms: f32(audio, [1, audio.length]), waveforms_lens: new ort.Tensor("int64", [BigInt(audio.length)], [1]) });
    const { outputs, encoded_lengths } = await encoder.run({ audio_signal: features, length: features_lens });
    const [, depth, width] = outputs.dims, sound = outputs.data, frames = Number(encoded_lengths.data[0]), words = [];
    let last = blank, a = f32(new Float32Array(1280), STATE), b = f32(new Float32Array(1280), STATE);
    for (let t = 0, here = 0; t < frames;) {
      const now = new Float32Array(depth);
      for (let i = 0; i < depth; i++) now[i] = sound[i * width + t];
      const out = await decoder.run({ encoder_outputs: f32(now, [1, depth, 1]), targets: new ort.Tensor("int32", [last], [1, 1]), target_length: one, input_states_1: a, input_states_2: b });
      const scores = out.outputs.data;
      let token = 0, skip = pieces.length;
      for (let i = 1; i < pieces.length; i++) if (scores[i] > scores[token]) token = i;
      for (let i = pieces.length; i < scores.length; i++) if (scores[i] > scores[skip]) skip = i;
      skip -= pieces.length;
      if (token !== blank) {
        const text = pieces[token], start = t * STEP, end = (t + Math.max(1, skip)) * STEP;
        if (text[0] === "▁" || !words.length) words.push({ w: text.replace("▁", ""), t: start, e: end });
        else { words.at(-1).w += text; words.at(-1).e = end; }
        last = token; a = out.output_states_1; b = out.output_states_2; here++;
      }
      if (skip || token === blank || here >= 10) { t += Math.max(1, skip); here = 0; }
    }
    return words.filter((w) => /[\p{L}\p{N}]/u.test(w.w) && !w.w.startsWith("<"));
  };
}
