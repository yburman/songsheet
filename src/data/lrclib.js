// Looks up a song's real words on LRCLIB (https://lrclib.net), a free, open collection of lyrics that people type in, many of them with
// the time of every line. The title and artist are sent there and nothing else. The words are only used when they fit the singing.
import { names } from "../sources.js";

import { languageOf } from "../analysis/words.js";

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

/** Whether a text is a translation or a reading aid: "Ani ba'afela / I'm in the dark", or a line in Hebrew letters and the same one in Latin letters. */
function doubled(text) {
  const lines = text.split("\n").map((l) => l.replace(/\[[^\]]*\]/g, "").trim()).filter(Boolean);
  return lines.filter((l) => /\S \/ \S/.test(l)).length > 0.3 * lines.length;
}

/** Whether a text's times can be real: some were typed in carelessly, with many lines in the same second. */
export function steadyTimes(text) {
  const at = [...(text ?? "").matchAll(/^\[(\d+):(\d+(?:\.\d+)?)\][^\S\n]*\S/gm)].map(([, m, s]) => 60 * m + +s);
  return at.length > 1 && at.slice(1).filter((t, i) => t - at[i] < 0.6).length <= 0.15 * at.length;
}

/** Puts the answers that can be this song first, best at the front. `duration` is in seconds, or 0 when it isn't known. */
export function rank(rows, { title, artist, duration }) {
  const t = bare(title), a = first(artist);
  const found = rows.filter((r) => r.plainLyrics && !r.instrumental).map((r) => {
    // Uploads often carry the artist in the title too.
    const split = names(r.trackName), name = Math.max(likeness(t, bare(r.trackName)), likeness(t, bare(split.title)), likeness(t, bare(split.artist)));
    const by = a ? Math.max(...[r.artistName, split.artist, split.title].map((n) => Math.max(likeness(a, first(n)), likeness(a, n)))) : 0;
    const off = duration && r.duration ? Math.abs(r.duration - duration) : 60;
    return { ...r, off, fit: name + 0.7 * by + (off <= 2 ? 0.4 : off <= 6 ? 0.2 : 0) + (timed(r) ? 0.15 : 0), name, by };
  }).filter((r) => r.name >= 0.65 && (r.by >= 0.6 || r.off <= 3)).map((r) => ({ ...r, own: !!languageOf(r.plainLyrics, 0.15) }));
  // Many songs are also there spelled out in Latin letters for foreigners, or line by line with a translation. What is sung is wanted.
  const known = found.some((r) => r.own && r.by >= 0.6);
  for (const r of found) r.fit -= (doubled(r.plainLyrics) ? 0.5 : 0) + (known && !r.own ? 0.5 : 0);
  // Without a length to go by, the one that most answers agree on is the usual recording.
  if (!duration) for (const r of found) r.fit += (0.3 * found.filter((o) => Math.abs(o.duration - r.duration) <= 3).length) / found.length;
  return found.sort((x, y) => y.fit - x.fit || x.off - y.off);
}

async function ask(params, signal) {
  const r = await fetch(API + new URLSearchParams(params), { signal: AbortSignal.any([signal, AbortSignal.timeout(WAIT)].filter(Boolean)) });
  return r.ok ? r.json() : [];
}

const timed = (r) => !!r.syncedLyrics && steadyTimes(r.syncedLyrics);
/** The lines with their times, with a blank line wherever the same words without times have one: that is where verses end. */
export function inVerses(synced, plain) {
  const bare = (l) => l.replace(/\[[^\]]*\]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ""), told = plain.split(/\r?\n/).map(bare), out = [];
  let at = 0;
  for (const line of synced.split(/\r?\n/)) {
    const words = bare(line);
    let blank = false, to = -1;
    for (let j = at, seen = 0; words && j < told.length && seen < 4; j++) {
      if (told[j] === words) { to = j; break; }
      if (told[j]) seen++; else blank = true;
    }
    if (to >= 0) { if (blank && out.length && out.at(-1).trim()) out.push(""); at = to + 1; }
    out.push(line);
  }
  return out.join("\n");
}
/** How much of the shorter text's words are in the other one too. */
function shared(a, b) {
  const [x, y] = [a, b].map((t) => new Set(t.toLowerCase().match(/\p{L}+/gu) ?? []));
  return [...x].filter((w) => y.has(w)).length / Math.max(1, Math.min(x.size, y.size));
}

/** The words with this number, when they still have times and go with a recording `duration` seconds long, or null. */
export async function byNumber(id, duration) {
  try {
    const r = await fetch(`${API.replace(/search\?$/, "get/")}${id}`, { signal: AbortSignal.timeout(WAIT) }), x = r.ok ? await r.json() : null;
    return x && timed(x) && Math.abs(x.duration - duration) <= 3 ? inVerses(x.syncedLyrics, x.plainLyrics ?? "") : null;
  } catch { return null; }
}

/**
 * The words of a song, or null: { text, timed, off, duration, others }. `text` has a time stamp on every line when `timed` says so, and `off` says how many
 * seconds shorter or longer that recording is. `others` are up to two more texts with times, in case the singing shows that these are of another
 * song with the same name. Never fails: without an answer the song is simply listened to.
 */
export async function lookUp({ title, artist, duration = 0 }, signal, swapped = false) {
  const t = bare(title), a = first(artist);
  if (!t || t === "Untitled") return null;
  // By name first. Hebrew titles have many spellings in Latin letters, so what else the artist sings is looked through as well.
  const ways = [{ q: `${t} ${a}`.trim() }, { track_name: t, ...(a && { artist_name: a }) }, ...(a ? [{ q: a }, { q: t }] : [])];
  const all = await Promise.allSettled(ways.map((w) => ask(w, signal)));
  if (all.every((x) => x.status === "rejected")) console.warn("lyrics lookup", all[0].reason);
  const rows = new Map(all.flatMap((x) => (Array.isArray(x.value) ? x.value : [])).map((r) => [r.id, r]));
  const ranked = rank([...rows.values()], { title, artist, duration }), best = ranked[0];
  if (!best) return a && !swapped ? lookUp({ title: artist, artist: title, duration }, signal, true) : null; // video titles name them in either order
  const others = [];
  for (const r of ranked.slice(1)) if (others.length < 2 && timed(r) && [best, ...others].every((o) => shared(o.plainLyrics, r.plainLyrics) < 0.5)) others.push(r);
  return { text: timed(best) ? inVerses(best.syncedLyrics, best.plainLyrics) : best.plainLyrics, timed: timed(best), off: best.off, duration: best.duration || 0, others: others.map((r) => r.syncedLyrics) };
}
