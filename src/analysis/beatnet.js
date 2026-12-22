// AI step: Beat This! (Foscarin and others, 2024) hears where the beats and the bars fall. 50 answers a second.
import { eachFrame, hann } from "./fft.js";

const SIZE = 1024, HOP = 441, MELS = 128, PIECE = 1500, EDGE = 6;

/** What the network looks at: loudness per pitch band. `filters` lists [bin, weight] pairs for each band. */
function picture(y, filters) {
  const frames = 1 + Math.floor(y.length / HOP), data = new Float32Array(frames * MELS), mag = new Float64Array(SIZE / 2 + 1);
  eachFrame(y, SIZE, HOP, hann(SIZE), (t, re, im) => {
    if (t >= frames) return;
    for (let k = 0; k < mag.length; k++) mag[k] = Math.hypot(re[k], im[k]) / Math.sqrt(SIZE);
    filters.forEach((f, m) => { let v = 0; for (const [k, w] of f) v += mag[k] * w; data[t * MELS + m] = Math.log1p(1000 * v); });
  });
  return { data, frames };
}

/** `run(data)` answers one piece of 1500 frames with { beat, downbeat }. Returns the same for the whole song. */
export async function hearBeats(y, filters, run) {
  const { data, frames } = picture(y, filters), beat = new Float32Array(frames).fill(-9), downbeat = new Float32Array(frames).fill(-9);
  for (let at = -EDGE; at < frames - EDGE; at += PIECE - 2 * EDGE) {
    const x = new Float32Array(PIECE * MELS), from = Math.max(at, 0);
    x.set(data.subarray(from * MELS, Math.min(at + PIECE, frames) * MELS), (from - at) * MELS);
    const out = await run(x), a = at + EDGE, b = Math.min(at + PIECE - EDGE, frames);
    beat.set(out.beat.subarray(EDGE, EDGE + b - a), a);
    downbeat.set(out.downbeat.subarray(EDGE, EDGE + b - a), a);
  }
  return { beat, downbeat };
}
