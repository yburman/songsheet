// Fetches a large model once and keeps it, reporting how much has arrived.
globalThis.caches?.delete("songsheet-tab-model").catch(() => {}); // where an earlier version kept one of them
globalThis.caches?.open("songsheet-models").then(async (c) => { for (const r of await c.keys()) if (r.url.includes("parakeet-tdt-0.6b-v2")) await c.delete(r); }).catch(() => {}); // no longer used, 650 MB

export async function download(url, size, progress = () => {}) {
  const cache = await caches.open("songsheet-models").catch(() => null), kept = await cache?.match(url).catch(() => null);
  if (kept) return new Uint8Array(await kept.arrayBuffer());
  const r = await fetch(url);
  if (!r.ok) throw new Error("download");
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const reader = r.body.getReader();;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (at + value.length > size) throw new Error("download");
    bytes.set(value, at);
    progress((at += value.length));
  }
  if (at !== size) throw new Error("download");
  await cache?.put(url, new Response(bytes)).catch(() => {}); // no room: it is fetched again next time
  return bytes;
}
