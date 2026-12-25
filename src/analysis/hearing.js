// Listens to a song piece by piece, while it is still arriving. Everything happens on this device.
import { Problem, RATE, SPEECH_RATE, forSpeech, quietest } from "./audio.js";
import { patch, slip, vote, worthAnother } from "./agree.js";
import { beatPiece, joinBeats } from "./beatnet.js";
import { OUT, pieceAt } from "./chords.js";
import { cut as cancelled, helper, pool, spare, stopped } from "./helper.js";
import { musicFiles } from "./runtime.js";
import { isHebrew, rightPassages } from "./passages.js";
import { stretcher } from "./stretch.js";
import { vocoder } from "./vocoder.js";
import { earsFor, mostLikely } from "./words.js";

const HOP = 512, LEAD = 44; // frames of sound given before and after each piece, so no note is cut
const LONGEST_LINE = 26; // seconds of singing handed over at once

const SAMPLE = 25, SAMPLES = 4; // seconds, and how many of them, listened to for telling the language

// A video played at double speed loses some of its sound. Words heard three ways, slowed down fully, not at all and partly,
// come out wrong in different places, so a vote among them beats each one alone (see agree.js).
const TEMPOS = [2, 1.5];
const AGAIN = 0.45; // of the song, at most, is heard again at normal speed, so a hard song takes no longer than playing it normally
const PATIENCE = 0.08; // of the song's length may be spent at the end on second opinions that didn't fit in while it played

/** Sound that is still arriving, in an array that doubles when full. */
function tape() {
  let data = new Float32Array(RATE * 60), length = 0;
  return {
    get length() { return length; }, get all() { return data.subarray(0, length); },
    cut: (from, to = length) => data.slice(from, Math.min(length, to)),
    add(x) {
      if (length + x.length > data.length) { const bigger = new Float32Array(Math.max(2 * data.length, length + x.length)); bigger.set(data.subarray(0, length)); data = bigger; }
      data.set(x, length);
      length += x.length;
    },
  };
}

