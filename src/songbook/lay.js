// Puts lyrics under chords when there is no recording to time them by. The sections are matched by name, or by order and by which
// lines come back, as those of a chorus do. Inside a section the chords are simply spread out evenly, so which word they land on is a guess.
// Lyrics with a time on every line give the rows real times, though not the chords in them.
import { tidyLyrics } from "../analysis/lyrics.js";

const SUNG = /^(verse|chorus|bridge|)$/, HEADING = /^\s*[[(]?\s*((?:pre|post)?-?\s?chorus|verse|bridge|refrain|hook|intro|outro|solo|instrumental|interlude)\b[^\])]{0,12}[\])]?\s*:?\s*$/i;
const kind = (name) => name.toLowerCase().replace(/[\s\d]+$/, "").replace(/refrain|hook/, "chorus").replace(/^(pre|post)-?\s?chorus$/, "verse");

const STAMP = /\[(\d+):(\d+(?:\.\d+)?)\]/g;
/** Lyrics to verses: [{ kind, lines, times? }]. Uses headings such as [Chorus] when there are any, blank lines otherwise. `times` is there when every line has one. */
export function stanzas(text) {
  const rows = tidyLyrics(text).split(/\r?\n/).flatMap((raw) => {
    const at = [...raw.matchAll(STAMP)].map(([, m, s]) => 60 * m + +s), line = raw.replace(STAMP, "").trim();
    return at.length ? at.map((t) => ({ line, t })) : [{ line }];
  });
  const isLine = (r) => r.line && !HEADING.test(r.line) && !/^\[[^\]]*\]$/.test(r.line), stamped = rows.filter(isLine).every((r) => r.t !== undefined);
  if (stamped && rows.some((r, i) => i && r.t < rows[i - 1].t)) rows.sort((a, b) => (a.t ?? 0) - (b.t ?? 0)); // one line with several times
  const out = [], headed = rows.some((r) => HEADING.test(r.line));
  let open = null;
  for (const r of rows) {
    const h = HEADING.exec(r.line);
    if (h) out.push((open = { kind: kind(h[1]), lines: [], times: [] }));
    else if (!r.line) { if (!headed) open = null; }
    else if (isLine(r)) { if (!open) out.push((open = { kind: "", lines: [], times: [] })); open.lines.push(r.line); open.times.push(r.t); }
  }
  return out.filter((s) => s.lines.length).map(({ times, ...s }) => (stamped ? { ...s, times } : s));
}

const WRONG_KIND = 0.5, FAR = 2, SKIP = 0.8, INSIDE = 1.5, SHARE = 0.5;
/**
 * Which sung part each line belongs to, for lyrics without headings: as many numbers as there are lines, never going back. A part takes up as much of
 * the song as it has chords. Lines that come back in another verse belong to a chorus. A new part starts with a new verse if it can.
 */
export function partOfLines(words, parts) {
  const bare = (l) => l.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ""), where = new Map(), lines = words.flatMap((s, n) => s.lines.map((l, i) => ({ text: bare(l), n, first: !i, t: s.times?.[i] })));
  for (const l of lines) where.set(l.text, (where.get(l.text) ?? new Set()).add(l.n));
  const total = parts.reduce((n, p) => n + p.chords.length, 0), chorus = parts.some((p) => p.kind === "chorus"), from = lines[0].t ?? 0, to = lines.at(-1).t ?? lines.length;
  let gone = 0;
  const spans = parts.map((p) => [gone / total, (gone += p.chords.length) / total]);
  const cost = (l, i, p) => {
    const at = to > from ? ((l.t ?? i) - from) / (to - from) : 0, [a, b] = spans[p], again = where.get(l.text).size > 1, k = parts[p].kind;
    return (chorus && k && again !== (k === "chorus") ? WRONG_KIND : 0) + FAR * Math.max(0, a - at, at - b);
  };
  let best = parts.map((_, p) => cost(lines[0], 0, p) + SKIP * p);
  const back = [];
  for (let i = 1; i < lines.length; i++) {
    const { first } = lines[i], next = [], row = [];
    for (let p = 0; p < parts.length; p++) {
      let low = Infinity;
      for (let q = 0; q <= p; q++) {
        const c = best[q] + (q === p ? (first ? SHARE : 0) : SKIP * (p - q - 1) + (first ? 0 : INSIDE));
        if (c < low) { low = c; row[p] = q; }
      }
      next[p] = low + cost(lines[i], i, p);
    }
    best = next;
    back.push(row);
  }
  const ends = best.map((c, p) => c + SKIP * (parts.length - 1 - p)), out = [ends.indexOf(Math.min(...ends))];
  for (let i = lines.length - 2; i >= 0; i--) out.unshift(back[i][out[0]]);
  return out;
}

const lyricRows = ({ lines, times }, chords) => {
  // Chords go to lines evenly, then to words evenly. With fewer chords than lines, some lines get none.
  const from = (i) => Math.ceil((i * chords.length) / lines.length);
  return lines.map((line, i) => {
    const words = line.split(/\s+/).map((w) => ({ w, t: 0, c: [] })), mine = chords.slice(from(i), from(i + 1));
    mine.forEach((c, k) => words[Math.floor((k * words.length) / mine.length)].c.push(c));
    return { type: "lyric", words, tail: [], ...(times && { t: times[i] }) };
  });
};

