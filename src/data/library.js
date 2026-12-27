// Songs and their recordings, kept in this browser. Sending them anywhere is up to online.js and recordings.js.
// A song: { id, title, artist, youtube, chart, updated }
let opening;
function open() {
  opening ??= new Promise((resolve, reject) => {
    const r = indexedDB.open("songsheet", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("songs", { keyPath: "id" }); r.result.createObjectStore("audio"); };
    r.onsuccess = () => {
      const db = r.result, forget = () => { opening = null; };
      db.onclose = forget; // the browser dropped it, as iPhones do to pages left in the background
      db.onversionchange = () => { db.close(); forget(); };
      resolve(db);
    };
    r.onerror = () => { opening = null; reject(new Error("This browser is blocking storage, so songs can't be saved. Private windows often do this.")); };
  });
  return opening;
}
async function run(store, mode, use) {
  let tx;
  try { tx = (await open()).transaction(store, mode); } catch (e) {
    if (e.name !== "InvalidStateError") throw e;
    opening = null; // it was closed without a word, so open it again
    tx = (await open()).transaction(store, mode);
  }
  const request = use(tx.objectStore(store));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = tx.onabort = () => reject(new Error(tx.error?.name === "QuotaExceededError" ? "This device is out of space for songs." : "The song could not be saved on this device."));
  });
}

/** Fires "change" when a person's action changed the songs. */
export const changes = new EventTarget();
const tell = () => changes.dispatchEvent(new Event("change"));

export const list = async () => (await run("songs", "readonly", (s) => s.getAll())).sort((a, b) => b.updated - a.updated);
export const get = (id) => run("songs", "readonly", (s) => s.get(id));
/** Less than this is no recording. For part of 2026-12-27 a mistake put a few letters online in place of some, which are replaced by the real ones. */
export const SMALLEST = 1000;
// Recordings are stored as plain bytes, because Safari sometimes can't store files, or can't read them back later. Older ones here are still files.
export async function getAudio(id) {
  const kept = await run("audio", "readonly", (s) => s.get(id));
  // Files have something called bytes too, in newer browsers, so what is stored is told apart by its kind.
  const file = !kept || kept instanceof Blob ? kept : new Blob([kept.bytes], { type: kept.type });
  return file?.size < SMALLEST ? undefined : file;
}
export const audioIds = () => run("audio", "readonly", (s) => s.getAllKeys());
/** Store a recording exactly as it is, such as one from the online library. */
export async function putAudio(id, blob) {
  const bytes = await blob.arrayBuffer();
  await run("audio", "readwrite", (s) => s.put({ type: blob.type, bytes }, id));
}
/** Store a recording that the person just added. */
export async function setAudio(id, blob) {
  await putAudio(id, blob);
  changes.dispatchEvent(Object.assign(new Event("recording"), { id }));
  tell();
}
/** Store a song exactly as it is, such as one from the online library. */
export const put = (song) => run("songs", "readwrite", (s) => s.put(song));
export async function save(song) {
  const next = { ...song, updated: Date.now() };
  await put(next);
  tell();
  return next;
}
/** Put `next` in place of `was`, unless the song was changed or removed in the meantime. Resolves to whether it was. */
export async function swap(was, next) {
  let done = false;
  await run("songs", "readwrite", (s) => { s.get(was.id).onsuccess = ({ target }) => { if (target.result?.updated === was.updated) { s.put(next); done = true; } }; });
  if (done) tell();
  return done;
}
export async function remove(id) {
  await run("songs", "readwrite", (s) => s.delete(id));
  await run("audio", "readwrite", (s) => s.delete(id));
}
