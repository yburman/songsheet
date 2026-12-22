// AI step: a neural network reads the spectrogram; the best chord sequence is then picked.
import { BINS } from "./cqt.js";

export const FRAME = 512 / 22050;
const PIECE = 800, MARGIN = 60, OUT = 100;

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
 * Run the network over the song in overlapping pieces, as it was trained.
 * `run(data, frames)` may answer several pieces at once.
 */
export async function probabilities({ data, frames }, run, onProgress = () => {}) {
  const out = new Float32Array(frames * OUT), pieces = [];
  for (let a = 0, b = 0; b < frames; a = b - 2 * MARGIN) {
    b = Math.min(frames, a + PIECE);
    pieces.push({ lo: Math.max(0, b - PIECE), from: a ? a + MARGIN : 0, b });
  }
  let done = 0;
  await Promise.all(pieces.map(async ({ lo, from, b }) => {
    const p = await run(data.slice(lo * BINS, b * BINS), b - lo);
    out.set(p.subarray((from - lo) * OUT, (b - lo) * OUT), from * OUT);
    onProgress(++done / pieces.length);
  }));
  return out;
}

/** Most likely chord sequence, where every change has to earn a fixed cost. */
export function decode(probs, frames, penalty = 30) {
  const n = STATES.length, back = new Int16Array(frames * n);
  let prev = new Float64Array(n).fill(-Infinity), best = 0;
  const score = (t, s) => { let v = 0; for (const i of STATES[s].at) v += Math.log(probs[t * OUT + i] + 1e-30); return v; };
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
      if (home[step] === kind) score += d;
      else if (home[step] || (minor && step === 4 && kind === "M")) score += 0.4 * d;
      if (c.root === tonic && (kind === "m") === minor) score += (i === 0 || i === chords.length - 1 ? 0.75 : 0.25) * d;
    });
    if (score > best.score) best = { score, tonic, minor };
  }
  return { tonic: best.tonic, minor: best.minor };
}
