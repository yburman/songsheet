// Where a song's sound can come from. The analysis only needs a Blob of audio, so a licensed
// catalogue can be added here later: give it an id, a name and a `getAudio(input)` that returns one.
export const sources = {
  // Chords by title and artist come from the chord database instead: see src/songbook.
  file: { name: "Audio file", getAudio: async (file) => file },
  // YouTube's developer policies forbid downloading its content (III.E.1) and separating out the
  // sound (III.I.7), so a link names the song and plays in YouTube's own player.
  youtube: { name: "YouTube", getAudio: null },
};

/** The video's id from any usual YouTube link, or null. */
export function videoId(link) {
  let u;
  try { u = new URL(/^[a-z]+:\/\//i.test(link.trim()) ? link.trim() : `https://${link.trim()}`); } catch { return null; }
  const host = u.hostname.toLowerCase(), parts = u.pathname.split("/").filter(Boolean);
  let id = null;
  if (host === "youtu.be") id = parts[0];
  else if (host === "youtube.com" || host.endsWith(".youtube.com")) id = ["shorts", "embed", "live", "v"].includes(parts[0]) ? parts[1] : u.searchParams.get("v");
  return /^[\w-]{11}$/.test(id || "") ? id : null;
}

/** What a video's song may be, likeliest first: [{ title, artist }], from YouTube's public oEmbed service. */
export async function videoDetails(id) {
  const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`);
  if (!r.ok) throw new Error("YouTube has no public video at that link.");
  const d = await r.json(), best = names(d.title, d.author_name);
  // Titles come as "Artist - Song", "Song - Artist" or just "Song", so every reading is offered.
  return [best, { title: best.artist, artist: best.title }, { title: best.title, artist: names("", d.author_name).artist }, { title: d.title, artist: d.author_name }].filter((g) => g.title);
}

/** Split "Artist - Title (Official Video)" into its parts. */
export function names(text, channel = "") {
  const title = text.replace(/[([][^)\]]*\b(official|video|audio|lyrics?|remaster(ed)?|hd|4k|visuali[sz]er|mv)\b[^)\]]*[)\]]/gi, "")
    .replace(/_/g, " ").replace(/^\d{1,3}\s*[.-]\s+/, "").trim();
  const by = channel.replace(/( - Topic|VEVO)$/, "").trim(), parts = title.split("|").map((s) => s.trim()).filter(Boolean);
  // "Artist | Song" as well as "Song | anything else"
  const main = (parts[1] && parts[0].toLowerCase() === by.toLowerCase() ? parts[1] : parts[0]) ?? "";
  const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(main);
  return m ? { artist: m[1].trim(), title: m[2].trim() } : { artist: by, title: main || text };
}
