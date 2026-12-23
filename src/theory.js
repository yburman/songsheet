// Chord names, capo maths, simplifying and guitar fingerings. No page code here.
const SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const FLAT_KEYS = new Set([5, 10, 3, 8, 1]);
export const STRINGS = [4, 9, 2, 7, 11, 4]; // pitch classes, low E to high E
const mod = (n) => ((n % 12) + 12) % 12;

export const INTERVALS = {
  "": [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10],
  dim: [0, 3, 6], aug: [0, 4, 8], sus2: [0, 2, 7], sus4: [0, 5, 7], "7sus4": [0, 5, 7, 10],
  9: [0, 2, 4, 7, 10], maj9: [0, 2, 4, 7, 11], m9: [0, 2, 3, 7, 10], 11: [0, 2, 4, 5, 7, 10],
  13: [0, 2, 4, 7, 9, 10], dim7: [0, 3, 6, 9], m7b5: [0, 3, 6, 10],
  // These appear only in the chord database.
  add9: [0, 2, 4, 7], 5: [0, 7], 6: [0, 4, 7, 9], m6: [0, 3, 7, 9], add11: [0, 4, 5, 7], m11: [0, 3, 5, 7, 10], madd9: [0, 2, 3, 7], mmaj7: [0, 3, 7, 11],
};
// Tones that may be left out when a hand runs out of fingers.
const OPTIONAL = { 7: [7], maj7: [7], m7: [7], "7sus4": [7], 9: [7], maj9: [7], m9: [7], 11: [2, 4, 7], 13: [2, 7], 6: [7], m6: [7], m11: [7] };

const majorTonic = (key, capo) => mod(key.tonic + (key.minor ? 3 : 0) - capo);

/** How to spell each note in a key: borrowed chords in C are Eb and Bb, not D# and A#. */
export function speller(key, capo = 0) {
  const tonic = majorTonic(key, capo), flatKey = FLAT_KEYS.has(tonic);
  return (pc) => (flatKey || [1, 3, 8, 10].includes(mod(pc - tonic)) ? FLAT : SHARP)[mod(pc)];
}
export const keyName = (key, capo = 0) =>
  speller(key, capo)(key.tonic - capo) + (key.minor ? " minor" : " major");

const SIMPLE = { "": "", m: "m", m7: "m", m9: "m", m6: "m", m11: "m", madd9: "m", mmaj7: "m", dim: "dim", dim7: "dim", m7b5: "dim" };
export const simplify = (c) => ({ ...c, q: SIMPLE[c.q] ?? "", bass: c.root });

/** The shape to finger for a sounding chord with the capo on a fret. */
export function shape(chord, capo, simple) {
  const c = simple ? simplify(chord) : chord;
  return { q: c.q, root: mod(c.root - capo), bass: mod(c.bass - capo) };
}
const sharps = (pc) => SHARP[mod(pc)];
export function chordName(c, spell = sharps) {
  const root = spell(c.root);
  if (c.bass === c.root) return root + c.q;
  // A major third is always a sharp above a natural or sharp root: A/C#, D/F#.
  const third = mod(c.bass - c.root) === 4;
  return root + c.q + "/" + (third && !root.includes("b") ? sharps(c.bass) : spell(c.bass));
}
const id = (c) => chordName(c);
export const same = (a, b) => a && b && a.root === b.root && a.q === b.q && a.bass === b.bass;

