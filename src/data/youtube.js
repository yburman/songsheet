// Searching YouTube with its official Data API. The site has no server and its code is public, so no key can be kept in it:
// YouTube's policies forbid that (III.D.1). The person using the app makes a free key once, and it stays on their devices.
// A key gets 100 searches a day, so a search only runs when asked for, and answers are remembered until the page closes.
const KEY = "songsheet-youtube-key", API = "https://www.googleapis.com/youtube/v3/";
export class SearchTrouble extends Error {}

export const searchKey = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
export const forgetKey = () => localStorage.removeItem(KEY);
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
