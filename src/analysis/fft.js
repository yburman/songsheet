// Fourier transform helpers shared by the analysis steps.
const plans = new Map();

function plan(n) {
  let p = plans.get(n);
  if (!p) {
    const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2), rev = new Uint32Array(n);
    for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = Math.sin((2 * Math.PI * i) / n); }
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i & (1 << b)) r |= 1 << (bits - 1 - b); rev[i] = r; }
    plans.set(n, (p = { cos, sin, rev }));
  }
  return p;
}

/** In-place forward transform of a power-of-two length signal. */
export function fft(re, im) {
  const n = re.length, { cos, sin, rev } = plan(n);
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2, step = n / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0, t = 0; k < half; k++, t += step) {
        const a = start + k, b = a + half, c = cos[t], s = sin[t];
        const xr = re[b] * c + im[b] * s, xi = im[b] * c - re[b] * s;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
      }
    }
  }
}

export const hann = (n) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));

/**
 * Walk over centred, zero-padded frames of a real signal and hand each spectrum to `use(t, re, im)`.
 * Two real frames share one transform. Only bins 0..size/2 are valid.
 */
export function eachFrame(y, size, hop, window, use) {
  const count = 1 + Math.floor(y.length / hop), re = new Float64Array(size), im = new Float64Array(size);
  const half = size / 2, ar = new Float64Array(half + 1), ai = new Float64Array(half + 1), br = new Float64Array(half + 1), bi = new Float64Array(half + 1);
  for (let t = 0; t < count; t += 2) {
    const s0 = t * hop - half, s1 = s0 + hop, pair = t + 1 < count;
    for (let i = 0; i < size; i++) {
      const w = window ? window[i] : 1;
      re[i] = (y[s0 + i] || 0) * w;
      im[i] = pair ? (y[s1 + i] || 0) * w : 0;
    }
    fft(re, im);
    for (let k = 0; k <= half; k++) {
      const j = (size - k) % size;
      ar[k] = (re[k] + re[j]) / 2; ai[k] = (im[k] - im[j]) / 2;
      br[k] = (im[k] + im[j]) / 2; bi[k] = (re[j] - re[k]) / 2;
    }
    use(t, ar, ai);
    if (pair) use(t + 1, br, bi);
  }
  return count;
}
