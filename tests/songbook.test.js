import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { gunzipSync } from "node:zlib";
import { bookChart, checkAgainst, isTimed, layOut } from "../src/chart.js";
import { fromBytes, QUALITIES, toBytes } from "../src/share.js";
import { PER_FILE, rank, read as readIndex } from "../src/songbook/book.js";
import { stanzas } from "../src/songbook/lay.js";
import { compare, parseChart, parseChord, plain, sameArtist } from "../src/songbook/match.js";
import { INTERVALS } from "../src/theory.js";

const read = (n) => gunzipSync(fs.readFileSync(new URL(`../public/songbook/${n}.bin`, import.meta.url))).toString().split("\n");
const SONG = { title: "A Song", artist: "Someone" }, TEXT = "<intro_1> G <verse_1> G D Emin7 C <chorus_1> C G D/Fs G <verse_2> G D Emin7 C <chorus_2> C G D/Fs G";
const at = (cs) => cs.map((c, i) => ({ ...c, start: i * 2, end: i * 2 + 2 }));
const chordsOf = (t) => parseChart(t).flatMap((p) => p.chords);

test("names", () => {
  assert.equal(plain("Wonderwall - Remastered"), plain("Wonderwall (Official Video)"));
  assert.equal(plain("Déjà Vu"), "dejavu");
  assert.ok(sameArtist("Bob Marley", "Bob Marley & The Wailers") && sameArtist("The Beatles", "Beatles") && sameArtist("Bruno Mars", "Lady Gaga, Bruno Mars"));
  assert.ok(!sameArtist("America", "Ed Sheeran") && !sameArtist("", "Oasis"));
});
test("database chord spellings", () => {
  const is = (t, root, q, bass = root) => assert.deepEqual(parseChord(t), { root, q, bass }, t);
  is("Asus4", 9, "sus4"); is("Assus4", 10, "sus4"); is("Fsmin7", 6, "m7"); is("Bb", 10, ""); is("D/Fs", 2, "", 6); is("Bbmin", 10, "m"); is("Eno3d", 4, "5"); is("Dadd13", 2, "6"); is("Cweird", 0, "");
  assert.deepEqual([...QUALITIES].sort(), Object.keys(INTERVALS).sort());
});
test("comparing charts", () => {
  const a = chordsOf(TEXT), up = a.map((c) => ({ ...c, root: (c.root + 3) % 12, bass: (c.bass + 3) % 12 }));
  assert.equal(compare(a, up).shift, 3);
  assert.ok(compare(a, up).fits);
  assert.ok(!compare(a, chordsOf("Emin B7 Emin Amin B7 Emin Fs B Fs B Emin A Amin B7")).fits);
});
test("a database chart is never presented as timed", () => {
  const c = bookChart(SONG, [{ checked: true, text: TEXT }], 0, "one two three four\nfive six\n\nchorus words here now\n\nmore verse words\n\nlast chorus words");
  assert.equal(isTimed(c), false);
  const { rows, timing } = layOut(c);
  assert.equal(timing, "hand");
  assert.deepEqual(rows.filter((r) => r.name).map((r) => r.name), ["Intro", "Verse 1", "Chorus 1", "Verse 2", "Chorus 2"]);
  assert.equal(rows.find((r) => r.name === "Chorus 1").words[0].w, "chorus");
  const used = rows.flatMap((r) => [...r.tail, ...(r.words || []).flatMap((w) => w.c)]);
  assert.deepEqual(used, c.chords.map((_, i) => i));
  const back = fromBytes(toBytes({ id: "3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90", title: "x", artist: "", youtube: null, chart: c })).chart;
  assert.equal(isTimed(back), false);
  assert.equal(back.book.checked, true);
  assert.deepEqual(layOut(back).rows, rows);
});
test("headings steer lyrics to the right section", () => {
  const text = "[Verse 1]\na b\nc d\n\n[Chorus]\nla la\n\n[Verse 2]\ne f\n\n[Chorus]\nla la la";
  assert.deepEqual(stanzas(text).map((s) => s.kind), ["verse", "chorus", "verse", "chorus"]);
  const rows = layOut(bookChart(SONG, [{ checked: true, text: TEXT }], 0, text)).rows;
  assert.equal(rows.find((r) => r.name === "Verse 2").words[0].w, "e");
  assert.doesNotThrow(() => layOut(bookChart(SONG, [{ checked: false, text: "C G Amin F C G Amin F" }], 0, "[Bridge]\nx\n[Solo]\ny\nz")));
});
test("checking a recording", () => {
  const texts = ["Bmin A Fs D Emin Bmin A Fs D Emin", TEXT], heard = at(chordsOf(TEXT).map((c, i) => ({ root: (c.root + 2) % 12, q: /^m/.test(c.q) ? "m" : i === 5 ? "7" : "", bass: (c.root + 2) % 12 })));
  const base = { chords: heard, duration: 40 }, good = checkAgainst(base, SONG, texts);
  assert.ok(good.book.agree > 0.9);
  assert.ok(good.chords.some((c) => c.q === "m7" && c.root === 6));
  good.chords.forEach((c, i) => { assert.equal(c.start, heard[i].start); assert.equal(c.root, heard[i].root); });
  const bad = checkAgainst(base, SONG, [texts[0]]);
  assert.equal(bad.book.agree, 0);
  assert.deepEqual(bad.chords, heard);
});
test("the packed database", () => {
  const list = read("index").map((l, i) => { const [title, artist, c] = l.split("\t"); return { at: i, title, artist, checked: c === "1", name: plain(title) }; });
  assert.ok(list.length > 40000 && list.every((s) => s.title && s.artist));
  const hit = rank(list, "Wonderwall", "Oasis")[0];
  assert.ok(hit.sure);
  assert.ok(rank(list, "Let It Be", "The Beatles")[0].checked);
  assert.ok(!rank(list, "Wonderwall", "Nobody Atall").some((s) => s.sure));
  assert.equal(rank(list, "", "Oasis").length, 0);
  const line = read(Math.floor(hit.at / PER_FILE))[hit.at % PER_FILE];
  assert.match(line, /^[+-].*Emin7 G Dsus4 A7sus4/);
  for (const n of [0, 100, 240]) for (const l of read(n)) for (const c of l.split("\t")) assert.ok(/^[+-]/.test(c) && parseChart(c.slice(1)).length, l.slice(0, 80));
});

test("the list is read in turns, and comes out whole", async () => {
  const lines = read("index").slice(0, 3000);
  let turns = 0;
  const timer = setInterval(() => turns++, 0), songs = await readIndex(lines, 0);
  clearInterval(timer);
  assert.ok(turns > 5, `${turns} turns`);
  assert.equal(songs.length, 3000);
  assert.ok(songs.every((s, i) => s.at === i && s.title === lines[i].split("\t")[0]));
});
