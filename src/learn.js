// What one saved song can teach another. Words the person typed or pasted teach songs whose words were only heard, and chords from a
// website give a recording's chords their full names. Nothing the person wrote is changed, and what was heard is kept, so it can be undone.
import { parseLyrics, toLines } from "./analysis/lyrics.js";
import { hasChords, isTimed, nameChords, roundWords, withLyrics } from "./chart.js";
import { plain, sameArtist } from "./songbook/match.js";

const VERSION = 1; // raise it to have every song looked at again
const NIQQUD = /[\u0591-\u05c7]/g;

/** A short fingerprint of a text. */
export function print(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

const own = (chart) => !!chart.lyrics.trim() && !chart.learned?.lyrics;
const heardIn = (chart) => chart.raw?.heard ?? chart.heard;
/** How far to believe a song's words: 3 written by a person, 2 heard by a strong model, 1 by a weak one, 0 none. */
export function trust(chart) {
  if (own(chart)) return 3;
  if (!heardIn(chart).length) return 0;
  return chart.model && !/^whisper-(base|small)$/.test(chart.model) ? 2 : 1;
}
/** Two entries for the same song, going by the video or by both names. */
export function kin(a, b) {
  if (a.youtube && a.youtube === b.youtube) return true;
  return !!a.artist && !!b.artist && a.title !== "Untitled" && plain(a.title) === plain(b.title) && sameArtist(a.artist, b.artist);
}
/** The words of a song as lines. */
const lines = (chart) => (own(chart) ? parseLyrics(chart.lyrics).map((l) => l.text) : toLines(heardIn(chart)).map((l) => l.words.map((w) => w.w).join(" ")));

const fromWebsite = (chart) => hasChords(chart) && !isTimed(chart) && !!chart.book.source;
/** What the songs have to teach, for telling when that changed. */
const lessons = (s) => [s.id, s.title, s.artist, s.youtube, trust(s.chart), trust(s.chart) > 1 && lines(s.chart), fromWebsite(s.chart) && s.chart.chords.map((c) => [c.root, c.q, c.bass])];
/** For telling when a song should be looked at again: a function that gives a different answer then. */
export function stateAmong(songs) {
  const all = print(JSON.stringify(songs.map(lessons).sort((a, b) => (a[0] < b[0] ? -1 : 1))));
  return ({ chart: c }) => print(JSON.stringify([VERSION, all, heardIn(c).map((w) => w.w), own(c), c.learned]));
}

/**
 * The song with what the others teach it, or null when there is nothing new. `recognize` is the function in analysis/known.js,
 * or one that runs it elsewhere.
 */
export async function improve(song, songs, recognize) {
  const { raw, learned: before, ...now } = song.chart;
  if (before?.off || fromWebsite(song.chart) || song.chart.book?.real) return null; // a website's chart stays the way it was written, and so does one by researchers
  const chart = { ...now, ...raw }, learned = {}, others = songs.filter((s) => s.id !== song.id);
  if (raw && !raw.book) delete chart.book;
  if (before?.lyrics) chart.lyrics = "";
  const mark = (s, text) => ({ id: s.id, title: s.title, stamp: print(text) }), heard = { heard: chart.heard, chords: chart.chords, ...(chart.book && { book: chart.book }) };
  let next = chart;

  const mine = trust(chart), teachers = others.filter((s) => trust(s.chart) > Math.max(1, mine)).map((s) => ({ song: s, text: lines(s.chart).join("\n").replace(NIQQUD, "") }));
  if (isTimed(chart) && mine > 0 && mine < 3 && teachers.length) {
    const r = await recognize(chart.heard, teachers.map(({ song: s, text }) => ({ id: s.id, text, trust: trust(s.chart), kin: kin(s, song) })));
    if (r) {
      const t = teachers.find((x) => x.song.id === r.id);
      next = { ...next, heard: roundWords(r.words) };
      learned.words = mark(t.song, t.text);
    }
  }
  // A chart without a recording has no words to compare, so the names alone decide.
  if (hasChords(chart) && !isTimed(chart) && !chart.lyrics.trim()) {
    const t = teachers.filter((x) => kin(x.song, song)).sort((a, b) => trust(b.song.chart) - trust(a.song.chart) || (a.song.id < b.song.id ? -1 : 1))[0];
    // As the person wrote them, so the names of the parts are kept.
    if (t) { next = withLyrics(next, own(t.song.chart) ? t.song.chart.lyrics : t.text); learned.lyrics = mark(t.song, next.lyrics); }
  }
  if (isTimed(chart)) {
    const fits = others.filter((s) => fromWebsite(s.chart) && kin(s, song)).sort((a, b) => (a.id < b.id ? -1 : 1))
      .map((s) => ({ s, c: nameChords(chart, s, [s.chart.chords]) })).filter((x) => x.c).sort((a, b) => b.c.book.agree - a.c.book.agree)[0];
    if (fits) {
      next = { ...next, chords: fits.c.chords, book: { ...fits.c.book, site: fits.s.chart.book.source } };
      learned.chords = mark(fits.s, JSON.stringify(fits.s.chart.chords.map((c) => [c.root, c.q, c.bass])));
    }
  }

  // What was learned stays when the song it came from is removed.
  for (const k of ["words", "lyrics", "chords"]) if (before?.[k] && !learned[k] && !others.some((s) => s.id === before[k].id) && !(k !== "chords" && own(song.chart))) return null;
  if (JSON.stringify(learned) === JSON.stringify(before ?? {})) return null;
  if (Object.keys(learned).length) next = { ...next, learned };
  if (learned.words || learned.chords) next.raw = heard;
  return { ...song, chart: next };
}

/** The chart as it was before anything was learned, and to be left that way. */
export function unlearn({ raw, learned, ...chart }) {
  const back = { ...chart, ...raw, learned: { off: true } };
  if (raw && !raw.book) delete back.book;
  if (learned?.lyrics) back.lyrics = "";
  return back;
}
