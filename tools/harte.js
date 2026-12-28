// Chords the way music researchers write them, such as "Bb:min7/5" (Harte and others, 2005), in the app's own terms.
const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }, UP = { 1: 0, 2: 2, 3: 4, 4: 5, 5: 7, 6: 9, 7: 11, 9: 2, 11: 5, 13: 9 };
const KIND = { maj: "", "": "", min: "m", 7: "7", maj7: "maj7", min7: "m7", 5: "5", 1: "5", sus4: "sus4", sus2: "sus2", dim: "dim", aug: "aug", 9: "9", maj9: "maj9", min9: "m9", 11: "11", min11: "m11", 13: "13", maj13: "maj9", min13: "m11", maj6: "6", min6: "m6", hdim7: "m7b5", dim7: "dim7", minmaj7: "mmaj7" };
const EXTRA = { "sus4(b7)": "7sus4", "sus4(b7,9)": "7sus4", "maj(9)": "add9", "min(9)": "madd9", "maj(2)": "add9", "maj(11)": "add11", "maj(4)": "add11", "maj(*3)": "5", "min(*b3)": "5", "5(b7)": "7", "min7(9)": "m9", "maj7(9)": "maj9", "7(9)": "9", "min7(11)": "m11", "(1,5)": "5", "(1)": "5", "(1,4,5)": "sus4", "(1,2,5)": "sus2", "(1,2,4,5)": "sus4" };
/** [root, kind, bass], or null for no chord. What the app can't draw becomes the nearest chord it can. */
export function harte(text) {
  const m = /^([A-G])([#b]*):?([^/]*)(?:\/([#b]*)(\d+))?$/.exec(text), bend = (s) => [...(s ?? "")].reduce((n, c) => n + (c === "#" ? 1 : -1), 0);
  if (!m) return null;
  const root = (NOTE[m[1]] + bend(m[2]) + 12) % 12, base = m[3].replace(/\(.*$/, "");
  return [root, EXTRA[m[3]] ?? KIND[base] ?? (/^min/.test(base) ? "m" : ""), m[5] ? (root + UP[m[5]] + bend(m[4]) + 12) % 12 : root];
}
