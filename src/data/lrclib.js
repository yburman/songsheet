// Looks up a song's real words on LRCLIB (https://lrclib.net), a free, open collection of lyrics that people type in, many of them with
// the time of every line. The title and artist are sent there and nothing else. The words are only used when they fit the singing.
import { names } from "../sources.js";

const API = "https://lrclib.net/api/search?", WAIT = 8000;
export const SITE = "lrclib.net";

/** Letters that are written differently from one spelling to the next count as the same, and vowels only separate: Shaarei and Sharei, Hebrew and Latin letters. */
const HEBREW = { ב: "b", ג: "g", ד: "d", ז: "z", ח: "k", ט: "t", כ: "k", ך: "k", ל: "l", מ: "m", ם: "m", נ: "n", ן: "n", ס: "s", פ: "b", ף: "b", צ: "s", ץ: "s", ק: "k", ר: "r", ש: "s", ת: "t" };
export function bones(text) {
  const t = text.toLowerCase().normalize("NFKD").replace(/[\p{M}\p{Cf}'’׳`"״]/gu, "");
  return t.replace(/[א-ת]/g, (c) => HEBREW[c] ?? "").replace(/sh|tz|ts/g, "s").replace(/ch|kh/g, "k").replace(/ph/g, "b").replace(/[cq]/g, "k").replace(/[pfv]/g, "b")
    .replace(/[aeiouyhw]/g, "").replace(/[^\p{L}\p{N}]+/gu, "").replace(/(.)\1+/gu, "$1");
}
/** How alike two names are, from 0 to 1. */
export function likeness(a, b) {
  const whole = (x) => x.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, "");
  if (whole(a) && whole(a) === whole(b)) return 1;
  const x = bones(a), y = bones(b);
  if (!x || !y) return 0;
  let row = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const next = [i];
    for (let j = 1; j <= y.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    row = next;
  }
  const same = 1 - row[y.length] / Math.max(x.length, y.length);
  return Math.min(x.length, y.length) < 3 ? same * 0.6 : same; // two or three consonants prove little
}

const bare = (title) => title.replace(/[([{].*?[)\]}]/g, " ").replace(/\b(feat|ft|featuring)\b.*$/i, "").replace(/\s+/g, " ").trim() || title.trim();
const first = (artist) => artist.replace(/[\p{Cf}]/gu, "").split(/,|;| & | x | and | feat\.? | ft\.? /i)[0].trim();

/** Puts the answers that can be this song first, best at the front. `duration` is in seconds, or 0 when it isn't known. */
export function rank(rows, { title, artist, duration }) {
  const t = bare(title), a = first(artist);
  return rows.filter((r) => r.plainLyrics && !r.instrumental).map((r) => {
    // Uploads often carry the artist in the title too.
    const split = names(r.trackName), name = Math.max(likeness(t, bare(r.trackName)), likeness(t, bare(split.title)), likeness(t, bare(split.artist)));
    const by = a ? Math.max(...[r.artistName, split.artist, split.title].map((n) => Math.max(likeness(a, first(n)), likeness(a, n)))) : 0;
    const off = duration && r.duration ? Math.abs(r.duration - duration) : 60;
    return { ...r, off, fit: name + 0.7 * by + (off <= 2 ? 0.4 : off <= 6 ? 0.2 : 0) + (r.syncedLyrics ? 0.15 : 0), name, by };
  }).filter((r) => r.name >= 0.65 && (r.by >= 0.6 || r.off <= 3)).sort((x, y) => y.fit - x.fit || x.off - y.off);
}

async function ask(params, signal) {
  const r = await fetch(API + new URLSearchParams(params), { signal: AbortSignal.any([signal, AbortSignal.timeout(WAIT)].filter(Boolean)) });
  return r.ok ? r.json() : [];
}

/**
 * The words of a song, or null: { text, timed, off }. `text` has a time stamp on every line when `timed` says so, and `off` says how many
 * seconds shorter or longer that recording is. Never fails: without an answer the song is simply listened to.
 */
export async function lookUp({ title, artist, duration = 0 }, signal, swapped = false) {
  const t = bare(title), a = first(artist);
  if (!t || t === "Untitled") return null;
  // By name first. Hebrew titles have many spellings in Latin letters, so what else the artist sings is looked through as well.
  const ways = [{ q: `${t} ${a}`.trim() }, { track_name: t, ...(a && { artist_name: a }) }, ...(a ? [{ q: a }, { q: t }] : [])];
  const all = await Promise.allSettled(ways.map((w) => ask(w, signal)));
  if (all.every((x) => x.status === "rejected")) console.warn("lyrics lookup", all[0].reason);
  const rows = new Map(all.flatMap((x) => (Array.isArray(x.value) ? x.value : [])).map((r) => [r.id, r]));
  const best = rank([...rows.values()], { title, artist, duration })[0];
  if (!best) return a && !swapped ? lookUp({ title: artist, artist: title, duration }, signal, true) : null; // video titles name them in either order
  const timed = !!best.syncedLyrics && /\[\d+:\d/.test(best.syncedLyrics);
  return { text: timed ? best.syncedLyrics : best.plainLyrics, timed, off: best.off };
}