const parse = (s) => s.split(" ").map((f) => (f === "x" ? -1 : +f));
const OPEN = Object.fromEntries(Object.entries({
  C: "x 3 2 0 1 0", D: "x x 0 2 3 2", E: "0 2 2 1 0 0", G: "3 2 0 0 0 3", A: "x 0 2 2 2 0",
  Am: "x 0 2 2 1 0", Em: "0 2 2 0 0 0", Dm: "x x 0 2 3 1",
  C7: "x 3 2 3 1 0", D7: "x x 0 2 1 2", E7: "0 2 0 1 0 0", G7: "3 2 0 0 0 1", A7: "x 0 2 0 2 0", B7: "x 2 1 2 0 2",
  Cmaj7: "x 3 2 0 0 0", Dmaj7: "x x 0 2 2 2", Emaj7: "0 2 1 1 0 0", Fmaj7: "x x 3 2 1 0", Gmaj7: "3 2 0 0 0 2",
  Amaj7: "x 0 2 1 2 0", Am7: "x 0 2 0 1 0", Em7: "0 2 2 0 3 0", Dm7: "x x 0 2 1 1",
  Dsus2: "x x 0 2 3 0", Dsus4: "x x 0 2 3 3", Asus2: "x 0 2 2 0 0", Asus4: "x 0 2 2 3 0", Esus4: "0 2 2 2 0 0",
  Csus2: "x 3 0 0 1 3", Csus4: "x 3 3 0 1 1", Gsus4: "3 3 0 0 1 3", Gsus2: "3 0 0 0 3 3",
  A7sus4: "x 0 2 0 3 0", D7sus4: "x x 0 2 1 3", E7sus4: "0 2 0 2 0 0",
  Cadd9: "x 3 2 0 3 0", Gadd9: "3 x 0 2 0 3", E5: "0 2 2 x x x", A5: "x 0 2 2 x x", D5: "x x 0 2 3 x", G5: "3 x 0 0 3 3", Am6: "x 0 2 2 1 2", D6: "x x 0 2 0 2", G6: "3 2 0 0 0 0", E6: "0 2 2 1 2 0", A6: "x 0 2 2 2 2", C6: "x 3 2 2 1 0",
  "G/B": "x 2 0 0 3 3", "D/F#": "2 0 0 2 3 2", "C/E": "0 3 2 0 1 0", "C/G": "3 3 2 0 1 0", "A/C#": "x 4 2 2 2 0",
  "D/A": "x 0 0 2 3 2", "G/D": "x x 0 0 0 3", "E/G#": "4 2 2 1 0 0", "F/C": "x 3 3 2 1 1", "F/A": "x 0 3 2 1 1",
  "Am/G": "3 0 2 2 1 0", "Am/C": "x 3 2 2 1 0", "Am/E": "0 0 2 2 1 0", "Em/G": "3 2 2 0 0 0", "Em/B": "x 2 2 0 0 0",
  "Dm/F": "1 0 0 2 3 1", "Dm/A": "x 0 0 2 3 1", "Dm/C": "x 3 0 2 3 1", "C/A#": "x 1 2 0 1 0", "G/A": "x 0 0 0 0 3",
}).map(([k, v]) => [k, parse(v)]));
const EASY = Object.fromEntries(Object.entries({
  F: "x x 3 2 1 1", Bm: "x x 4 4 3 2", "A#": "x x 3 3 3 1", "F#m": "x x 4 2 2 2", Cm: "x x 5 5 4 3",
  Gm: "x x 5 3 3 3", Fm: "x x 3 1 1 1",
}).map(([k, v]) => [k, parse(v)]));

const X = null;
const MOVE_E = {
  "": [0, 2, 2, 1, 0, 0], m: [0, 2, 2, 0, 0, 0], 7: [0, 2, 0, 1, 0, 0], m7: [0, 2, 0, 0, 0, 0],
  maj7: [0, X, 1, 1, 0, X], sus4: [0, 2, 2, 2, 0, 0], "7sus4": [0, 2, 0, 2, 0, 0], 9: [0, 2, 0, 1, 0, 2], 5: [0, 2, 2, X, X, X],
};
const MOVE_A = {
  "": [X, 0, 2, 2, 2, 0], m: [X, 0, 2, 2, 1, 0], 7: [X, 0, 2, 0, 2, 0], m7: [X, 0, 2, 0, 1, 0],
  maj7: [X, 0, 2, 1, 2, 0], sus2: [X, 0, 2, 2, 0, 0], sus4: [X, 0, 2, 2, 3, 0], "7sus4": [X, 0, 2, 0, 3, 0],
  dim: [X, 0, 1, 2, 1, X], m7b5: [X, 0, 1, 0, 1, X], dim7: [X, 0, 1, -1, 1, X], aug: [X, 0, 3, 2, 2, X],
  9: [X, 0, -1, 0, 0, X], maj9: [X, 0, -1, 1, 0, X], m9: [X, 0, -2, 0, 0, X], 11: [X, 0, 0, 0, 2, 0], 13: [X, 0, 2, 0, 2, 2], 5: [X, 0, 2, 2, X, X],
};
const MOVE_D = { dim7: [X, X, 0, 1, 0, 1] };
function place(table, openPc, c) {
  const t = table[c.q];
  if (!t) return null;
  let at = mod(c.root - openPc);
  if (at + Math.min(...t.filter((f) => f !== X)) < 0) at += 12;
  return t.map((f) => (f === X ? -1 : f + at));
}
const lowest = (f) => Math.min(...f.filter((x) => x > 0), 99);

/** Every fingering we would offer, easiest first. Fret -1 means don't play the string. */
export function voicings(c, simple = false) {
  const list = [];
  const add = (v) => { if (v && !list.some((o) => o.join() === v.join())) list.push(v); };
  const name = id(c);
  if (simple) add(EASY[name]);
  add(OPEN[name]);
  if (c.bass === c.root) {
    [place(MOVE_E, 4, c), place(MOVE_A, 9, c), place(MOVE_D, 2, c)].filter(Boolean).sort((a, b) => lowest(a) - lowest(b)).forEach(add);
    if (!simple) add(EASY[name]);
  }
  if (!list.length) add(search(c));
  return list;
}

