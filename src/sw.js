// Keeps a copy of the app itself on the device. It opens on a weak connection or none, and a page that was open while a new version
// was published still finds its own files, which the host has removed by then. Songs, recordings and models are not handled here.
// The build fills in FILES and VERSION (see vite.config.js). A new version takes over once every page of the old one is closed.
const FILES = [], VERSION = "", PREFIX = "lyricord-app-", NAME = PREFIX + VERSION, WAIT = 3000;
const here = (path) => new URL(path, registration.scope).href, KEPT = new Set(FILES.map(here));

addEventListener("install", (e) => e.waitUntil((async () => {
  const cache = await caches.open(NAME);
  // Names of built files change with their contents, so what the browser already has is right. The page itself is asked for afresh.
  await cache.addAll(FILES.map((f) => new Request(here(f), { cache: f.startsWith("assets/") ? "default" : "no-cache" })));
})()));

addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith(PREFIX) && name !== NAME) await caches.delete(name);
  await clients.claim();
})()));

/** The newest page there is, or the kept one when the connection doesn't answer in time. */
async function page(url) {
  const fresh = fetch(url, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(r.status); return r; });
  fresh.catch(() => {});
  try {
    return await Promise.race([fresh, new Promise((_, no) => setTimeout(() => no(new Error("slow")), WAIT))]);
  } catch {
    return (await (await caches.open(NAME)).match(here("./"))) ?? fresh;
  }
}

addEventListener("fetch", (e) => {
  const { request } = e, url = request.url.split("#")[0];
  if (request.method !== "GET" || !url.startsWith(registration.scope)) return;
  if (request.mode === "navigate") { if (url.split("?")[0] === here("./")) e.respondWith(page(url)); }
  // Any version's copy will do: a file's name says exactly what is in it.
  else if (url.startsWith(here("assets/"))) e.respondWith(caches.match(url).then((kept) => kept ?? fetch(request)));
  else if (KEPT.has(url)) e.respondWith(fetch(request).catch(async () => (await caches.match(url)) ?? Response.error()));
});
