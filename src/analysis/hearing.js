// Listens to a song piece by piece, while it is still arriving. Everything happens on this device.
import { Problem, RATE, SPEECH_RATE, forSpeech, quietest } from "./audio.js";
import { OUT, pieceAt } from "./chords.js";
import { helper, pool, spare, stopped, strong } from "./helper.js";
import { musicFiles } from "./runtime.js";

const HOP = 512, LEAD = 44; // frames of sound given before and after each piece, so no note is cut
const LONGEST_LINE = 26; // seconds of singing handed over at once

// Parakeet hears singing best, but knows only these languages and needs a computer with enough memory.
const EUROPEAN = new Set(["nl", "fr", "de", "el", "it", "pl", "pt", "ru", "es", "sv", "uk"]);
export const earsFor = (language) => (!strong() ? "whisper-base" : language === "en" ? "english" : EUROPEAN.has(language) ? "european" : "whisper-small");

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
  let ears = null, cut = 0, wordsFailed = false, fetched = 0, wordsDone = 0;
  if (language) ears = openEars(earsFor(language));
  async function openEars(kind) {
    const h = hire(() => (kind.startsWith("whisper") ? new Worker(new URL("./lyrics.worker.js", import.meta.url), { type: "module" }) : new Worker(new URL("./singing.worker.js", import.meta.url), { type: "module" })));
    try { await h.ask("load", { kind }, { onProgress: (f) => { fetched = Math.min(f, 1); } }); } catch (e) {
      h.stop();
      if (kind === "whisper-base" || signal?.aborted) throw e;
      console.warn(`${kind} could not be used`, e);
      return openEars("whisper-base");
    }
    fetched = 1;
    return h;
  }
  ears?.catch(() => { wordsFailed = true; });
  function line(to) {
    const sound = y.slice(cut, to), start = cut / RATE, k = lines.length;
    cut = to;
    if (sound.length < RATE / 2) return;
    lines.push((async () => {
      const h = await ears;
      await lines[k - 1]?.catch(() => {});
      words.push(...(await h.ask("listen", { audio: await forSpeech(sound), start, language })));
      wordsDone = to / RATE;
    })());
    lines[k].catch(() => {});
  }
  function moreWords() {
    if (!ears) return;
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
    /** Works off what is left. Returns { duration, bpm, beats, chords, key, strum, heard, wordsFailed } and the count of the beats. */
    async finish(onStep = () => {}) {
      onStep("Listening for chords", 0.05);
      const files = await crew;
      over = true;
      more();
      if (ears && length > cut) { moreWords(); line(length); }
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
        const timer = setInterval(() => onStep(fetched < 1 ? "Downloading the lyrics model (first time only)" : "Listening to the words", 0.5 + (fetched < 1 ? 0.2 * fetched : 0.2 + (0.3 * wordsDone * RATE) / length)), 200);
        const results = await Promise.allSettled([ears, ...lines]);
        clearInterval(timer);
        const failed = results.find((r) => r.status === "rejected");
        if (failed) { if (signal?.aborted) throw stopped(); console.warn("lyrics model", failed.reason); wordsFailed = !words.length; }
      }
      stop();
      return { duration: length / RATE, ...heard, heard: words, wordsFailed };
    },
  };
}
