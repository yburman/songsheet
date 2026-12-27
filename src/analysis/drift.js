// Keeps the sound of a video and the video's own clock together when it stalls while it plays.
export const SPAN = 10; // seconds
/** How far the video's clock is ahead of the sound at second `t`. `drift` has the largest difference seen in every `SPAN` seconds, or null when unknown. */
export function shiftAt(drift, t) {
  const known = [...drift.keys()].filter((k) => drift[k] > -Infinity);
  if (!known.length) return null;
  // The middle one of three, so a single odd value moves nothing.
  const calm = known.map((k, i) => (i && i < known.length - 1 ? [known[i - 1], k, known[i + 1]].map((x) => drift[x]).sort((a, b) => a - b)[1] : drift[k]));
  const at = t / SPAN - 0.5, i = known.findIndex((k) => k >= at);
  if (i <= 0) return calm[i ? calm.length - 1 : 0];
  return calm[i - 1] + ((calm[i] - calm[i - 1]) * (at - known[i - 1])) / (known[i] - known[i - 1]);
}
