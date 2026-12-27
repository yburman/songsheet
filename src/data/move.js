// Songs as text that can be copied and pasted. An iPhone's Home Screen app has storage of its own, apart from Safari's,
// and opens no links, so pasting is the one way in.
import { BadLink, expand, fromBytes, fromLetters, squeeze, toBytes, toLetters } from "../share.js";
import { readInvitation, Trouble } from "./online.js";

const MARK = "lyricord-songs=", VERSION = 1, HEAD = 12, LARGEST = 60_000_000;

/** All of these songs as one piece of text. When each was last changed comes along, so the same song is never taken for a newer one. */
export async function toText(songs) {
  const parts = [Uint8Array.of(VERSION)];
  for (const s of songs) {
    const b = toBytes(s), head = new DataView(new ArrayBuffer(HEAD));
    head.setUint32(0, b.length);
    head.setFloat64(4, s.updated);
    parts.push(head.buffer, b);
  }
  return MARK + toLetters(await squeeze(new Uint8Array(await new Blob(parts).arrayBuffer())));
}

/** What was pasted: { library } for a connecting link, as accept() takes it, or { songs, unread }. Every song is checked the way a sent one is. */
export async function fromText(text, now = Date.now()) {
  const flat = text.replace(/\s/g, ""), link = /(?:^|#)(library=[\w-]+)$/.exec(flat)?.[1];
  if (link) { readInvitation(link); return { library: link }; }
  if (!flat.startsWith(MARK)) throw new Trouble(flat ? "That isn't a code or something Lyricord copied. A code has 12 letters and numbers, like K7QF-2M9X-TB4D." : "Type the code first.");
  const damaged = new Trouble("Those songs didn't come through whole. Copy them again.");
  let bytes;
  try { bytes = await expand(fromLetters(flat.slice(MARK.length)), LARGEST); } catch { throw damaged; }
  if (bytes[0] !== VERSION) throw new Trouble("These songs were copied from a newer version. Close the app, open it again and try once more.");
  const songs = [], look = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let unread = 0;
  for (let at = 1; at < bytes.length;) {
    const start = at + HEAD, end = start <= bytes.length ? start + look.getUint32(at) : Infinity;
    if (end > bytes.length) throw damaged;
    const updated = look.getFloat64(at + 4);
    try { songs.push({ ...fromBytes(bytes.subarray(start, end)), updated: updated > 0 && updated < now ? updated : now }); } catch (e) { if (!(e instanceof BadLink)) throw e; unread++; }
    at = end;
  }
  return { songs, unread };
}
