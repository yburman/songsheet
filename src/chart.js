// A chart is what gets saved for a song: what was heard, plus the reader's own lyrics and settings.
// { duration, bpm, beats, chords, key, strum, heard, wordsFailed, lyrics, offset, view: { capo, shift, simple, swaps }, book?, tab?, tabs?, model?, passages? }
// `offset` is the video's time when the song's own clock starts, and `lead` the same for a recording added to a song heard from a video.
// `learned` tells what came from the person's other songs: { words?, chords?, lyrics? }, each { id, title, stamp }, or { off: true } when they
// turned that down. `raw` then keeps what was heard before: { heard, chords, book } (see learn.js).
// `guided` is there when the chords of a recording follow a chart that the person pasted: { text, up, sure, before } (see songbook/guide.js), where
// `before` is what those chords and words replaced.
// `model` wrote down the words. `passages` is the part of them that came from a prayer or the Bible, once that was looked for,
// and `passagesBy` the version that did.
// `lyricsFrom` names the website that the words were looked up on, when nobody typed them.
// `looked` is there once that website had words for this song, whether they fitted or not.
// `found` is there when the app itself found the song's video, `dead` lists the ones that wouldn't play here, and `videoless` says the person wants none.
// `tab` is a guitar tab kept beside the chords: { source: "pasted" | "ai", text }. A song can have a tab and no chords at all.
// `tabs` is true when the person asked for a tab: only then does the app arrange one, or listen for the guitar.
// `book` is there when the chord database was used: { agree, title, artist, sections: [{ name, count }], others? }.
// `checked` tells whether the database chart's key matches the real recording's, the only sign that it belongs to the song.
// `source` is there when the chords were copied from a website: its name, with `link` and `text`, the sheet as written (see songbook/pasted.js).
// `real` is there when music researchers wrote the chords down with their times, by listening: { by, words, sung }, with the name of their collection, the number
// of the lyrics on lrclib.net that go with the same recording, and whether those were compared with where the researchers heard singing.
// `tempo` and `meter` in `book` are the recording's, for a chart without times: only a strumming suggestion uses them.
// `agree` is the share of chords that match the recording, or null when there is no recording: then no time in the chart is real.
import { align, parseLyrics } from "./analysis/lyrics.js";
import { findKey } from "./analysis/chords.js";
import { buildSheet } from "./analysis/sheet.js";
import { compare, parseChart } from "./songbook/match.js";
import { layByHand } from "./songbook/lay.js";
import { guide } from "./songbook/guide.js";
import { layPasted } from "./songbook/pasted.js";

export const LONGEST_LYRICS = 12000;
// The same steps a sent song is stored in (see share.js), so it is laid out identically on every device.
const to = (step) => (x) => Math.round(x * step) / step, round = to(100), word = to(50), length = to(20);

export const roundWords = (words) => words.map((w) => ({ w: w.w, t: word(w.t), e: round(word(w.t) + length(w.e - w.t)) }));

/** What was heard, with every time put through `slid`, for a video that stalled now and then while it played. */
export function retime(heard, slid) {
  const words = (list) => list.map((w) => ({ ...w, t: slid(w.t), e: slid(w.e) }));
  return { ...heard, duration: slid(heard.duration), beats: heard.beats.map(slid), chords: heard.chords.map((c) => ({ ...c, start: slid(c.start), end: slid(c.end) })), heard: words(heard.heard) };
}

export function makeChart({ known: _, ...heard }, lyrics = "") {
  return {
    ...heard, duration: round(heard.duration), bpm: round(heard.bpm), beats: heard.beats.map(round),
    chords: heard.chords.map((c) => ({ ...c, start: round(c.start), end: round(c.end) })),
    heard: roundWords(heard.heard),
    lyrics: lyrics.slice(0, LONGEST_LYRICS), offset: 0, view: { capo: 0, shift: 0, simple: false },
  };
}

