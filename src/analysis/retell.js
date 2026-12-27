// A song that sings part of a prayer mostly sings on in it. Once some of it was recognized (see texts.js), this goes through everything that was heard
// again, letter by letter, with only that passage in mind: on to the next word, or back to where a line is sung again.
import { spoken, swap, worth } from "./texts.js";

const BEFORE = 12, AFTER = 40;   // words of the text around those already found that may be sung too
const JUMP = 2.2, LEAVE = 1.2;   // what it costs to go elsewhere in the text, and to go on with something that isn't in it
const OFTEN = 0.06, NEVER = 0.1; // for every letter of a word that was sung before, for each time, and against words that never were
const GAP = 3;                   // words that may go unheard in the middle of a stretch
const POOR = 0.5;                // how badly an end of a stretch may fit
// How much of a stretch has to fit when fewer letters than this do. Below it, stretches of 111 songs that have nothing to do with the text fitted too.
const ENOUGH = [[5, Infinity], [8, 0.85], [12, 0.75], [Infinity, 0.645]];
const MOSTLY = 0.5;              // of a song has to be from the text, or else it only quotes it, and is left as it is
const HALF = 0.4;                // of a word has to be heard for it to count at the start or end of a stretch
const alone = (c) => 0.6 * worth(c);

/**
 * `heard`: [{ w, t, e }], `sung`: places of the words of `texts` that were found in it (see correct). Returns { words, share }: the song written from
 * the text where it may be that, and as it was heard elsewhere. `share` is the part of the heard words that the text accounts for.
 */
