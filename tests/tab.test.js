import test from "node:test";
import assert from "node:assert/strict";
import { hasChords, isTimed, layOut, tabChart } from "../src/chart.js";
import { fromBytes, toBytes } from "../src/share.js";
import { fit, hasTab, read } from "../src/tab/text.js";
import { writeTab } from "../src/tab/write.js";

const LINE = (n) => `${n}|--0--12--3--|-----5h7-----|--0--12--3--|-----5h7-----|`;
const TAB = `[Intro]\n    G        Cadd9         Em7/B\n${[..."eBGDAE"].map(LINE).join("\n")}\n\n[Verse 1]\nG       C/E\nsome words here\nRiff:\ne|---0---|\nB|--1----|\nG|-------|\nD|-------|\nA|-------|\nE|-------|\n  1 & 2 &`;

test("reading a pasted tab", () => {
  const b = read(TAB);
  assert.deepEqual(b.filter((x) => x.type !== "gap").map((x) => x.type), ["heading", "tab", "heading", "chords", "words", "heading", "tab"]);
  assert.equal(b[1].over.length, 1);
  assert.equal(b.at(-1).under.length, 1);
  assert.ok(hasTab(TAB) && !hasTab("just some - words\nand -- more") && !hasTab(""));
  assert.ok(hasTab("--0--1--\n--1--1--\n--0--2--\n--2--3--\n--3-----\n--------"));
});
test("fitting a tab to a narrow screen loses nothing", () => {
  const [, block] = read(TAB);
  for (const w of [24, 30, 40, 80]) {
    const parts = fit(block, w);
    for (const p of parts) for (const l of [...p.strings, ...p.over]) assert.ok(l.length <= w, `${w}: ${l.length}`);
    block.strings.forEach((s, i) => assert.equal(parts.map((p, k) => (k ? p.strings[i].slice(2) : p.strings[i])).join(""), s));
    assert.deepEqual(parts.flatMap((p) => p.over.join(" ").split(/\s+/)).filter(Boolean), ["G", "Cadd9", "Em7/B"]);
    for (const p of parts) assert.ok(p.strings.every((s) => !/^.\|2/.test(s)), "split 12");
  }
});
test("writing notes on the beat", () => {
  const chart = { beats: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4], strum: null, key: { tonic: 0, minor: false }, chords: [{ start: 0, end: 4, root: 0, q: "", bass: 0 }] };
  const text = writeTab([{ onset: 0.01, string: 5, fret: 3 }, { onset: 0.26, string: 3, fret: 0 }, { onset: 0.5, string: 1, fret: 12 }, { onset: 2.02, string: 6, fret: 0 }], chart).text.split("\n");
  assert.equal(text[0], "  C");
  assert.equal(text[1], "e|----12-----------|----------------|".replace("-----------|", "-----------|"));
  assert.equal(text[5], "A|3----------------|----------------|");
  assert.equal(text[6], "E|-----------------|0---------------|");
  assert.equal(writeTab([], chart).text, "");
});
test("a song that is only a tab, and sending tabs", () => {
  const song = { id: "3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90", title: "x", artist: "", youtube: null, chart: tabChart({ source: "pasted", text: TAB }) };
  assert.ok(!hasChords(song.chart) && !isTimed(song.chart));
  assert.deepEqual(layOut(song.chart).rows, []);
  assert.deepEqual(fromBytes(toBytes(song)).chart.tab, song.chart.tab);
  assert.throws(() => fromBytes(toBytes({ ...song, chart: { ...song.chart, tab: undefined } })));
});
