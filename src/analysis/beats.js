// Turns what the beat network heard into a steady count. The network is the AI part (see beatnet.js); this is ordinary code.
import { eachFrame, hann } from "./fft.js";

export const HOP = 256;
const FPS = 50; // the network's own frames
const toMel = (f) => (f < 1000 ? (3 * f) / 200 : 15 + (27 * Math.log(f / 1000)) / Math.log(6.4));
const toHz = (m) => (m < 15 ? (200 * m) / 3 : 1000 * Math.exp((Math.log(6.4) * (m - 15)) / 27));

/** Loudness in dB for `bands` pitch bands, one row per frame. */
export function melDb(y, sr, { size, bands, low = 0, high = sr / 2, range, fromPeak }) {
  const a = toMel(low), b = toMel(high), edge = Array.from({ length: bands + 2 }, (_, i) => toHz(a + ((b - a) * i) / (bands + 1)));
  const filters = Array.from({ length: bands }, (_, m) => {
    const [l, c, h] = edge.slice(m, m + 3), from = Math.max(0, Math.ceil((l * size) / sr)), w = [];
    for (let k = from; k <= size / 2 && (k * sr) / size < h; k++) {
      const f = (k * sr) / size;
      w.push((Math.max(0, Math.min((f - l) / (c - l), (h - f) / (h - c))) * 2) / (h - l));
    }
    return { from, w };
  });
  const frames = 1 + Math.floor(y.length / HOP), db = new Float32Array(frames * bands);
  let peak = 1e-10;
  eachFrame(y, size, HOP, hann(size), (t, re, im) => {
    filters.forEach(({ from, w }, m) => {
      let v = 0;
      for (let i = 0; i < w.length; i++) v += w[i] * (re[from + i] ** 2 + im[from + i] ** 2);
      db[t * bands + m] = v;
      if (v > peak) peak = v;
    });
  });
  const top = 10 * Math.log10(peak), ref = fromPeak ? top : 0;
  for (let i = 0; i < db.length; i++) db[i] = Math.max(10 * Math.log10(Math.max(db[i], 1e-10)), top - range) - ref;
  return { db, frames, bands };
}

/** Dynamic programming beat tracker (Ellis 2007): strong onsets, evenly spaced. */
function follow(env, rate, bpm, tightness = 200) {
  const n = env.length, period = Math.round((60 * rate) / bpm);
  const mean = env.reduce((a, b) => a + b, 0) / n, dev = Math.sqrt(env.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) || 1;
  const bell = Array.from({ length: 2 * period + 1 }, (_, i) => Math.exp(-0.5 * (((i - period) * 32) / period) ** 2));
  const local = new Float64Array(n), total = new Float64Array(n), back = new Int32Array(n).fill(-1);
  for (let t = 0; t < n; t++) for (let i = 0; i < bell.length; i++) local[t] += (bell[i] * (env[t + i - period] || 0)) / dev;
  const floor = 0.01 * local.reduce((a, b) => Math.max(a, b), 0);
  let first = true;
  for (let t = 0; t < n; t++) {
    let top = -Infinity, at = -1;
    for (let d = Math.round(period / 2); d <= 2 * period; d++) {
      const v = (t - d >= 0 ? total[t - d] : 0) - tightness * Math.log(d / period) ** 2;
      if (v > top) { top = v; at = t - d; }
    }
    total[t] = local[t] + top;
    if (first && local[t] < floor) continue;
    first = false;
    back[t] = at;
  }
  const peaks = [];
  for (let t = 1; t < n - 1; t++) if (total[t] > total[t - 1] && total[t] >= total[t + 1]) peaks.push(t);
  if (!peaks.length) return [];
  const mid = peaks.map((p) => total[p]).sort((a, b) => a - b)[peaks.length >> 1];
  const beats = [];
  for (let t = peaks.filter((p) => total[p] * 2 > mid).at(-1); t >= 0; t = back[t]) beats.unshift(t);
  const strong = 0.5 * Math.sqrt(beats.reduce((a, b) => a + local[b] ** 2, 0) / beats.length);
  while (beats.length && local[beats[0]] < strong) beats.shift();
  while (beats.length && local[beats.at(-1)] < strong) beats.pop();
  return beats.map((t) => t / rate);
}

export const median = (list) => { const s = Float64Array.from(list).sort(), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
const stepOf = (beats) => median(beats.slice(1).map((b, i) => b - beats[i]));
export const nearest = (beats, t) => { let k = 0; for (let i = 1; i < beats.length; i++) if (Math.abs(beats[i] - t) < Math.abs(beats[k] - t)) k = i; return k; };

const chance = (x) => 1 / (1 + Math.exp(-x));
/** Moments, in seconds, where the network is more sure than not, and surer than just before and after. */
function peaks(logits) {
  const out = [];
  for (let i = 0; i < logits.length; i++) {
    if (logits[i] <= 0) continue;
    let top = true;
    for (let k = Math.max(0, i - 3); k <= i + 3 && top; k++) if (logits[k] > logits[i] || (logits[k] === logits[i] && k < i)) top = false;
    if (top) out.push(i / FPS);
  }
  return out;
}

/**
 * Turns the network's opinion of every moment into one steady count: { bpm, beats, meter, phase }, where `phase` is the first "one".
 * The bars settle the tempo, because on slow songs the notes between beats can look like beats.
 */
export function countBeats({ beat, downbeat }, duration) {
  const seen = peaks(beat), bars = peaks(downbeat);
  if (seen.length < 8) return { bpm: 100, beats: Array.from({ length: Math.ceil(duration / 0.6) }, (_, i) => i * 0.6), meter: 4, phase: 0 };
  let step = stepOf(seen), meter = 4;
  if (bars.length >= 4) {
    const bar = stepOf(bars), sizes = [2, 3, 4, 6, 8], off = sizes.map((n) => Math.abs(Math.log2(bar / n / step))), n = sizes[off.indexOf(Math.min(...off))];
    if (Math.min(...off) < 0.12) { meter = n === 8 ? 4 : n; step = bar / meter; }
  }
  if (meter === 2) meter = 4;
  let beats = follow(Float64Array.from(beat, chance), FPS, 60 / step, 400);
  if (beats.length < 8) beats = seen;
  // Move each beat to the moment the network named, if there is one close by.
  beats = beats.map((t) => { const p = seen[nearest(seen, t)]; return Math.abs(p - t) < 0.12 * step ? p : t; });
  beats = beats.map((t, i) => (i > 1 && i < beats.length - 2 ? (beats[i - 2] + beats[i - 1] + beats[i + 1] + beats[i + 2] + 2 * t) / 6 : t));
  while (beats[0] - step > -0.25 * step) beats.unshift(Math.max(0, beats[0] - step));
  while (beats.at(-1) + step < duration) beats.push(beats.at(-1) + step);
  const ones = Array(meter).fill(0);
  beats.forEach((t, i) => { const at = Math.round(t * FPS); ones[i % meter] += Math.max(...[-2, -1, 0, 1, 2].map((d) => chance(downbeat[at + d] ?? -9))); });
  return { bpm: 60 / stepOf(beats), beats, meter, phase: ones.indexOf(Math.max(...ones)) };
}
