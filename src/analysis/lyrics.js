// Ordinary text matching: puts the times the speech model heard onto the words you know.
import { spoken, swap, worth } from "./texts.js";

const token = (w) => w.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "");
const clean = (x) => Math.round(x * 1000) / 1000;

const WIDTH = 28, FULL = 36, REST = 4; // letters in a good line, and the most that fit on a phone; seconds of silence that always end a line
/**
 * Breaks a long run of heard words into singable lines of about the same length. Each break is worth more the longer the singer pauses there, and
 * after a comma, the end of a sentence or before a capital. All breaks are weighed together, so one pause for breath doesn't leave a word on its own.
 */
export function toLines(words) {
  const list = words.filter((w) => token(w.w)), n = list.length, starts = (w) => /^\p{Lu}/u.test(w) && !/^I\b/.test(w); // "I" and "I'm" are capitals anywhere
  const size = [0];
  for (const w of list) size.push(size.at(-1) + w.w.length + 1);
  const gap = (i) => list[i].t - list[i - 1].e; // the pause before word `i`
  const worth = (i) => 1.6 * Math.min(1.5, Math.max(0, gap(i))) + (/[.?!]["”']?$/.test(list[i - 1].w) ? 1.3 : /[,;:]$/.test(list[i - 1].w) ? 0.5 : 0) + (starts(list[i].w) ? 0.8 : 0);
  const uneven = (from, to) => { const l = size[to] - size[from] - 1; return ((l - WIDTH) / (l < WIDTH ? 14 : 9)) ** 2 + (l > FULL ? 2 : 0); };
  const best = [0], back = [0];
  for (let to = 1; to <= n; to++) {
    best[to] = Infinity;
    for (let from = to - 1; from >= 0; from--) {
      const cost = best[from] + uneven(from, to) - (from ? worth(from) : 0);
      if (cost < best[to]) { best[to] = cost; back[to] = from; }
      if (from && gap(from) >= REST) break;
      if (size[to] - size[from] > 3 * FULL) break;
    }
  }
  const lines = [];
  for (let to = n; to > 0; to = back[to]) lines.unshift({ words: list.slice(back[to], to) });
  return lines;
}

const PART = /^[\s[({]*(?:(?:pre|post)?-?\s?chorus|verse|bridge|refrain|hook|intro|outro|solo|instrumental|interlude|ad[\s-]?libs?|פזמון|בית|גשר|מעבר|פתיחה|סיום)[\s\d'׳א-ד]{0,4}[\])}\s]*:?\s*$/iu;
const SHOUT = /^[\s[(]*(?=.*\p{Lu})[^\p{Ll}\p{Lo}]{2,24}:\s*$/u; // "BALLAD:"
const AGAIN = /(?:[[(]\s*(?:[x×]\s*([2-9])|([2-9])\s*[x×])\s*[\])]|(?<!\S)[x×]([2-9]))[\s.,]*$/iu;

/**
 * Pasted lyrics the way they are sung. Names of parts are put in square brackets, so they are not taken for singing.
 * "(x2)" writes out again what it stands for: its line, or the lines above it when it stands alone. In text copied from
 * right to left pages, punctuation often lands at the wrong end of the line, so it is moved back.
 */
export function tidyLyrics(text) {
  const out = [];
  let top = 0, open = false; // where the current block starts
  for (let line of text.split(/\r?\n/)) {
    line = line.trim();
    if (!line) { out.push(""); open = false; continue; }
    if (/\[\d+:[\d.]+\]/.test(line)) { out.push(line); continue; }
    if (PART.test(line) || SHOUT.test(line)) { out.push(`[${line.replace(/[[\](){}:]/g, "").trim()}]`); open = false; continue; }
    const again = /^\[.*\p{L}{2}/u.test(line) ? null : AGAIN.exec(line), times = again ? +(again[1] || again[2] || again[3]) : 1;
    if (again) line = line.slice(0, again.index).trim();
    if (!line) {
      const block = out.slice(top).filter(Boolean);
      while (out.length && !out.at(-1)) out.pop();
      for (let i = 1; i < times; i++) out.push(...block);
      top = out.length;
      open = false;
      continue;
    }
    if (/[א-ת]/.test(line)) {
      const [, stray, rest] = /^([.,;:!?]*[’‘'׳]?)\s*(.*)$/u.exec(line);
      // The mark that shortens God's name belongs to the last word.
      if (stray) line = rest + (/[’‘'׳]/.test(stray) && /(?:^|\s)[\u0591-\u05c7בלמכוש]*ה[\u0591-\u05c7]*$/u.test(rest) ? "'" : "") + stray.replace(/[’‘'׳]/g, "");
    }
    if (!open) { top = out.length; open = true; }
    for (let i = 0; i < times; i++) out.push(line);
  }
  return out.join("\n");
}

/** Pasted text to lines. Understands [01:23.45] time stamps; skips headings such as [Chorus]. */
export function parseLyrics(text) {
  const out = [];
  for (const raw of tidyLyrics(text).split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)], words = raw.replace(/\[[^\]]*\]|<[^>]*>/g, "").trim();
    if (!words) continue;
    if (stamps.length) for (const [, m, s] of stamps) out.push({ t: 60 * m + +s, text: words });
    else out.push({ t: null, text: words });
  }
  const timed = out.length > 0 && out.every((l) => l.t !== null);
  return timed ? out.sort((a, b) => a.t - b.t) : out.map((l) => ({ t: null, text: l.text }));
}

const OPEN = 0.8, MORE = 0.04; // for leaving letters out: starting costs, going on hardly does, since whole lines can be missing on either side
const like = (a, b) => { const c = swap(a, b); return c < 1 ? Math.min(worth(a), worth(b)) * (1 - 2 * c) : -1; };

/**
 * Follows the pasted words through the heard ones by how they sound, since many are misheard, split or run together.
 * Returns pairs [letter of a, letter of b] in order.
 */
function follow(a, b, more) {
  // Three ways to be at a place: on a pair of letters (0), leaving out letters of a (1), or of b (2).
  const w = b.length + 1, back = new Uint8Array((a.length + 1) * w), low = -1e9;
  let on0 = new Float32Array(w), a0 = new Float32Array(w).fill(low), b0 = new Float32Array(w).fill(low); // the row before, and this one
  let on = new Float32Array(w), skipA = new Float32Array(w).fill(low), skipB = new Float32Array(w).fill(low);
  const kinds = [...new Set(b)], kind = Uint16Array.from(b, (c) => kinds.indexOf(c)), rows = new Map([...new Set(a)].map((x) => [x, Float32Array.from(kinds, (y) => like(x, y))]));
  let best = 0, end = -1;
  for (let i = 1; i <= a.length; i++) {
    const row = rows.get(a[i - 1]);
    for (let j = 1; j <= b.length; j++) {
      const from = Math.max(on0[j - 1], a0[j - 1], b0[j - 1], 0); // leaving out the start or the end of the song costs nothing
      const way = from === 0 ? 3 : from === on0[j - 1] ? 0 : from === a0[j - 1] ? 1 : 2;
      on[j] = from + row[kind[j - 1]];
      const upOn = on0[j] - OPEN, upA = a0[j] - more, upB = b0[j] - OPEN;
      const up = Math.max(upOn, upA, upB);
      skipA[j] = up;
      const leftOn = on[j - 1] - OPEN, leftB = skipB[j - 1] - more;
      skipB[j] = Math.max(leftOn, leftB);
      back[i * w + j] = way | (up === upA ? 4 : up === upOn ? 0 : 8) | (leftB >= leftOn ? 16 : 0);
      if (on[j] > best) { best = on[j]; end = i * w + j; }
    }
    [on0, on, a0, skipA, b0, skipB] = [on, on0, skipA, a0, skipB, b0];
  }
  const pairs = [];
  if (end < 0) return { pairs, score: 0 };
  let i = Math.floor(end / w), j = end % w, state = 0;
  while (i > 0 && j > 0) {
    const d = back[i * w + j];
    if (state === 0) { pairs.push([i - 1, j - 1]); i--; j--; state = d & 3; if (state === 3) break; }
    else if (state === 1) { i--; state = d & 4 ? 1 : d & 8 ? 2 : 0; }
    else { j--; state = d & 16 ? 2 : 0; }
  }
  return { pairs: pairs.reverse(), score: best };
}

/** Words as one string of sounds, knowing which word each letter belongs to. */
function letters(words) {
  let s = "";
  const of = [], from = [];
  words.forEach((w, n) => { from.push(s.length); for (const c of spoken(w, true)) if (c.length === 1) { s += c; of.push(n); } });
  return { s, of, from };
}

const FITS = 0.45, REPEAT = 0.45, GUESS = 0.3, TIGHT = 0.4; // how much of a word, and of a line sung again, has to sound right
/** For each word of a: { t, e, on: [first, last word of b] } where it was heard, or null. `fitting` is the share of all sounds that fit. */
function place(a, b, heard, more = MORE) {
  const { pairs, score } = follow(a.s, b.s, more), out = a.from.map(() => null), fit = new Float32Array(a.from.length), all = new Float32Array(a.from.length);
  for (let i = 0; i < a.s.length; i++) all[a.of[i]] += worth(a.s[i]);
  const at = a.from.map(() => []);
  for (const [i, j] of pairs) { fit[a.of[i]] += Math.max(0, like(a.s[i], b.s[j])); at[a.of[i]].push([i - a.from[a.of[i]], j]); }
  let used = -1; // the last heard word that a word was found in
  at.forEach((hits, n) => {
    if (!hits.length || fit[n] < FITS * all[n]) return;
    const first = b.of[hits[0][1]], last = b.of[hits.at(-1)[1]], when = (j) => { const h = heard[b.of[j]], k = j - b.from[b.of[j]]; return h.t + ((h.e - h.t) * k) / Math.max(1, (b.from[b.of[j] + 1] ?? b.s.length) - b.from[b.of[j]]); };
    out[n] = { t: first > used ? heard[first].t : when(hits[0][1]), e: heard[last].e, on: [first, last] };
    used = last;
  });
  return { out, score };
}

/**
 * `known`: lines from parseLyrics. `heard`: words [{w, t, e}] from the speech model.
 * Returns { lines, timing } where timing is "words" (matched), "lines" (from time stamps) or "rough" (spread out).
 */
export function align(known, heard, duration) {
  if (!known.length) return { lines: toLines(heard), timing: "words" };
  const lines = known.map((l) => ({ t: l.t, words: l.text.split(/\s+/).map((w) => ({ w })) })), flat = lines.flatMap((l) => l.words);
  const mine = letters(flat.map((x) => x.w)), theirs = letters(heard.map((x) => x.w)), { out: places } = place(mine, theirs, heard);
  together(lines, places);
  const found = places.filter(Boolean).length, matched = found >= 0.25 * Math.min(flat.length, heard.length) && found >= Math.min(3, flat.length);
  const stamped = known[0].t !== null, again = matched && !stamped ? sungAgain(lines, places, heard) : [];
  if (matched) places.forEach((p, i) => { if (p) Object.assign(flat[i], { t: p.t, e: p.e }); });
  if (matched && !stamped) guess(flat, places, heard, again);
  if (stamped) {
    // The stamps may come from another edit of the song, so slide them to where the words were heard.
    const gaps = lines.filter((l) => l.words[0].t !== undefined).map((l) => l.words[0].t - l.t).sort((a, b) => a - b);
    const shift = gaps.length >= 3 ? gaps[gaps.length >> 1] : 0;
    for (const l of lines) l.t = Math.max(0, l.t + shift);
    lines.forEach((l, i) => {
      const next = lines[i + 1]?.t ?? duration;
      for (const w of l.words) if (w.t !== undefined && (w.t < l.t - 2 || w.t > next + 2)) { delete w.t; delete w.e; }
      l.words[0].t ??= l.t;
    });
  } else if (!matched) {
    // Nothing to go on: spread the lines over the part of the song that has singing.
    const from = heard[0]?.t ?? Math.min(8, duration * 0.05), to = Math.max(from + 1, heard.at(-1)?.e ?? duration * 0.95);
    let n = 0;
    for (const l of lines) { l.words[0].t = from + ((to - from) * n) / flat.length; n += l.words.length; }
  }
  if (stamped && !matched) spreadLines(lines, duration);
  fill(flat, duration);
  if (again.length) { for (const l of again) fill(l.words, l.words.at(-1).e ?? duration); lines.push(...again); lines.sort((a, b) => a.words[0].t - b.words[0].t); }
  return {
    lines: lines.map((l) => ({ words: l.words.map((w) => ({ w: w.w, t: clean(w.t), e: clean(w.e) })) })),
    timing: matched ? "words" : stamped ? "lines" : "rough",
  };
}

const STEADY = 2, MOST = 0.5; // seconds a line may be off, and how many of the lines may not be
/**
 * Looked up lyrics with times, moved to where the words were heard, or null when they aren't the words of this recording. In the right ones, the
 * lines that sound like something heard are all off by the same amount. Lines after the end of the recording are left out.
 */
export function moved(text, heard, duration) {
  const known = parseLyrics(text);
  if (!known.length || known[0].t === null || !heard.length) return null;
  const words = known.map((l) => l.text.split(/\s+/)), places = place(letters(words.flat()), letters(heard.map((x) => x.w)), heard).out, off = [];
  let n = 0;
  for (const [i, l] of known.entries()) {
    const first = places.slice(n, n + words[i].length).findIndex(Boolean);
    if (first >= 0 && first < 3) off.push(places[n + first].t - 0.3 * first - l.t);
    n += words[i].length;
  }
  const shift = [...off].sort((a, b) => a - b)[off.length >> 1], right = off.filter((o) => Math.abs(o - shift) < STEADY).length;
  if (right < 5 || right < MOST * off.length || right < 0.25 * known.length) return null;
  const stamp = (t) => `[${String(Math.floor(t / 60)).padStart(2, "0")}:${(t % 60).toFixed(2).padStart(5, "0")}]`;
  return known.map((l) => ({ ...l, t: l.t + shift })).filter((l) => l.t >= 0 && l.t < duration - 1).map((l) => `${stamp(l.t)} ${l.text}`).join("\n");
}

const PAUSE = 5; // seconds: nobody rests that long inside a line
/** When a line was found partly here and partly much later, keeps the larger part. */
function together(lines, places) {
  let n = 0;
  for (const { words } of lines) {
    const parts = [];
    let last = null;
    for (let i = n; i < n + words.length; i++) {
      if (!places[i]) continue;
      if (!last || places[i].t - last.e > PAUSE) parts.push([]);
      parts.at(-1).push(i);
      last = places[i];
    }
    const best = parts.reduce((a, b) => (b.length > a.length ? b : a), []);
    for (const p of parts) if (p !== best) for (const i of p) places[i] = null;
    n += words.length;
  }
}

/** Words that no sound was found for go where something else was heard between their neighbours: probably them, misheard. */
function guess(flat, places, heard, again) {
  const taken = (h) => again.some((l) => h.t >= l.from && h.t <= l.to);
  for (let i = 0; i < flat.length; i++) {
    if (places[i]) continue;
    let k = i;
    while (k < flat.length && !places[k]) k++;
    const from = i ? places[i - 1].on[1] + 1 : 0, to = k < flat.length ? places[k].on[0] : heard.length, free = heard.slice(from, to).filter((h) => !taken(h)), n = k - i;
    if (free.length >= 2 && free.length >= n * GUESS) for (let x = 0; x < n; x++) { const p = (x * free.length) / n, h = free[Math.floor(p)]; flat[i + x].t = h.t + (h.e - h.t) * (p % 1); }
    i = k;
  }
}

/** Lyrics often give a chorus once. Finds where its lines are sung again, in the stretches that no pasted word was found for. */
function sungAgain(lines, places, heard) {
  const at = [], spare = new Set(heard.keys()), out = [];
  let n = 0;
  for (const l of lines) { at.push(n); n += l.words.length; }
  places.forEach((p) => { if (p) for (let k = p.on[0]; k <= p.on[1]; k++) spare.delete(k); });
  // A stretch inside a line is part of that line.
  lines.forEach((l, i) => { const own = places.slice(at[i], at[i] + l.words.length).filter(Boolean); if (own.length) for (let k = own[0].on[0]; k <= own.at(-1).on[1]; k++) spare.delete(k); });
  const kinds = [...new Map(lines.map((l) => [l.words.map((w) => w.w).join(" "), l.words.map((w) => w.w)])).values()].map((words) => ({ words, ...letters(words) })).filter((k) => k.s.length >= 6);
  for (let from = 0; from < heard.length; from++) {
    if (!spare.has(from)) continue;
    let to = from;
    while (spare.has(to)) to++;
    const look = (lo, hi) => {
      if (hi - lo < 2) return;
      const part = heard.slice(lo, hi), sound = letters(part.map((h) => h.w));
      let best = null;
      for (const k of kinds) {
        const { out: p, score } = place(k, sound, part, TIGHT), hits = p.filter(Boolean), whole = [...k.s].reduce((s, c) => s + worth(c), 0);
        if (hits.length >= 2 && score >= Math.max(3, REPEAT * whole) && (!best || score * (score / whole) > best.score)) best = { score: score * (score / whole), k, p, hits };
      }
      if (!best) return;
      const first = lo + best.hits[0].on[0], last = lo + best.hits.at(-1).on[1];
      out.push({ t: null, from: heard[first].t, to: heard[last].t, words: best.k.words.map((w, i) => ({ w, ...(best.p[i] && { t: best.p[i].t, e: best.p[i].e }) })) });
      look(lo, first);
      look(last + 1, hi);
    };
    look(from, to);
    from = to;
  }
  return out;
}

/**
 * Words of lines that only have a starting time: long words take longer, and all lines are sung about as fast as the song's quicker ones, so what is
 * left before the next line is a rest.
 */
function spreadLines(lines, duration) {
  const size = (w) => token(w.w).length + 1.5, long = (l) => l.words.reduce((n, w) => n + size(w), 0), room = lines.map((l, i) => Math.max(0, (lines[i + 1]?.t ?? duration) - l.t));
  const rates = lines.slice(0, -1).map((l, i) => room[i] / long(l)).filter((r) => r > 0).sort((a, b) => a - b), pace = Math.min(0.16, Math.max(0.05, rates[Math.floor(rates.length * 0.2)] ?? 0.08));
  lines.forEach((l, i) => {
    const step = Math.min(pace, (0.95 * room[i]) / long(l));
    let t = l.t;
    for (const w of l.words) { w.t = t; t += size(w) * step; w.e = t; }
  });
}

/** Give words that were not matched a time between their neighbours. */
function fill(words, duration, each = 0.5) {
  let last = 0;
  for (const w of words) if (w.t !== undefined) { if (w.t < last) { delete w.t; delete w.e; } else last = w.t; }
  for (let i = 0; i < words.length; i++) {
    if (words[i].t !== undefined) continue;
    let j = i;
    while (j < words.length && words[j].t === undefined) j++;
    const end = words[j]?.t ?? duration, start = i ? words[i - 1].t : Math.max(0, end - each * (j - i)), step = Math.min(each, (end - start) / (j - i + 1));
    for (let k = i; k < j; k++) words[k].t = start + step * (k - i + (i ? 1 : 0));
  }
  words.forEach((w, i) => {
    const next = words[i + 1]?.t ?? duration;
    w.e = Math.max(w.t, Math.min(w.e ?? w.t + 0.6, Math.max(next, w.t + 0.05)));
  });
}
