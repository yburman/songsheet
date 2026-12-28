// Searching YouTube with its official Data API. The site has no server and its code is public, so no key can be kept in it:
// YouTube's policies forbid that (III.D.1). The person using the app makes a free key once, and it stays on their devices.
// A key gets 100 searches a day, so a search only runs when asked for, and answers are remembered until the page closes.
import { plain as bare, sameArtist } from "../songbook/match.js";
import { ask as github, encode, place } from "./online.js";

const KEY = "songsheet-youtube-key", OFF = "off", CARRIED = "youtube-search.json", API = "https://www.googleapis.com/youtube/v3/";
export class SearchTrouble extends Error {}

export const searchKey = () => { try { const key = localStorage.getItem(KEY); return key === OFF ? null : key; } catch { return null; } };
export const forgetKey = () => localStorage.setItem(KEY, OFF); // so it doesn't come back from the online library
const looksRight = (key) => /^[\w-]{30,100}$/.test(key);

/** The same search on YouTube's own site, which needs no key. */
export const onYouTube = (words) => `https://www.youtube.com/results?search_query=${encodeURIComponent(words)}`;

/** What went wrong, in words, from the API's answer. */
export function trouble(status, body) {
  const e = body?.error ?? {}, reasons = [...(e.errors ?? []), ...(e.details ?? [])].map((d) => d.reason).filter(Boolean), is = (...names) => names.some((n) => reasons.includes(n));
  if (is("API_KEY_INVALID", "API_KEY_EXPIRED", "keyInvalid", "keyExpired")) return "YouTube doesn't accept this key. Copy it again, or make a new one.";
  if (is("API_KEY_HTTP_REFERRER_BLOCKED", "ipRefererBlocked")) return "The key isn't allowed on this site. Check the website address in the key's settings. A change there can take a few minutes to work.";
  if (is("SERVICE_DISABLED", "accessNotConfigured", "API_KEY_SERVICE_BLOCKED")) return "The key can't search YouTube yet. Check that YouTube Data API v3 is switched on, and that the key allows it. A change there can take a few minutes to work.";
  if (is("quotaExceeded", "dailyLimitExceeded")) return "Today's free searches are used up. They come back at midnight Pacific time. Pasting a link still works.";
  if (status === 429 || is("rateLimitExceeded", "RATE_LIMIT_EXCEEDED")) return "YouTube is limiting searches right now. Wait a few minutes. If it goes on, today's free searches may be used up. Pasting a link still works.";
  return "YouTube's search isn't working right now. Pasting a link still works.";
}

async function ask(path, params, key) {
  let r;
  try { r = await fetch(`${API}${path}?${new URLSearchParams(params)}`, { headers: { "X-Goog-Api-Key": key } }); } catch { throw new SearchTrouble("YouTube could not be reached. Check the internet connection."); }
  const body = await r.json().catch(() => null);
  if (!r.ok || !body) throw new SearchTrouble(trouble(r.status, body));
  return body;
}

/** Keep a key once YouTube has accepted it. The check doesn't count as a search. */
export async function keepKey(key) {
  if (!looksRight(key)) throw new SearchTrouble("That doesn't look like a YouTube key. It is one long line of letters and numbers.");
  await ask("videos", { part: "id", id: "jNQXAC9IVRw" }, key);
  localStorage.setItem(KEY, key);
  carryKey().catch((e) => console.warn("search key", e));
}
/** Devices that share an online library share the key too, through that private repository. */
export async function carryKey() {
  const where = place(), here = searchKey();
  if (!where || (!here && localStorage.getItem(KEY) === OFF)) return;
  const path = `repos/${where.repo}/contents/${CARRIED}`, r = await github(where, path), file = r.ok ? await r.json() : null, there = file && JSON.parse(atob(file.content.replace(/\s/g, ""))).key;
  if (!here) { if (looksRight(there ?? "")) localStorage.setItem(KEY, there); return; }
  if (here !== there && (r.ok || r.status === 404)) await github(where, path, { method: "PUT", body: { message: "Save the YouTube search key", content: encode({ key: here }), ...(file && { sha: file.sha }) } });
}

/** For the part of an address after #, to give another device the key. */
export const keyLink = () => `search=${searchKey()}`;
export const readKeyLink = (hash) => { const key = hash.slice(7); return looksRight(key) ? key : null; };

/** The API writes titles as HTML, such as "Rock &amp; Roll". This gives the plain title back. */
const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export const plain = (text) => text.replace(/&(?:#(\d{1,6})|(amp|lt|gt|quot|apos));/g, (_, code, name) => (name ? NAMED[name] : String.fromCodePoint(+code)));

/** The API's answer as [{ id, title, channel, year, picture }], in YouTube's own order. */
export function videos(body) {
  return (body.items ?? []).filter((v) => /^[\w-]{11}$/.test(v.id?.videoId ?? "") && v.snippet).map(({ id, snippet: s }) => {
    const picture = s.thumbnails?.medium?.url ?? "";
    return { id: id.videoId, title: plain(s.title ?? ""), channel: plain(s.channelTitle ?? ""), year: (s.publishedAt ?? "").slice(0, 4), picture: picture.startsWith("https://i.ytimg.com/") ? picture : null };
  });
}

const remembered = new Map();
export async function searchVideos(words) {
  const q = words.trim().replace(/\s+/g, " "), same = q.toLowerCase();
  if (!remembered.has(same)) {
    // Only videos that may play on other sites, since they play here.
    remembered.set(same, videos(await ask("search", { part: "snippet", type: "video", videoEmbeddable: "true", videoSyndicated: "true", maxResults: "8", q }, searchKey())));
  }
  return remembered.get(same);
}

/** How long videos are, in seconds, by id. A hundred times cheaper than a search. */
export async function lengthsOf(ids) {
  const body = await ask("videos", { part: "contentDetails", id: ids.join(",") }, searchKey());
  return Object.fromEntries((body.items ?? []).map((v) => { const [, h = 0, m = 0, s = 0] = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(v.contentDetails?.duration ?? "") ?? []; return [v.id, 3600 * h + 60 * m + +s]; }));
}

/** The first result that is surely the song, or null: its title has the song's name, and it or its channel the artist's. */
export function pickVideo(found, { title, artist }) {
  const name = bare(title), by = bare(artist.split(/,|;| & | feat\.? | ft\.? /i)[0].replace(/^the\s+/i, "")), wanted = title.toLowerCase();
  const other = (t) => ["live", "cover", "karaoke", "remix", "lesson", "tutorial", "reaction", "instrumental", "sped up", "slowed"].some((w) => new RegExp(`\\b${w}\\b`, "i").test(t) && !wanted.includes(w));
  const whole = (t) => t.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/&/g, "and").replace(/[^\p{L}\p{N}]+/gu, "");
  return found.find((v) => name && whole(v.title).includes(name) && (!by || whole(v.title).includes(by) || whole(v.channel).includes(by) || sameArtist(artist, v.channel)) && !other(v.title)) ?? null;
}