/** Look for a playable fingering with the right bass note (for slash chords). */
function search(c) {
  const tones = INTERVALS[c.q].map((i) => mod(c.root + i));
  const skip = (OPTIONAL[c.q] || []).map((i) => mod(c.root + i));
  const need = tones.filter((t) => !skip.includes(t));
  let best = null;
  for (let bs = 0; bs < 3; bs++) {
    const bf = mod(c.bass - STRINGS[bs]);
    for (let low = 1; low <= 9; low++) {
      if (bf && (bf < low || bf > low + 3)) continue;
      const choices = [];
      for (let s = bs + 1; s < 6; s++) {
        const o = [-1];
        for (const f of [0, low, low + 1, low + 2, low + 3]) if (tones.includes(mod(STRINGS[s] + f))) o.push(f);
        choices.push(o);
      }
      const walk = (i, cur) => {
        if (i < choices.length) { for (const f of choices[i]) walk(i + 1, [...cur, f]); return; }
        const v = [...Array(bs).fill(-1), bf, ...cur];
        const got = new Set(v.map((f, s) => (f < 0 ? -1 : mod(STRINGS[s] + f))));
        if (!need.every((t) => got.has(t))) return;
        const cost = effort(v) + 1.5 * v.slice(bs + 1).filter((f) => f < 0).length + 0.15 * low;
        if (fingers(v) <= 4 && (!best || cost < best.cost)) best = { cost, v };
      };
      walk(0, [bf].slice(1));
    }
  }
  return best && best.v;
}

/** A bar across the lowest fret, if this fingering wants one. */
export function barre(v) {
  const low = lowest(v), at = v.flatMap((f, s) => (f === low ? [s] : []));
  if (at.length < 2 || v.filter((f) => f > 0).length < 5) {
    // Two or more neighbouring top strings on one fret, as in the small F shape.
    const top = at.length >= 2 && at.every((s, i) => !i || s === at[i - 1] + 1) && at.at(-1) === 5 && !v.includes(0);
    if (!top) return null;
  }
  const from = at[0], to = at.at(-1);
  return v.slice(from, to + 1).includes(0) ? null : { fret: low, from, to };
}
export function fingers(v) {
  const b = barre(v), n = v.filter((f) => f > 0).length;
  return b ? n - v.filter((f) => f === b.fret).length + 1 : n;
}
export function effort(v) {
  const b = barre(v), span = Math.max(...v) - lowest(v);
  const wide = b && b.to - b.from >= 4;
  return (b ? (wide ? 4 : 1.5) : 0) + 0.4 * fingers(v) + Math.max(0, span - 2) + (lowest(v) > 4 && lowest(v) < 99 ? 0.5 : 0);
}

const UNKNOWN = [9, 9, 9, 9, 9, 9];
/** How hard a shape is in practice: mostly the full fingering, partly the easiest one offered, which players fall back on. */
const hardness = (c, simple) => { const all = voicings(c, simple).map(effort); return all.length ? 0.7 * all[0] + 0.3 * Math.min(...all) : effort(UNKNOWN); };

/* Easier stand-ins for awkward chords. Each is [half steps up from the root, kind, penalty for how far it strays]. */
const FIFTH = 7;
// A diminished chord is the top of a dominant 7th: Bdim is G7 without its G. A dim7 sits inside four of them equally well.
const TOP_OF_7 = [[8, "7", 0], [11, "7", 0], [2, "7", 0], [5, "7", 0]];
const STAND_INS = {
  dim7: TOP_OF_7, dim: TOP_OF_7.map(([up, q], i) => [up, q, i ? 0.8 : 0]),
  m7b5: [[3, "m", 0], [8, "7", 0.3]], // Bm7b5 is Dm with a B under it
  aug: [[0, "", 0], [0, "7", 0.5], [4, "", 0.5], [8, "", 0.5], [4, "7", 1.4], [8, "7", 1.4]],
  9: [[0, "7", 0], [0, "", 0.8]], 11: [[0, "7", 0], [0, "", 0.8]], 13: [[0, "7", 0], [0, "", 0.8]],
  maj9: [[0, "maj7", 0], [0, "", 0.6]], m9: [[0, "m7", 0], [0, "m", 0.6]], m11: [[0, "m7", 0], [0, "m", 0.6]],
  add9: [[0, "", 0]], add11: [[0, "", 0]], 6: [[0, "", 0]], m6: [[0, "m", 0]], madd9: [[0, "m", 0]], mmaj7: [[0, "m", 0]],
  "7sus4": [[0, "sus4", 0], [0, "7", 0.4]], sus2: [[0, "", 0]], sus4: [[0, "", 0]], maj7: [[0, "", 0]], m7: [[0, "m", 0]], 7: [[0, "", 0]],
};
const UNFAMILIAR = new Set(["dim", "dim7", "m7b5", "aug", "mmaj7", "9", "11", "13", "maj9", "m9", "m11", "m6", "madd9", "add11"]);
const ROOTLESS = new Set(["dim", "dim7", "m7b5", "aug"]); // leaving notes out doesn't make these easy, so another chord stands in
const trouble = (c, simple) => effort(voicings(c, simple)[0] || UNKNOWN) + (UNFAMILIAR.has(c.q) ? 1.5 : 0);

