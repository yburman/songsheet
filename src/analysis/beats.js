// Signal processing, not AI: tempo and beat times from how the sound's energy jumps.
import { eachFrame, hann } from "./fft.js";

export const HOP = 256;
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

function onsets(y, sr) {
  const { db, frames, bands } = melDb(y, sr, { size: 2048, bands: 128, range: 80 }), env = new Float64Array(frames), rise = new Float64Array(bands);
  const late = 2048 / (2 * HOP);
  for (let t = 1; t + late < frames; t++) {
    for (let m = 0; m < bands; m++) rise[m] = Math.max(0, db[t * bands + m] - db[(t - 1) * bands + m]);
    rise.sort();
    env[t + late] = (rise[bands / 2 - 1] + rise[bands / 2]) / 2;
  }
  return env;
}

/** The repeat rate that stands out most, leaning towards `guess` beats per minute. */
function tempo(env, rate, guess) {
  const lags = Math.min(Math.round(8 * rate), env.length - 1), mean = env.reduce((a, b) => a + b, 0) / env.length;
  let best = [-Infinity, guess];
  for (let lag = Math.floor((60 * rate) / 320); lag < lags; lag++) {
    let v = 0;
    for (let i = lag; i < env.length; i++) v += (env[i] - mean) * (env[i - lag] - mean);
    const bpm = (60 * rate) / lag, near = Math.log2(bpm / guess);
    v = Math.max(v, 0) * (0.5 + 0.5 * Math.cos((Math.PI * lag) / lags)) * Math.exp(-0.5 * near * near);
    if (v > best[0]) best = [v, bpm];
  }
  return best[1];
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

/** Even out jitter while following drift, and extend the grid to both ends of the song. */
function smooth(beats, duration) {
  const out = beats.map((_, i) => {
    const lo = Math.max(0, i - 8), hi = Math.min(beats.length, i + 9), n = hi - lo, mx = (lo + hi - 1) / 2;
    let my = 0, sxy = 0, sxx = 0;
    for (let k = lo; k < hi; k++) my += beats[k] / n;
    for (let k = lo; k < hi; k++) { sxy += (k - mx) * (beats[k] - my); sxx += (k - mx) ** 2; }
    return my + (sxy / sxx) * (i - mx);
  });
  const step = stepOf(out);
  for (let t = out[0] - step; t > -0.25 * step; t -= step) out.unshift(t);
  for (let t = out.at(-1) + step; t < duration; t += step) out.push(t);
  return out;
}

/** How well a grid fits the onsets, ordinary tempos and the chord changes. */
function fit(env, mean, rate, beats, step, changes) {
  let pulse = 0;
  for (const b of beats) { const i = Math.min(env.length - 2, Math.max(1, Math.floor(b * rate))); pulse += Math.max(env[i - 1], env[i], env[i + 1]) / mean; }
  let score = 0.12 * Math.min(pulse / beats.length, 5) - 0.35 * Math.abs(Math.log2(60 / step / 105));
  if (changes.length >= 4) {
    const at = changes.map((c) => nearest(beats, c)), ones = [0, 0, 0, 0];
    at.forEach((i) => ones[i % 4]++);
    const off = changes.reduce((a, c, i) => a + Math.abs(beats[at[i]] - c), 0) / changes.length / step;
    // Chords usually last a whole bar, which settles half against double time.
    const lasts = Math.max(median(changes.slice(1).map((c, i) => c - changes[i])) / step, 0.25);
    score += 6 * (0.25 - off) + Math.max(...ones) / changes.length - 0.5 * Math.min(2, Math.abs(Math.log2(lasts / 4)));
  }
  return score;
}

/** Beat trackers often lock on to a multiple of the tempo, so several grids compete. */
export function trackBeats(y, sr, changes = []) {
  const duration = y.length / sr, rate = sr / HOP, env = onsets(y, sr), mean = env.reduce((a, b) => a + b, 0) / env.length;
  const tried = [], seen = new Set();
  let best = null;
  if (mean > 0) for (const guess of [72, 88, 104, 120, 138, 156]) {
    const start = tempo(env, rate, guess);
    if (seen.has(start)) continue;
    seen.add(start);
    const raw = follow(env, rate, start);
    if (raw.length < 8) continue;
    const found = smooth(raw, duration), twice = found.flatMap((b, i) => (i + 1 < found.length ? [b, (b + found[i + 1]) / 2] : [b]));
    for (const beats of [found, twice, found.filter((_, i) => i % 2 === 0), found.filter((_, i) => i % 2)]) {
      const step = stepOf(beats);
      if (!(60 / step >= 58 && 60 / step <= 172) || tried.some(([s, b]) => Math.abs(s - step) < 0.005 && Math.abs(b - beats[0]) < 0.03)) continue;
      tried.push([step, beats[0]]);
      const score = fit(env, mean, rate, beats, step, changes);
      if (!best || score > best.score) best = { score, bpm: 60 / step, beats };
    }
  }
  return best ? { bpm: best.bpm, beats: best.beats } : { bpm: 100, beats: Array.from({ length: Math.ceil(duration / 0.6) }, (_, i) => i * 0.6) };
}
