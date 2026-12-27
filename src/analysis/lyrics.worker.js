// AI step: speech models write down the singing and note when each word falls. Also tells which language is sung.
// Large models run on the graphics chip when the browser allows it. Otherwise they run on the processor, which is much slower.
import { AutoProcessor, AutoTokenizer, Tensor, WhisperForConditionalGeneration, env, pipeline } from "@huggingface/transformers";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import mjs from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";
import { quietest } from "./audio.js";
import { reader } from "./follow.js";
import { LANGUAGES, isNoise, loopIn, mostLikely, unloop, unstick } from "./words.js";

env.backends.onnx.wasm.numThreads = 1; // threads would need page isolation, which GitHub Pages can't set
env.backends.onnx.wasm.wasmPaths = { wasm, mjs };
env.allowLocalModels = false;
env.useWasmCache = false; // it would load code from a blob, which our security policy forbids

const RATE = 16000, SLOW = 120_000; // ms to wait for the first half minute of singing before giving up on a chip
// `chip` models run on the graphics chip when there is one. `only` that: `plain` takes over when the chip lets us down.
const MODELS = {
  "cohere-large": { name: "onnx-community/cohere-transcribe-2.0-ONNX", revision: "03597dd031704c6ca168d70cfe7026176dd952b5", dtype: "q4f16", size: 1619e6, chip: true, only: true, plain: "cohere" },
  cohere: { name: "onnx-community/cohere-transcribe-2.0-nano-ONNX", revision: "772ddbc4c50b683b944afd58dc48e1bbc9040797", dtype: "q4", size: 547e6, chip: true },
  hebrew: { name: "instush/ivrit-whisper-large-v3-turbo-timestamped-onnx", revision: "c71eadaca74c0923a06632bdaeb7413ff9cff4cf", dtype: "q4", size: 763e6, chip: true },
  "whisper-turbo": { name: "onnx-community/whisper-large-v3-turbo_timestamped", revision: "b3f77bf9a8c4d5ea3415827033d1ffea7955fd9a", dtype: "q4", size: 762e6, chip: true },
  "whisper-small": { name: "onnx-community/whisper-small_timestamped", revision: "65caa70f294b46e1c33ff820aae6b16d048ab818", dtype: "q8", size: 250e6 },
  "whisper-base": { name: "onnx-community/whisper-base_timestamped", revision: "608c49e61301901684bc36cac8f74b95ff6b5a8e", dtype: "q8", size: 80e6 },
};
let kind = null, model = null, speech = null, chip = false, sure = false, teller = null, along = null, last = null;

/** Adds up the downloads of a model's files. */
function counter(size, progress) {
  const files = new Map();
  return (p) => {
    if (p.status !== "progress" || !p.total) return;
    files.set(p.file, p.loaded);
    progress(Math.min(1, [...files.values()].reduce((a, b) => a + b, 0) / size));
  };
}
const open = (device, progress = () => {}) => pipeline("automatic-speech-recognition", model.name, { revision: model.revision, dtype: model.dtype, device, progress_callback: counter(model.size, progress) });

async function hear(audio, language) {
  // Nobody sings ten pieces of a word a second. The limit keeps a stuck model from going on for minutes.
  const { text, chunks } = await speech(audio, { return_timestamps: "word", language, ...(!model.name.includes("cohere") && { task: "transcribe" }), ...(language === "he" && { max_new_tokens: Math.round((10 * audio.length) / RATE) + 20 }) });
  if (chip && isNoise(text)) throw new Error("wrong answer");
  return chunks;
}

/** The small Whisper, which tells languages apart and reads known words along with the singing. */
function small(progress) {
  const { name, revision, dtype, size } = MODELS["whisper-base"], how = { revision, progress_callback: counter(size, progress) };
  return (teller ??= Promise.all([WhisperForConditionalGeneration.from_pretrained(name, { ...how, dtype, device: "wasm" }), AutoProcessor.from_pretrained(name, how)]));
}
/** The small Whisper as a reader of known words. */
function reading(progress) {
  const { name, revision } = MODELS["whisper-base"];
  return (along ??= Promise.all([small(progress), AutoTokenizer.from_pretrained(name, { revision })]).then(([[net, prepare], tokenizer]) => reader({ net, prepare, tokenizer, T: (type, data, dims) => new Tensor(type, data, dims) })));
}

