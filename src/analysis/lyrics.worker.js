// AI step: Whisper listens to the singing and notes when each word falls. For phones, and for languages Parakeet doesn't know.
import { env, pipeline } from "@huggingface/transformers";
import { setUp } from "./runtime.js";

setUp(env.backends.onnx.wasm);
env.allowLocalModels = false;
env.useWasmCache = false; // it would load code from a blob, which our security policy forbids
const RATE = 16000, SIZES = { "whisper-base": 75e6, "whisper-small": 245e6 };
let speech = null;

const jobs = {
  load({ kind }, progress) {
    const sizes = new Map();
    speech ??= pipeline("automatic-speech-recognition", `onnx-community/${kind}_timestamped`, {
      dtype: "q8", device: "wasm",
      progress_callback: (p) => {
        if (p.status !== "progress" || !p.total) return;
        sizes.set(p.file, [p.loaded, p.total]);
        const all = [...sizes.values()];
        progress(all.reduce((a, s) => a + s[0], 0) / Math.max(SIZES[kind], all.reduce((a, s) => a + s[1], 0)));
      },
    });
    return speech.then(() => true);
  },
  async listen({ audio, start, language }) {
    const { chunks } = await (await speech)(audio, { return_timestamps: "word", language, task: "transcribe" });
    const end = audio.length / RATE;
    return chunks
      .filter((c) => c.timestamp[0] !== null && c.timestamp[0] < end && !/^[\s[(♪*]/.test(c.text.trim() || " "))
      .map((c) => ({ w: c.text.trim(), t: start + c.timestamp[0], e: start + Math.min(c.timestamp[1] ?? c.timestamp[0] + 0.4, end) }));
  },
};

onmessage = async ({ data: { id, job, input } }) => {
  try {
    postMessage({ id, output: await jobs[job](input, (progress) => postMessage({ id, progress })) });
  } catch (e) {
    postMessage({ id, error: String(e?.message || e) });
  }
};
