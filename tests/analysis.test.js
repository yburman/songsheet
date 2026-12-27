import test from "node:test";
import assert from "node:assert/strict";
import { decode, findKey, pieceAt, snap } from "../src/analysis/chords.js";
import { align, parseLyrics, toLines } from "../src/analysis/lyrics.js";
import { buildSheet } from "../src/analysis/sheet.js";
import { heardEnough } from "../src/analysis/enough.js";
import { patch, slip, vote, worthAnother } from "../src/analysis/agree.js";
import { beatPiece, joinBeats } from "../src/analysis/beatnet.js";
import { stretcher } from "../src/analysis/stretch.js";
import { vocoder } from "../src/analysis/vocoder.js";
import { arrangeTab } from "../src/tab/arrange.js";
import { countBeats } from "../src/analysis/beats.js";
import { strumming } from "../src/analysis/strumming.js";
import { correct, openTexts } from "../src/analysis/texts.js";
import { LANGUAGES, earsFor, isNoise, languageOf, loopIn, mostLikely, unloop, unstick } from "../src/analysis/words.js";

const said = (text, t, step = 0.5) => text.split(" ").map((w, i) => ({ w, t: t + i * step, e: t + (i + 1) * step }));

test("decode keeps steady chords and ignores a one-frame blip", () => {
  const frames = 60, p = new Float32Array(frames * 100).fill(0.001);
  for (let t = 0; t < frames; t++) {
    const root = t < 30 && t !== 10 ? 0 : 7; // C then G, with a G blip
    p[t * 100 + 1 + root] = 0.95; p[t * 100 + 74 + root] = 0.95;
    for (const i of [86, 90, 94, 97]) p[t * 100 + i] = 0.95;
  }
  assert.deepEqual(decode(p, frames).map((s) => s.chord && s.chord.root + s.chord.q), [null, "0", "7"].slice(decode(p, frames)[0].chord ? 1 : 0));
});
test("pieces cover every frame once", () => {
  for (const frames of [5, 800, 801, 2345]) {
    let next = 0;
    for (let k = 0; ; k++) {
      const { lo, from, hi } = pieceAt(k, frames);
      assert.equal(from, next); assert.ok(lo <= from && hi - lo <= 800);
      // The next piece starts before this one ends, and replaces its last, less certain answers.
      if (hi === frames) { next = hi; break; }
      next = pieceAt(k + 1, frames).from; assert.ok(next < hi);
    }
    assert.equal(next, frames);
  }
});
/** What the beat network would say about beats at these times. */
const opinion = (times, bars, seconds, fps = 50) => {
  const say = (list) => { const x = new Float32Array(seconds * fps).fill(-6); for (const t of list) x[Math.round(t * fps)] = 3; return x; };
  return { beat: say(times), downbeat: say(bars) };
};
test("bars settle the tempo when notes between beats look like beats", () => {
  const step = 60 / 67, beats = Array.from({ length: 80 }, (_, i) => 1.3 + i * step);
  const extra = beats.flatMap((t, i) => (i % 5 < 2 ? [t, t + step / 2] : [t]));
  const got = countBeats(opinion(extra, beats.filter((_, i) => i % 4 === 0), 75), 75);
  assert.ok(Math.abs(got.bpm - 67) < 1.5, `tempo ${got.bpm}`);
  assert.equal(got.meter, 4);
  assert.ok(Math.abs((got.beats[got.phase] - 1.3 + 4 * step) % (4 * step)) < 0.08 || Math.abs((got.beats[got.phase] - 1.3) % (4 * step)) < 0.08);
  assert.equal(countBeats(opinion([], [], 6), 6).bpm, 100);
});
test("heard enough only once nothing new turns up", () => {
  const C = { root: 0, q: "" }, G = { root: 7, q: "" }, F = { root: 5, q: "maj7" };
  const loop = Array.from({ length: 40 }, (_, i) => ({ start: i * 3, chord: i % 2 ? G : C }));
  assert.ok(!heardEnough(loop.slice(0, 15), 45).enough);
  assert.ok(heardEnough(loop.slice(0, 25), 75).enough);
  const late = [...loop.slice(0, 24), { start: 72, chord: F }];
  assert.ok(!heardEnough(late, 76).enough);
  assert.deepEqual(heardEnough(late, 76).chords.map((c) => c.root), [0, 7, 5]);
});
test("slowing sound down keeps its pitch and doubles its length", () => {
  const sr = 22050, tone = (n) => Float32Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * 220 * i) / sr)), s = stretcher(2, sr), out = [];
  const x = tone(sr * 2); for (let i = 0; i < x.length; i += 1000) out.push(...s.push(x.subarray(i, i + 1000)));
  assert.ok(Math.abs(out.length - sr * 4) < sr * 0.15);
  let ups = 0; for (let i = sr; i < 3 * sr; i++) if (out[i - 1] < 0 && out[i] >= 0) ups++;
  assert.ok(Math.abs(ups / 2 - 220) < 2, `pitch ${ups / 2}`);
});
test("slowing a chord down for the chord model keeps every note", () => {
  const sr = 22050, notes = [110, 220, 277.2], x = Float32Array.from({ length: sr * 2 }, (_, i) => notes.reduce((v, f) => v + Math.sin((2 * Math.PI * f * i) / sr), 0) / 3), v = vocoder(2), out = [];
  for (let i = 0; i < x.length; i += 1000) out.push(...v.push(x.subarray(i, i + 1000)));
  assert.ok(Math.abs(out.length - sr * 4) < sr * 0.25);
  const strength = (f) => { let a = 0, b = 0; for (let i = sr; i < 2 * sr; i++) { a += out[i] * Math.cos((2 * Math.PI * f * i) / sr); b += out[i] * Math.sin((2 * Math.PI * f * i) / sr); } return (2 * Math.hypot(a, b)) / sr; };
  for (const f of notes) assert.ok(strength(f) > 0.25, `${f} Hz: ${strength(f)}`);
  assert.ok(strength(247) < 0.02);
  assert.equal(vocoder(1).push(x), x);
});
test("hearings of the same line settle on the words most of them have", () => {
  const { words, doubts } = vote([said("who will save you from this bark", 10), said("Who will save me from this dark", 10.1), said("who will save you from the dark", 9.9)]);
  assert.equal(words.map((w) => w.w).join(" "), "who will save you from this dark");
  assert.deepEqual(doubts.map((d) => Math.round(d.t)), [12, 13, 13]);
  assert.equal(vote([said("a b c", 0), said("a x c", 0)]).words.map((w) => w.w).join(" "), "a b c"); // no majority
  assert.equal(vote([said("one two three", 0), said("one two and three", 0), said("one two and three", 0)]).words.length, 4);
  assert.deepEqual(vote([[]]), { words: [], doubts: [] });
});
test("only the doubtful stretches are heard again, within the limit", () => {
  const at = (t, n) => Array.from({ length: n }, (_, i) => ({ t: t + i / 4, much: 0.6 })), doubts = [...at(41, 10), ...at(150, 8), ...at(90, 3)];
  const got = worthAnother(doubts, 200, 0.15);
  assert.equal(got.length, 2);
  assert.ok(got.every((s) => s.to - s.from === 10));
  assert.ok(got[0].from <= 41 && got[0].to > 43 && got[1].from <= 150 && got[1].to > 151);
  assert.equal(worthAnother(doubts, 200, 0.05).length, 1);
  assert.equal(worthAnother([], 200, 0.15).length, 0);
  assert.equal(patch(said("a b c d", 0, 1), { from: 1, to: 3 }, said("x B C y", 0, 1)).map((w) => w.w).join(" "), "a B C d");
});
test("sound heard again finds its place in the song", () => {
  const sr = 22050, song = new Float32Array(sr * 20);
  let seed = 1;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0, loud = 0; i < song.length; i++) { if (i % 2000 === 0) loud = rand(); song[i] = loud * (rand() - 0.5); }
  assert.ok(Math.abs(slip(song, song.slice(8 * sr, 14 * sr), 8.6, sr) + 0.6) < 0.03);
  assert.ok(Math.abs(slip(song, song.slice(8 * sr, 14 * sr), 7.2, sr) - 0.8) < 0.03);
});
test("beat pieces cover the song once", () => {
  for (const seconds of [6, 30, 31, 95.3]) {
    const length = Math.round(seconds * 22050), pieces = [];
    for (let k = 0, p; (p = beatPiece(k, length)); k++) { assert.ok(p.from < p.to && p.to <= length); pieces.push({ beat: new Float32Array(1500).fill(k + 1), downbeat: new Float32Array(1500) }); }
    const { beat } = joinBeats(pieces, length);
    assert.equal(beat.length, 1 + Math.floor(length / 441));
    assert.ok(beat.every((v) => v > 0));
  }
});
test("a tab arranged from the chords", () => {
  const chart = { beats: Array.from({ length: 17 }, (_, i) => i), meter: 4, phase: 0, strum: null, key: { tonic: 0, minor: false }, chords: [{ start: 0, end: 8, root: 0, q: "", bass: 0 }, { start: 8, end: 16, root: 9, q: "m", bass: 9 }] };
  const frets = [[-1, 3, 2, 0, 1, 0], [-1, 0, 2, 2, 1, 0]], { text, picked, from } = arrangeTab(chart, (i) => frets[i], (i) => ["C", "Am"][i]);
  assert.ok(picked); assert.equal(from, 0);
  assert.match(text, /^ *C +Am/); assert.match(text, /\nA\|3-/);
  const strum = { meter: 4, phase: 0, slots: [..."D-DU-UDU"].map((c, i) => ({ hit: c !== "-", dir: i % 2 ? "U" : "D" })) };
  assert.ok(!arrangeTab({ ...chart, strum }, (i) => frets[i], () => "C").picked);
});
test("snap and key", () => {
  const C = { root: 0, q: "", bass: 0 }, G = { root: 7, q: "", bass: 7 };
  const out = snap([{ start: 0.1, chord: C }, { start: 1.95, chord: G }, { start: 2.1, chord: G }, { start: 4.05, chord: C }], [0, 1, 2, 3, 4, 5], 6);
  assert.deepEqual(out.map((c) => [c.start, c.end, c.root]), [[0, 2, 0], [2, 4, 7], [4, 6, 0]]);
  assert.deepEqual(findKey(out), { tonic: 0, minor: false });
});
test("pasted words take the times that were heard", () => {
  const known = parseLyrics("[Verse 1]\nred boats drift slowly home\n\nover the silver bay\nlanterns are burning low");
  const heard = [...said("red goats drift slowly home", 11), ...said("over a silver bay", 15), ...said("lanterns are burning low", 19)];
  const { lines, timing } = align(known, heard, 30), t = lines.flatMap((l) => l.words.map((w) => w.t));
  assert.equal(timing, "words"); assert.equal(lines.length, 3);
  assert.equal(t[0], 11); assert.ok(t[1] > 11 && t[1] < 12.01); assert.equal(lines[2].words[3].t, 20.5);
  assert.deepEqual(t, [...t].sort((a, b) => a - b));
});
test("time stamps slide to the recording", () => {
  const known = parseLyrics("[00:01.00]red boats drift\n[00:05.00]over the bay\n[00:09.00]lanterns burning low\n[00:13.00]");
  const { lines } = align(known, [...said("red boats drift", 11), ...said("over the bay", 15), ...said("lanterns burning low", 19)], 30);
  assert.equal(lines[1].words[0].t, 15);
  const alone = align(known, [], 30);
  assert.equal(alone.timing, "lines"); assert.equal(alone.lines[1].words[0].t, 5);
});
test("pasted lyrics are never dropped, even when nothing matches", () => {
  const { lines, timing } = align(parseLyrics("alpha beta\ngamma delta"), said("something else entirely was sung", 3), 20);
  assert.equal(timing, "rough");
  assert.deepEqual(lines.map((l) => l.words.map((w) => w.w).join(" ")), ["alpha beta", "gamma delta"]);
  assert.ok(lines[1].words[1].t <= 20);
  assert.equal(align(parseLyrics("la la"), [], 20).lines.length, 1);
});
test("every chord lands on the sheet once", () => {
  const lines = [...toLines(said("red boats drift slowly", 8)), ...toLines(said("over the bay", 12))], beats = Array.from({ length: 60 }, (_, i) => i / 2);
  const ch = [0, 4, 7.9, 9, 10.6, 12, 14, 24].map((start) => ({ start, end: start + 1, root: 0, q: "", bass: 0 }));
  const rows = buildSheet(lines, ch, beats, 30);
  assert.deepEqual(rows.map((r) => r.type), ["inst", "lyric", "lyric", "inst"]);
  assert.deepEqual(rows[1].words.map((w) => w.c), [[2], [], [3], []]);
  assert.deepEqual(rows[2].words[0].c, [5]);
  assert.deepEqual(rows.flatMap((r) => [...r.tail, ...(r.words || []).flatMap((w) => w.c)]).sort((a, b) => a - b), ch.map((_, i) => i));
  assert.equal(buildSheet([], ch, beats, 30)[0].type, "inst");
});
test("tempo and strumming from clicks at a known pattern", () => {
  const sr = 22050, bpm = 96, beat = 60 / bpm, pattern = "D-DU-UDU", y = new Float32Array(sr * 42);
  for (let bar = 0; bar < 16; bar++) for (let i = 0; i < 8; i++) {
    if (pattern[i] === "-") continue;
    const at = Math.round((0.5 + (bar * 4 + i / 2) * beat) * sr);
    for (let n = 0; n < 9000; n++) for (const f of [196, 247, 294, 392]) y[at + n] += (Math.sin((2 * Math.PI * f * n) / sr) * Math.exp(-n / 2500) * (i ? 0.7 : 1)) / 4;
  }
  const times = Array.from({ length: 64 }, (_, i) => 0.5 + i * beat), count = countBeats(opinion(times, times.filter((_, i) => i % 4 === 0), 42), 42), got = count.bpm;
  assert.ok(Math.abs(got - bpm) < 1.5, `tempo ${got}`);
  assert.equal(strumming(y, sr, count).slots.map((s) => (s.hit ? s.dir : "-")).join(""), pattern);
});

