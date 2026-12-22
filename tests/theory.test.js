import test from "node:test";
import assert from "node:assert/strict";
import { INTERVALS, STRINGS, voicings, shape, chordName, simplify, easiestCapo, speller, keyName, fingers } from "../src/theory.js";
const mod = (n) => ((n % 12) + 12) % 12;
const pcs = (v) => v.map((f, s) => (f < 0 ? null : mod(STRINGS[s] + f))).filter((x) => x !== null);

test("every fingering contains only chord notes, the root or bass is lowest, and it fits a hand", () => {
  for (const q of Object.keys(INTERVALS)) for (let root = 0; root < 12; root++) {
    const basses = new Set([root]);
    if (q === "") [4, 7, 10, 2].forEach((d) => basses.add(mod(root + d)));
    if (q === "m") [3, 7, 10, 2].forEach((d) => basses.add(mod(root + d)));
    for (const bass of basses) for (const simple of [false, true]) {
      const c = { root, q, bass }, name = chordName(c), list = voicings(c, simple);
      assert.ok(list.length, `${name} has no fingering`);
      const tones = new Set(INTERVALS[q].map((i) => mod(root + i)));
      list.forEach((v, n) => {
        const got = pcs(v), where = `${name} ${v}`;
        for (const p of got) assert.ok(tones.has(p) || p === bass, `${where}: wrong note ${p}`);
        const third = INTERVALS[q].find((i) => i >= 2 && i <= 5 && !(q === "11" && i !== 4) && !(["9", "13", "maj9", "m9"].includes(q) && i === 2));
        if (q !== "5") assert.ok(got.includes(mod(root + third)), `${where}: no third`);
        assert.ok(got.includes(root), `${where}: no root`);
        assert.ok(fingers(v) <= 4, `${where}: ${fingers(v)} fingers`);
        const fretted = v.filter((f) => f > 0);
        assert.ok(Math.max(...fretted) - Math.min(...fretted) <= 3, `${where}: stretch`);
        assert.ok(Math.max(...v) <= 15, `${where}: too high`);
        const small = v[0] < 0 && v[1] < 0;
        if (!small || bass !== root) assert.equal(got[0], bass, `${where}: bass`);
      });
    }
  }
});
test("capo shapes sound like the original chord", () => {
  for (let capo = 0; capo < 12; capo++) for (let root = 0; root < 12; root++) {
    const s = shape({ root, q: "m7", bass: mod(root + 3) }, capo, false);
    assert.equal(mod(s.root + capo), root);
    assert.equal(mod(s.bass + capo), mod(root + 3));
  }
  assert.equal(chordName(shape({ root: 11, q: "m", bass: 11 }, 2, false)), "Am");
});
test("simplify", () => {
  const s = (q) => simplify({ root: 0, q, bass: 4 });
  assert.deepEqual(s("maj9"), { root: 0, q: "", bass: 0 });
  assert.equal(s("m7").q, "m"); assert.equal(s("7sus4").q, ""); assert.equal(s("m7b5").q, "dim");
});
test("easiest capo and key names", () => {
  const song = (r) => r.map(([root, q], i) => ({ root, q, bass: root, start: i, end: i + 1 }));
  assert.equal(easiestCapo(song([[7, ""], [2, ""], [4, "m"], [0, ""]]), false), 0);
  const fret = easiestCapo(song([[8, ""], [3, ""], [5, "m"], [1, ""]]), false); // Ab Eb Fm Db
  assert.equal(fret, 1);
  assert.equal(keyName({ tonic: 5, minor: false }), "F major");
  const inC = speller({ tonic: 0, minor: false }), inE = speller({ tonic: 4, minor: false });
  assert.equal(chordName({ root: 10, q: "", bass: 10 }, inC), "Bb");
  assert.equal(chordName({ root: 9, q: "", bass: 1 }, inC), "A/C#");
  assert.equal(chordName({ root: 1, q: "m", bass: 1 }, inE), "C#m");
  assert.equal(chordName({ root: 10, q: "", bass: 10 }, speller({ tonic: 2, minor: true })), "Bb");
});
