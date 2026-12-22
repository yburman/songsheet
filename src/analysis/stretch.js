// Slows sound down without lowering its pitch, to undo a video that was played faster. (WSOLA: overlapping slices, each
// slid to where it fits the one before.) Works on a stream: feed it pieces of any length.
export function stretcher(rate, sr) {
  if (rate === 1) return { push: (x) => x };
  const size = 2 * Math.round(sr * 0.02), half = size / 2, reach = Math.round(sr * 0.012), step = half / rate; // 40 ms slices
  const fade = Float32Array.from({ length: half }, (_, i) => 0.5 - 0.5 * Math.cos((Math.PI * (i + 0.5)) / half));
  let held = new Float32Array(0), base = 0; // samples not used up yet, and where they start in the input
  let at = 0, tail = null;                  // slices written, and the sound that would naturally come next
  return {
    push(x) {
      const all = new Float32Array(held.length + x.length);
      all.set(held); all.set(x, held.length);
      const out = [];
      for (;; at++) {
        const want = Math.round(at * step) - base;
        if (want + reach + size > all.length) break;
        let from = Math.max(0, want);
        if (tail) {
          let best = -Infinity;
          const score = (s, skip) => {
            let dot = 0, energy = 1e-9;
            for (let i = 0; i < half; i += skip) { const v = all[s + i]; dot += v * tail[i]; energy += v * v; }
            return dot / Math.sqrt(energy);
          };
          const lo = Math.max(0, want - reach), hi = want + reach;
          for (let s = lo; s <= hi; s += 4) { const v = score(s, 4); if (v > best) { best = v; from = s; } }
          best = -Infinity;
          for (let s = Math.max(lo, from - 3), to = Math.min(hi, from + 3); s <= to; s++) { const v = score(s, 2); if (v > best) { best = v; from = s; } }
        }
        const piece = new Float32Array(half);
        for (let i = 0; i < half; i++) piece[i] = tail ? tail[i] * (1 - fade[i]) + all[from + i] * fade[i] : all[from + i];
        out.push(piece);
        tail = all.slice(from + half, from + size);
      }
      const drop = Math.max(0, Math.min(all.length, Math.round(at * step) - base - reach));
      held = all.slice(drop);
      base += drop;
      const y = new Float32Array(out.length * half);
      out.forEach((p, i) => y.set(p, i * half));
      return y;
    },
  };
}