const LONG = 12, FEW = 4; // lines
/**
 * Verses that somebody forgot to keep apart. A block of many lines is cut where the singer rests, and before and after lines that come back. If
 * that leaves a long piece, it is taken four lines at a time.
 */
function split(words) {
  if (words.some((s) => s.kind)) return words;
  const bare = (l) => l.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ""), count = new Map();
  for (const l of words.flatMap((s) => s.lines)) count.set(bare(l), (count.get(bare(l)) ?? 0) + 1);
  return words.flatMap((s) => {
    if (s.lines.length <= LONG && words.length > 1) return [s];
    const again = s.lines.map((l) => count.get(bare(l)) > 1), gaps = (s.times ?? []).slice(1).map((t, i) => t - s.times[i]), usual = [...gaps].sort((a, b) => a - b)[gaps.length >> 1];
    const cuts = [0], rests = (i) => gaps[i - 1] > 2.2 * usual;
    for (let i = 1; i < s.lines.length; i++) if (i - cuts.at(-1) >= 2 && (again[i] !== again[i - 1] || rests(i))) cuts.push(i);
    const pieces = cuts.flatMap((from, k) => { const to = cuts[k + 1] ?? s.lines.length, step = to - from > 8 ? FEW : to - from; return Array.from({ length: Math.ceil((to - from) / step) }, (_, i) => [from + i * step, Math.min(to, from + (i + 1) * step)]); });
    return pieces.map(([from, to]) => ({ kind: "", lines: s.lines.slice(from, to), ...(s.times && { times: s.times.slice(from, to) }) }));
  });
}

export function layByHand(chart) {
  let at = 0;
  const parts = chart.book.sections.map((s) => { const chords = Array.from({ length: s.count }, (_, i) => at + i); at += s.count; return { name: s.name, kind: kind(s.name), chords }; });
  const rows = [], add = (part, more) => more.forEach((r, i) => rows.push({ ...r, name: i ? "" : part.name, start: chart.chords[part.chords[0]].start }));
  const plainRows = (chords) => Array.from({ length: Math.ceil(chords.length / 8) }, (_, i) => ({ type: "inst", tail: chords.slice(i * 8, i * 8 + 8) }));
  const words = split(stanzas(chart.lyrics)), sung = parts.filter((p) => SUNG.test(p.kind)), named = words.some((s) => s.kind);
  const taken = new Map(); // part -> stanzas
  const give = (p, s) => taken.set(p, [...(taken.get(p) || []), s]);
  if (named) {
    const next = {};
    for (const s of words) {
      const same = parts.filter((p) => p.kind === s.kind);
      const n = (next[s.kind] = (next[s.kind] ?? -1) + 1), p = same[n] ?? same.at(-1) ?? sung.at(-1);
      if (p) give(p, s);
    }
  } else if (sung.length && words.length) {
    const of = partOfLines(words, sung);
    let n = 0;
    for (const s of words) {
      // A verse can run on into the next part.
      for (let i = 0, j; i < s.lines.length; i = j) {
        for (j = i + 1; j < s.lines.length && of[n + j] === of[n + i];) j++;
        give(sung[of[n + i]], { lines: s.lines.slice(i, j), ...(s.times && { times: s.times.slice(i, j) }) });
      }
      n += s.lines.length;
    }
  }
  // With more verses than the chart has parts, a part's chords are written again over each of them, unless there are enough to go around.
  const usual = sung.reduce((n, p) => n + p.chords.length, 0) / Math.max(1, words.reduce((n, s) => n + s.lines.length, 0));
  const over = (p, all) => {
    const joined = { lines: all.flatMap((s) => s.lines), ...(all[0].times && { times: all.flatMap((s) => s.times) }) };
    return !named && p.chords.length / joined.lines.length >= 0.75 * usual ? lyricRows(joined, p.chords) : all.flatMap((s) => lyricRows(s, p.chords));
  };
  for (const p of parts) add(p, taken.has(p) ? over(p, taken.get(p)) : plainRows(p.chords));
  if (words[0]?.times) pace(rows, chart.duration);
  rows.forEach((r, i) => { r.end = rows[i + 1]?.start ?? chart.duration; });
  return rows;
}

/** Rows with words start when their line is sung. Those between share the time from the end of the line before, which is a guess, to the next one. */
function pace(rows, duration) {
  const sung = rows.filter((r) => r.t !== undefined).map((r) => r.t).sort((a, b) => a - b), gaps = sung.slice(1).map((t, i) => t - sung[i]).sort((a, b) => a - b), usual = gaps[gaps.length >> 1] ?? 4;
  let last = 0;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.t !== undefined) { r.start = last = Math.max(last, r.t); for (const w of r.words) w.t = r.start; delete r.t; continue; }
    let j = i;
    while (j < rows.length && rows[j].t === undefined) j++;
    const to = Math.max(last, rows[j]?.t ?? duration), from = i ? Math.min(to, last + usual) : 0;
    for (let k = i; k < j; k++) rows[k].start = from + ((to - from) * (k - i)) / (j - i);
    last = rows[j - 1].start;
    i = j - 1;
  }
}
