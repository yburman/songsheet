import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { gunzipSync } from "node:zlib";
import { bookChart, chartOf, checkAgainst, isPaced, isTimed, layOut, withLyrics } from "../src/chart.js";
import { fromBytes, QUALITIES, toBytes } from "../src/share.js";
import { match, PER_FILE, rank, read as readIndex, readSong } from "../src/songbook/book.js";
import { inVerses, steadyTimes } from "../src/data/lrclib.js";
import { stanzas } from "../src/songbook/lay.js";
import { compare, parseChart, parseChord, plain, sameArtist } from "../src/songbook/match.js";
import { suggest } from "../src/analysis/suggest.js";
import { harte } from "../tools/harte.js";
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
  const list = read("index").map((l, i) => { const [title, artist, c] = l.split("\t"); return { at: i, title, artist, checked: c !== "0", real: c > "1", whole: c === "3", name: plain(title) }; });
  assert.ok(list.length > 60000 && list.every((s) => s.title && s.artist));
  const hit = rank(list, "Wonderwall", "Oasis")[0];
  assert.ok(hit.sure);
  assert.ok(rank(list, "Let It Be", "The Beatles")[0].checked);
  assert.ok(!rank(list, "Wonderwall", "Nobody Atall").some((s) => s.sure));
  assert.equal(rank(list, "", "Oasis").length, 0);
  const line = read(Math.floor(hit.at / PER_FILE))[hit.at % PER_FILE];
  assert.deepEqual(readSong(line).real.chords.slice(0, 4).map(([, root, q]) => `${root}${q}`), ["6m7", "9", "4sus4", "117sus4"]);
  for (const n of [10, 100, 240]) for (const l of read(n)) {
    const { videos, charts } = readSong(l);
    assert.ok(videos.every((v) => /^[\w-]{11}$/.test(v)) && charts.length, l.slice(0, 80));
    for (const c of charts) assert.ok(parseChart(c.text).length, l.slice(0, 80));
  }
  assert.ok([0, 1, 2].flatMap(read).filter((l) => readSong(l).videos.length).length > 100);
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

test("lyrics with times give the lines of a database chart real times, and the chords none", () => {
  const sung = "[00:10.00]one two\n[00:14.00]three four\n\n[00:20.00]la la la\n[00:24.00]oh oh\n\n[00:40.00]five six\n[00:44.00]seven\n\n[00:50.00]la la la\n[00:54.00]oh oh";
  const c = bookChart(SONG, [{ checked: true, text: TEXT }], 0, sung, 70), { rows, timing } = layOut(c), lines = rows.filter((r) => r.words);
  assert.ok(isPaced(c) && !isTimed(c));
  assert.equal(timing, "paced");
  assert.equal(c.duration, 70);
  assert.deepEqual(lines.map((r) => r.start), [10, 14, 20, 24, 40, 44, 50, 54]);
  assert.deepEqual(lines.filter((r) => r.name).map((r) => r.name), ["Verse 1", "Chorus 1", "Verse 2", "Chorus 2"]);
  assert.equal(rows[0].name, "Intro");
  assert.ok(rows[0].start === 0 && rows.every((r, i) => r.end === (rows[i + 1]?.start ?? 70) && r.end >= r.start));
  const back = fromBytes(toBytes({ id: "3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90", title: "x", artist: "", youtube: null, chart: c })).chart;
  assert.deepEqual(layOut(back), { rows, timing });
  const plainer = withLyrics(c, "one two\nthree");
  assert.ok(!isPaced(plainer) && plainer.duration !== 70);
  assert.equal(withLyrics(c, "[00:10.00]one\n[01:40.00]two").duration, 108);
});
test("a chorus finds the chorus, also when the chart leaves out a verse", () => {
  const text = "a b\nc d\n\nla la la\noh oh\n\ne f\ng h\n\ni j\nk l\n\nla la la\noh oh", rows = layOut(bookChart(SONG, [{ checked: true, text: TEXT }], 0, text)).rows, part = {};
  let name = "";
  for (const r of rows) { name = r.name || name; if (r.words) (part[name] ??= []).push(r.words.map((w) => w.w).join(" ")); }
  assert.deepEqual(part, { "Verse 1": ["a b", "c d"], "Chorus 1": ["la la la", "oh oh"], "Verse 2": ["e f", "g h", "i j", "k l"], "Chorus 2": ["la la la", "oh oh"] });
});
test("one line with several times, and one long block", () => {
  assert.deepEqual(stanzas("[00:05.00]a\n[00:09.00][00:01.00]b"), [{ kind: "", lines: ["b", "a", "b"], times: [1, 5, 9] }]);
  const block = Array.from({ length: 24 }, (_, i) => `line ${i}`).join("\n");
  assert.ok(layOut(bookChart(SONG, [{ checked: true, text: TEXT }], 0, block)).rows.filter((r) => r.words && r.name).length > 1);
});
test("verses of looked up lyrics end where the text without times has them end", () => {
  assert.equal(inVerses("[00:01.00] One\n[00:02.00] Two\n[00:03.00] Three", "One\ntwo\n\nThree!"), "[00:01.00] One\n[00:02.00] Two\n\n[00:03.00] Three");
  assert.equal(inVerses("[00:01.00] One\n[00:02.00] Two", "something else"), "[00:01.00] One\n[00:02.00] Two");
});
test("finding songs by any words", () => {
  const songs = [{ title: "Let Her Down", artist: "X" }, { title: "Let Her Go", artist: "Passenger" }, { title: "Let Her Go", artist: "Mac" }, { title: "Don't Stop", artist: "Beyoncé" }, { title: "ירושלים של זהב", artist: "" }], names = (t) => match(songs, t).map((s) => `${s.title}, ${s.artist}`);
  assert.deepEqual(names("let her go"), ["Let Her Go, Passenger", "Let Her Go, Mac"]);
  assert.deepEqual(names("passenger let"), ["Let Her Go, Passenger"]);
  assert.deepEqual(names("let her go by passenger"), ["Let Her Go, Passenger"]);
  assert.deepEqual(names("dont beyonce"), ["Don't Stop, Beyoncé"]);
  assert.deepEqual(names("ירושלים"), ["ירושלים של זהב, "]);
  assert.deepEqual([names("a"), names("nothing here")], [[], []]);
});

