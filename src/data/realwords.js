// Gives songs that were saved with only what AI heard, or straight from the chord database, their real words, by looking them up when the song is opened.
import { moved } from "../analysis/lyrics.js";
import { hasChords, isTimed } from "../chart.js";
import { videoDetails } from "../sources.js";
import { byNumber, lookUp } from "./lrclib.js";

const LOOK = "lyricord-look-up";
/** Whether words may be looked up on this device. They are, unless the person turned it off on the front page. */
export function mayLook() { try { return localStorage.getItem(LOOK) !== "no"; } catch { return true; } }
export function allowLook(on) { try { localStorage.setItem(LOOK, on ? "yes" : "no"); } catch { /* it just won't be remembered */ } }

const UNNAMED = "Untitled";
/** What a song may be called: its own names first, then what the video's title may mean (see videoDetails). */
export function readings({ title, artist }, guesses) {
  const all = [{ title, artist }, ...(artist ? [] : guesses.map((g) => ({ title, artist: g.artist === title ? g.title : g.artist }))), ...guesses].filter((n) => n.title && n.title !== UNNAMED);
  return all.filter((n, i) => all.findIndex((m) => m.title === n.title && m.artist === n.artist) === i).slice(0, 4);
}

/** The first answer for any of a song's possible names, or null (see lookUp). */
export async function lookUpAny(song, guesses, duration, signal) {
  for (const n of readings(song, guesses)) { const found = await lookUp({ ...n, duration }, signal); if (found) return found; }
  return null;
}

const wordless = ({ chart }) => !chart.lyrics.trim() && !chart.looked && !chart.learned?.off;
/** Whether a song came from the chord database and has no words yet. */
export const bare = (song) => hasChords(song.chart) && (!!song.chart.book?.real || (!isTimed(song.chart) && !song.chart.book.text)) && wordless(song);

/**
 * What a saved song is missing: { title, artist, lyrics }, each only when there is something better than it has, or null when nothing was found.
 * `lyrics` is "" when words were found that don't belong to this recording, so there is no need to ask again.
 * A song from the chord database has no recording to compare with, so its words go by the names alone, and `seconds` is how long the recording is that
 * they were timed on. `length` gives the length of its video, or 0, so that times from a recording as long as that are chosen.
 */
export async function missing(song, length = async () => 0) {
  const real = song.chart.book?.real;
  if (real) { // the words that were checked with this recording, or else any timed on one as long
    if (!mayLook() || !wordless(song)) return null;
    const lyrics = await byNumber(real.words, song.chart.duration);
    if (lyrics) return { lyrics };
    const found = await lookUpAny(song, [], song.chart.duration);
    return found?.timed && Math.abs(found.duration - song.chart.duration) <= 3 ? { lyrics: found.text } : null;
  }
  if (mayLook() && bare(song)) {
    const found = await lookUpAny(song, [], await length());
    return found && { lyrics: found.text, seconds: found.timed ? found.duration : 0 };
  }
  const { chart } = song, unknown = isTimed(chart) && chart.heard.length > 0 && !chart.lyrics.trim() && !chart.looked && !chart.learned?.off, nameless = song.title === UNNAMED || !song.artist;
  if (!mayLook() || (!unknown && song.title !== UNNAMED)) return null;
  const guesses = song.youtube && nameless ? await videoDetails(song.youtube).catch(() => []) : [], out = {};
  if (song.title === UNNAMED && guesses.length) Object.assign(out, { title: guesses[0].title, artist: song.artist || guesses[0].artist });
  const found = unknown ? await lookUpAny({ ...song, ...out }, guesses, chart.part ? 0 : chart.duration) : null;
  if (found?.timed) out.lyrics = [found.text, ...found.others].map((t) => moved(t, chart.heard, chart.duration)).find(Boolean) ?? "";
  return Object.keys(out).length ? out : null;
}
