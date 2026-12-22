import test from "node:test";
import assert from "node:assert/strict";
import { decode, findKey, probabilities, snap } from "../src/analysis/chords.js";
import { align, parseLyrics, toLines } from "../src/analysis/lyrics.js";
import { buildSheet } from "../src/analysis/sheet.js";
import { trackBeats } from "../src/analysis/beats.js";
import { strumming } from "../src/analysis/strumming.js";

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
test("pieces cover every frame once", async () => {
  for (const frames of [5, 800, 801, 2345]) {
    const data = new Float32Array(frames * 252);
    for (let t = 0; t < frames; t++) data[t * 252] = t + 1;
    const out = await probabilities({ data, frames }, async (d, n) => Float32Array.from({ length: n * 100 }, (_, i) => d[Math.floor(i / 100) * 252]));
    for (let t = 0; t < frames; t++) assert.equal(out[t * 100], t + 1);
  }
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
  const changes = Array.from({ length: 16 }, (_, b) => 0.5 + b * 4 * beat), { bpm: got, beats } = trackBeats(y, sr, changes);
  assert.ok(Math.abs(got - bpm) < 1.5, `tempo ${got}`);
  assert.equal(strumming(y, sr, beats, changes).slots.map((s) => (s.hit ? s.dir : "-")).join(""), pattern);
  assert.equal(trackBeats(new Float32Array(sr * 6), sr).bpm, 100);
});
