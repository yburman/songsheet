import test from "node:test";
import assert from "node:assert/strict";
import { isTimed, layOut } from "../src/chart.js";
import { fromBytes, toBytes } from "../src/share.js";
import { canFlip, chordPage, flip, pastedChart, readChord, readPaste } from "../src/songbook/pasted.js";
import { chordName } from "../src/theory.js";

const SHEET = "[Verse 1]\r\n     F              Bb/F       F\r\nAmazing Grace, how sweet the sound,\r\n                         C7\r\nthat saved a wretch like me.\r\n \r\n[Interlude]\r\nF  Bb  x2\r\n \r\n[Verse 2]\r\n       F\r\n'Twas grace that taught my heart to fear,\r\nand grace my fears relieved.\r\nX";
const WANT = "[Verse 1]\n[F]Amazing Grace, how [Bb/F]sweet the [F]sound,\nthat saved a wretch like [C7]me.\n\n[Interlude]\n[F] [Bb] [F] [Bb]\n\n[Verse 2]\n'Twas [F]grace that taught my heart to fear,\nand grace my fears relieved.";
const STRINGS = [..."eBGDAE"].map((s) => `${s}|--0--2--3--|`).join("\n");

test("links to chord pages", () => {
  const ug = chordPage("https://tabs.ultimate-guitar.com/tab/john-newton/amazing-grace-chords-66733");
  assert.deepEqual([ug.name, ug.artist, ug.title], ["Ultimate Guitar", "John Newton", "Amazing Grace"]);
  const he = chordPage("https://www.tab4u.com/tabs/songs/12_" + encodeURIComponent("שם_הזמר") + "_-_" + encodeURIComponent("שם_השיר") + ".html");
  assert.deepEqual([he.name, he.artist, he.title], ["Tab4U", "שם הזמר", "שם השיר"]);
  assert.equal(chordPage("http://example.com/x").link, "https://example.com/x");
  for (const t of ["amazing grace", "AC/DC", "https://youtu.be/abcdefghi_-", "https://www.youtube.com/watch?v=x", "javascript:alert(1)", "https://user:pw@example.com/a", ""]) assert.equal(chordPage(t), null, t);
});
test("chord names", () => {
  const all = { "G": "G", "F#m7/E": "F#m7/E", "Cmaj7": "Cmaj7", "CM7": "Cmaj7", "D(add2)": "Dadd9", "Bbsus": "A#sus4", "Amin": "Am", "B°": "Bdim", "G6/9": "G6", "A7b9": "A7", "E+": "Eaug", "Bm7b5": "Bm7b5", "G7sus4/D": "G7sus4/D" };
  for (const [from, to] of Object.entries(all)) assert.equal(chordName(readChord(from)), to, from);
  for (const t of ["Hello", "Add", "Bad", "Capo", "I"]) assert.equal(readChord(t), null, t);
});
test("chords over words", () => {
  assert.equal(readPaste(SHEET).text, WANT);
  assert.equal(readPaste(WANT).text, WANT);
});
test("a whole page, menus and comments included", () => {
  const page = `Tabs\nForum\nSearch\nAmazing Grace chords (ver 2) by John Newton\nKey: F\nCapo: 2nd fret\nTuning: E A D G B E\nChords\nF\nBb\nC7\n${SHEET}\nLast update: 2019\n\n${Array(20).fill("great song thanks\n12 likes\n").join("\n")}`;
  const got = readPaste(page);
  assert.deepEqual([got.title, got.artist], ["Amazing Grace", "John Newton"]);
  assert.equal(got.text, `{capo: 2}\n${WANT}`);
  const chart = pastedChart(got.text);
  assert.equal(chart.view.capo, 2);
  assert.equal(chart.chords[0].root, 7, "F shapes with the capo on 2 sound as G");
});
test("Hebrew: rows of chords run from the right", () => {
  const text = "פזמון:\n\n G      Am   C \nאחת שתיים שלוש  \n     D7 \nארבע חמש";
  const got = readPaste(text.replaceAll(" ", "\u00a0")).text;
  assert.equal(got, "[פזמון]\n\n[C]אחת [Am]שתיים [G]שלוש\n[D7]ארבע חמש");
  assert.ok(canFlip(got));
  assert.equal(flip(got).split("\n")[2].replace(/[^A-Gm7]/g, ""), "GAmC");
  assert.ok(!canFlip(WANT));
});
test("a line for every chord", () => {
  const got = readPaste("A\nE\nmazing\n Grace, how \nA\nsweet\n the \nE\nsound,\n\n That saved a wretch like \nB7\nme.\n\n I \nE\nonce\n was lost but \nA\nnow\n am \nE\nfound,").text;
  assert.equal(got, "A [E]mazing Grace, how [A]sweet the [E]sound,\nThat saved a wretch like [B7]me.\nI [E]once was lost but [A]now am [E]found,");
});
test("lists of chords, ChordPro, tabs, and text without chords", () => {
  assert.equal(readPaste("E♭\nB♭⁷\nGₘ\nA♭").text, "[Eb] [Bb7] [Gm] [Ab]");
  const pro = readPaste("{title: Amazing Grace}\n{artist: Newton}\n{soc}\n[G]Amazing [C]grace\nhow [G]sweet");
  assert.deepEqual([pro.title, pro.artist, pro.text], ["Amazing Grace", "Newton", "[Chorus]\n[G]Amazing [C]grace\nhow [G]sweet"]);
  const both = readPaste(`[Intro]\n  G    D\n${STRINGS}\n\n[Verse]\nG    D\nSome words`);
  assert.match(both.tab, /^\[Intro\]\n {2}G {4}D\ne\|--0/);
  assert.match(both.text, /\[Verse\]\n\[G\]Some \[D\]words$/);
  assert.equal(readPaste(STRINGS).text, "");
  assert.ok(readPaste(STRINGS).tab);
  assert.deepEqual(readPaste("just some words\nand more"), { title: "", artist: "", text: "", tab: "" });
});
test("the page and a sent copy show the same sheet", () => {
  const chart = pastedChart(`{capo: 2}\n${WANT}\n\n[Chorus x2]`, { link: "https://example.com/x", site: "example.com", title: "T", artist: "A" });
  assert.ok(!isTimed(chart));
  const { rows, timing } = layOut(chart);
  assert.equal(timing, "pasted");
  assert.deepEqual(rows.flatMap((r) => [...(r.words ?? []).flatMap((w) => w.c), ...r.tail]), chart.chords.map((_, i) => i));
  assert.deepEqual(rows.map((r) => r.name).filter(Boolean), ["Verse 1", "Interlude", "Verse 2"]);
  assert.match(chart.lyrics, /^\[Verse 1\]\nAmazing Grace, how sweet the sound,\n/);
  const song = { id: "3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90", title: "T", artist: "A", youtube: null, chart };
  assert.deepEqual(fromBytes(toBytes(song)).chart, chart);
  const tabbed = { ...song, chart: { ...chart, tab: { source: "pasted", text: STRINGS } } };
  assert.deepEqual(fromBytes(toBytes(tabbed)).chart, tabbed.chart);
  assert.throws(() => fromBytes(toBytes({ ...song, chart: { ...chart, book: { ...chart.book, text: "[G]no" } } })));
});
