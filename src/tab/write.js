// Writes notes heard by AI as a text tab, on the beats already found in the recording.
import { chordName, speller } from "../theory.js";

const NAMES = ["e", "B", "G", "D", "A", "E"];
export const BARS = 4; // in a line

/**
 * `notes` are { onset, string, fret } with string 1 the thinnest. `chart` supplies beats, meter, chords and key.
 * Returns { text, from }, where `from` is the beat the first line starts on. Every line is BARS bars long.
 */
export function writeTab(notes, chart, nameOf) {
  const { beats } = chart, meter = chart.strum?.meter ?? chart.meter ?? 4, first = chart.strum?.phase ?? chart.phase ?? 0;
  if (!notes.length || beats.length < 2) return { text: "", from: 0 };
  const step = (beats.at(-1) - beats[0]) / (beats.length - 1);
  const place = (t) => {
    if (t <= beats[0]) return (t - beats[0]) / step;
    let i = 0, hi = beats.length - 1;
    while (hi - i > 1) { const m = (i + hi) >> 1; if (beats[m] <= t) i = m; else hi = m; }
    return i + (t - beats[i]) / (beats[i + 1] - beats[i]);
  };
  // Eighth notes unless a good share of the notes fall in between them.
  const off = notes.filter((n) => Math.abs(place(n.onset) * 2 - Math.round(place(n.onset) * 2)) > 0.3).length;
  const per = off > notes.length * 0.12 ? 4 : 2, size = meter * per, slots = new Map();
  const at = notes.map((n) => Math.round((place(n.onset) - first) * per)), start = Math.floor(Math.min(...at) / size) * size;
  notes.forEach((n, i) => { const k = at[i] - start; if (!slots.has(k)) slots.set(k, new Map()); slots.get(k).set(n.string, n.fret); });
  const names = new Map(), spell = speller(chart.key, 0);
  chart.chords.forEach((c, i) => { const k = Math.round((place(c.start) - first) * per) - start; if (k >= 0) names.set(k, nameOf ? nameOf(i) : chordName(c, spell)); });

  const bars = Math.floor(Math.max(...slots.keys()) / size) + 1, out = [];
  for (let b = 0; b < bars; b += BARS) {
    const strings = NAMES.map((n) => `${n}|`);
    let over = "";
    for (let bar = b; bar < Math.min(bars, b + BARS); bar++) {
      for (let s = 0; s < size; s++) {
        const k = bar * size + s, played = slots.get(k), wide = Math.max(1, ...[...(played?.values() ?? [])].map((f) => String(f).length)) + 1;
        if (names.has(k)) over = `${over.padEnd(strings[0].length)}${over.length >= strings[0].length ? " " : ""}${names.get(k)}`;
        strings.forEach((_, i) => { strings[i] += String(played?.get(i + 1) ?? "-").padEnd(wide, "-"); });
      }
      strings.forEach((_, i) => { strings[i] += "|"; });
    }
    out.push([...(over.trim() ? [over] : []), ...strings].join("\n"));
  }
  return { text: out.join("\n\n"), from: first + start / per };
}
