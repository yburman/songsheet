// Looking songs up in the chord database: Chordonomicon, packed into small files by tools/build-songbook.mjs.
// To use another database, provide the same two functions: `search` and `charts`.
import { plain, sameArtist } from "./match.js";

export const PER_FILE = 200;

async function open(name) {
  const r = await fetch(`${import.meta.env.BASE_URL}songbook/${name}.bin`);
  if (!r.ok) throw new Error("The chord database could not be loaded. Check your connection.");
  return new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).text();
}
let loading = null;
function index() {
  loading ??= open("index").then((text) => read(text.split("\n"))).catch((e) => { loading = null; throw e; });
  return loading;
}
/** Reads the list in short turns, so typing and scrolling go on meanwhile. All at once it stops a phone for about half a second. */
export async function read(lines, turn = 8) {
  const songs = [];
  let began = performance.now();
  for (const [at, line] of lines.entries()) {
    const [title, artist, mark] = line.split("\t");
    songs.push({ at, title, artist, checked: mark !== "0", real: mark > "1", whole: mark === "3", name: plain(title) });
    if (at % 50 === 49 && performance.now() - began > turn) { await new Promise((go) => setTimeout(go)); began = performance.now(); }
  }
  return songs;
}

/** Between songs that fit equally well: the complete ones first, then those with timed chords, then those in the right key. */
const worth = (s) => (s.whole ? 0.9 : s.real ? 0.8 : s.checked ? 0.5 : 0);

/** Songs like this one, best first, from a list in order of popularity. `sure` means the title and the artist both match. */
export function rank(songs, title, artist, most = 5) {
  const want = plain(title), act = plain(artist), found = [];
  if (!title.trim() || want.length < 2) return found;
  for (const s of songs) {
    const exact = s.name === want;
    if (!exact && !(want.length > 3 && s.name.startsWith(want))) continue;
    const by = act ? sameArtist(artist, s.artist) || (act.length > 3 && plain(s.artist).startsWith(act)) : false;
    if (act && !by && !exact) continue;
    found.push({ ...s, sure: exact && by, score: (exact ? 2 : 0) + (by ? 3 : 0) + worth(s) });
  }
  return found.sort((a, b) => b.score - a.score).slice(0, most);
}
export const search = async (title, artist) => rank(await index(), title, artist);

/** Words for comparing: small letters without accents, one space between them, and nothing else. */
const wordsOf = (text) => text.toLowerCase().normalize("NFKD").replace(/[\p{M}'’`׳״"]/gu, "").replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Songs that have every word of what someone typed, in the title or the artist, in any order. The last words may be unfinished. Best first. */
export function match(songs, text, most = 6) {
  const typed = wordsOf(text), want = typed.split(" ").filter((w) => w !== "by"), found = [];
  if (typed.replace(/ /g, "").length < 2) return found;
  for (const [place, s] of songs.entries()) {
    s.words ??= ` ${wordsOf(s.title)} | ${wordsOf(s.artist)} `;
    if (!want.every((w) => s.words.includes(` ${w}`))) continue;
    const title = s.words.slice(1, s.words.indexOf(" |")), begins = `${typed} `.startsWith(`${title} `);
    found.push({ ...s, score: (title === typed ? 3 : begins ? 2 : title.startsWith(typed) ? 1 : 0) + worth(s), place });
  }
  return found.sort((a, b) => b.score - a.score || a.place - b.place).slice(0, most);
}
export const find = async (text, most) => match(await index(), text, most);

/**
 * One line of the database: after an @ the ids of videos if any are known, after a ~ the tempo and beats in a bar, and the charts, each marked + when
 * its key was checked. A song that was checked as a whole has after an = its chords with their real times instead (see realChart in chart.js).
 */
export function readSong(line) {
  const parts = line.split("\t"), take = (mark) => (parts[0]?.[0] === mark ? parts.shift().slice(1) : null), videos = take("@")?.split(",") ?? [], pace = take("~")?.split(",").map(Number), real = take("=");
  return { videos, ...(pace && { tempo: pace[0], meter: pace[1] }), ...(real && { real: JSON.parse(real) }), charts: parts.filter(Boolean).map((c) => ({ checked: c[0] === "+", text: c.slice(1) })) };
}
/** A song from `search` or `find`: { videos, tempo?, meter?, real?, charts: [{ text, checked }] }. `videos` are ids on YouTube, best first. */
export const load = async (song) => readSong((await open(Math.floor(song.at / PER_FILE))).split("\n")[song.at % PER_FILE]);
/** A song's charts for comparing with one that was heard: texts, or a list of chords. */
export async function written(song) {
  const { real, charts } = await load(song);
  return real ? [real.chords.map(([, root, q, bass]) => ({ root, q, bass }))] : charts.map((c) => c.text);
}
/** The ids of a song's videos on YouTube, going by both of its names. Some may not play on other sites. */
export async function videosOf(title, artist) {
  const [top] = await search(title, artist);
  return top?.sure ? (await load(top)).videos : [];
}
