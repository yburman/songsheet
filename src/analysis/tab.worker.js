// AI step: Guitab listens to a guitar and says which string and fret was played, and when.
// The model is fetched from its own page. Its licence (CC BY-NC-SA 4.0) allows non-commercial use only.
import * as ort from "onnxruntime-web/wasm";
import { cqtFeature } from "./guitab/dsp.js";
import { extractNotes, predict } from "./guitab/notes.js";
import { download } from "./download.js";
import { setUp } from "./runtime.js";

const MODEL = "https://huggingface.co/danmor/guitab/resolve/883d88c9f134ca8a0db3659fc26656fd027407eb/guitab_e25.onnx", SIZE = 21_085_721, WINDOW = 432;

onmessage = async ({ data: { id, input: { y, dsp } } }) => {
  const say = (step, f) => postMessage({ id, progress: { step, f } });
  try {
    setUp(ort.env.wasm);
    say("Downloading the tab model (first time only)", 0);
    const model = await ort.InferenceSession.create(await download(MODEL, SIZE, (n) => say("Downloading the tab model (first time only)", n / SIZE)));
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
