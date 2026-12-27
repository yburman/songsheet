// Gives songs that were saved with only what AI heard their real words, by looking them up when the song is opened.
import { moved } from "../analysis/lyrics.js";
import { isTimed } from "../chart.js";
import { videoDetails } from "../sources.js";
import { lookUp } from "./lrclib.js";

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

/**
 * What a saved song is missing: { title, artist, lyrics }, each only when there is something better than it has, or null when nothing was found.
 * `lyrics` is "" when words were found that don't belong to this recording, so there is no need to ask again.
 */
export async function missing(song) {
  const { chart } = song, wordless = isTimed(chart) && chart.heard.length > 0 && !chart.lyrics.trim() && !chart.looked && !chart.learned?.off, nameless = song.title === UNNAMED || !song.artist;
  if (!mayLook() || (!wordless && song.title !== UNNAMED)) return null;
  const guesses = song.youtube && nameless ? await videoDetails(song.youtube).catch(() => []) : [], out = {};
  if (song.title === UNNAMED && guesses.length) Object.assign(out, { title: guesses[0].title, artist: song.artist || guesses[0].artist });
  const found = wordless ? await lookUpAny({ ...song, ...out }, guesses, chart.part ? 0 : chart.duration) : null;
  if (found?.timed) out.lyrics = [found.text, ...found.others].map((t) => moved(t, chart.heard, chart.duration)).find(Boolean) ?? "";
  return Object.keys(out).length ? out : null;
}
