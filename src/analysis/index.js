// The whole analysis, from a recording to a chart. Everything happens on this device.
// To swap a model or move a step to a server, replace the matching function here.
import { Problem, RATE, decode, forSpeech, pieces } from "./audio.js";
import { probabilities } from "./chords.js";
import { musicFiles } from "./runtime.js";

export { Problem } from "./audio.js";

/** A worker that answers numbered requests; `pool` shares requests among several. */
function helper(worker) {
  const waiting = new Map();
  let next = 0;
  worker.onmessage = ({ data: { id, progress, output, error } }) => {
    const w = waiting.get(id);
    if (progress !== undefined) return w.onProgress?.(progress);
    waiting.delete(id);
    if (error !== undefined) w.reject(new Error(error)); else w.resolve(output);
  };
  worker.onerror = (e) => { for (const w of waiting.values()) w.reject(new Error(e.message || "worker failed")); waiting.clear(); };
  return {
    ask: (job, input, { onProgress, moved = [] } = {}) => new Promise((resolve, reject) => {
      waiting.set(next, { resolve, reject, onProgress });
      worker.postMessage({ id: next++, job, input }, moved);
    }),
    stop: () => worker.terminate(),
  };
}
function pool(helpers) {
  const idle = [...helpers], queue = [];
  return async (job, input) => {
    const h = idle.pop() ?? (await new Promise((ok) => queue.push(ok)));
    try { return await h.ask(job, input); } finally { const next = queue.shift(); if (next) next(h); else idle.push(h); }
  };
}

const phone = () => navigator.userAgentData?.mobile ?? /Android|iPhone|iPad|Mobile/.test(navigator.userAgent);
const spare = (most) => Math.max(1, Math.min(phone() ? 2 : most, (navigator.hardwareConcurrency || 2) - 1));

async function hearMusic(y, step, helpers, checkIn) {
  step("Listening for chords", 0.04);
  const files = await musicFiles().catch(() => { throw new Problem("The chord model could not be downloaded. Check your connection and try again."); });
  checkIn();
  const crew = Array.from({ length: spare(4) }, () => helper(new Worker(new URL("./music.worker.js", import.meta.url), { type: "module" })));
  helpers.push(...crew);
  await Promise.all(crew.map((h) => h.ask("load", files)));
  const picture = await crew[0].ask("spectrogram", { y, sr: RATE }, { onProgress: (f) => step("Listening for chords", 0.04 + 0.06 * f) });
  const share = pool(crew);
  const probs = await probabilities(picture, (data, frames) => share("infer", { data, frames }),
    (f) => step("Listening for chords", 0.1 + 0.3 * f));
  step("Finding the beat and strumming", 0.42);
  const music = await crew[0].ask("finish", { y, sr: RATE, probs, frames: picture.frames });
  crew.forEach((h) => h.stop());
  if (!music.chords.length) throw new Problem("No chords could be heard in that recording.");
  return music;
}

async function hearWords(y, language, step, helpers, checkIn) {
  const label = "Listening to the words", parts = pieces(await forSpeech(y)), words = [];
  checkIn();
  const h = helper(new Worker(new URL("./lyrics.worker.js", import.meta.url), { type: "module" }));
  helpers.push(h);
  await h.ask("load", {}, { onProgress: (f) => step(f < 1 ? "Downloading the lyrics model (first time only)" : label, 0.46 + 0.1 * Math.min(f, 1)) });
  for (let i = 0; i < parts.length; i++) {
    step(label, 0.56 + (0.43 * i) / parts.length);
    words.push(...(await h.ask("listen", { ...parts[i], language })));
  }
  h.stop();
  return words;
}

/**
 * Returns { duration, bpm, beats, chords, key, strum, heard, wordsFailed }.
 * `language` is a code such as "en", or null to skip the words. `signal` stops the work; `onStep(name, fraction)` reports progress.
 */
export async function analyze(blob, { language = "en", onStep = () => {}, signal }) {
  const helpers = [], stop = () => helpers.forEach((h) => h.stop());
  const checkIn = () => { if (signal?.aborted) throw new DOMException("Stopped", "AbortError"); }; // no new workers after a cancel
  const cancelled = new Promise((_, no) => signal?.addEventListener("abort", () => no(new DOMException("Stopped", "AbortError"))));
  cancelled.catch(() => {});
  const work = async () => {
    onStep("Reading the audio", 0.01);
    const y = await decode(blob);
    checkIn();
    const music = await hearMusic(y, onStep, helpers, checkIn);
    let heard = [], wordsFailed = false;
    if (language) {
      try { heard = await hearWords(y, language, onStep, helpers, checkIn); } catch (e) { console.warn("lyrics model", e); wordsFailed = true; }
    }
    return { duration: y.length / RATE, ...music, heard, wordsFailed };
  };
  try { return await Promise.race([work(), cancelled]); } finally { stop(); }
}

/** Notes of a solo guitar: [{ onset, string, fret }], string 1 being the thinnest. */
export async function hearGuitar(blob, { onStep = () => {}, signal }) {
  onStep("Reading the audio", 0);
  const y = await decode(blob);
  if (signal?.aborted) throw new DOMException("Stopped", "AbortError");
  const h = helper(new Worker(new URL("./tab.worker.js", import.meta.url), { type: "module" }));
  const cancelled = new Promise((_, no) => signal?.addEventListener("abort", () => no(new DOMException("Stopped", "AbortError"))));
  cancelled.catch(() => {});
  try {
    const dsp = new URL(`${import.meta.env.BASE_URL}models/guitab-dsp.json`, document.baseURI).href;
    return await Promise.race([h.ask("notes", { y, dsp }, { onProgress: ({ step, f }) => onStep(step, f) }), cancelled]);
  } catch (e) {
    if (e.message === "download") throw new Problem("The tab model could not be downloaded. Check your connection and try again.");
    throw e;
  } finally { h.stop(); }
}