test("careless times aren't used, and verses that run together are cut where a chorus comes back", () => {
  assert.ok(steadyTimes("[00:01.00] a\n[00:04.00] b\n[00:08.00] c") && !steadyTimes("[00:01.00] a\n[00:01.20] b\n[00:01.50] c\n[00:09.00] d") && !steadyTimes(null));
  const verse = (n) => Array.from({ length: 4 }, (_, i) => `words ${n} and ${i}`).join("\n"), chorus = "la la la\noh oh oh", part = {};
  let name = "";
  for (const r of layOut(bookChart(SONG, [{ checked: true, text: TEXT }], 0, [verse(1), chorus, verse(2), chorus].join("\n"))).rows) { name = r.name || name; if (r.words) part[name] = (part[name] ?? 0) + 1; }
  assert.deepEqual(part, { "Verse 1": 4, "Chorus 1": 2, "Verse 2": 4, "Chorus 2": 2 });
});

test("complete songs: chords with real times, in order, inside the recording", () => {
  const index = read("index").map((l) => l.split("\t")), real = index.filter(([, , mark]) => mark > "1");
  assert.ok(real.length > 850 && index.slice(0, real.length).every(([, , mark]) => mark > "1"));
  let n = 0;
  for (let k = 0; k * PER_FILE < real.length; k++) for (const [i, l] of read(k).entries()) {
    if (k * PER_FILE + i >= real.length) break;
    const song = readSong(l), chart = chartOf({ title: "A", artist: "B" }, song), where = index[k * PER_FILE + i].join(", ");
    assert.ok(song.real.words > 0 && isTimed(chart) && (real[k * PER_FILE + i][2] === "2" || song.videos.length), where);
    chart.chords.forEach((c, j) => assert.ok(c.end > c.start && c.end <= chart.duration + 0.02 && (!j || c.start >= chart.chords[j - 1].end - 0.02) && QUALITIES.includes(c.q) && c.root < 12 && c.bass < 12, `${where} ${j}`));
    n++;
  }
  assert.equal(n, real.length);
});

const REAL = { by: "McGill Billboard", words: 5, seconds: 16, sung: true, meter: 4, even: true, eighths: false, beats: [100, ...Array(28).fill(50)], chords: [[100, 7, "", 7, 200], [200, 0, "", 0, 400], [400, 2, "7", 6, 200]] };
test("a song with real times: chords go over the line that is sung then, and it survives being sent", async () => {
  const chart = chartOf(SONG, { real: REAL }, "[00:03.00] one two three four\n[00:07.00] five six");
  assert.deepEqual(chart.chords.map((c) => [c.root, c.start, c.end]), [[7, 1, 3], [0, 3, 7], [2, 7, 9]]);
  const { rows, timing } = layOut(chart);
  assert.equal(timing, "lines");
  assert.deepEqual(rows.filter((r) => r.words).map((r) => [r.start, r.words[0].c]), [[3, [1]], [7, [2]]]);
  const sent = fromBytes(toBytes({ id: "00000000-0000-4000-8000-000000000000", title: "A", artist: "B", youtube: null, chart })).chart;
  assert.deepEqual(sent.book, { agree: 1, title: "A Song", artist: "Someone", sections: [], real: { by: "McGill Billboard", words: 0, sung: true } });
  assert.equal(sent.strum, null, "a suggestion is never sent as if it was heard");
});

test("strumming is suggested from the meter and tempo, and never in place of what was heard", () => {
  const real = chartOf(SONG, { real: REAL }), plainOne = chartOf(SONG, { charts: [{ checked: true, text: TEXT }], tempo: 170, meter: 3 });
  const said = (s) => s.slots.map((x) => (x.hit ? x.dir : "-")).join("");
  assert.equal(said(suggest(real)), "D-DU-UDU");
  assert.ok(suggest(real).steady && !suggest(plainOne).steady);
  assert.equal(said(suggest(plainOne)), "D-DUDU");
  assert.equal(suggest({ ...real, strum: { slots: [] } }), null);
  assert.equal(suggest(chartOf(SONG, { charts: [{ checked: true, text: TEXT }] })), null, "without a tempo there is nothing to go by");
});

test("the researchers' chord names", () => {
  assert.deepEqual(["Bb:min7/5", "C:maj/3", "F#:sus4(b7)", "N", "G:hdim7", "D/b7", "A:(1,5)"].map(harte), [[10, "m7", 5], [0, "", 4], [6, "7sus4", 6], null, [7, "m7b5", 7], [2, "", 0], [9, "5", 9]]);
});
