import test from "node:test";
import assert from "node:assert/strict";
import { path, pieceFrom } from "../src/analysis/follow.js";
import { singAlong } from "../src/analysis/singalong.js";
import { likeness, rank } from "../src/data/lrclib.js";
import { hears, languageHere } from "../src/analysis/words.js";
import { moved, parseLyrics } from "../src/analysis/lyrics.js";
import { buildSheet } from "../src/analysis/sheet.js";
import { shiftAt } from "../src/analysis/drift.js";
import { decode, findKey } from "../src/analysis/chords.js";

const lines = Array.from({ length: 30 }, (_, i) => ({ t: 10 + 5 * i, text: `one${i} two${i} three${i}` }));
const WRONG = -5, RIGHT = -1.5;

/** Stands in for the speech model: knows when each word is really sung, and finds the words only where they are. */
function singer(sung, length) {
  const at = new Map(sung.flatMap((l) => l.text.split(" ").map((w, i) => [w, l.t + 0.5 * i])));
  let from = 0, to = 0;
  const here = (w) => at.has(w) && at.get(w) >= from && at.get(w) < to, fit = (words) => { const n = words.filter(here).length / words.length; return WRONG + (RIGHT - WRONG) * n; };
  return {
    sound: async (a, b) => { from = a; to = b; return {}; },
    until: async (t) => ({ length: Math.min(t, length), over: t >= length }),
    ask: async (job, { lines: some, other, texts }) => {
      if (job === "language") return "en";
      if (job === "fits") return texts.map((t) => fit(t.text.split(" ")));
      const words = some.flatMap((l) => l.words), limits = some.flatMap((l) => l.words.map(() => [l.from, l.to]));
      return { times: words.map((w, i) => Math.min(limits[i][1], Math.max(limits[i][0], (at.get(w) ?? from) - from))), fit: fit(words), other: other && fit(other.split(" ")) };
    },
  };
}
const worst = (found, sung) => Math.max(...found.lines.map((l) => Math.abs(l.words[1].t - sung.find((s) => s.text.startsWith(`${l.words[0].w} `)).t - 0.5)));

test("known words are followed through the song", async () => {
  const found = await singAlong(lines, singer(lines, 170));
  assert.equal(found.lines.length, 30);
  assert.equal(found.language, "en");
  assert.ok(worst(found, lines) < 0.05);
  const flat = found.lines.flatMap((l) => l.words);
  assert.ok(flat.every((w, i) => w.e > w.t && (!i || w.t >= flat[i - 1].t)));
});

for (const late of [0.6, 12, 28, -8]) test(`known words are found when the recording starts ${late} s later`, async () => {
  const sung = lines.map((l) => ({ ...l, t: l.t + late })).filter((l) => l.t > 0), found = await singAlong(lines, singer(sung, 200));
  assert.ok(found.lines.length >= 29, `${found.lines.length} lines`);
  assert.ok(worst(found, sung) < 1, `${worst(found, sung)}`);
});

test("words of another song are turned down", async () => {
  assert.equal(await singAlong(lines, singer(lines.map((l) => ({ ...l, text: l.text.replace(/\d+/g, "x$&") })), 170)), null);
});

test("lines after the end of the recording are left out", async () => {
  const found = await singAlong(lines, singer(lines, 82));
  assert.ok(found.lines.length >= 14 && found.lines.length <= 15, `${found.lines.length}`);
});

test("pieces of sound stay under half a minute and skip long breaks", () => {
  const at = [5, 9, 13, 60, 64].map((t) => ({ t }));
  assert.deepEqual(pieceFrom(at, 0), { from: 3.5, to: 26.5, last: 2 });
  assert.deepEqual(pieceFrom(at, 3, 70), { from: 58.5, to: 70, last: 4 });
});

test("tokens start where the attention rests", () => {
  const steps = 100, rows = [[10, 40, 80].map((peak) => Float32Array.from({ length: steps }, (_, t) => Math.exp(-(((t - peak) / 6) ** 2))))];
  const starts = path(rows, steps, [[0, 2], [0, 2], [0, 2]]);
  assert.ok(starts[1] > 0.3 && starts[1] < 0.85, `${starts}`);
  assert.ok(starts[2] > 1 && starts[2] < 1.65, `${starts}`);
});

test("looked up lyrics have to be of the same song", () => {
  assert.ok(likeness("Shaarei Shamayim", "Sharei Shomayim") > 0.9);
  assert.ok(likeness("Shaarei Shamayim", "שערי שמים") > 0.8);
  assert.ok(likeness("Yellow", "Someone Like You") < 0.4);
  const row = (id, trackName, artistName, duration, syncedLyrics = "[00:01.00] a") => ({ id, trackName, artistName, duration, syncedLyrics, plainLyrics: "a" });
  const wanted = { title: "Yellow (Official Video)", artist: "Coldplay", duration: 267 };
  assert.deepEqual(rank([row(1, "Yellow", "Coldplay", 300), row(2, "Yellow", "Coldplay", 266), row(3, "Fix You", "Coldplay", 267), row(4, "Yellow Submarine", "The Beatles", 160)], wanted).map((r) => r.id), [2, 1]);
  assert.deepEqual(rank([{ ...row(1, "Yellow", "Coldplay", 267), plainLyrics: null }, { ...row(2, "Yellow", "Coldplay", 267), instrumental: true }], wanted), []);
});