export function retell(heard, texts, sung) {
  const spots = [];
  for (const w of [...sung].sort((a, b) => a - b)) {
    const line = texts.lines.findLastIndex((l) => l <= w), lo = Math.max(texts.lines[line], w - BEFORE), hi = Math.min(texts.lines[line + 1] ?? texts.words.length, w + AFTER);
    if (spots.length && lo <= spots.at(-1).hi) spots.at(-1).hi = Math.max(hi, spots.at(-1).hi); else spots.push({ lo, hi });
  }
  // The text as letters, each knowing its word. A place is the gap before a letter, or the end. Spots don't run on into each other.
  const words = spots.flatMap(({ lo, hi }) => Array.from({ length: hi - lo }, (_, i) => lo + i)), text = [], of = [], starts = [];
  words.forEach((w, k) => { starts.push(text.length); for (const c of spoken(texts.words[w])) { text.push(c); of.push(k); } });
  const n = text.length, first = new Uint8Array(n + 1), parted = new Uint8Array(n + 1);
  starts.forEach((s, k) => { first[s] = 1; if (k && words[k - 1] !== words[k] - 1) parted[s] = 1; });
  const said = heard.map((h) => spoken(h.w)), letters = said.flatMap((s, i) => [...s].map((c, x) => ({ c, i, x }))), m = letters.length;
  if (!n || !m) return { words: heard, share: 0 };

  /** For each heard letter, the letter of the text it is, or -1; and where it was in the text, or `n + 1` outside of it. */
  function walk(usual, enter) {
    const W = n + 2, OUT = n + 1, back = new Uint8Array((m + 1) * W), jump = new Int16Array((m + 1) * W); // 1 the same letter, 2 only heard, 3 only written, 4 from elsewhere
    let prev = new Float64Array(W).fill(-Infinity);
    prev[OUT] = 0;
    for (let i = 0; i <= m; i++) {
      const next = new Float64Array(W).fill(-Infinity), l = letters[i - 1], b = i * W;
      if (!i) next[OUT] = 0;
      else {
        next[OUT] = prev[OUT]; back[b + OUT] = 2;
        for (let j = 0; j <= n; j++) {
          next[j] = prev[j] - alone(l.c); back[b + j] = 2;
          if (!j) continue;
          const cost = swap(l.c, text[j - 1]), w = Math.min(worth(l.c), worth(text[j - 1])), v = prev[j - 1] + (cost < 1 ? w * (1 - 2 * cost + usual[of[j - 1]]) : -1);
          if (v > next[j] && !(parted[j - 1] && back[b - W + j - 1] !== 4)) { next[j] = v; back[b + j] = 1; }
        }
      }
      const skip = () => { for (let j = 1; j <= n; j++) { const v = next[j - 1] - alone(text[j - 1]); if (v > next[j] && !parted[j - 1]) { next[j] = v; back[b + j] = 3; } } };
      skip();
      if (i < m && (!i || letters[i].i !== l.i)) { // between two heard words
        let best = OUT;
        for (let j = 0; j <= n; j++) if ((first[j] || j === n) && next[j] > next[best]) best = j;
        const top = next[best];
        for (const [k, s] of starts.entries()) if (top - enter[k] > next[s]) { next[s] = top - enter[k]; back[b + s] = 4; jump[b + s] = best; }
        if (best !== OUT && top - LEAVE > next[OUT]) { next[OUT] = top - LEAVE; back[b + OUT] = 4; jump[b + OUT] = best; }
        skip();
      }
      prev = next;
    }
    const at = new Int32Array(m).fill(-1);
    let j = prev.indexOf(Math.max(...prev)), landed = [];
    for (let i = m; i > 0 || (j !== OUT && back[j] === 4) || (j !== OUT && back[j] === 3);) {
      const how = back[i * W + j];
      if (how === 4) { if (j !== OUT) landed.push(j); j = jump[i * W + j]; } else if (how === 3) j--; else if (how === 1) { at[--i] = --j; } else { i--; if (j !== OUT) at[i] = -2 - j; }
    }
    return { at, landed };
  }

  let usual = words.map((w) => (sung.has(w) ? 0 : -0.02)), way = walk(usual, words.map(() => JUMP));
  // Songs repeat themselves, so what was sung more than once, and where a line began more than once, is the likelier the next time.
  for (let again = 0; again < 2; again++) {
    const times = new Float32Array(words.length), began = new Float32Array(words.length);
    let last = -1;
    for (const x of way.at) if (x >= 0 && of[x] !== last) times[(last = of[x])]++;
    for (const s of way.landed) began[of[s]]++;
    usual = words.map((_, k) => (times[k] ? OFTEN * Math.min(4, times[k] - 1) : -NEVER));
    way = walk(usual, words.map((_, k) => (began[k] > 1 && began[k] > 0.4 * times[k] ? JUMP - 0.6 : 1.5 * JUMP)));
  }

  // The words of each stretch that goes straight on, with the time of the first of their letters that was heard.
  const time = ({ i, x }) => heard[i].t + ((heard[i].e - heard[i].t) * x) / said[i].length, runs = [];
  let run = null, before = null;
  way.at.forEach((x, l) => {
    if (x === -1) { run = before = null; return; }
    if (x < 0) return;
    if (!run || x <= before || of[x] - of[before] > GAP) runs.push((run = new Map()));
    const k = of[x], w = run.get(k) ?? { t: time(letters[l]), i: letters[l].i, hits: 0 };
    w.hits += worth(text[x]) * (1 - swap(letters[l].c, text[x]));
    w.last = letters[l].i;
    run.set(k, w);
    before = x;
  });
  const out = [], used = new Set();
  for (const [which, r] of runs.entries()) {
    if (r.size === 1 && runs[which + 1]?.keys().next().value === r.keys().next().value) continue; // begun twice
    const size = (k) => { let s = 0; for (let j = starts[k]; j < (starts[k + 1] ?? n); j++) s += worth(text[j]); return s; }, keys = [...r.keys()].sort((a, b) => a - b), weak = (k) => r.get(k).hits < HALF * size(k);
    /** How much of some neighbouring words, and of what was heard there, fits. */
    const good = (part) => {
      const own = part.map((k) => r.get(k)).filter(Boolean), lo = Math.min(...part), hi = Math.max(...part), hits = own.reduce((s, x) => s + x.hits, 0), all = (list) => list.reduce((s, c) => s + worth(c), 0);
      if (!own.length) return { share: 0, hits };
      return { hits, share: hits / Math.max(all(text.slice(starts[lo], starts[hi + 1] ?? n)), all([...said.slice(Math.min(...own.map((x) => x.i)), Math.max(...own.map((x) => x.last)) + 1).join("")])) };
    };
    while (keys.length && weak(keys[0])) keys.shift();
    while (keys.length && weak(keys.at(-1))) keys.pop();
    // Chance alone finds something in any words. A stretch has to sound like the text as a whole, the more so the shorter it is, and at both ends.
    while (keys.length > 3) {
      const poor = (part) => part.reduce((most, _, d) => (d >= 2 && good(part.slice(0, d + 1)).share < POOR ? d + 1 : most), 0), front = poor(keys), end = poor([...keys].reverse());
      if (!front && !end) break;
      if (front >= end) keys.splice(0, front); else keys.splice(-end);
    }
    const { share, hits } = keys.length ? good(keys) : { share: 0 };
    if (!keys.length || share < ENOUGH.find(([most]) => hits < most)[1]) continue;
    const list = Array.from({ length: keys.at(-1) - keys[0] + 1 }, (_, d) => ({ k: keys[0] + d, ...r.get(keys[0] + d) })), end = heard[list.at(-1).last].e;
    for (let i = list[0].i; i <= list.at(-1).last; i++) used.add(i);
    list.forEach((x, d) => {
      if (x.t === undefined) { let z = d; while (list[z].t === undefined) z++; x.t = list[d - 1].t + (list[z].t - list[d - 1].t) / (z - d + 1); }
    });
    list.forEach((x, d) => {
      const next = list[d + 1]?.t ?? end, rest = heard.findLast((h) => h.t < next - 0.01 && h.t <= end)?.e ?? next;
      out.push({ w: texts.words[words[x.k]].replace(/יהוה/, "ה'").replace(/[.,:;]+$/, ""), t: x.t, e: Math.max(x.t + 0.05, Math.min(next, rest)) });
    });
  }
  if (used.size < MOSTLY * heard.length) return { words: heard, share: 0 };
  heard.forEach((h, i) => { if (!used.has(i)) out.push(h); });
  return { words: out.sort((a, b) => a.t - b.t), share: used.size / heard.length };
}