const texts = (lines) => lines.map((l) => l.words.map((w) => w.w).join(" "));
test("heard words break into lines at sentences, capitals and pauses", () => {
  const words = said("You kept a record of the past Guess I should have known", 0, 0.5).map((w) => ({ ...w, e: w.e - 0.15 }));
  assert.deepEqual(texts(toLines(words)), ["You kept a record of the past", "Guess I should have known"]);
  const long = said("one two three four five six seven eight nine ten eleven twelve", 0, 0.5).map((w, i) => ({ ...w, e: w.e - (i === 5 ? 0.4 : 0) }));
  assert.deepEqual(texts(toLines(long)), ["one two three four five six", "seven eight nine ten eleven twelve"]);
});
test("no word is lost when lines are broken", () => {
  const text = "שערי שמים פתח לנו היום ואת תפילתנו תקבל ברחמים וברצון עוד היום";
  assert.equal(texts(toLines(said(text, 3, 0.4))).join(" "), text);
});
test("every language on the page has a model, and Hebrew gets its own", () => {
  for (const l of Object.keys(LANGUAGES)) { assert.ok(earsFor(l, true).length > 1); assert.deepEqual(earsFor(l, false), ["whisper-base"]); }
  assert.equal(earsFor("he", true)[0], "hebrew");
});
test("the page offers the languages the models are chosen for", async () => {
  const page = await (await import("node:fs/promises")).readFile(new URL("../index.html", import.meta.url), "utf8");
  const offered = [.../<select id="language">([\s\S]*?)<\/select>/.exec(page)[1].matchAll(/value="(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(offered.sort(), ["auto", ...Object.keys(LANGUAGES)].sort());
});
test("the language comes from the letters of a title, or else from most of the song", () => {
  assert.equal(languageOf("שערי שמים"), "he");
  assert.equal(languageOf("Sharei Shamayim"), null);
  assert.equal(mostLikely([{ ru: 0.5, he: 0.2 }, { he: 0.9 }, { he: 0.6, ar: 0.4 }]), "he");
  assert.equal(mostLikely([{ en: 0.99 }, { en: 0.9 }, { he: 0.6, en: 0.4 }, { en: 0.5 }]), "he"); // a spoken introduction and noisy pieces
  assert.equal(mostLikely([{ en: 0.79, ko: 0.19 }, { en: 0.98 }, { en: 0.83, ko: 0.16 }, { en: 0.51, ko: 0.12, ru: 0.15 }]), "en");
});
test("a stuck model's repeats are dropped, sung repeats are kept", () => {
  assert.equal(unstick(said(Array(40).fill("na").join(" "), 0, 0.02)).length < 20, true);
  assert.equal(unstick(said(Array(20).fill("na").join(" "), 0, 0.25)).length, 20);
  assert.ok(isNoise("!!!!!!!!!!!!!!!!!!!!")); assert.ok(!isNoise("שערי שמים פתח לנו")); assert.ok(!isNoise("Oh! Oh! Oh! Oh!"));
});

const TEXT = openTexts([
  "בראשית ברא אלהים את השמים ואת הארץ והארץ היתה תהו ובהו וחשך על פני תהום ורוח אלהים מרחפת על פני המים",
  "יהוה רעי לא אחסר בנאות דשא ירביצני על מי מנחות ינהלני נפשי ישובב ינחני במעגלי צדק למען שמו",
].join("\n"));

test("a misheard verse gets its real words, in time", () => {
  const heard = said("שלום חברים טובים אדוני רואי לא אכסר בנאות דשה ירביטסני אל מי מנוחות ינהלני אוי אוי נפשי ישוביב", 0), { words, found } = correct(heard, TEXT);
  const text = words.map((w) => w.w).join(" ");
  assert.match(text, /^שלום חברים טובים/);
  assert.match(text, /לא אחסר בנאות דשא ירביצני על מי/);
  assert.match(text, /ינהלני אוי אוי נפשי/);
  assert.ok(found > 0.6 && found < 1);
  words.forEach((w, i) => assert.ok(w.e > w.t && (!i || w.t >= words[i - 1].t)));
});

test("words of a song's own are left alone", () => {
  const heard = said("אתמול הלכתי לים עם הכלב שלי ואכלנו גלידה על החוף כל הערב", 0), r = correct(heard, TEXT);
  assert.equal(r.found, 0);
  assert.deepEqual(r.words, heard);
});

test("a stuck speech model is noticed and cut short", () => {
  const stuck = said(`one two ${"hey you ".repeat(40)}three`, 0, 0.1);
  assert.deepEqual(loopIn(stuck), { at: 2, size: 2, times: 40 });
  assert.equal(unloop(stuck).length, 2 + 16 + 1);
  const sung = said(`${"la ".repeat(16)}end`, 0);
  assert.equal(unloop(sung).length, 17);
  assert.equal(loopIn(said("la la la la we go home", 0)), null);
});

test("pasted lyrics are written out as they are sung", () => {
  const lines = (t) => parseLyrics(t).map((l) => l.text);
  assert.deepEqual(lines("AD LIB:\none two\nthree four\n(x2)\n\nChorus:\nfive six x2\n\nBALLAD:\nShe said:"), ["one two", "three four", "one two", "three four", "five six", "five six", "She said:"]);
  assert.deepEqual(lines(",אֶחָד שְׁנַיִם\n,’שָׁלוֹשׁ אוֹהֲבֵי הַ"), ["אֶחָד שְׁנַיִם,", "שָׁלוֹשׁ אוֹהֲבֵי הַ',"]);
  assert.deepEqual(lines("10 x 2 is not a mark here\nI want 2 x"), ["10 x 2 is not a mark here", "I want 2 x"]);
});

test("Hebrew is matched whichever way it is spelled", () => {
  const { lines, timing } = align(parseLyrics("קֹדֶשׁ לַיְלָה\nבַּהַ' חָכְמָה"), said("קודש לילה בהשם חוכמה", 0, 1), 10);
  assert.equal(timing, "words");
  assert.deepEqual(lines.flatMap((l) => l.words.map((w) => w.t)), [0, 1, 2, 3]);
});

const SONG = "Paper lanterns drifting down the river\nCopper kettles singing in the rain\nEvery window keeps a little candle\nWaiting for the morning train";
test("pasted words find their time by sound, even when nearly every word was misheard", () => {
  const heard = said("pepper lantern sifting town a river couple kettle sinking in terrain never widow keep the riddle handle wading four the mourning drain", 0, 1);
  const { lines, timing } = align(parseLyrics(SONG), heard, 40);
  assert.equal(timing, "words");
  lines.map((l) => l.words[0].t).forEach((t, i) => assert.ok(Math.abs(t - [0, 6, 11, 17][i]) <= 1, `line ${i} at ${t}`));
});
test("lines pasted once are shown again where they are sung again", () => {
  const [a, b, c, d] = SONG.split("\n"), sung = [a, b, c, d, c, d, a], heard = sung.flatMap((l, i) => said(l, i * 10, 0.5)), { lines } = align(parseLyrics(SONG), heard, 80);
  assert.deepEqual(texts(lines), sung);
  lines.forEach((l, i) => assert.ok(Math.abs(l.words[0].t - i * 10) < 0.6));
  assert.deepEqual(texts(align(parseLyrics(SONG), [...heard, ...said("yellow tractors rolling over mountains tonight", 72, 0.5)], 80).lines), sung); // nothing is made up for other words
});
