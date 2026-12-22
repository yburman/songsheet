// Constant-Q spectrogram: the picture of the sound that the chord model was trained on.
// Follows librosa's hybrid_cqt so the model sees the same input as in its original home.
import { eachFrame, fft, hann } from "./fft.js";

const PER_OCTAVE = 36, HOP = 512, LOWEST = 23.12465141947715; // F#0
export const FIRST_BIN = 18, BINS = 252;

/** How far the recording is from concert pitch, in thirds of a semitone (-0.5 to 0.5). */
export function estimateTuning(y, sr) {
  const size = 2048, w = hann(size), half = size / 2, mag = new Float64Array(half + 1);
  const pitches = [], mags = [];
  const lo = Math.ceil((150 * size) / sr), hi = Math.ceil((4000 * size) / sr);
  eachFrame(y, size, 512, w, (t, re, im) => {
    let top = 0;
    for (let k = 0; k <= half; k++) { mag[k] = Math.hypot(re[k], im[k]); if (mag[k] > top) top = mag[k]; }
    for (let k = lo; k < hi; k++) {
      if (!(mag[k] > mag[k - 1] && mag[k] >= mag[k + 1] && mag[k] > 0.1 * top)) continue;
      const a = mag[k + 1] + mag[k - 1] - 2 * mag[k], b = (mag[k + 1] - mag[k - 1]) / 2;
      const shift = Math.abs(b) < Math.abs(a) ? -b / a : 0;
      pitches.push(((k + shift) * sr) / size);
      mags.push(mag[k] + 0.5 * b * shift);
    }
  });
  if (!pitches.length) return 0;
  const middle = Float64Array.from(mags).sort(), n = middle.length;
  const cut = n % 2 ? middle[(n - 1) / 2] : (middle[n / 2 - 1] + middle[n / 2]) / 2;
  const counts = new Uint32Array(100);
  pitches.forEach((f, i) => {
    if (mags[i] < cut) return;
    let r = (PER_OCTAVE * Math.log2(f / 27.5)) % 1;
    if (r < 0) r += 1;
    if (r >= 0.5) r -= 1;
    counts[Math.min(99, Math.floor((r + 0.5) * 100))]++;
  });
  return counts.indexOf(Math.max(...counts)) / 100 - 0.5;
}

/** Halve the sample rate, keeping everything below 80% of the new limit. */
function halve(y) {
  const taps = 95, mid = 47, h = new Float64Array(taps);
  let sum = 0;
  for (let i = 0; i < taps; i++) {
    const x = i - mid, s = x ? Math.sin((Math.PI * x) / 2) / (Math.PI * x) : 0.5;
    const p = (2 * Math.PI * i) / (taps - 1);
    h[i] = s * (0.42 - 0.5 * Math.cos(p) + 0.08 * Math.cos(2 * p));
    sum += h[i];
  }
  const out = new Float32Array(Math.ceil(y.length / 2));
  for (let n = 0; n < out.length; n++) {
    let v = h[mid] * y[2 * n];
    // Every other tap of a half-band filter is zero.
    for (let k = 1; k <= mid; k += 2) v += h[mid + k] * ((y[2 * n - k] || 0) + (y[2 * n + k] || 0));
    out[n] = (v / sum) * Math.SQRT2;
  }
  return out;
}

/** Spectra of the windowed tones for some bins, keeping only the parts that matter. */
function kernels(freqs, sr, q, size) {
  return freqs.map((f) => {
    const len = (q * sr) / f, from = Math.floor(-len / 2), count = Math.floor(len / 2) - from;
    const re = new Float64Array(size), im = new Float64Array(size), w = hann(count), pad = Math.floor((size - count) / 2);
    const norm = w.reduce((a, b) => a + b, 0);
    for (let i = 0; i < count; i++) {
      const p = (2 * Math.PI * f * (from + i)) / sr, g = ((w[i] / norm) * len) / size;
      re[pad + i] = Math.cos(p) * g; im[pad + i] = Math.sin(p) * g;
    }
    fft(re, im);
    const mags = Float64Array.from({ length: size / 2 + 1 }, (_, k) => Math.hypot(re[k], im[k]));
    const total = mags.reduce((a, b) => a + b, 0), sorted = Float64Array.from(mags).sort();
    let run = 0, cut = 0;
    for (const m of sorted) { run += m / total; if (run >= 0.01) { cut = m; break; } }
    let a = mags.findIndex((m) => m >= cut), b = mags.length - 1;
    while (mags[b] < cut) b--;
    const keep = (x) => Float64Array.from({ length: b - a + 1 }, (_, i) => (mags[a + i] >= cut ? x[a + i] : 0));
    return { a, re: keep(re), im: keep(im), abs: keep(mags) };
  });
}

/** Returns { data, frames }: frames x 252 magnitudes, row by row. */
export function spectrogram(y, sr, onProgress = () => {}) {
  const tuning = estimateTuning(y, sr), r2 = 2 ** (2 / PER_OCTAVE), q = (r2 + 1) / (r2 - 1);
  const all = Array.from({ length: FIRST_BIN + BINS }, (_, k) => LOWEST * 2 ** ((tuning + k) / PER_OCTAVE));
  const frames = 1 + Math.floor(y.length / HOP), data = new Float32Array(frames * BINS);
  const fftSize = (len) => 2 ** Math.ceil(Math.log2(len));
  const split = all.findIndex((f) => fftSize((q * sr) / f) < 2 * HOP);

  // Highest notes: short tones, magnitudes only.
  const high = kernels(all.slice(split), sr, q, 1024), mag = new Float64Array(513);
  eachFrame(y, 1024, HOP, hann(1024), (t, re, im) => {
    for (let k = 0; k <= 512; k++) mag[k] = Math.hypot(re[k], im[k]);
    high.forEach((h, i) => {
      let v = 0;
      for (let j = 0; j < h.abs.length; j++) v += h.abs[j] * mag[h.a + j];
      data[t * BINS + split + i - FIRST_BIN] = v / 32;
    });
  });

  // Everything else, an octave at a time, slowing the signal down as the notes get lower.
  let sound = y, rate = sr, hop = HOP;
  for (let top = split, step = 1; top > FIRST_BIN; top -= PER_OCTAVE, step++) {
    const from = Math.max(top - PER_OCTAVE, FIRST_BIN), freqs = all.slice(from, top);
    const size = fftSize((q * rate) / freqs[0]), set = kernels(freqs, rate, q, size);
    const gain = freqs.map((f) => Math.sqrt(sr / rate) / Math.sqrt((q * sr) / f));
    eachFrame(sound, size, hop, null, (t, re, im) => {
      if (t >= frames) return;
      for (let i = 0; i < set.length; i++) {
        const { a, re: kr, im: ki } = set[i];
        let vr = 0, vi = 0;
        for (let j = 0; j < kr.length; j++) {
          vr += kr[j] * re[a + j] - ki[j] * im[a + j];
          vi += kr[j] * im[a + j] + ki[j] * re[a + j];
        }
        data[t * BINS + from + i - FIRST_BIN] = Math.hypot(vr, vi) * gain[i];
      }
    });
    if (from > FIRST_BIN && hop % 2 === 0 && all[from - 1] <= rate / 5) { sound = halve(sound); rate /= 2; hop /= 2; }
    onProgress(step / Math.ceil((split - FIRST_BIN) / PER_OCTAVE));
  }
  return { data, frames, tuning };
}
