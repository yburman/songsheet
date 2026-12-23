// Listens to a song piece by piece, while it is still arriving. Everything happens on this device.
import { Problem, RATE, SPEECH_RATE, forSpeech, quietest } from "./audio.js";
import { OUT, pieceAt } from "./chords.js";
import { helper, pool, spare, stopped } from "./helper.js";
import { musicFiles } from "./runtime.js";
import { isHebrew, rightPassages } from "./passages.js";
import { earsFor, mostLikely } from "./words.js";

const HOP = 512, LEAD = 44; // frames of sound given before and after each piece, so no note is cut
const LONGEST_LINE = 26; // seconds of singing handed over at once

const SAMPLE = 25, SAMPLES = 4; // seconds, and how many of them, listened to for telling the language

/** `language` is a code, "auto" to find out from the singing, or null to skip the words. */
export function startHearing({ language, signal }) {
  const helpers = [], stop = () => helpers.forEach((h) => h.stop());
  signal?.addEventListener("abort", stop);
  const hire = (make) => { if (signal?.aborted) throw stopped(); const h = helper(make()); helpers.push(h); return h; };

  let y = new Float32Array(RATE * 60), length = 0; // the song so far, in a buffer that doubles when full
  let over = false;

  /* Chords */
  let probs = new Float32Array(0), sent = 0, ready = 0, tuning = null, share = null, first = null;
  const done = [], music = { asked: [] };
  const crew = musicFiles().catch(() => { throw new Problem("The chord model could not be downloaded. Check your connection and try again."); }).then(async (files) => {
    const all = Array.from({ length: spare(4) }, () => hire(() => new Worker(new URL("./music.worker.js", import.meta.url), { type: "module" })));
    await Promise.all(all.map((h) => h.ask("load", files)));
    share = pool(all);
    first = all[0];
    more();
    return files;
  });
  crew.catch(() => {});

  const frames = () => 1 + Math.floor(length / HOP);
  function sendPiece(k, total) {
    const { lo, from, hi } = pieceAt(k, total), skip = Math.min(lo, LEAD);
    const sound = y.slice((lo - skip) * HOP, Math.min(length, (hi + LEAD) * HOP));
    return (async () => {
      const p = await share("hear", { y: sound, sr: RATE, tuning: await tuning, skip, frames: hi - lo });
      if (probs.length < hi * OUT) { const bigger = new Float32Array(Math.max(hi * OUT, 2 * probs.length)); bigger.set(probs); probs = bigger; }
      probs.set(p.subarray((from - lo) * OUT, (hi - lo) * OUT), from * OUT);
      done[k] = hi;
      while (done[ready]) ready++;
    })();
  }
  /** Hand out whatever pieces are complete. */
  function more() {
    if (!share || (!over && length < 20 * RATE)) return;
    tuning ??= share("tune", { y: y.slice(0, length), sr: RATE });
    if (over) return;
    for (; pieceAt(sent).hi + LEAD <= frames(); sent++) { const p = sendPiece(sent, Infinity); p.catch(() => {}); music.asked.push(p); }
  }

  /* Words */
  const words = [], lines = [];
  let ears = null, cut = 0, wordsFailed = false, fetched = 0, wordsDone = 0, slow = false, told = null, model = null;
  const speechWorker = () => hire(() => new Worker(new URL("./lyrics.worker.js", import.meta.url), { type: "module" }));
  async function openEars() {
    language = language === "auto" ? await findLanguage() : language;
    const kinds = earsFor(language);
    for (const kind of kinds) {
      const h = kind === "parakeet" ? hire(() => new Worker(new URL("./singing.worker.js", import.meta.url), { type: "module" })) : speechWorker();
      try {
        fetched = 0;
        slow = !!(await h.ask("load", { kind }, { onProgress: (f) => { fetched = Math.min(f, 1); } })).slow;
        fetched = 1;
        model = kind;
        return h;
      } catch (e) {
        h.stop();
        if (kind === kinds.at(-1) || signal?.aborted) throw e;
        console.warn(`${kind} could not be used`, e);
      }
    }
  }
  /** Waits for enough of the song, then compares a few places in it, since an intro often has no singing. */
  async function findLanguage() {
    const need = SAMPLE * SAMPLES * RATE;
    if (!over && length < need) await new Promise((go) => { told = go; });
    const h = speechWorker(), size = SAMPLE * RATE, heard = [];
    try {
      const count = Math.max(1, Math.min(SAMPLES, Math.floor(length / size))), step = count > 1 ? (length - size) / (count - 1) : 0;
      for (let i = 0; i < count; i++) {
        const from = Math.round(i * step);
        heard.push(await h.ask("tell", { audio: await forSpeech(y.slice(from, Math.min(length, from + size))) }));
      }
      return mostLikely(heard);
    } finally { h.stop(); }
  }
  if (language) ears = openEars();
  ears?.catch(() => { wordsFailed = true; });
  function line(to) {
    const sound = y.slice(cut, to), start = cut / RATE, k = lines.length;
    cut = to;
    if (sound.length < RATE / 2) return;
    lines.push((async () => {
      const h = await ears;
      await lines[k - 1]?.catch(() => {});
      words.push(...(await h.ask("listen", { audio: await forSpeech(sound), start, language }, { onProgress: (p) => { slow = p.slow; model = p.kind; } })));
      wordsDone = to / RATE;
    })());
    lines[k].catch(() => {});
  }
  function moreWords() {
    if (!ears) return;
    if (over || length >= SAMPLE * SAMPLES * RATE) told?.();
    while (length - cut >= LONGEST_LINE * RATE) line(cut + quietest(y.subarray(cut, cut + LONGEST_LINE * RATE), RATE));
  }

  return {
    stop,
    get seconds() { return length / RATE; },
    /** The song at normal speed, one channel at RATE. */
    add(x) {
      if (length + x.length > y.length) { const bigger = new Float32Array(Math.max(2 * y.length, length + x.length)); bigger.set(y.subarray(0, length)); y = bigger; }
      y.set(x, length);
      length += x.length;
      more();
      moreWords();
    },
    /** [{ start, chord }] for the part understood so far, or null when there is nothing new. */
    async sketch() {
      if (!ready || !first) return null;
      const upTo = done[ready - 1];
      return { upTo: (upTo * HOP) / RATE, chords: await first.ask("sketch", { probs: probs.slice(0, upTo * OUT), frames: upTo }) };
    },
    /** Works off what is left. Returns { duration, bpm, beats, chords, key, strum, heard, wordsFailed, language, model?, passages? } and the count of the beats. */
    async finish(onStep = () => {}) {
      onStep("Listening for chords", 0.05);
      const files = await crew;
      over = true;
      more();
      if (ears) { moreWords(); if (length > cut) line(length); }
      const total = frames(), asked = [];
      // Earlier pieces are done or on their way. The last one may have to move back to fit.
      for (let k = sent; ; k++) { asked.push(sendPiece(k, total)); if (pieceAt(k, total).hi === total) break; }
      const all = [...music.asked, ...asked];
      let n = 0;
      all.forEach((p) => p.then(() => onStep("Listening for chords", 0.05 + (0.4 * ++n) / all.length), () => {}));
      await Promise.all(all);
      onStep("Finding the beat", 0.47);
      const heard = await first.ask("finish", { y: y.slice(0, length), sr: RATE, probs: probs.slice(0, total * OUT), frames: total, beatModel: files.beats, filters: files.filters });
      if (!heard.chords.length) throw new Problem("No chords could be heard in that recording.");
      if (ears) {
        const timer = setInterval(() => onStep(fetched < 1 ? "Downloading the lyrics model (first time only)" : slow ? "Listening to the words. This browser offers no fast graphics chip, so it can take a while" : "Listening to the words", 0.5 + (fetched < 1 ? 0.2 * fetched : 0.2 + (0.3 * wordsDone * RATE) / length)), 200);
        const results = await Promise.allSettled([ears, ...lines]);
        clearInterval(timer);
        const failed = results.find((r) => r.status === "rejected");
        if (failed) { if (signal?.aborted) throw stopped(); console.warn("lyrics model", failed.reason); wordsFailed = !words.length; }
      }
      let said = words, passages;
      if (language === "he" && isHebrew(words)) {
        onStep("Looking for prayers and Bible verses in the words", 0.99);
        try { ({ words: said, found: passages } = await rightPassages(words)); } catch (e) { console.warn("texts", e); }
      }
      stop();
      return { duration: length / RATE, ...heard, heard: said, wordsFailed, language, ...(model && { model }), ...(passages !== undefined && { passages }) };
    },
  };
}