/** `language` is a code, "auto" to find out from the singing, or null to skip the words. */
export function startHearing({ language, signal }) {
  const helpers = [], stop = () => helpers.forEach((h) => h.stop());
  signal?.addEventListener("abort", stop);
  const hire = (make) => { if (signal?.aborted) throw stopped(); const h = helper(make()); helpers.push(h); return h; };

  // The song so far: as it came, and back at normal speed in two ways, one that keeps words and drums clear and one that keeps chords clear.
  const y = tape();
  let raw = y, notes = y, speed = null, toWords = null, toNotes = null, over = false;

  /* Chords */
  let probs = new Float32Array(0), sent = 0, ready = 0, tuning = null, share = null, first = null;
  const done = [], music = { asked: [] }, beats = [];
  const crew = musicFiles().catch(() => { throw new Problem("The chord model could not be downloaded. Check your connection and try again."); }).then(async (files) => {
    const all = Array.from({ length: spare(4) }, () => hire(() => new Worker(new URL("./music.worker.js", import.meta.url), { type: "module" })));
    await Promise.all(all.map((h) => h.ask("load", files)));
    if (signal?.aborted) throw stopped();
    share = pool(all);
    first = all[0];
    more();
    return files;
  });
  crew.catch(() => {});

  const frames = () => 1 + Math.floor(notes.length / HOP);
  function sendPiece(k, total) {
    const { lo, from, hi } = pieceAt(k, total), skip = Math.min(lo, LEAD);
    const sound = notes.cut((lo - skip) * HOP, (hi + LEAD) * HOP);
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
    if (!share || (!over && notes.length < 20 * RATE)) return;
    tuning ??= share("tune", { y: notes.cut(0), sr: RATE });
    for (let p; (p = beatPiece(beats.length, over ? y.length : Infinity)) && (over || p.to <= y.length); ) {
      const b = share("beats", { y: y.cut(p.from, p.to), lead: p.lead });
      b.catch(() => {});
      beats.push(b);
    }
    if (over) return;
    for (; pieceAt(sent).hi + LEAD <= frames(); sent++) { const p = sendPiece(sent, Infinity); p.catch(() => {}); music.asked.push(p); }
  }

  /* Words */
  const lines = []; // { from, to, hearings, wait }, the places counted in samples
  const needed = [], extra = []; // what the speech model still has to hear: what is needed, and second opinions
  let ears = null, cut = 0, wordsFailed = false, fetched = 0, wordsDone = 0, slow = false, told = null, model = null, working = false, pace = null, opinions = true;
  const fixes = [];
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
    if (!over && y.length < need) await new Promise((go) => { told = go; });
    const h = speechWorker(), size = SAMPLE * RATE, heard = [];
    try {
      const count = Math.max(1, Math.min(SAMPLES, Math.floor(y.length / size))), step = count > 1 ? (y.length - size) / (count - 1) : 0;
      for (let i = 0; i < count; i++) {
        const from = Math.round(i * step);
        heard.push(await h.ask("tell", { audio: await forSpeech(y.cut(from, from + size)) }));
      }
      return mostLikely(heard);
    } finally { h.stop(); }
  }
  if (language) ears = openEars();
  ears?.catch(() => { wordsFailed = true; });
  /** Works through what there is to hear, one piece at a time. Second opinions wait until nothing else does. */
  async function work() {
    if (working) return;
    working = true;
    try {
      const h = await ears;
      for (let task; (task = needed.shift() ?? extra.shift()); ) {
        const { sound, start, tempo, done, fail } = task, audio = await forSpeech(sound()), begun = performance.now();
        try {
          const heard = await h.ask("listen", { audio, start: 0, language }, { onProgress: (p) => { slow = p.slow; model = p.kind; } });
          pace = (performance.now() - begun) / 1000 / (audio.length / SPEECH_RATE);
          done(heard.map((w) => ({ w: w.w, t: start + w.t * tempo, e: start + w.e * tempo })));
        } catch (e) { fail(e); }
      }
    } catch (e) { for (const t of [...needed.splice(0), ...extra.splice(0)]) t.fail(e); } finally { working = false; }
  }
  /** Asks for the words in a piece of sound that is `tempo` times faster than the song. */
  function hear(list, sound, start, tempo, seconds) {
    const words = new Promise((done, fail) => list.push({ sound, start, tempo, seconds, done, fail }));
    words.catch(() => {});
    work();
    return words;
  }
  function line(to) {
    const from = cut;
    cut = to;
    if (to - from < RATE / 2) return;
    const seconds = (to - from) / RATE, start = from / RATE, one = { from, to, hearings: [] };
    one.wait = [hear(needed, () => y.cut(from, to), start, 1, seconds).then((w) => { one.hearings[0] = w; wordsDone = to / RATE; })];
    // At other speeds than double nothing shows that second opinions help.
    if (speed >= 2) TEMPOS.forEach((tempo, i) => {
      const sound = () => { const x = raw.cut(Math.round(from / speed), Math.round(to / speed)); return tempo === speed ? x : stretcher(speed / tempo, RATE).push(x); };
      one.wait.push(hear(extra, sound, start, tempo, seconds / tempo).then((w) => { one.hearings[i + 1] = w; }, () => {}));
    });
    one.wait.forEach((p) => p.catch(() => {}));
    lines.push(one);
  }
  function moreWords() {
    if (!ears) return;
    if (over || y.length >= SAMPLE * SAMPLES * RATE) told?.();
    while (y.length - cut >= LONGEST_LINE * RATE) line(cut + quietest(y.all.subarray(cut, cut + LONGEST_LINE * RATE), RATE));
  }
  /** Leaves out second opinions that would keep someone waiting: the last ones asked for go first. */
  function trim() {
    const allowed = (PATIENCE * y.length) / RATE;
    while (extra.length && (pace ?? 1) * [...needed, ...extra].reduce((n, t) => n + t.seconds, 0) > allowed) extra.pop().fail(new Error("no time"));
  }
  /** The sound has ended, so hand out what is left of it. */
  function close() {
    if (over) return;
    over = true;
    more();
    if (ears) { moreWords(); if (y.length > cut) line(y.length); trim(); }
  }
  const settled = () => lines.map((l) => vote(l.hearings.filter(Boolean)));

  async function finish(onStep) {
    onStep("Listening for chords", 0.05);
    await crew;
    close();
    const total = frames(), asked = [];
    // Earlier pieces are done or on their way. The last one may have to move back to fit.
    for (let k = sent; ; k++) { asked.push(sendPiece(k, total)); if (pieceAt(k, total).hi === total) break; }
    const all = [...music.asked, ...asked];
    let n = 0;
    all.forEach((p) => p.then(() => onStep("Listening for chords", 0.05 + (0.4 * ++n) / all.length), () => {}));
    await Promise.all(all);
    onStep("Finding the beat", 0.47);
    const heard = await first.ask("finish", { y: y.cut(0), sr: RATE, probs: probs.slice(0, total * OUT), frames: total, beats: joinBeats(await Promise.all(beats), y.length) });
    if (!heard.chords.length) throw new Problem("No chords could be heard in that recording.");
    if (ears) {
      const timer = setInterval(() => onStep(fetched < 1 ? "Downloading the lyrics model (first time only)" : slow ? "Listening to the words. This browser offers no fast graphics chip, so it can take a while" : "Listening to the words", 0.5 + (fetched < 1 ? 0.2 * fetched : 0.2 + (0.3 * wordsDone * RATE) / y.length)), 200);
      const results = await Promise.allSettled([ears, ...lines.flatMap((l) => l.wait), ...fixes]);
      clearInterval(timer);
      const failed = results.find((r) => r.status === "rejected");
      if (failed) { if (signal?.aborted) throw stopped(); console.warn("lyrics model", failed.reason); wordsFailed = !lines.some((l) => l.hearings[0]?.length); }
    }
    let words = settled().flatMap((s) => s.words), passages;
    for (const f of await Promise.allSettled(fixes)) if (f.value) words = patch(words, f.value, f.value.again);
    let said = words;
    if (language === "he" && isHebrew(words)) {
      onStep("Looking for prayers and Bible verses in the words", 0.99);
      try { ({ words: said, found: passages } = await rightPassages(words)); } catch (e) { console.warn("texts", e); }
    }
    stop();
    return { duration: y.length / RATE, ...heard, heard: said, wordsFailed, language, ...(model && { model }), ...(passages !== undefined && { passages }) };
  }

  const never = cancelled(signal);
  return {
    stop,
    get seconds() { return y.length / RATE; },
    /** More of the song, one channel at RATE. `rate` says how much faster than normal it is playing, and stays the same throughout. */
    add(x, rate = 1) {
      if (speed === null) {
        speed = rate;
        if (rate !== 1) { raw = tape(); notes = tape(); toWords = stretcher(rate, RATE); toNotes = vocoder(rate); }
      }
      raw.add(x);
      if (speed !== 1) { y.add(toWords.push(x)); notes.add(toNotes.push(x)); }
      more();
      moreWords();
    },
    /** [{ start, chord }] for the part understood so far, or null when there is nothing new. */
    async sketch() {
      if (!ready || !first) return null;
      const upTo = done[ready - 1];
      return { upTo: (upTo * HOP) / RATE, chords: await first.ask("sketch", { probs: probs.slice(0, upTo * OUT), frames: upTo }) };
    },
    /**
     * To call once the song has ended. Resolves to the stretches whose words are doubtful, [{ from, to }] in seconds, for hearing them
     * again at normal speed. None when the song played at normal speed, or when this device is too slow to have compared anything.
     */
    async doubtful() {
      close();
      if (!ears || speed < 2) return [];
      await Promise.all(lines.flatMap((l) => l.wait)).catch(() => {});
      const compared = lines.filter((l) => l.hearings.filter(Boolean).length > 1).reduce((n, l) => n + l.to - l.from, 0);
      if (signal?.aborted || wordsFailed || compared < 0.8 * y.length) return [];
      return worthAnother(settled().flatMap((s) => s.doubts), y.length / RATE, AGAIN);
    },
    /** Sound of such a stretch at normal speed, with a little extra on both sides. `start` is about where in the song it begins, in seconds. */
    correct({ from, to }, x, start) {
      const at = start + slip(y.all, x, start, RATE), parts = [];
      for (let a = 0, b; a < x.length; a = b) {
        const left = x.subarray(a);
        b = left.length > LONGEST_LINE * RATE ? a + quietest(left.subarray(0, LONGEST_LINE * RATE), RATE) : x.length;
        const part = x.slice(a, b);
        parts.push(hear(needed, () => part, at + a / RATE, 1, (b - a) / RATE));
      }
      const fix = Promise.all(parts).then((again) => ({ from, to, again: again.flat() }));
      fix.catch(() => {});
      fixes.push(fix);
    },
    /** Works off what is left. Returns { duration, bpm, beats, chords, key, strum, heard, wordsFailed, language, model?, passages? } and the count of the beats. */
    finish: (onStep = () => {}) => Promise.race([finish(onStep), never]), // a cancelled thread never answers
  };
}
