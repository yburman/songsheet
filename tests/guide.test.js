import test from "node:test";
import assert from "node:assert/strict";
import { followSheet, layOut, unfollow } from "../src/chart.js";
import { spans } from "../src/songbook/guide.js";
import { readPaste, readSheet } from "../src/songbook/pasted.js";

// A made-up recording: an intro, a verse, a chorus, the verse again, a solo and the chorus, two half steps below the sheet.
const SHEET = "[Verse]\n[Am]Baruch ata [Dm]melech haolam\n[G]Shalom rav [C]al yisrael\n[Chorus]\n[F]Hava nagila [G]venismecha\n[Em]Uru achim [Am]belev sameach";
const NOTES = { A: 7, D: 0, G: 5, C: 10, F: 3, E: 2 }; // two below
const chord = (n) => ({ root: NOTES[n[0]], q: n.slice(1), bass: NOTES[n[0]] });
const VERSE = [["Am", "ברוך אתה"], ["Dm", "מלך העולם"], ["G", "שלום רב"], ["C", "על ישראל"]], CHORUS = [["F", "הבה נגילה"], ["G", "ונשמחה"], ["Em", "עורו אחים"], ["Am", "בלב שמח"]];
const SONG = [["Am", ""], ["Am", ""], ...VERSE, ...CHORUS, ...VERSE, ["Dm", ""], ["E7", ""], ["Dm", ""], ["E7", ""], ...CHORUS];
function recording(song) {
  const chords = song.map(([c], i) => ({ start: 4 * i, end: 4 * i + 4, ...chord(c) }));
  const heard = song.flatMap(([, text], i) => text.split(" ").filter(Boolean).map((w, k) => ({ w, t: 4 * i + 0.2 + 1.5 * k, e: 4 * i + 1.4 + 1.5 * k })));
  return { duration: 4 * song.length, bpm: 60, beats: Array.from({ length: 4 * song.length }, (_, i) => i), chords, key: { tonic: 7, minor: true }, strum: null, heard, wordsFailed: false, lyrics: "", offset: 0, view: { capo: 5, shift: 0, simple: true } };
}

test("a pasted sheet follows a recording in another key, with its chorus sung twice", () => {
  const song = recording(SONG), next = followSheet(song, SHEET);
  assert.equal(next.guided.up, -2);
  assert.ok(next.guided.sure);
  assert.deepEqual([next.view.capo, next.view.shift, next.view.simple], [0, 2, false]);
  assert.equal(next.lyrics.split("\n").filter((l) => l === "Hava nagila venismecha").length, 2);
  for (const c of song.chords) { const mid = c.start + 2, now = next.chords.find((x) => x.start <= mid && mid < x.end); assert.deepEqual([now.root, now.q], [c.root, c.q], `at ${mid}`); }
  const { rows, timing } = layOut(next), chorus = rows.find((r) => r.words?.[0].w === "Hava");
  assert.equal(timing, "words");
  assert.ok(Math.abs(chorus.start - 24) < 1.5, `the chorus starts at ${chorus.start}`);
});
test("the sheet's chord is used where something else was heard, and it can be undone", () => {
  const song = recording(SONG);
  song.chords[3] = { ...song.chords[3], q: "" }; // D for Dm
  const next = followSheet(song, SHEET);
  assert.equal(next.chords.find((c) => c.start <= 14 && c.end > 14).q, "m");
  assert.deepEqual(unfollow(next), song);
  assert.deepEqual(unfollow(followSheet(next, SHEET)), song);
});
test("a capo in the sheet counts, and written lyrics stay", () => {
  const song = { ...recording(SONG), lyrics: SONG.map((s) => s[1]).filter(Boolean).join("\n") }, next = followSheet(song, `{capo: 3}\n${SHEET}`);
  assert.deepEqual([next.view.capo, next.guided.up], [3, -5]);
  assert.equal(next.lyrics, song.lyrics);
  assert.equal(next.heard, song.heard);
});
test("other words are doubted, and other chords refused", () => {
  const song = recording(SONG), other = SHEET.replace(/\][^\n[]+/g, "] doobie woozy pepper");
  assert.ok(!followSheet(song, other)?.guided.sure);
  assert.equal(followSheet(song, "[C#dim]One [F#aug]two\n[Bdim]three [Gaug]four"), null);
  assert.equal(followSheet({ ...song, beats: [] }, SHEET), null);
});
test("chords on one word and at the end of a line", () => {
  const { spans: s } = spans(readSheet(readPaste("[G]One two [C]\n[D][G]three").text));
  assert.deepEqual(s.map((x) => [x.words.join(" "), x.first, x.last]), [["One two", true, false], ["", false, true], ["three", true, false], ["", false, true]]);
});