export const hasChords = (chart) => chart.chords.length > 0;
/** Whether the times in a chart come from a recording. */
export const isTimed = (chart) => hasChords(chart) && chart.book?.agree !== null;

/** Whether a chart without a recording has a time for every line, from its lyrics. Its chords still have none of their own. */
export const isPaced = (chart) => hasChords(chart) && !isTimed(chart) && !chart.book.text && (parseLyrics(chart.lyrics)[0]?.t ?? null) !== null;

const PACE = 2.4; // seconds given to a chord whose time nobody knows
/** A chart with other lyrics. Without a recording, lyrics with times also say how long the song is: `seconds`, if that is known. */
export function withLyrics(chart, text, seconds = 0) {
  const next = { ...chart, lyrics: text.slice(0, LONGEST_LYRICS) };
  if (!hasChords(chart) || isTimed(chart) || chart.book.text) return next;
  const last = isPaced(next) ? parseLyrics(next.lyrics).at(-1).t : null;
  return { ...next, duration: round(last === null ? chart.chords.length * PACE : Math.max(seconds, last + 8)) };
}

/** A song that is only a tab. Its length is an easy reading pace, used only for scrolling. */
export const tabChart = (tab) => ({
  duration: Math.max(60, tab.text.split("\n").length * 2), bpm: 100, beats: [], chords: [], key: { tonic: 0, minor: false }, strum: null, heard: [], wordsFailed: false,
  lyrics: "", offset: 0, view: { capo: 0, shift: 0, simple: false }, tab,
});

/** A chart straight from the database. Each chord gets an equal, made-up length, used only for ordering and scrolling. */
export function bookChart(song, versions, pick = 0, lyrics = "", seconds = 0) {
  const parts = parseChart(versions[pick].text);
  const chords = parts.flatMap((p) => p.chords).map((c, i) => ({ ...c, start: round(i * PACE), end: round((i + 1) * PACE) }));
  return withLyrics({
    duration: 0, bpm: 100, beats: [], chords, key: findKey(chords), strum: null, heard: [], wordsFailed: false,
    lyrics: "", offset: 0, view: { capo: 0, shift: 0, simple: false },
    book: { agree: null, checked: versions[pick].checked, title: song.title, artist: song.artist, sections: parts.map((p) => ({ name: p.name, count: p.chords.length })), others: { versions, pick } },
  }, lyrics, seconds);
}

const STEPS = 100; // the database counts time in hundredths of a second
/** A song from the database whose chords have the times at which they are played. Its words are looked up when it is opened. */
export function realChart(song, { by, words, seconds, sung, meter, even, eighths, beats, chords }, tempo = 0) {
  let at = 0, last = 0;
  const list = chords.map(([wait, root, q, bass, long]) => { at += wait; return { root, q, bass, start: at / STEPS, end: (at + long) / STEPS }; }), marks = beats.map((b) => (last += b) / STEPS);
  const steps = marks.slice(1).map((b, i) => b - marks[i]).sort((a, b) => a - b), beat = steps[steps.length >> 1];
  return {
    duration: round(seconds), bpm: beat ? round(60 / beat) : tempo, beats: marks, ...(meter && { meter, phase: 0, even, eighths }), chords: list, key: findKey(list), strum: null, heard: [], wordsFailed: false,
    lyrics: "", offset: 0, view: { capo: 0, shift: 0, simple: false }, book: { agree: 1, title: song.title, artist: song.artist, sections: [], real: { by, words, sung } },
  };
}

/** The chart of a database song that was just loaded (see songbook/book.js). */
export function chartOf(song, { real, charts, tempo, meter }, lyrics = "") {
  if (real) return { ...realChart(song, real, tempo), lyrics: lyrics.slice(0, LONGEST_LYRICS) };
  const chart = bookChart(song, charts, 0, lyrics);
  return tempo ? { ...chart, book: { ...chart.book, tempo, meter } } : chart;
}

