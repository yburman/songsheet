// Listens to a song piece by piece, while it is still arriving. Everything happens on this device.
import { Problem, RATE, SPEECH_RATE, forSpeech, quietest } from "./audio.js";
import { ENOUGH, WINDOW, patch, slip, vote, worthAnother } from "./agree.js";
import { beatPiece, joinBeats } from "./beatnet.js";
import { hasChip, tryChip } from "./chip.js";
import { FRAME, OUT, pieceAt, unsure } from "./chords.js";
import { cut as cancelled, helper, pool, spare, stopped, strong } from "./helper.js";
import { chordModel, musicFiles } from "./runtime.js";
import { isHebrew, LOOKED, rightPassages } from "./passages.js";
import { singAlong } from "./singalong.js";
import { stretcher } from "./stretch.js";
import { vocoder } from "./vocoder.js";
import { earsFor, hears, languageHere, mostLikely } from "./words.js";

const HOP = 512, LEAD = 44; // frames of sound given before and after each piece, so no note is cut
const BEHIND = 15; // seconds of work on the words that are worth waiting for
const TUNED = 20; // seconds of sound for telling how the instruments are tuned
const LONGEST_LINE = 26, MIXED_LINE = 14; // seconds of singing handed over at once, less when the song changes its language

const PLAIN = 0.8; // how clearly every sample has to be in one language for the rest not to be asked about
const SAMPLE = 25, SAMPLES = 4; // seconds, and how many of them, listened to for telling the language

// A video played at double speed loses some of its sound. Words heard three ways, slowed down fully, not at all and partly,
// come out wrong in different places, so a vote among them beats each one alone (see agree.js).
const TEMPOS = [2, 1.5];
const AGAIN = { words: 0.3, chords: 0.3, lost: 0.45 }; // of the song, at most, is heard again at normal speed: more when the chords are a mess
const UNCLEAR = 0.4, LOST = { much: 1.5, most: 1.4, after: 90 }; // how unsure of its chords a part, or a whole song after so many seconds, may be (see chords.js)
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

/**
 * `language` is a code, "auto" to find out from the singing, or null to skip the words. `known` may promise { lines: [{ t, text }], language? },
 * others? }, the song's own words with the time of each line, and other words with
 * the same name to try if those don't fit. They are followed through the song, and if they don't belong to it, it is listened to as usual. `whole` says that all of
 * the sound comes at once, as from a file, which leaves the whole device free for the work.
 */