/**
 * An easier shape that can stand in for this one, or null when none is clearly easier.
 * `next` holds the roots that follow it in the song: a dominant 7th that leads to them is the most natural choice.
 */
export function easier(s, next = [], simple = false) {
  const options = (STAND_INS[s.q] || []).map(([up, q, stray]) => { const root = mod(s.root + up); return { c: { root, q, bass: root }, stray }; });
  if (s.bass !== s.root) options.push({ c: { ...s, bass: s.root }, stray: 0 });
  const limit = trouble(s, simple) - 1;
  let best = null;
  for (const { c, stray } of options) {
    const hard = trouble(c, simple);
    if (hard > limit) continue;
    const leads = c.q === "7" && next.length ? next.filter((n) => mod(n + FIFTH) === c.root).length / next.length : 0;
    const cost = hard + stray - 1.2 * leads;
    if (!best || cost < best.cost) best = { cost, c };
  }
  return best && best.c;
}
export const shared = (a, b) => INTERVALS[a.q].filter((i) => INTERVALS[b.q].some((j) => mod(a.root + i - b.root - j) === 0)).length;

/**
 * What to finger for every chord of a song: [{ s, easier, instead }].
 * `easier` is a stand-in on offer, `instead` the chord that `s` already stands in for. `swaps` names the recorded chords the player swapped.
 */
export function fingerings(chords, capo, simple, swaps = []) {
  const after = new Map(), memo = new Map();
  chords.forEach((c, i) => { const n = chords[i + 1]; if (n && !same(c, n)) after.set(id(c), [...(after.get(id(c)) || []), mod(n.root - capo)]); });
  const pick = (c) => {
    const s = shape(c, capo, false), other = !simple || ROOTLESS.has(s.q) ? easier(s, after.get(id(c)), simple) : null;
    if (simple) return other ? { s: other, instead: s } : { s: shape(c, capo, true) };
    return other && swaps.includes(id(c)) ? { s: other, instead: s } : { s, easier: other };
  };
  return chords.map((c) => { const k = id(c); if (!memo.has(k)) memo.set(k, pick(c)); return memo.get(k); });
}

const isBarre = (c, simple) => { const b = barre(voicings(c, simple)[0] || UNKNOWN); return !!b && b.to - b.from >= 3; };

const CLOSE = 0.3; // Songs' average efforts nearer than this can't honestly be told apart.
/**
 * Capo frets for a song, easiest first: [{ capo, cost, close, shapes, barres }]. `close` marks those about as easy as the first.
 * `shift` moves the song up or down first. `shapes` are the different chords to finger, most played first, and `barres` how many of them need a full barre.
 */
export function capoOptions(chords, simple, { last = 7, shift = 0, swaps = [] } = {}) {
  const memo = new Map(), options = [];
  const cost = (s) => { const k = id(s); if (!memo.has(k)) memo.set(k, hardness(s, simple)); return memo.get(k); };
  for (let capo = 0; capo <= last; capo++) {
    let sum = 0, time = 0;
    const played = new Map(), all = fingerings(chords, capo - shift, simple, swaps);
    for (const [i, c] of chords.entries()) {
      const d = c.end - c.start, { s } = all[i], k = id(s);
      sum += d * cost(s); time += d;
      played.set(k, { s, d: (played.get(k)?.d || 0) + d });
    }
    const shapes = [...played.values()].sort((a, b) => b.d - a.d).map((p) => p.s);
    options.push({ capo, cost: sum / (time || 1) + capo * 0.06, shapes, barres: shapes.filter((s) => isBarre(s, simple)).length });
  }
  const least = Math.min(...options.map((o) => o.cost));
  for (const o of options) o.close = o.cost - least < CLOSE;
  // Among fingerings about as easy as each other, the one with fewer barre chords to learn comes first.
  return options.sort((a, b) => b.close - a.close || (a.close ? a.barres - b.barres : 0) || a.cost - b.cost);
}
