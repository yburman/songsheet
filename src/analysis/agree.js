// Compares several hearings of the same singing. Where they agree the words are most likely right; where they don't, the
// line is worth hearing again. Ordinary code, not AI.
const token = (w) => w.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "");

/** Pairs up two lists of heard words, by spelling and by time: [[index or -1, index or -1], …] in order. */
function pairUp(a, b) {
  const w = b.length + 1, cost = new Float64Array((a.length + 1) * w), FAR = 0.3; // what a second apart costs, next to 1 for another word
  for (let i = 0; i <= a.length; i++) cost[i * w] = i;
  for (let j = 1; j < w; j++) cost[j] = j;
  const both = (i, j) => cost[(i - 1) * w + j - 1] + (a[i - 1].key === b[j - 1].key ? 0 : 1) + FAR * Math.abs(a[i - 1].t - b[j - 1].t);
  for (let i = 1; i <= a.length; i++) for (let j = 1; j < w; j++) cost[i * w + j] = Math.min(both(i, j), cost[(i - 1) * w + j] + 1, cost[i * w + j - 1] + 1);
  const out = [];
  for (let i = a.length, j = b.length; i || j;) {
    if (i && j && cost[i * w + j] === both(i, j)) out.push([--i, --j]);
    else if (i && cost[i * w + j] === cost[(i - 1) * w + j] + 1) out.push([--i, -1]);
    else out.push([-1, --j]);
  }
  return out.reverse();
}

/**
 * Settles on one text by majority. `hearings` are lists of { w, t, e }, the most trusted first: it wins when there is no majority.
 * Returns { words, doubts }, the doubts as { t, much }: the share of hearings, from 0 to 1, that disagree about a word there.
 */
export function vote(hearings) {
  const heard = hearings.map((h) => h.map((w) => ({ ...w, key: token(w.w) })).filter((w) => w.key));
  let places = heard[0].map((w) => [w]);
  heard.slice(1).forEach((h, k) => {
    const first = places.map((p) => p.find(Boolean));
    places = pairUp(first, h).map(([i, j]) => [...(i < 0 ? Array(k + 1).fill(null) : places[i]), j < 0 ? null : h[j]]);
  });
  const words = [], doubts = [];
  for (const place of places) {
    let best = null, most = 0;
    for (const x of place) {
      const votes = place.filter((y) => y?.key === x?.key).length;
      if (votes > most) { most = votes; best = x; }
    }
    if (best) { const { key, ...word } = best; words.push(word); }
    if (most < place.length) doubts.push({ t: place.find(Boolean).t, much: 1 - most / place.length });
  }
  words.sort((a, b) => a.t - b.t);
  return { words, doubts };
}

export const WINDOW = 10; // seconds
export const ENOUGH = 4; // doubt in a stretch that makes it worth the wait. One hearing of three disagreeing about a word adds a third.
/** The stretches most worth hearing again: [{ from, to }] in order, each at least 10 s, at most `share` of the song together. A clear song has none. */
export function worthAnother(doubts, duration, share) {
  const n = Math.floor(duration), much = new Float64Array(n), taken = new Uint8Array(n);
  for (const d of doubts) if (d.t < n) much[Math.max(0, Math.floor(d.t))] += d.much;
  for (let left = share * duration; left >= WINDOW; left -= WINDOW) {
    let at = -1, most = ENOUGH;
    for (let s = 0; s + WINDOW <= n; s++) {
      let sum = 0, free = true;
      for (let k = s; k < s + WINDOW && free; k++) { sum += much[k]; free = !taken[k]; }
      // Every stretch costs a moment to find its place in the video, so leave no slivers between two of them.
      const near = [1, 2, 3, 4].some((g) => (taken[s - g] && !taken[s - 1]) || (taken[s + WINDOW - 1 + g] && !taken[s + WINDOW]));
      if (free && !near && sum > most) { most = sum; at = s; }
    }
    if (at < 0) break;
    taken.fill(1, at, at + WINDOW);
  }
  const out = [];
  for (let s = 0; s < n; s++) if (taken[s]) { if (s && taken[s - 1]) out.at(-1).to = s + 1; else out.push({ from: s, to: s + 1 }); }
  return out;
}

/** Puts what was heard the second time in place of what was heard the first time. */
export const patch = (words, { from, to }, again) => {
  const inside = (w) => (w.t + w.e) / 2 >= from && (w.t + w.e) / 2 < to;
  return [...words.filter((w) => !inside(w)), ...again.filter(inside)].sort((a, b) => a.t - b.t);
};

/** How much later, in seconds, a second recording of the same music starts than `guess` says. Compares the ups and downs of loudness. */
export function slip(song, again, guess, rate, reach = 1.5) {
  const hop = Math.round(rate / 50), most = Math.round(reach * 50);
  const rises = (y, from, count) => {
    const loud = new Float64Array(count + 1), out = new Float64Array(count);
    for (let f = 0; f <= count; f++) { let v = 1e-6; for (let i = 0, p = Math.round(from) + f * hop; i < hop; i++) v += (y[p + i] || 0) ** 2; loud[f] = Math.log(v); }
    for (let f = 0; f < count; f++) out[f] = loud[f + 1] - loud[f];
    return out;
  };
  const count = Math.floor(again.length / hop) - 1, b = rises(again, 0, count), a = rises(song, guess * rate - most * hop, count + 2 * most);
  let best = -Infinity, at = most;
  for (let d = 0; d <= 2 * most; d++) {
    let dot = 0, size = 1e-9;
    for (let f = 0; f < count; f++) { dot += a[d + f] * b[f]; size += a[d + f] ** 2; }
    const score = dot / Math.sqrt(size);
    if (score > best) { best = score; at = d; }
  }
  return (at - most) / 50;
}
