import test from "node:test";
import assert from "node:assert/strict";
import { INTERVALS, STRINGS, voicings, shape, chordName, simplify, easier, fingerings, shared, effort, capoOptions, speller, keyName, fingers } from "../src/theory.js";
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
  const best = (r) => capoOptions(song(r), false), frets = (r) => best(r).filter((o) => o.close).map((o) => o.capo);
  assert.deepEqual(frets([[7, ""], [2, ""], [4, "m"], [0, ""]]), [0]); // G D Em C
  assert.deepEqual(frets([[8, ""], [3, ""], [5, "m"], [1, ""]]), [1]); // Ab Eb Fm Db
  assert.deepEqual(frets([[10, ""], [5, ""], [7, "m"], [3, ""]]), [3]); // Bb F Gm Eb
  assert.deepEqual(frets([[11, ""], [6, ""], [8, "m"], [4, ""]]), [4]); // B F# G#m E
  assert.equal(best([[5, ""], [2, "m"], [10, ""]])[0].capo, 3); // F Dm Bb
  // Eb Bb Cm Ab: D A Bm G and C G Am F have one barre chord each, so neither may be called the easiest alone.
  const tied = frets([[3, ""], [10, ""], [0, "m"], [8, ""]]);
  assert.ok(tied.includes(1) && tied.includes(3), String(tied));
  // The same with G7 and Fm added: capo 3 needs fewer barre chords than capo 1, so capo 3 leads.
  const longer = [[3, ""], [10, ""], [0, "m"], [8, ""], [3, ""], [10, ""], [0, "m"], [8, ""], [7, "7"], [5, "m"]];
  assert.equal(best(longer)[0].capo, 3);
  assert.deepEqual(best([[8, ""], [3, ""], [5, "m"], [1, ""]])[0].shapes.map((s) => chordName(s)), ["G", "D", "Em", "C"]);
  assert.deepEqual(best([[5, ""], [2, "m"], [10, ""]])[0].barres, 1); // D Bm G
  assert.equal(keyName({ tonic: 5, minor: false }), "F major");
  const inC = speller({ tonic: 0, minor: false }), inE = speller({ tonic: 4, minor: false });
  assert.equal(chordName({ root: 10, q: "", bass: 10 }, inC), "Bb");
  assert.equal(chordName({ root: 9, q: "", bass: 1 }, inC), "A/C#");
  assert.equal(chordName({ root: 1, q: "m", bass: 1 }, inE), "C#m");
  assert.equal(chordName({ root: 10, q: "", bass: 10 }, speller({ tonic: 2, minor: true })), "Bb");
});
test("easier chords for awkward ones", () => {
  const at = (root, q, bass = root) => ({ root, q, bass }), name = (...a) => { const e = easier(...a); return e && chordName(e); };
  assert.equal(name(at(11, "dim")), "G7");
  assert.equal(name(at(11, "m7b5")), "Dm");
  assert.equal(name(at(8, "dim7"), [9]), "E7"); // G#dim7 going to Am
  assert.equal(name(at(1, "dim7"), [2]), "A7"); // C#dim7 going to Dm
  assert.equal(name(at(0, "aug")), "C");
  for (const q of ["", "m"]) for (let r = 0; r < 12; r++) assert.equal(easier(at(r, q)), null);
  for (const s of [at(7, "7"), at(9, "m7"), at(0, "maj7"), at(0, "add9"), at(7, "", 11), at(2, "", 6)]) assert.equal(easier(s), null, chordName(s));
  for (const q of ["dim", "dim7", "m7b5", "aug"]) for (let r = 0; r < 12; r++) {
    const s = at(r, q), e = easier(s);
    if (q === "m7b5" && !e) continue; // for a few, the stand-in would be a full barre chord, which is no easier
    assert.ok(e && shared(s, e) >= INTERVALS[q].length - 1, `${chordName(s)}: ${e && chordName(e)}`);
    assert.ok(voicings(e)[0].includes(0), `${chordName(s)}: ${chordName(e)} has no open string`);
  }
});
test("easier chords in a song", () => {
  const song = [[0, ""], [9, "dim7"], [7, ""], [9, "m7"]].map(([root, q], i) => ({ root, q, bass: root, start: i, end: i + 1 }));
  const names = (...a) => fingerings(song, ...a).map((f) => chordName(f.s));
  assert.deepEqual(names(0, false), ["C", "Adim7", "G", "Am7"]);
  assert.equal(chordName(fingerings(song, 0, false)[1].easier), "D7");
  assert.deepEqual(names(0, false, ["Adim7"]), ["C", "D7", "G", "Am7"]);
  assert.deepEqual(names(0, true), ["C", "D7", "G", "Am"]);
  assert.equal(chordName(fingerings(song, 0, true)[1].instead), "Adim7");
});
