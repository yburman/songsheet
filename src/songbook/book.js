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
  loading ??= open("index").then((text) => text.split("\n").map((line, at) => {
    const [title, artist, checked] = line.split("\t");
    return { at, title, artist, checked: checked === "1", name: plain(title) };
  })).catch((e) => { loading = null; throw e; });
  return loading;
}

/** Songs like this one, best first, from a list in order of popularity. `sure` means the title and the artist both match. */
export function rank(songs, title, artist, most = 5) {
  const want = plain(title), act = plain(artist), found = [];
  if (!title.trim() || want.length < 2) return found;
  for (const s of songs) {
    const exact = s.name === want;
    if (!exact && !(want.length > 3 && s.name.startsWith(want))) continue;
    const by = act ? sameArtist(artist, s.artist) || (act.length > 3 && plain(s.artist).startsWith(act)) : false;
    if (act && !by && !exact) continue;
    found.push({ ...s, sure: exact && by, score: (exact ? 2 : 0) + (by ? 3 : 0) + (s.checked ? 0.5 : 0) });
  }
  return found.sort((a, b) => b.score - a.score).slice(0, most);
}
export const search = async (title, artist) => rank(await index(), title, artist);

/** The charts for a song from `search`: [{ text, checked }]. */
export async function charts(song) {
  const lines = (await open(Math.floor(song.at / PER_FILE))).split("\n");
  return lines[song.at % PER_FILE].split("\t").map((c) => ({ checked: c[0] === "+", text: c.slice(1) }));
}