/** The sung words of an answer, timed within the song. Notes such as "[music]" are left out. */
function toWords(chunks, audio, start, language) {
  const end = audio.length / RATE;
  return chunks
    .filter((c) => c.timestamp[0] !== null && c.timestamp[0] < end && !/^[\s[(♪*]/.test(c.text.trim() || " ") && !(language === "en" && /^u+m+\W*$/i.test(c.text.trim())))
    .map((c) => ({ w: c.text.trim().replace(/(\p{L})\1{3,}/gu, "$1$1$1"), t: start + c.timestamp[0], e: start + Math.min(c.timestamp[1] ?? c.timestamp[0] + 0.4, end) }));
}

async function languages(sound, progress) {
  const [net] = await small(progress), { lang_to_id: ids, decoder_start_token_id: begin } = net.generation_config;
  const { logits } = await net({ ...sound, decoder_input_ids: new Tensor("int64", [BigInt(begin)], [1, 1]) });
  const scores = Object.keys(LANGUAGES).map((l) => [l, logits.data[ids[`<|${l}|>`]]]), top = Math.max(...scores.map((s) => s[1]));
  const all = scores.reduce((n, s) => n + Math.exp(s[1] - top), 0);
  return Object.fromEntries(scores.map(([l, s]) => [l, Math.exp(s - top) / all]));
}

const jobs = {
  async load({ kind: wanted }, progress) {
    kind = wanted;
    model = MODELS[kind];
    const adapter = model.chip ? await navigator.gpu?.requestAdapter().catch(() => null) : null;
    chip = !!adapter && !adapter.info?.isFallbackAdapter;
    if (model.only) {
      if (!chip || !adapter.features.has("shader-f16")) throw new Error("no graphics chip for this model");
      speech = await open("webgpu", progress);
      return { slow: false };
    }
    if (chip) {
      try { speech = await open("webgpu", progress); } catch (e) { console.warn("graphics chip", e); chip = false; }
    }
    if (!chip) speech = await open("wasm", progress);
    return { slow: !!model.chip && !chip };
  },
  async listen({ audio, start, language }, progress) {
    let chunks;
    if (chip) {
      try {
        // Only the first answer is waited for with a clock in hand.
        const answer = hear(audio, language);
        chunks = await (sure ? answer : Promise.race([answer, new Promise((_, no) => setTimeout(() => no(new Error("too slow")), SLOW))]));
        sure = true;
      } catch (e) {
        console.warn("graphics chip", e);
        chip = false;
        speech?.dispose().catch(() => {});
        if (model.plain) { kind = model.plain; model = MODELS[kind]; }
        speech = await open("wasm");
        progress({ slow: true, kind });
      }
    }
    chunks ??= await hear(audio, language);
    const words = toWords(chunks, audio, start, language);
    if (!loopIn(words) || audio.length < 10 * RATE) return unstick(unloop(words));
    // A model that got stuck on a phrase misses everything after it, so give it the two halves one at a time.
    const half = quietest(audio.subarray(0, Math.round(audio.length / 2) + 3 * RATE), RATE), halves = [];
    for (const [from, to] of [[0, half], [half, audio.length]]) {
      const part = audio.slice(from, to);
      halves.push(...unstick(unloop(toWords(await hear(part, language), part, start + from / RATE, language))));
    }
    return halves;
  },
  /** How much a piece of sound is like each language we offer: { en: 0.9, … }. Uses the small Whisper. */
  async tell({ audio }, progress) {
    const [, prepare] = await small(progress), { input_features } = await prepare(audio);
    return languages({ input_features }, progress);
  },
  /** Gets the small Whisper ready for reading along. */
  async ready(_, progress) { await reading(progress); },
  /** The language of a piece of sound that is read along with next, so that it is only heard once. */
  async language({ audio }, progress) {
    const read = await reading(progress);
    last = await read.hear(audio);
    return mostLikely([await languages({ encoder_outputs: last }, progress)]);
  },
  /** When known words are sung in a piece of sound, and how well they fit it, next to `other` words: { times, fit, other } (see singalong.js). */
  async follow({ audio, language, lines, seconds, other = null }, progress) {
    const read = await reading(progress);
    if (audio) last = await read.hear(audio); // without, it is the piece from before
    const r = await read.follow(last, language, lines, seconds);
    return r && { ...r, other: other && (await read.fit(last, language, other)) };
  },
  /** How well each of several texts fits the piece of sound from before. */
  async fits({ texts }, progress) {
    const read = await reading(progress), out = [];
    for (const { text, language } of texts) out.push(await read.fit(last, language, text));
    return out;
  },
};

// One request at a time: a model can't take two.
let turn = Promise.resolve();
onmessage = ({ data: { id, job, input } }) => {
  turn = turn.then(async () => {
    try {
      postMessage({ id, output: await jobs[job](input, (progress) => postMessage({ id, progress })) });
    } catch (e) {
      postMessage({ id, error: String(e?.message || e) });
    }
  });
};
