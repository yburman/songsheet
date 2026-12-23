// AI step: Demucs (Meta) pulls a recording apart into drums, bass, singing, guitar, piano and the rest, so the guitar can be heard alone.
// It runs on the graphics chip when the browser allows it, which takes seconds. Otherwise it runs slowly on the processor.
import * as ort from "../../node_modules/onnxruntime-web/dist/ort.webgpu.min.mjs";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import mjs from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";
import { download } from "./download.js";

const MODEL = "https://huggingface.co/kramp/htdemucs-6s-webgpu-onnx/resolve/0c850a01007f48d94900b21b49a0d0ae1a17239f/htdemucs_6s.onnx", SIZE = 284797240;
const LENGTH = 343980, OVERLAP = 34398, STEP = LENGTH - OVERLAP; // samples at 44.1 kHz
const DRUMS = 0, SINGING = 3, GUITAR = 4;

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = { wasm, mjs };

const loud = (x, from = 0, to = x.length) => { let v = 0; for (let i = from; i < to; i++) v += x[i] * x[i]; return Math.sqrt(v / (to - from)); };

onmessage = async ({ data: { id, input: { left, right } } }) => {
  const say = (step, f, slow) => postMessage({ id, progress: { step, f, slow } });
  try {
    const model = await download(MODEL, SIZE, (n) => say("Downloading the model that separates instruments (first time only)", n / SIZE));
    const start = (device) => ort.InferenceSession.create(model, { executionProviders: [device] });
    let net = null, quick = !!(await navigator.gpu?.requestAdapter().catch(() => null));
    const total = left.length, count = Math.max(1, Math.ceil((total - OVERLAP) / STEP));
    const guitar = new Float32Array(total), level = { all: 0, guitar: 0, drums: 0, singing: 0 };
    for (let k = 0; k < count; k++) {
      const began = performance.now(), at = k * STEP, n = Math.min(LENGTH, total - at), mix = new Float32Array(2 * LENGTH);
      mix.set(left.subarray(at, at + n)); mix.set(right.subarray(at, at + n), LENGTH);
      const hear = async () => (await net.run({ mix: new ort.Tensor("float32", mix, [1, 2, LENGTH]) })).stems.data;
      let out;
      if (quick) {
        try {
          // A chip that takes over a minute for a few seconds of music is no faster than the processor.
          out = await Promise.race([(async () => { net ??= await start("webgpu"); return hear(); })(), new Promise((_, no) => setTimeout(() => no(new Error("too slow")), 60_000))]);
          // Graphics chips differ. The parts must add up to the whole again, or the chip is not to be trusted.
          const off = new Float32Array(n);
          for (let i = 0; i < n; i++) { off[i] = -mix[i]; for (let s = 0; s < 6; s++) off[i] += out[2 * s * LENGTH + i]; }
          if (!(loud(off) <= 0.4 * loud(mix, 0, n) + 1e-3)) throw new Error("wrong answer");
        } catch (e) { console.warn("graphics chip", e); quick = false; net = null; }
      }
      if (!quick) { net ??= await start("wasm"); out = await hear(); }
      const part = (s, i) => (out[2 * s * LENGTH + i] + out[(2 * s + 1) * LENGTH + i]) / 2;
      for (let i = 0; i < n; i++) {
        const fade = k && i < OVERLAP ? i / OVERLAP : k < count - 1 && i >= STEP ? (LENGTH - i) / OVERLAP : 1, g = part(GUITAR, i);
        guitar[at + i] += g * fade;
        level.all += ((mix[i] + mix[LENGTH + i]) / 2) ** 2; level.guitar += g * g; level.drums += part(DRUMS, i) ** 2; level.singing += part(SINGING, i) ** 2;
      }
      say("Pulling the guitar out of the music", (k + 1) / count, !quick);
      // The page is drawn by the same graphics chip, and the song is already open. Pauses keep scrolling smooth meanwhile.
      if (quick) await new Promise((go) => setTimeout(go, Math.min(1000, performance.now() - began)));
    }
    const share = (v) => Math.sqrt(v / (level.all || 1));
    postMessage({ id, output: { guitar, share: { guitar: share(level.guitar), drums: share(level.drums), singing: share(level.singing) } } }, [guitar.buffer]);
  } catch (e) {
    postMessage({ id, error: String(e?.message || e) });
  }
};
