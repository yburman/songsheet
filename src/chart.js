// A chart is what gets saved for a song: what was heard, plus the reader's own lyrics and settings.
// { duration, bpm, beats, chords, key, strum, heard, wordsFailed, lyrics, offset, view: { capo, shift, simple } }
import { align, parseLyrics } from "./analysis/lyrics.js";
import { buildSheet } from "./analysis/sheet.js";

export const LONGEST_LYRICS = 12000;
// The same steps a sent song is stored in (see share.js), so it is laid out identically on every device.
const to = (step) => (x) => Math.round(x * step) / step, round = to(100), word = to(50), length = to(20);

export function makeChart(heard, lyrics = "") {
  return {
    ...heard, duration: round(heard.duration), bpm: round(heard.bpm), beats: heard.beats.map(round),
    chords: heard.chords.map((c) => ({ ...c, start: round(c.start), end: round(c.end) })),
    heard: heard.heard.map((w) => ({ w: w.w, t: word(w.t), e: round(word(w.t) + length(w.e - w.t)) })),
    lyrics: lyrics.slice(0, LONGEST_LYRICS), offset: 0, view: { capo: 0, shift: 0, simple: false },
  };
}

/** Rows to show, and how well the words are timed: "words", "lines", "rough" or "none". */
export function layOut(chart) {
  const { lines, timing } = align(parseLyrics(chart.lyrics), chart.heard, chart.duration);
  return { rows: buildSheet(lines, chart.chords, chart.beats, chart.duration), timing: lines.length ? timing : "none" };
}
