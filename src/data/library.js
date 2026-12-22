// Songs on this device. Recordings stay here; charts are also copied online when signed in.
// A song: { id, title, artist, youtube, chart, updated, owner, saved } - owner is null until signed in.
let opening;
function open() {
  opening ??= new Promise((resolve, reject) => {
    const r = indexedDB.open("songsheet", 1);
    r.onupgradeneeded = () => { for (const s of ["songs", "audio", "removed"]) r.result.createObjectStore(s, s === "audio" ? undefined : { keyPath: "id" }); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(new Error("This browser is blocking storage, so songs can't be saved. Private windows often do this."));
  });
  return opening;
}
async function run(store, mode, use) {
  const tx = (await open()).transaction(store, mode), request = use(tx.objectStore(store));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = tx.onabort = () => reject(new Error(tx.error?.name === "QuotaExceededError" ? "This device is out of space for songs." : "The song could not be saved on this device."));
  });
}
const all = (store) => run(store, "readonly", (s) => s.getAll());
const put = (song) => run("songs", "readwrite", (s) => s.put(song));

export const list = async () => (await all("songs")).sort((a, b) => b.updated - a.updated);
export const get = (id) => run("songs", "readonly", (s) => s.get(id));
export const getAudio = (id) => run("audio", "readonly", (s) => s.get(id));
export const setAudio = (id, blob) => run("audio", "readwrite", (s) => s.put(blob, id));

export async function save(song) {
  const next = { owner: null, ...song, updated: Date.now(), saved: false };
  await put(next);
  return next;
}
async function drop(id) {
  await run("songs", "readwrite", (s) => s.delete(id));
  await run("audio", "readwrite", (s) => s.delete(id));
}
export async function remove(id) {
  const song = await get(id);
  if (song?.owner) await run("removed", "readwrite", (s) => s.put({ id, owner: song.owner }));
  await drop(id);
}
/** On sign-out, take that person's songs off the device. */
export async function forget(owner) {
  for (const s of await all("songs")) if (s.owner === owner) await drop(s.id);
}

/** Make the device and the online library agree. The newest change to a song wins. */
export async function sync(cloud, owner) {
  for (const gone of await all("removed")) if (gone.owner === owner) {
    await cloud.remove(gone.id);
    await run("removed", "readwrite", (s) => s.delete(gone.id));
  }
  const online = new Map((await cloud.list()).map((r) => [r.id, r.updated])), here = await all("songs"), wanted = new Set(online.keys());
  for (const song of here) {
    if (song.owner && song.owner !== owner) continue;
    const there = online.get(song.id);
    if (there === undefined && song.owner && song.saved) { await drop(song.id); continue; } // removed on another device
    if (there === undefined || (!song.saved && song.updated > there)) {
      await cloud.put(song);
      const now = await get(song.id);
      if (now) await put({ ...now, owner, saved: now.updated === song.updated });
      wanted.delete(song.id);
    } else if (there <= song.updated) wanted.delete(song.id);
  }
  const ids = [...wanted];
  for (let i = 0; i < ids.length; i += 20) for (const song of await cloud.get(ids.slice(i, i + 20))) await put({ ...song, owner, saved: true });
}