/**
 * Check a chart heard by AI against charts people wrote for the song: texts from the database, or lists of chords.
 * Where both have the same chord in the same place, the database's fuller name (Em7 for Em) is used. Timing stays as heard.
 */
export function checkAgainst(chart, song, texts) {
  return nameChords(chart, song, texts.map((t) => (typeof t === "string" ? parseChart(t).flatMap((p) => p.chords) : t))) ?? { ...chart, book: { agree: 0, title: song.title, artist: song.artist, sections: [] } };
}
/** The same with lists of chords. Null when none of them fits. */
export function nameChords(chart, song, lists) {
  const found = lists.map((l) => compare(l, chart.chords)).filter((c) => c.fits).sort((a, b) => b.score - a.score)[0];
  if (!found) return null;
  const named = new Map(found.pairs().map(([written, heard]) => [heard, written])), up = (pc) => (pc + found.shift) % 12;
  const chords = chart.chords.map((c) => { const w = named.get(c); return w && w.q !== "5" ? { ...c, q: w.q, bass: up(w.bass) } : c; });
  return { ...chart, chords, book: { agree: Math.round(found.agree * 100) / 100, title: song.title, artist: song.artist, sections: [] } };
}

const LATIN = /\p{Script=Latin}/gu, script = (text) => ((text.match(LATIN) ?? []).length > 0.5 * (text.match(/\p{L}/gu) ?? []).length ? "latin" : "other");
/**
 * A recording's chart with the chords from a sheet the person pasted (in the app's own form), on the beats where they are played, or null when they
 * don't fit. It opens in the sheet's key. Words that were only heard give way to the sheet's; written lyrics stay.
 */
export function followSheet(chart, text) {
  const now = chart.guided ? unfollow(chart) : chart, known = parseLyrics(now.lyrics), told = align(known, now.heard, now.duration);
  const g = guide(text, { ...now, heard: known.length && told.timing !== "rough" ? told.lines.flatMap((l) => l.words) : now.heard });
  if (!g) return null;
  const { raw, learned, book, lyricsFrom, passages, ...rest } = now, { chords, heard, lyrics, key, view } = now, keep = known.length > 0 || !g.lyrics, own = keep || (heard.length > 0 && script(heard.map((w) => w.w).join(" ")) === script(g.lyrics));
  const next = g.chords.map((c) => ({ ...c, start: round(c.start), end: round(c.end) })), shift = ((18 - g.up) % 12) - 6;
  return {
    ...rest, ...(keep && lyricsFrom && { lyricsFrom }), ...(own && passages !== undefined && { passages }), chords: next, key: findKey(next), heard: own ? heard : roundWords(g.heard), lyrics: keep ? lyrics : g.lyrics.slice(0, LONGEST_LYRICS),
    learned: { off: true }, view: { ...view, capo: g.capo, shift, simple: false, swaps: [] },
    guided: { text, up: -shift, sure: g.sure, before: { chords, heard, lyrics, key, view, ...(raw && { raw }), ...(learned && { learned }), ...(book && { book }), ...(lyricsFrom && { lyricsFrom }), ...(passages !== undefined && { passages }) } },
  };
}
/** The chart as it was before it followed a sheet. */
export function unfollow({ guided, learned: _, lyricsFrom: __, ...chart }) { return { ...chart, ...guided.before }; }

/** Rows to show, and how well the words are timed: "words", "lines", "rough" or "none"; "hand" or "pasted" when nothing is timed, and "paced" when only the lines are. */
export function layOut(chart) {
  if (!hasChords(chart)) return { rows: [], timing: "empty" };
  if (!isTimed(chart) && chart.book.text) return { rows: layPasted(chart), timing: "pasted" };
  if (!isTimed(chart)) return { rows: layByHand(chart), timing: isPaced(chart) ? "paced" : "hand" };
  const { lines, timing } = align(parseLyrics(chart.lyrics), chart.heard, chart.duration);
  return { rows: buildSheet(lines, chart.chords, chart.beats, chart.duration), timing: lines.length ? timing : "none" };
}
