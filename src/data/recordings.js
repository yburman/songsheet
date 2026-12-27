// Carries recordings between a person's own devices, through the same private repository that keeps their songs (see online.js).
// Each one is a file, recordings/<song id>. A device sends the recordings it has, and loads one the first time its song is opened.
// Only the online library gets them: songs that are sent or shared with other people never include a recording.
import * as library from "./library.js";
import { alone, ask, inspect, KEYS, place, read, Trouble, write } from "./online.js";

/** GitHub refuses larger ones when they come from a browser: people report that it stops at 42 MB. It also asks for repositories under 5 GB. */
export const LARGEST = 40e6;
const FULL = 4.5e6; // kilobytes, as GitHub counts a repository
const { recordings: KNOWN, dropped: DROPPED } = KEYS;

/** Fires "listed" when it is known again which recordings are online. */
export const news = new EventTarget();

// What is known of each song's recording: { sha, size } of the one online, and `have`, the sha of the one here. No `have`: this one is new.
const all = () => read(KNOWN, {});
const know = (id, facts) => { const now = all(); now[id] = { ...now[id], ...facts }; write(KNOWN, now); };
library.changes.addEventListener("recording", ({ id }) => { if (place()) know(id, { have: undefined }); });

/** Note that a song was removed, to take its recording away at the next sync. */
export function removed(id) { if (place()) write(DROPPED, { ...read(DROPPED, {}), [id]: 1 }); }

/** Whether there is a recording online that should be loaded, as this device has none (`here` is false) or an older one. */
export function waiting(id, here) {
  const r = place() && all()[id];
  return !!r?.sha && (!here || (!!r.have && r.have !== r.sha));
}

/** The name Git gives to these bytes, so the same recording is never sent twice. */
export async function gitSha(bytes) {
  const hash = await crypto.subtle.digest("SHA-1", await new Blob([`blob ${bytes.byteLength}\0`, bytes]).arrayBuffer());
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** What kind of sound file this is, by its first bytes. iPhones won't play one without being told. */
export function kindOf(bytes) {
  const at = (from, text) => [...text].every((c, i) => bytes[from + i] === c.charCodeAt(0));
  if (at(4, "ftyp")) return "audio/mp4";
  if (at(0, "RIFF")) return "audio/wav";
  if (at(0, "fLaC")) return "audio/flac";
  if (at(0, "OggS")) return "audio/ogg";
  if (bytes[0] === 0x1a && bytes[1] === 0x45) return "audio/webm";
  if (bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0) return "audio/aac";
  return "audio/mpeg";
}

function letters(bytes) {
  const parts = [];
  for (let i = 0; i < bytes.length; i += 0x6000) parts.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 0x6000)))); // a multiple of 3, so the parts fit together
  return parts.join("");
}

let running = null, again = false;
/** Send what is new here and find out what is new online. `onStep(nth, count)` tells how far it is. Resolves to how many recordings were too big to send. Throws when one could not be sent. */
export function syncRecordings(onStep = () => {}) {
  if (!place()) return Promise.resolve(0);
  if (running) { again = true; return running; }
  running = (async () => {
    let big, tries = 0;
    do { again = false; big = await once(onStep); } while (again && place() && tries++ < 3);
    if (again) throw new Trouble("GitHub didn't take a recording. It will be tried again.");
    return big;
  })().finally(() => { running = null; busy = false; });
  return running;
}