export function startHearing({ language, known = null, signal, whole = false }) {
  const helpers = [], stop = () => helpers.forEach((h) => h.stop());
  signal?.addEventListener("abort", stop);
  const hire = (make) => { if (signal?.aborted) throw stopped(); const h = helper(make()); helpers.push(h); return h; };

  // The song so far: as it came, and back at normal speed in two ways, one that keeps words and drums clear and one that keeps chords clear.
  const y = tape();
  let raw = y, notes = y, speed = null, toWords = null, toNotes = null, over = false;

  /* Chords */
  let probs = new Float32Array(0), sent = 0, ready = 0, tuning = null, share = null, first = null, lost = null, rehear = false;
  const done = [], music = { asked: [] }, beats = [];
  let begin; // called with the speed as soon as there is any sound
  const begun = new Promise((go) => { begin = go; }), missing = () => { throw new Problem("The chord model could not be downloaded. Check your connection and try again."); };
  const crew = musicFiles().catch(missing).then(async (files) => {
    const all = Array.from({ length: spare(whole && strong() ? 8 : 4) }, () => hire(() => new Worker(new URL("./music.worker.js", import.meta.url), { type: "module" })));
    await Promise.all(all.map((h) => h.ask("load", files)));
    const model = await chordModel(await begun).catch(missing);
    await Promise.all(all.map((h) => h.ask("chords", { model })));
    if (signal?.aborted) throw stopped();
    share = timed(pool(all));
    first = all[0];
    more();
    if (whole && strong()) helpFromChip(files, model).catch((e) => { if (!signal?.aborted) console.warn("graphics chip", e); });
    return files;
  });
  crew.catch(() => {});

  /** Keeps the first answer of each kind, to compare the graphics chip with. */
  const trials = new Map();
  function timed(share) {
    const ask = async (job, input) => {
      const tried = trials.has(job) || !["hear", "beats"].includes(job) ? null : {};
      if (!tried) return share(job, input);
      trials.set(job, new Promise((go) => { tried.go = go; }));
      const { output, took } = await share(job, input, true);
      tried.go({ job, input, output, took });
      return output;
    };
    return Object.assign(ask, { join: share.join });
  }
  async function helpFromChip(files, model) {
    if (!(await hasChip())) return;
    const h = hire(() => new Worker(new URL("./chip.worker.js", import.meta.url), { type: "module" }));
    await h.ask("load", files);
    await h.ask("chords", { model });
    const { jobs, helper: chip } = await tryChip(h, await Promise.all(["hear", "beats"].flatMap((job) => trials.get(job) ?? [])), first);
    if (jobs.length && !music.over) share.join(chip, jobs); else h.stop();
  }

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
  /** Hands out the last pieces, once the song has ended. */
  function rest() {
    return (music.rest ??= (async () => {
      await crew;
      const total = frames(), asked = [];
      // Earlier pieces are done or on their way. The last one may have to move back to fit.
      for (let k = sent; ; k++) { asked.push(sendPiece(k, total)); if (pieceAt(k, total).hi === total) break; }
      const all = [...music.asked, ...asked];
      Promise.all([...all, ...beats]).then(() => { music.over = true; }, () => {});
      return { total, all };
    })());
  }
  const repairs = [];
  /** Puts chords heard at normal speed in place of the ones heard before. `x` is the sound from second `at` of the song on. */
  async function repair(from, to, x, at) {
    // The network counts in steps from the start of the song, so the sound is cut to begin on one.
    const start = Math.max(0, Math.ceil((at * RATE) / HOP)), y = x.slice(Math.round(start * HOP - at * RATE)), end = start + Math.floor(y.length / HOP);
    const lo = Math.max(0, Math.ceil(from / FRAME)), hi = Math.min(Math.floor(to / FRAME), end, music.total), skip = Math.max(0, Math.min(LEAD, lo - start));
    if (lo < start || hi - lo < 100) return;
    music.model ??= chordModel(1).then((model) => first.ask("chords", { model, plain: true }));
    await music.model;
    const p = await first.ask("hear", { y, sr: RATE, tuning: await tuning, skip, frames: hi - start - skip, plain: true }), before = lo - start - skip;
    probs.set(p.subarray(before * OUT, (hi - start - skip) * OUT), lo * OUT);
  }
  /** How unsure the chords are, second by second, and on average. */
  function clarity(from, to) {
    const all = unsure(probs, from, to);
    return { all, much: all.reduce((n, d) => n + d.much, 0) / Math.max(1, all.length) };
  }
  /** Hand out whatever pieces are complete. */
  function more() {
    if (!share || (!over && raw.length < TUNED * RATE)) return;
    // Slowing sound down blurs how it is tuned, so that is told from the sound as it came.
    tuning ??= share("tune", { y: raw.cut(0), sr: RATE });
    for (let p; (p = beatPiece(beats.length, over ? y.length : Infinity)) && (over || p.to <= y.length); ) {
      const b = share("beats", { y: y.cut(p.from, p.to), lead: p.lead });
      b.catch(() => {});
      beats.push(b);
    }
    if (over) return;
    for (; pieceAt(sent).hi + LEAD <= frames(); sent++) { const p = sendPiece(sent, Infinity); p.catch(() => {}); music.asked.push(p); }
  }

  /* Words */
  const lines = []; // { from, to, hearings, wait, language, away }, the places counted in samples; `away` is for another model than the usual one
  const needed = [], extra = [], elsewhere = []; // what the speech model still has to hear: what is needed, second opinions, and what only another model can write down
  let ears = null, cut = 0, wordsFailed = false, fetched = 0, wordsDone = 0, slow = false, told = null, model = null, working = false, busy = null, pace = null;
  let longest = LONGEST_LINE, teller = null; // how long a line may be, and the small model that tells languages
  let found = false, tellFound; // whether the song's usual language is known by now
  const languageFound = new Promise((go) => { tellFound = go; });
  const fixes = [];
  const speechWorker = () => hire(() => new Worker(new URL("./lyrics.worker.js", import.meta.url), { type: "module" }));
  async function openEars() {
    if (language === "auto" || strong()) teller = speechWorker();
    if (language === "auto") language = await findLanguage();
    found = true;
    tellFound();
    cutLines();
    const { h, kind } = await open(language);
    model = kind;
    return h;
  }
  /** Opens the best model for a language that works on this device. */
  async function open(language) {
    const kinds = earsFor(language);
    for (const kind of kinds) {
      const h = kind === "parakeet" ? hire(() => new Worker(new URL("./singing.worker.js", import.meta.url), { type: "module" })) : speechWorker();
      try {
        fetched = 0;
        slow = !!(await h.ask("load", { kind }, { onProgress: (f) => { fetched = Math.min(f, 1); } })).slow;
        fetched = 1;
        return { h, kind };
      } catch (e) {
        h.stop();
        if (kind === kinds.at(-1) || signal?.aborted) throw e;
        console.warn(`${kind} could not be used`, e);
      }
    }
  }
  /** Waits for enough of the song, then compares a few places in it, since an intro often has no singing. */
  async function findLanguage() {
    let plain = false;
    const need = SAMPLE * SAMPLES * RATE;
    if (!over && y.length < need) await new Promise((go) => { told = go; });
    const size = SAMPLE * RATE, heard = [];
    try {
      const count = Math.max(1, Math.min(SAMPLES, Math.floor(y.length / size))), step = count > 1 ? (y.length - size) / (count - 1) : 0;
      for (let i = 0; i < count; i++) {
        const from = Math.round(i * step);
        heard.push(await teller.ask("tell", { audio: await forSpeech(y.cut(from, from + size)) }));
      }
      const usual = mostLikely(heard);
      if (heard.some((p) => languageHere(p, usual) !== usual)) longest = MIXED_LINE;
      // These places were all over the song, not only in its first minutes, and every one was clearly in the same language.
      plain = whole && heard.every((p) => p[usual] >= PLAIN);
      return usual;
    } finally { if (!strong() || plain) { teller.stop(); teller = null; } }
  }
  /* Words that are known already */
  let along = null, sung = null, ended = null; // the following, what came of it, and what waits for the sound to end
  const waits = []; // { t, go } for each stretch that is waited for
  function arrived() {
    for (const w of waits.splice(0)) if (over || y.length >= w.t * RATE) w.go({ length: y.length / RATE, over }); else waits.push(w);
  }
  async function follow() {
    const k = await known;
    if (!k) return null;
    if (!k.lines?.length) { if (language === "auto" && k.language) language = k.language; return null; }
    const h = speechWorker(), asked = language, others = [];
    // More readers for a file: at once where the processor has room beside the chords, and else when those are done.
    const hireMore = (n) => { while (others.length < n) { const o = speechWorker(); o.ask("ready", {}).catch(() => {}); others.push(o); } };
    const room = whole && strong() ? spare(7) - 4 : 0;
    if (room > 1) hireMore(room - 1);
    const sing = (k) => singAlong(k.lines, {
      ask: (job, input) => h.ask(job, input, { onProgress: (f) => { fetched = Math.min(f, 1); } }).then((r) => { fetched = 1; return r; }),
      sound: (from, to) => forSpeech(y.cut(Math.round(from * RATE), Math.round(to * RATE))),
      until: (t) => new Promise((go) => { waits.push({ t, go }); arrived(); }),
      language: language === "auto" ? k.language ?? null : language,
      onWord: (t) => { wordsDone = t; }, crew: () => {
        if (whole && strong() && music.over) hireMore(spare(3) - 1);
        return others.map((o) => (job, input) => o.ask(job, input));
      },
    });
    try {
      // The first words may be of another song with the same name.
      for (const one of [k, ...(k.others ?? [])]) { const right = await sing(one); if (right) return right; }
      language = asked;
      return null;
    } finally { for (const r of [h, ...others]) r.stop(); }
  }
  function listenInstead() {
    fetched = 0;
    wordsDone = 0;
    ears = openEars();
    ears.catch(() => { wordsFailed = true; });
    moreWords();
  }
  if (language && known) {
    along = follow().catch((e) => { if (!signal?.aborted) console.warn("following the words", e); return null; }).then((r) => {
      along = null;
      if (signal?.aborted) return;
      if (r) { sung = r; language = r.language ?? language; } else listenInstead();
    });
    ended = along;
  } else if (language) {
    ears = openEars();
    ears.catch(() => { wordsFailed = true; });
  }
  /** Has a model listen to one of the pieces that were asked for. */
  async function listenTo(h, { sound, start, tempo, done, fail }, language) {
    try {
      const audio = await forSpeech(sound()), begun = performance.now();
      const heard = await h.ask("listen", { audio, start: 0, language }, { onProgress: (p) => { slow = p.slow; model = p.kind; } });
      pace = (performance.now() - begun) / 1000 / (audio.length / SPEECH_RATE);
      done(heard.map((w) => ({ w: w.w, t: start + w.t * tempo, e: start + w.e * tempo })));
    } catch (e) { fail(e); }
  }
  /** Works through what there is to hear, one piece at a time. Second opinions wait until nothing else does. */
  async function work() {
    working = true;
    try {
      const h = await ears;
      for (let task; (task = needed.shift() ?? extra.shift()); ) {
        const here = await task.language;
        if (hears(model, here)) await listenTo(h, task, here);
        else if (task.tempo === 1) { if (task.line) task.line.away = true; elsewhere.push({ ...task, language: here }); }
        else task.fail(new Error("another model's work"));
      }
    } catch (e) { for (const t of [...needed.splice(0), ...extra.splice(0)]) t.fail(e); } finally { working = false; }
  }
  const drained = async () => { while (working || needed.length || extra.length) await busy; };
  /** The lines that the usual model can't write down, once it has nothing left to do. Two large models at once might not fit. */
  async function hearElsewhere() {
    await drained();
    if (!elsewhere.length) return;
    (await ears).stop();
    const usual = model;
    while (elsewhere.length) {
      try {
        const { h, kind } = await open(elsewhere[0].language);
        for (const t of elsewhere.splice(0)) if (hears(kind, t.language)) await listenTo(h, t, t.language); else elsewhere.push(t);
        h.stop();
      } catch (e) { for (const t of elsewhere.splice(0)) t.fail(e); }
    }
    model = usual;
  }
  /** Asks for the words in a piece of sound that is `tempo` times faster than the song. */
  function hear(list, sound, start, tempo, seconds, language, line = null) {
    const words = new Promise((done, fail) => list.push({ sound, start, tempo, seconds, language, line, done, fail }));
    words.catch(() => {});
    if (!working) busy = work();
    return words;
  }
  /** The language of a part of the song, which now and then isn't the usual one. */
  async function tongue(from, to) {
    if (!teller) return language;
    try {
      const here = languageHere(await teller.ask("tell", { audio: await forSpeech(y.cut(from, Math.min(to, from + SAMPLE * RATE))) }), language);
      if (here !== language) longest = MIXED_LINE;
      return here;
    } catch { return language; }
  }
  function line(to) {
    const from = cut;
    cut = to;
    if (to - from < RATE / 2) return;
    const seconds = (to - from) / RATE, start = from / RATE, one = { from, to, hearings: [], language: tongue(from, to), away: false };
    one.wait = [hear(needed, () => y.cut(from, to), start, 1, seconds, one.language, one).then((w) => { one.hearings[0] = w; wordsDone = to / RATE; })];
    // At other speeds than double nothing shows that second opinions help.
    if (speed >= 2) TEMPOS.forEach((tempo, i) => {
      const sound = () => { const x = raw.cut(Math.round(from / speed), Math.round(to / speed)); return tempo === speed ? x : stretcher(speed / tempo, RATE).push(x); };
      one.wait.push(hear(extra, sound, start, tempo, seconds / tempo, one.language).then((w) => { one.hearings[i + 1] = w; }, () => {}));
    });
    one.wait.forEach((p) => p.catch(() => {}));
    lines.push(one);
  }
  /** Hands out the singing line by line, as soon as the language is known. */
  function cutLines() {
    if (!ears || !found) return;
    while (y.length - cut >= longest * RATE) line(cut + quietest(y.all.subarray(cut, cut + longest * RATE), RATE));
    if (over) { if (y.length > cut) line(y.length); trim(); }
  }
  function moreWords() {
    arrived();
    if (over || y.length >= SAMPLE * SAMPLES * RATE) told?.();
    cutLines();
  }
  /** Leaves out second opinions that would keep someone waiting: the last ones asked for go first. */
  const left = () => (pace ?? 1) * [...needed, ...extra].reduce((n, t) => n + t.seconds, 0); // seconds of work
  function trim() {
    const allowed = (PATIENCE * y.length) / RATE;
    while (extra.length && left() > allowed) extra.pop().fail(new Error("no time"));
  }
  /** The sound has ended, so hand out what is left of it. */
  function close() {
    if (over) return;
    over = true;
    more();
    moreWords();
  }
  const settled = () => lines.map((l) => l.hearings.filter(Boolean)).filter((h) => h.length).map(vote);

  async function finish(onStep) {
    onStep("Listening for chords", 0.05);
    await crew;
    close();
    const { total, all } = await rest();
    let n = 0;
    all.forEach((p) => p.then(() => onStep("Listening for chords", 0.05 + (0.4 * ++n) / all.length), () => {}));
    await Promise.all(all);
    for (const r of await Promise.allSettled(repairs)) if (r.reason) console.warn("chords heard again", r.reason);
    onStep("Finding the beat", 0.47);
    const heard = await first.ask("finish", { y: y.cut(0), sr: RATE, probs: probs.slice(0, total * OUT), frames: total, beats: joinBeats(await Promise.all(beats), y.length) });
    if (!heard.chords.length) throw new Problem("No chords could be heard in that recording.");
    if (language) {
      const timer = setInterval(() => onStep(fetched < 1 ? "Downloading the lyrics model (first time only)" : slow ? "Listening to the words. This browser offers no fast graphics chip, so it can take a while" : along ? "Finding when each word is sung" : "Listening to the words", 0.5 + (fetched < 1 ? 0.2 * fetched : 0.2 + (0.3 * wordsDone * RATE) / y.length)), 200);
      await ended;
      await ears?.catch(() => {});
      if (ears) await hearElsewhere().catch(() => {});
      const results = await Promise.allSettled([ears, ...lines.flatMap((l) => l.wait), ...fixes]);
      clearInterval(timer);
      const failed = results.find((r) => r.status === "rejected");
      if (failed) { if (signal?.aborted) throw stopped(); console.warn("lyrics model", failed.reason); wordsFailed = !lines.some((l) => l.hearings[0]?.length); }
    }
    if (sung) {
      stop();
      return {
        duration: y.length / RATE, ...heard, heard: sung.lines.flatMap((l) => l.words), known: sung.lines.map((l) => l.words.map((w) => w.w).join(" ")).join("\n"),
        wordsFailed: false, language, passages: 0, // the words are right as they are
      };
    }
    let words = settled().flatMap((s) => s.words), passages;
    for (const f of await Promise.allSettled(fixes)) if (f.value) words = patch(words, f.value, f.value.again);
    let said = words;
    if (language === "he" && isHebrew(words)) {
      onStep("Looking for prayers and Bible verses in the words", 0.99);
      try { ({ words: said, found: passages } = await rightPassages(words)); } catch (e) { console.warn("texts", e); }
    }
    stop();
    return { duration: y.length / RATE, ...heard, heard: said, wordsFailed, language, ...(model && { model }), ...(passages !== undefined && { passages, passagesBy: LOOKED }) };
  }

  const never = cancelled(signal);
  return {
    stop,
    get seconds() { return y.length / RATE; },
    /** More of the song, one channel at RATE. `rate` says how much faster than normal it is playing, and stays the same throughout. */
    add(x, rate = 1) {
      if (speed === null) {
        speed = rate;
        begin(rate);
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
    /** Whether playing this song fast spoiled its chords so much that it is better heard from the start at normal speed. */
    get lost() {
      const upTo = Math.round(LOST.after / FRAME);
      if (lost === null && speed >= 1.75 && ready && done[ready - 1] >= upTo) lost = clarity(Math.round(5 / FRAME), upTo).much > LOST.much;
      return !!lost;
    },
    /**
     * To call once the song has ended. Resolves to the stretches whose words or chords are doubtful, [{ from, to }] in seconds, for hearing them
     * again at normal speed. None when the song played at normal speed.
     */
    async doubtful() {
      close();
      if (speed < 1.75) return [];
      const { total, all } = await rest();
      await Promise.all(all);
      music.total = total;
      const { all: chords, much } = clarity(0, total), doubts = chords.map((d) => ({ t: d.t, much: ((ENOUGH / WINDOW) * d.much) / UNCLEAR }));
      // A device that is far behind with the words goes on with them while the unclear chords are played again.
      if (ears) await Promise.race([languageFound, ears.catch(() => {})]);
      if (ears && left() < BEHIND) {
        await drained();
        // A device too slow to have compared anything is too slow to listen to the words again too.
        const length = (list) => list.reduce((n, l) => n + l.to - l.from, 0), mine = lines.filter((l) => !l.away);
        rehear = !wordsFailed && mine.length > 0 && length(mine.filter((l) => l.hearings.filter(Boolean).length > 1)) >= 0.8 * length(mine);
        if (rehear) doubts.push(...settled().flatMap((s) => s.doubts));
      }
      if (signal?.aborted) return [];
      return worthAnother(doubts, y.length / RATE, much > LOST.most ? AGAIN.lost : rehear ? AGAIN.words : AGAIN.chords);
    },
    /**
     * Sound of such a stretch at normal speed, with a little extra on both sides. `start` is about where in the song it begins, in seconds.
     * Returns how much later than that it really begins.
     */
    correct({ from, to }, x, start) {
      const late = slip(y.all, x, start, RATE), at = start + late, parts = [];
      const chords = repair(from, to, x, at);
      chords.catch(() => {});
      repairs.push(chords);
      const there = lines.filter((l) => l.to > from * RATE && l.from < to * RATE);
      if (!rehear || there.some((l) => l.away)) return late;
      for (let a = 0, b; a < x.length; a = b) {
        const left = x.subarray(a);
        b = left.length > LONGEST_LINE * RATE ? a + quietest(left.subarray(0, LONGEST_LINE * RATE), RATE) : x.length;
        const part = x.slice(a, b);
        parts.push(hear(needed, () => part, at + a / RATE, 1, (b - a) / RATE, there.find((l) => l.to > (at + (a + b) / 2 / RATE) * RATE)?.language ?? language));
      }
      const fix = Promise.all(parts).then((again) => ({ from, to, again: again.flat() }));
      fix.catch(() => {});
      fixes.push(fix);
      return late;
    },
    /** Works off what is left. Returns { duration, bpm, beats, chords, key, strum, heard, wordsFailed, language, known?, model?, passages? } and the count of the beats. `known` is the text of the words that were followed. */
    finish: (onStep = () => {}) => Promise.race([finish(onStep), never]), // a cancelled thread never answers
  };
}