test("lyrics in the song's own letters come before spelled out and translated ones", () => {
  const row = (id, words, duration = 180) => ({ id, trackName: "Michelle", artistName: "Noam Bettan", duration, syncedLyrics: `[00:01.00] ${words}`, plainLyrics: words });
  const rows = [row(1, "shalom lekha / hello to you"), row(2, "shalom lekha"), row(3, "שלום לך\nbonjour à toi", 200)];
  assert.deepEqual(rank(rows, { title: "Michelle", artist: "Noam Bettan", duration: 180 }).map((r) => r.id), [3, 2, 1]);
});

test("a song that changes its language is followed line by line", async () => {
  const mixed = lines.map((l, i) => ({ ...l, text: i % 10 < 5 ? `שיר${i} אור${i} לב${i}` : l.text })), asked = [], sing = singer(mixed, 170);
  const found = await singAlong(mixed, { ...sing, language: "he", ask: (job, i) => { if (job === "follow") asked.push([i.lines.flatMap((l) => l.words).filter((w) => /[א-ת]/.test(w)).length / i.lines.flatMap((l) => l.words).length, i.language]); return job === "language" ? "fr" : sing.ask(job, i); } });
  assert.equal(found.lines.length, 30);
  assert.ok(asked.every(([hebrew, l]) => hebrew === 0.5 || l === (hebrew > 0.5 ? "he" : "fr")), JSON.stringify(asked));
});

test("the chord that pulls home doesn't hide a minor key", () => {
  const E = { root: 3, q: "m" }, A = { root: 8, q: "m" }, B = { root: 10, q: "" }, song = [E, A, B, E, A, B, { root: 6, q: "" }, { root: 11, q: "" }, A, E, { root: 11, q: "" }, A, B];
  assert.deepEqual(findKey(song.map((c, i) => ({ ...c, start: 2 * i, end: 2 * i + 2 }))), { tonic: 3, minor: true });
});

test("looked up lyrics are moved to where they were heard, and those of another song turned down", () => {
  const words = "amber boats carry seven lanterns over quiet water while morning gulls dance beyond tall harbour walls under copper clouds tonight".split(" ");
  const text = Array.from({ length: 10 }, (_, i) => `[00:${String(4 * i + 2).padStart(2, "0")}.00] ${words[2 * i]} ${words[2 * i + 1]} ${words[(2 * i + 7) % 20]}`).join("\n");
  const heard = parseLyrics(text).flatMap((l) => l.text.split(" ").map((w, i) => ({ w, t: l.t + 11 + 0.4 * i, e: l.t + 11.3 + 0.4 * i }))).filter((_, i) => i % 4 !== 1);
  assert.match(moved(text, heard, 45), /^\[00:13\.\d\d\] amber boats/);
  assert.equal(moved(text, heard, 45).split("\n").length, 8); // the last two come after the end
  assert.equal(moved(text, "zig fum bol tak rev mip dug hex vok nim pas lor".split(" ").map((w, i) => ({ w, t: 3 * i, e: 3 * i + 1 })), 45), null);
});

test("a line of a song can be in another language, when that is clear", () => {
  assert.equal(languageHere({ fr: 0.3, he: 0.65 }, "fr"), "he");
  assert.equal(languageHere({ fr: 0.3, en: 0.7 }, "fr"), "fr");
  assert.equal(languageHere({ fr: 0.05, en: 0.95 }, "fr"), "en");
  assert.ok(hears("cohere-large", "fr") && !hears("cohere-large", "he") && hears("hebrew", "he") && !hears("hebrew", "fr") && hears("whisper-small", "he"));
});

test("a chord just before a word belongs to that word, and a word dragged over an interlude doesn't take its chords", () => {
  const beats = Array.from({ length: 80 }, (_, i) => i / 2), at = (start) => ({ start, end: start + 1, root: 0, q: "", bass: 0 });
  const line = (t, e) => ({ words: [{ w: "one", t, e: t + 1 }, { w: "two", t: t + 1, e }] });
  const rows = buildSheet([line(2, 20), line(30, 32)], [at(2.85), at(10), at(12), at(14)], beats, 40);
  assert.deepEqual(rows[0].words.map((w) => w.c), [[], [0]]);
  assert.deepEqual(rows[1], { type: "inst", start: 10, end: 30, tail: [1, 2, 3] });
});

test("no chord is only believed when it is much likelier", () => {
  const heard = (quiet) => {
    const frames = 300, p = new Float32Array(frames * 100).fill(0.001);
    for (let t = 0; t < frames; t++) { const off = t > 100; p[t * 100] = off ? quiet : 0.01; p[t * 100 + 1] = off ? 1 - quiet : 0.98; p[t * 100 + 73] = off ? quiet : 0.01; p[t * 100 + 74] = off ? 1 - quiet : 0.98; for (const i of [86, 90, 94, 97]) p[t * 100 + i] = 0.95; }
    return decode(p, frames).map((s) => s.chord && s.chord.root).slice(1); // it always starts with no chord
  };
  assert.deepEqual(heard(0.7), [0]);
  assert.deepEqual(heard(0.999), [0, null]);
});

test("times follow a video that stalled", () => {
  const drift = [-0.5, -0.5, -0.4, -1.5, -1.5, 3, -1.5];
  assert.equal(shiftAt([], 5), null);
  assert.equal(shiftAt(drift, 0), -0.5);
  assert.equal(shiftAt(drift, 55), -1.5);
  assert.equal(shiftAt(drift, 500), -1.5);
  assert.ok(Math.abs(shiftAt(drift, 30) + 0.95) < 0.06);
});
