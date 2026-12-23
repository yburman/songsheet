// Puts lyrics under chords when there is no recording to time them by. The sections are matched by name or order;
// inside a section the chords are simply spread out evenly, so which word they land on is a guess.
import { tidyLyrics } from "../analysis/lyrics.js";

const SUNG = /^(verse|chorus|bridge|)$/, HEADING = /^\s*[[(]?\s*((?:pre|post)?-?\s?chorus|verse|bridge|refrain|hook|intro|outro|solo|instrumental|interlude)\b[^\])]{0,12}[\])]?\s*:?\s*$/i;
const kind = (name) => name.toLowerCase().replace(/[\s\d]+$/, "").replace(/refrain|hook/, "chorus").replace(/^(pre|post)-?\s?chorus$/, "verse");

/** Lyrics to verses: [{ kind, lines }]. Uses headings such as [Chorus] when there are any, blank lines otherwise. */
export function stanzas(text) {
  const out = [], lines = tidyLyrics(text.replace(/\[\d+:[\d.]+\]/g, "")).split(/\r?\n/), headed = lines.some((l) => HEADING.test(l));
  let open = null;
  for (const line of lines) {
    const h = HEADING.exec(line);
    if (h) out.push((open = { kind: kind(h[1]), lines: [] }));
    else if (!line.trim()) { if (!headed) open = null; }
    else if (!/^\s*\[[^\]]*\]\s*$/.test(line)) { if (!open) out.push((open = { kind: "", lines: [] })); open.lines.push(line.trim()); }
  }
  return out.filter((s) => s.lines.length);
}

const lyricRows = (lines, chords) => {
  // Chords go to lines evenly, then to words evenly. With fewer chords than lines, some lines get none.
  const from = (i) => Math.ceil((i * chords.length) / lines.length);
  return lines.map((line, i) => {
    const words = line.split(/\s+/).map((w) => ({ w, t: 0, c: [] })), mine = chords.slice(from(i), from(i + 1));
    mine.forEach((c, k) => words[Math.floor((k * words.length) / mine.length)].c.push(c));
    return { type: "lyric", words, tail: [] };
  });
};

export function layByHand(chart) {
  let at = 0;
  const parts = chart.book.sections.map((s) => { const chords = Array.from({ length: s.count }, (_, i) => at + i); at += s.count; return { name: s.name, kind: kind(s.name), chords }; });
  const rows = [], add = (part, more) => more.forEach((r, i) => rows.push({ ...r, name: i ? "" : part.name, start: chart.chords[part.chords[0]].start }));
  const plainRows = (chords) => Array.from({ length: Math.ceil(chords.length / 8) }, (_, i) => ({ type: "inst", tail: chords.slice(i * 8, i * 8 + 8) }));
  const words = stanzas(chart.lyrics), sung = parts.filter((p) => SUNG.test(p.kind)), named = words.some((s) => s.kind);
  const taken = new Map(); // part -> stanzas
  const give = (p, s) => taken.set(p, [...(taken.get(p) || []), s]);
  if (named) {
    const next = {};
    for (const s of words) {
      const same = parts.filter((p) => p.kind === s.kind);
      const n = (next[s.kind] = (next[s.kind] ?? -1) + 1), p = same[n] ?? same.at(-1) ?? sung.at(-1);
      if (p) give(p, s);
    }
  } else if (sung.length) words.forEach((s, i) => give(sung[words.length <= sung.length ? i : Math.floor((i * sung.length) / words.length)], s));
  // More verses than the chart has parts: a part's chords are written again over each of them.
  for (const p of parts) add(p, taken.has(p) ? taken.get(p).flatMap((s) => lyricRows(s.lines, p.chords)) : plainRows(p.chords));
  rows.forEach((r, i) => { r.end = rows[i + 1]?.start ?? chart.duration; });
  return rows;
}
