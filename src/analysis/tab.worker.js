// AI step: Guitab listens to a guitar and says which string and fret was played, and when.
// The model is fetched from its own page. Its licence (CC BY-NC-SA 4.0) allows non-commercial use only.
import * as ort from "onnxruntime-web/wasm";
import { cqtFeature } from "./guitab/dsp.js";
import { extractNotes, predict } from "./guitab/notes.js";
import { setUp } from "./runtime.js";

const MODEL = "https://huggingface.co/danmor/guitab/resolve/883d88c9f134ca8a0db3659fc26656fd027407eb/guitab_e25.onnx", SIZE = 21_085_721, WINDOW = 432;

async function download(progress) {
  const cache = await caches.open("songsheet-tab-model").catch(() => null), kept = await cache?.match(MODEL);
  if (kept) return kept.arrayBuffer();
  const r = await fetch(MODEL);
  if (!r.ok) throw new Error("download");
  const bytes = new Uint8Array(SIZE);
  let at = 0;
  for (const reader = r.body.getReader();;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes.set(value, at);
    progress((at += value.length) / SIZE);
  }
  if (at !== SIZE) throw new Error("download");
  await cache?.put(MODEL, new Response(bytes)).catch(() => {});
  return bytes.buffer;
}

onmessage = async ({ data: { id, input: { y, dsp } } }) => {
  const say = (step, f) => postMessage({ id, progress: { step, f } });
  try {
    setUp(ort.env.wasm);
    say("Downloading the tab model (first time only)", 0);
    const model = await ort.InferenceSession.create(await download((f) => say("Downloading the tab model (first time only)", f)));
    say("Listening to the guitar", 0);
    const constants = await (await fetch(dsp)).json(), { data, frames } = cqtFeature(y, constants, (f) => say("Listening to the guitar", 0.3 * f));
    const heard = await predict(data, frames, constants.n_bins, async (x) => {
      const out = await model.run({ x: new ort.Tensor("float32", x, [1, WINDOW, constants.n_bins]) });
      return { tab: out.tab.data, onset: out.onset.data };
    }, (f) => say("Listening to the guitar", 0.3 + 0.7 * f), WINDOW);
    postMessage({ id, output: extractNotes(heard, { onset: 0.45 }).map(({ onset, string, fret }) => ({ onset, string, fret })) });
  } catch (e) {
    postMessage({ id, error: String(e?.message || e) });
  }
};
