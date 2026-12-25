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

const reach = PIECE - 2 * EDGE, WIDE = SIZE / 2;
/** The sound that the network hears at once: samples `from` to `to`, starting `lead` frames into the piece. Null past the end of the song. */
export function beatPiece(k, length) {
  const at = k * reach - EDGE, first = Math.max(at, 0);
  if (at >= 1 + Math.floor(length / HOP) - EDGE) return null;
  // Whole frames of extra sound on both sides, so the edges look as they would in the whole song.
  return { from: Math.max(0, first * HOP - 2 * HOP), to: Math.min(length, (at + PIECE) * HOP + WIDE), lead: first ? 2 : 0 };
}
/** `run(data)` answers one piece of 1500 frames with { beat, downbeat }, for the sound that beatPiece names. */
export async function hearBeats(y, lead, first, filters, run) {
  const { data, frames } = picture(y, filters), x = new Float32Array(PIECE * MELS), pad = first ? EDGE : 0;
  x.set(data.subarray(lead * MELS, Math.min(frames, lead + PIECE - pad) * MELS), pad * MELS);
  return run(x);
}
/** The answers for all pieces put together, 50 a second. */
export function joinBeats(pieces, length) {
  const frames = 1 + Math.floor(length / HOP), beat = new Float32Array(frames).fill(-9), downbeat = new Float32Array(frames).fill(-9);
  pieces.forEach((p, k) => {
    const n = Math.min(reach, frames - k * reach);
    if (n > 0) { beat.set(p.beat.subarray(EDGE, EDGE + n), k * reach); downbeat.set(p.downbeat.subarray(EDGE, EDGE + n), k * reach); }
  });
  return { beat, downbeat };
}
