// Background thread for the words in the languages Parakeet does best.
import { loadParakeet } from "./parakeet.js";

let hear = null;

onmessage = async ({ data: { id, job, input } }) => {
  try {
    if (job === "load") hear = await loadParakeet((progress) => postMessage({ id, progress }));
    const output = job === "listen" ? (await hear(input.audio)).map((w) => ({ w: w.w, t: input.start + w.t, e: input.start + w.e })) : true;
    postMessage({ id, output });
  } catch (e) {
    postMessage({ id, error: String(e?.message || e) });
  }
};
