// Slows sound down for the chord model, to undo a video that was played faster. (Phase vocoder: the spectrum is moved to its
// new place in time, and every tone keeps its own pitch.) It blurs drums and speech more than stretch.js, but keeps
// chords and bass notes far cleaner. Works on a stream: feed it pieces of any length.
import { fft, hann } from "./fft.js";

const SIZE = 2048, HALF = SIZE / 2, HOP = SIZE / 4;

export function vocoder(rate) {
  if (rate === 1) return { push: (x) => x };
  const window = hann(SIZE), step = HOP / rate, phase = new Float64Array(HALF + 1), mag = new Float64Array(HALF + 1), turn = new Float64Array(HALF + 1);
  const re = new Float64Array(SIZE), im = new Float64Array(SIZE), out = new Float64Array(SIZE);
  const ar = new Float64Array(HALF + 1), ai = new Float64Array(HALF + 1), br = new Float64Array(HALF + 1), bi = new Float64Array(HALF + 1);
  // The first slice is centred on the first sample, so what comes out starts where the sound starts.
  let held = new Float32Array(HALF), base = 0, at = 0;

  /** Two spectra at once: of the slice at `from`, and of the one HOP samples later. */
  function look(x, from) {
    for (let i = 0; i < SIZE; i++) { re[i] = x[from + i] * window[i]; im[i] = x[from + HOP + i] * window[i]; }
    fft(re, im);
    for (let k = 0; k <= HALF; k++) {
      const j = (SIZE - k) % SIZE;
      ar[k] = (re[k] + re[j]) / 2; ai[k] = (im[k] - im[j]) / 2;
      br[k] = (im[k] + im[j]) / 2; bi[k] = (re[j] - re[k]) / 2;
      mag[k] = ar[k] * ar[k] + ai[k] * ai[k];
    }
  }
  /** Each tone is a peak in the spectrum, and everything around the peak turns with it. */
  function turns() {
    let last = -1, from = 0;
    const close = (to) => { if (last >= 0) { const r = phase[last] - Math.atan2(ai[last], ar[last]); for (; from < to; from++) turn[from] = r; } };
    for (let k = 2; k < HALF - 1; k++) {
      if (!(mag[k] > mag[k - 1] && mag[k] >= mag[k + 1] && mag[k] > mag[k - 2] && mag[k] >= mag[k + 2])) continue;
      close(((last + k) >> 1) + 1);
      last = k;
    }
    if (last < 0) turn.fill(0); else close(HALF + 1);
  }

  return {
    push(x) {
      const all = new Float32Array(held.length + x.length), done = [];
      all.set(held); all.set(x, held.length);
      for (;; at++) {
        const from = Math.round(at * step) - base;
        if (from + HOP + SIZE > all.length) break;
        look(all, from);
        if (at) turns(); else turn.fill(0);
        for (let k = 0; k <= HALF; k++) {
          const c = Math.cos(turn[k]), s = Math.sin(turn[k]), r = ar[k] * c - ai[k] * s, i = ar[k] * s + ai[k] * c;
          // Where this tone's wave will be one step on, measured between the two spectra.
          phase[k] = Math.atan2(i, r) + Math.atan2(bi[k] * ar[k] - br[k] * ai[k], br[k] * ar[k] + bi[k] * ai[k]);
          re[k] = r; im[k] = -i;
          if (k && k < HALF) { re[SIZE - k] = r; im[SIZE - k] = i; }
        }
        im[0] = im[HALF] = 0;
        fft(re, im); // of the mirrored spectrum, which is the way back
        for (let i = 0; i < SIZE; i++) out[i] += (re[i] * window[i]) / SIZE / 1.5;
        if (at > 1) done.push(Float32Array.from(out.subarray(0, HOP))); // the first two steps are from before the sound
        out.copyWithin(0, HOP);
        out.fill(0, SIZE - HOP);
      }
      const drop = Math.max(0, Math.min(all.length, Math.round(at * step) - base));
      held = all.slice(drop);
      base += drop;
      const y = new Float32Array(done.length * HOP);
      done.forEach((p, i) => y.set(p, i * HOP));
      return y;
    },
  };
}
