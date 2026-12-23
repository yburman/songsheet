import test from "node:test";
import assert from "node:assert/strict";
import { recognize } from "../src/analysis/known.js";
import { improve, stateAmong, unlearn } from "../src/learn.js";

const said = (text, start = 0, each = 0.5) => text.split(" ").map((w, i) => ({ w, t: start + i * each, e: start + (i + 1) * each }));
const LYRICS = "[Verse]\nPaper lanterns drifting down the river\nCopper kettles singing in the rain\nEvery window keeps a little candle\nWaiting for the morning train";
const HEARD = "paper lantern drifting town the river couple kettle sinking in the rain every widow keeps a little candle wading for the morning drain";
const chords = [["C", 0, ""], ["Am", 9, "m"], ["F", 5, ""], ["G", 7, ""], ["Em", 4, "m"], ["Am", 9, "m"], ["Dm", 2, "m"], ["G", 7, ""]].map(([, root, q], i) => ({ start: i * 2, end: i * 2 + 2, root, q, bass: root }));
const chart = (more) => ({ duration: 30, bpm: 100, beats: [], chords, key: { tonic: 0, minor: false }, strum: null, heard: [], wordsFailed: false, lyrics: "", offset: 0, view: { capo: 2 }, ...more });
const song = (id, more, about) => ({ id, title: `Song ${id}`, artist: "", youtube: null, updated: 5, chart: chart(more), ...about });
const run = async (s, all) => improve(s, all, async (h, k) => recognize(h, k));
const text = (c) => c.heard.map((w) => w.w).join(" ");

test("pasted words teach a song that was only heard, under any name", async () => {
  const a = song("a", { lyrics: LYRICS }), b = song("b", { heard: said(HEARD), model: "cohere" }), next = await run(b, [a, b]);
  assert.equal(text(next.chart).toLowerCase(), LYRICS.split("\n").slice(1).join(" ").toLowerCase());
  assert.equal(next.chart.learned.words.id, "a");
  assert.equal(text(next.chart.raw), HEARD);
  assert.deepEqual(next.chart.view, b.chart.view);
  assert.equal(await run(next, [a, next]), null); // nothing new the second time
  const all = [a, next];
  assert.equal(stateAmong(all)(next), stateAmong(all)(structuredClone(next)));
});
test("lyrics the person wrote are never changed, and teaching stops when turned down", async () => {
  const a = song("a", { lyrics: LYRICS }), mine = song("b", { heard: said(HEARD), lyrics: "my own words here" });
  assert.equal(await run(mine, [a, mine]), null);
  const b = song("b", { heard: said(HEARD) }), next = await run(b, [a, b]), back = { ...next, chart: unlearn(next.chart) };
  assert.equal(text(back.chart), HEARD);
  assert.equal(await run(back, [a, back]), null);
});
test("a correction in the first song reaches the second, and removing the first changes nothing", async () => {
  const a = song("a", { lyrics: LYRICS }), b = song("b", { heard: said(HEARD) }), next = await run(b, [a, b]);
  const fixed = song("a", { lyrics: LYRICS.replace("candle", "candles") }), again = await run(next, [fixed, next]);
  assert.match(text(again.chart), /candles/);
  assert.equal(text(again.chart.raw), HEARD);
  assert.equal(await run(next, [next]), null);
});
test("another song, or a few shared words, teach nothing", async () => {
  const a = song("a", { lyrics: LYRICS });
  for (const other of ["yellow tractors rolling over mountains while my brother sleeps beneath the pine trees and nobody remembers where we parked", `every window keeps a little candle ${"yellow tractors rolling over mountains while my brother sleeps beneath the pine and nobody remembers where we parked".repeat(2)}`, "la ".repeat(40).trim()]) {
    const b = song("b", { heard: said(other) });
    assert.equal(await run(b, [a, b]), null);
  }
});
test("Hebrew is recognized by sound, and written without vowel marks", async () => {
  const a = song("a", { lyrics: "סַפָּן זָקֵן מֵבִיא תַּפּוּזִים מִן הַנָּמָל\nיַלְדָּה קְטַנָּה סוֹפֶרֶת כּוֹכָבִים עַל הַגָּג" });
  const b = song("b", { heard: said("ספן זכן מביא תפוסים מן הנמל ילדה כתנה סופרת קוכבים על הגג") }), next = await run(b, [a, b]);
  assert.match(text(next.chart), /תפוזים מן הנמל/);
  assert.doesNotMatch(text(next.chart), /[\u0591-\u05c7]/);
});
test("chords from a website name the chords of a recording of the same song", async () => {
  const full = chords.map((c, i) => (i === 3 ? { ...c, q: "7" } : c)), about = { title: "Lanterns", artist: "The Kettles" };
  const site = song("a", { chords: full, book: { agree: null, source: "example.com", title: "Lanterns", artist: "The Kettles", sections: [] } }, about), rec = song("b", {}, about);
  const next = await run(rec, [site, rec]);
  assert.equal(next.chart.chords[3].q, "7");
  assert.equal(next.chart.chords[3].start, 6);
  assert.equal(next.chart.book.site, "example.com");
  assert.equal(await run(site, [site, next]), null);
  assert.equal(unlearn(next.chart).book, undefined);
  assert.equal(await run(song("c", {}), [site]), null); // another name
});
test("a chart without words gets them from the same song", async () => {
  const about = { title: "Lanterns", artist: "Kettles" }, a = song("a", { lyrics: LYRICS }, about), b = song("b", { book: { agree: null, sections: [] } }, about), next = await run(b, [a, b]);
  assert.equal(next.chart.lyrics, LYRICS);
  assert.equal(await run(song("c", { heard: said(HEARD) }), [next]), null); // borrowed words are not passed on as if a person wrote them
  assert.equal(unlearn(next.chart).lyrics, "");
});
