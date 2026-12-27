// The whole analysis, from a recording to a chart. Everything happens on this device.
// To swap a model or move a step to a server, replace the matching function here.
import { Problem, RATE, decode, decodeStereo } from "./audio.js";
import { startHearing } from "./hearing.js";
import { cut, helper, strong } from "./helper.js";
import { stretcher } from "./stretch.js";
import { vocoder } from "./vocoder.js";

export { Problem } from "./audio.js";
export { startHearing } from "./hearing.js";

/**
 * Returns { duration, bpm, beats, meter, phase, chords, key, strum, heard, wordsFailed }.
 * `language` is a code such as "en", or null to skip the words. `signal` stops the work; `onStep(name, fraction)` reports progress.
 * `known` promises the song's own words (see startHearing), and `onLength(seconds)` is called once, as soon as the length is known.
 */
export async function analyze(blob, { language = "en", known, onLength = () => {}, onStep = () => {}, signal }) {
  const cancelled = cut(signal), hearing = startHearing({ language, known, signal, whole: true });
  const work = async () => {
    onStep("Reading the audio", 0.01);
    const y = await decode(blob);
    onLength(y.length / RATE);
    hearing.add(y);
    return hearing.finish(onStep);
  };
  try { return await Promise.race([work(), cancelled]); } finally { hearing.stop(); }
}

/** Notes of a guitar with nothing else around it: [{ onset, string, fret }], string 1 being the thinnest. */
async function hearNotes(y, { onStep, signal }) {
  const h = helper(new Worker(new URL("./tab.worker.js", import.meta.url), { type: "module" }));
  try {
    const dsp = new URL(`${import.meta.env.BASE_URL}models/guitab-dsp.json`, document.baseURI).href;
    return await Promise.race([h.ask("notes", { y, dsp }, { onProgress: ({ step, f }) => onStep(step, f) }), cut(signal)]);
  } finally { h.stop(); }
}

/** Whether this device can take a recording apart into its instruments. */
export const canSeparate = strong;

/**
 * Finds the guitar in a whole band and what it plays. `sound` is a file, or { left, right, speed } at 44.1 kHz, as heard from a video.
 * Returns { notes, strum }, or { quiet: true } when there is no guitar to speak of. Takes seconds with a good graphics chip, minutes without.
 */
export async function hearGuitar(sound, { count, onStep = () => {}, signal }) {
  onStep("Reading the audio", 0);
  const { left, right, speed } = sound instanceof Blob ? { ...(await decodeStereo(sound)), speed: 1 } : sound;
  const h = helper(new Worker(new URL("./stems.worker.js", import.meta.url), { type: "module" }));
  let parts;
  try {
    parts = await Promise.race([h.ask("split", { left, right }, { onProgress: ({ step, f, slow }) => onStep(step, 0.8 * f, slow) }), cut(signal)]);
  } catch (e) {
    if (e.message === "download") throw new Problem("The model that separates instruments could not be downloaded. Check your connection and try again.");
    throw e;
  } finally { h.stop(); }
  if (parts.share.guitar < 0.12) return { quiet: true };
  // Down to the rate the tab model knows, and back to normal speed if the video was played faster.
  const half = new Float32Array(parts.guitar.length >> 1);
  for (let i = 0; i < half.length; i++) half[i] = (parts.guitar[2 * i] + parts.guitar[2 * i + 1]) / 2;
  const y = stretcher(speed, RATE).push(half);
  const notes = await hearNotes(vocoder(speed).push(half), { onStep: (s, f) => onStep(s, 0.8 + 0.2 * f), signal });
  const m = helper(new Worker(new URL("./music.worker.js", import.meta.url), { type: "module" }));
  try { return { notes, strum: await m.ask("strum", { y, sr: RATE, count }) }; } finally { m.stop(); }
}