async function once(onStep) {
  const where = place(), root = `repos/${where.repo}/contents/recordings`, online = new Map();
  const list = await ask(where, root);
  if (list.ok) for (const f of await list.json()) online.set(f.name, f);
  else if (list.status !== 404) throw new Trouble("GitHub had a problem. Recordings will be saved online later.");

  const known = all();
  for (const id of new Set([...Object.keys(known), ...online.keys()])) {
    const { sha, size } = online.get(id) ?? {}, real = size >= library.SMALLEST;
    known[id] = { have: size && !real ? undefined : known[id]?.have, ...(real && { sha, size }) };
  }
  write(KNOWN, known);
  news.dispatchEvent(new Event("listed"));

  const songs = new Set((await library.list()).map((s) => s.id)), here = (await library.audioIds()).filter((id) => songs.has(id));
  for (const id of Object.keys(read(DROPPED, {}))) {
    if (online.has(id) && !songs.has(id)) { // a song that came back keeps its recording
      const r = await alone(() => ask(where, `${root}/${id}`, { method: "DELETE", body: { message: "Remove a recording", sha: online.get(id).sha } }));
      if (!r.ok && r.status !== 404) throw new Trouble("GitHub had a problem. Recordings will be saved online later.");
      know(id, { sha: undefined, size: undefined });
    }
    const left = read(DROPPED, {});
    delete left[id];
    write(DROPPED, left);
  }

  const fresh = here.filter((id) => !known[id]?.have || !online.has(id));
  let big = 0, room = null;
  for (const [i, id] of fresh.entries()) {
    const blob = await library.getAudio(id);
    if (!blob) continue;
    if (blob.size > LARGEST) { big++; continue; }
    const read = await blob.arrayBuffer().catch((e) => console.warn("recording", e));
    if (!read) continue; // the browser lost it, which should not keep the others here
    const bytes = new Uint8Array(read), sha = await gitSha(bytes);
    if (online.get(id)?.sha !== sha) {
      busy = true;
      onStep(i + 1, fresh.length);
      room ??= FULL - (await inspect(where)).size; // this also makes sure that the repository is still private
      if (room < bytes.length / 1000) throw new Trouble("Your online library is full, so new recordings stay on this device. The songs themselves are still saved.");
      const r = await alone(() => ask(where, `${root}/${id}`, { method: "PUT", body: { message: "Save a recording", content: letters(bytes), ...(online.has(id) && { sha: online.get(id).sha }) } }));
      if (r.status === 409 || r.status === 422) { again = true; continue; } // another device got there first
      if (r.status === 413) { big++; continue; }
      if (!r.ok) throw new Trouble("GitHub refused to save a recording. Check that the key allows Contents: Read and write.");
      room -= bytes.length / 1000;
    }
    // Unless it was swapped for another file or removed while this one was on its way.
    const now = await library.getAudio(id);
    if (now && now.size === blob.size && (await gitSha(new Uint8Array(await now.arrayBuffer()))) === sha) know(id, { sha, size: bytes.length, have: sha });
    else again = true;
  }
  return big;
}

const loading = new Map();
/** Load a song's recording and keep it here. `onPart` hears how much has arrived, from 0 to 1. */
export function fetchRecording(id, onPart = () => {}) {
  let job = loading.get(id);
  if (!job) {
    job = { hear: new Set() };
    job.done = load(id, (f) => job.hear.forEach((tell) => tell(f))).finally(() => loading.delete(id));
    loading.set(id, job);
  }
  job.hear.add(onPart);
  return job.done;
}

async function load(id, tell) {
  const where = place(), { sha, size } = all()[id], lost = () => new Trouble("The recording could not be loaded. Check your connection and open the song again.");
  const r = await ask(where, `repos/${where.repo}/git/blobs/${sha}`, { raw: true });
  if (!r.ok) throw lost();
  const parts = [];
  let got = 0;
  try {
    for (const reader = r.body.getReader(); ;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      tell(Math.min(1, (got += value.length) / size));
    }
  } catch { throw lost(); }
  const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
  if ((await gitSha(bytes)) !== sha) throw lost();
  const blob = new Blob([bytes], { type: kindOf(bytes) });
  // Without room to keep it, it still plays now, and is loaded again next time.
  if (await library.get(id)) await library.putAudio(id, blob).then(() => { know(id, { have: sha }); navigator.storage?.persist?.(); }, (e) => console.warn("recording", e));
  return blob;
}

/** Whether recordings are on their way right now, so the page should stay open. */
export const sending = () => busy;
let busy = false;

/** Where each song's recording is: Map of id to "online" (all connected devices get it), "here" (this device only) or "big" (here, and too large to carry over). */
export async function whereabouts() {
  const known = place() ? all() : {}, found = new Map(Object.entries(known).filter(([, r]) => r.sha).map(([id]) => [id, "online"]));
  for (const id of await library.audioIds()) {
    if (known[id]?.have && known[id].sha) continue;
    const size = (await library.getAudio(id))?.size;
    if (size) found.set(id, size > LARGEST ? "big" : "here");
  }
  return found;
}

/** How much the recordings online take up, in bytes, and how many there are. */
export function used() { const on = Object.values(all()).filter((r) => r.sha); return { count: on.length, size: on.reduce((n, r) => n + (r.size || 0), 0) }; }
