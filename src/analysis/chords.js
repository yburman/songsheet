// AI step: a neural network reads the spectrogram; the best chord sequence is then picked.
import { BINS } from "./cqt.js";

export const FRAME = 512 / 22050;
export const OUT = 100;
const PIECE = 800, MARGIN = 60;

// [suffix, triad, seventh, ninth, eleventh, thirteenth, bass steps above root].
// Numbering follows the lv-chordia model's outputs.
const KINDS = [
  ["m", 2, 0, 0, 0, 0, 10], ["m", 2, 0, 0, 0, 0, 2], ["", 1, 0, 0, 0, 0, 10], ["", 1, 0, 0, 0, 0, 2],
  ["7sus4", 3, 2, 0, 0, 0, 0], ["sus2", 4, 0, 0, 0, 0, 0], ["sus4", 3, 0, 0, 0, 0, 0],
  ["13", 1, 2, 1, 1, 1, 0], ["11", 1, 2, 1, 1, 0, 0], ["m9", 2, 2, 1, 0, 0, 0], ["9", 1, 2, 1, 0, 0, 0],
  ["maj9", 1, 1, 1, 0, 0, 0], ["dim7", 5, 3, 0, 0, 0, 0], ["m7b5", 5, 2, 0, 0, 0, 0], ["m7", 2, 2, 0, 0, 0, 0],
  ["7", 1, 2, 0, 0, 0, 0], ["maj7", 1, 1, 0, 0, 0, 0], ["m", 2, 0, 0, 0, 0, 7], ["m", 2, 0, 0, 0, 0, 3],
  ["", 1, 0, 0, 0, 0, 7], ["", 1, 0, 0, 0, 0, 4], ["dim", 5, 0, 0, 0, 0, 0], ["aug", 6, 0, 0, 0, 0, 0],
  ["m", 2, 0, 0, 0, 0, 0], ["", 1, 0, 0, 0, 0, 0],
];
const STATES = [{ chord: null, at: [0, 73] }];
for (const [q, triad, ...rest] of KINDS) {
  const bassUp = rest.pop();
  for (let root = 0; root < 12; root++) {
    const bass = (root + bassUp) % 12;
    // Output layout: 73 triads, 13 basses, then 4 + 4 + 3 + 3 added notes.
    STATES.push({ chord: { root, q, bass }, at: [1 + (triad - 1) * 12 + root, 74 + bass, 86 + rest[0], 90 + rest[1], 94 + rest[2], 97 + rest[3]] });
  }
}

/**
 * The network hears the song in overlapping pieces, as it was trained. Piece `k` covers frames `lo` to `hi`,
 * and its answers are used from frame `from` on. The last piece is moved back so it is as long as the others.
 */
export function pieceAt(k, frames = Infinity) {
  const from = k ? k * (PIECE - 2 * MARGIN) + MARGIN : 0, hi = Math.min(frames, k * (PIECE - 2 * MARGIN) + PIECE);
  return { lo: Math.max(0, hi - PIECE), from, hi };
}

// The network gives up on a chord too easily, above all in sound that was played fast, and then the last chord would stay on the page
// for lines on end. So "no chord" has to be this much likelier in every frame. Real silence still is.
const SILENCE = 3;
const TRIADS = 73;
/**
 * How unsure the network is from one second to the next: [{ t, much }]. Around 0.5 is clear, and from about 1.5 on it is mostly guessing,
 * as with songs whose low notes got lost when they were played fast.
 */
export function unsure(probs, from, to) {
  const out = [], step = Math.round(1 / FRAME);
  for (let a = from; a < to; a += step) {
    const b = Math.min(to, a + step);
    let sum = 0;
    for (let t = a; t < b; t++) for (let k = 0; k < TRIADS; k++) { const p = probs[t * OUT + k]; if (p > 1e-9) sum -= p * Math.log(p); }
    out.push({ t: a * FRAME, much: sum / (b - a) });
  }
  return out;
}

/** Most likely chord sequence, where every change has to earn a fixed cost. */
export function decode(probs, frames, penalty = 30) {
  const n = STATES.length, back = new Int16Array(frames * n);
  let prev = new Float64Array(n).fill(-Infinity), best = 0;
  const score = (t, s) => { let v = s ? 0 : -SILENCE; for (const i of STATES[s].at) v += Math.log(probs[t * OUT + i] + 1e-30); return v; };
  prev[0] = score(0, 0);
  for (let t = 1; t < frames; t++) {
    const next = new Float64Array(n), jump = prev[best] - penalty;
    let top = 0;
    for (let s = 0; s < n; s++) {
      const stay = prev[s] > jump;
      back[t * n + s] = stay ? s : best;
      next[s] = (stay ? prev[s] : jump) + score(t, s);
      if (next[s] > next[top]) top = s;
    }
    prev = next; best = top;
  }
  const out = [];
  for (let t = frames - 1, s = best; t >= 0; t--) {
    if (out.length && out[0].s === s) out[0].start = t * FRAME;
    else out.unshift({ s, start: t * FRAME, chord: STATES[s].chord });
    if (t) s = back[t * n + s];
  }
  return out.map(({ start, chord }) => ({ start, chord }));
}

const equal = (a, b) => (!a && !b) || (a && b && a.root === b.root && a.q === b.q && a.bass === b.bass);
const middle = (list) => { const s = [...list].sort((a, b) => a - b); return s[s.length >> 1]; };

/** Move changes to the nearest beat, drop blips, merge repeats. */
export function snap(segments, beats, duration) {
  const gap = beats.length > 1 ? middle(beats.slice(1).map((b, i) => b - beats[i])) : 0.5, changes = [];
  for (const s of segments) {
    let t = s.start;
    const near = beats.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a), Infinity);
    if (Math.abs(near - t) <= 0.4 * gap) t = near;
    while (changes.length && t - changes.at(-1).start < 0.6 * gap) changes.pop();
    if (changes.length && equal(changes.at(-1).chord, s.chord)) continue;
    changes.push({ start: t, chord: s.chord });
  }
  const round = (x) => Math.round(x * 1000) / 1000;
  return changes.flatMap((c, i) => (c.chord ? [{ start: round(c.start), end: round(changes[i + 1]?.start ?? duration), ...c.chord }] : []));
}

/** The major or minor key whose own chords cover the most playing time. */
export function findKey(chords) {
  const kindOf = (q) => (["m", "m7", "m9"].includes(q) ? "m" : ["dim", "dim7", "m7b5"].includes(q) ? "d" : "M");
  const home = { 0: "M", 2: "m", 4: "m", 5: "M", 7: "M", 9: "m", 11: "d" };
  let best = { score: -1, tonic: 0, minor: false };
  for (let tonic = 0; tonic < 12; tonic++) for (const minor of [false, true]) {
    const major = (tonic + (minor ? 3 : 0)) % 12;
    let score = 0;
    chords.forEach((c, i) => {
      const d = c.end - c.start, step = (c.root - major + 12) % 12, kind = kindOf(c.q);
      const lead = minor && step === 4 && kind === "M"; // the chord that pulls home, which belongs to nearly every song in a minor key
      if (home[step] === kind) score += d;
      else if (lead) score += 0.8 * d;
      else if (home[step]) score += 0.4 * d;
      if (c.root === tonic && (kind === "m") === minor) score += (i === 0 || i === chords.length - 1 ? 0.75 : 0.25) * d;
    });
    if (score > best.score) best = { score, tonic, minor };
  }
  return { tonic: best.tonic, minor: best.minor };
}
