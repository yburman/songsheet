// Lays chords over words.
/**
 * Rows refer to chords by index.
 * { type: "lyric", start, end, words: [{ w, t, c: [] }], tail: [] } or { type: "inst", start, end, tail: [] }
 */
const HELD = 3; // seconds: speech models sometimes let the last word of a line last until the next one, over a whole interlude
export function buildSheet(lines, chords, beats, duration) {
  const beat = beats.length > 1 ? (beats.at(-1) - beats[0]) / (beats.length - 1) : 0.6;
  const rows = lines.filter((l) => l.words.length).sort((a, b) => a.words[0].t - b.words[0].t).map((l) => ({
    type: "lyric", start: l.words[0].t, end: Math.min(l.words.at(-1).e, l.words.at(-1).t + HELD), words: l.words.map((w) => ({ w: w.w, t: w.t, c: [] })), tail: [],
  }));
  const out = [];
  let pending = [];
  const flush = () => {
    for (let i = 0; i < pending.length; i += 8) out.push({ type: "inst", start: chords[pending[i]].start, tail: pending.slice(i, i + 8) });
    pending = [];
  };
  // Singers lead and lag the beat, so a chord just before a line belongs to its first word.
  const lead = Math.min(0.75 * beat, 0.6), soon = Math.min(0.4 * beat, 0.25);
  let c = 0;
  rows.forEach((row, r) => {
    const next = rows[r + 1] ? rows[r + 1].start - lead : duration;
    while (c < chords.length && chords[c].start < row.start - lead) pending.push(c++);
    flush();
    for (; c < chords.length && chords[c].start < next; c++) {
      const t = chords[c].start;
      if (t > row.end + 0.5 * beat) {
        if (next - row.end > 10 * beat && t > row.end + 4 * beat) break; // long enough to be its own row
        row.tail.push(c);
      } else {
        const at = row.words.findLastIndex((w) => t >= w.t - 0.12), after = row.words[at + 1];
        // A chord changes on the beat, and so does the word sung with it, give or take. One that comes just before a word belongs to that word.
        if (after && after.t - t <= soon && (at < 0 || after.t - t < t - row.words[at].t)) { after.c.push(c); continue; }
        const far = row.words.map((w, k) => {
          const stop = row.words[k + 1]?.t ?? row.end;
          return t >= w.t - 0.12 && t < stop - 0.12 ? 0 : Math.min(Math.abs(t - w.t), Math.abs(t - stop) + 0.05);
        });
        row.words[far.indexOf(Math.min(...far))].c.push(c);
      }
    }
    out.push(row);
  });
  while (c < chords.length) pending.push(c++);
  flush();
  out.forEach((row, i) => { row.end = out[i + 1]?.start ?? duration; });
  return out;
}
