// Keeps the songs in a private GitHub repository that belongs to the person using the app, so every device they connect has them.
// There is no server of ours in between: the browser talks to GitHub directly, with a key that opens that one repository.
// Each song is a file, songs/<id>.json. A removed song leaves a small note behind, so other devices know to remove it too.
import * as library from "./library.js";

export const NAME = "songsheet-songs";
export const KEYS = { place: "songsheet-online", seen: "songsheet-online-seen", removed: "songsheet-online-removed", recordings: "songsheet-online-recordings", dropped: "songsheet-online-recordings-removed" };
const { place: KEY, seen: SEEN, removed: GONE } = KEYS, ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export class Trouble extends Error {}

export const read = (key, none) => { try { return JSON.parse(localStorage.getItem(key)) ?? none; } catch { return none; } };
export const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));

/** { repo: "owner/name", token }, or null when this device keeps its songs to itself. */
export const place = () => read(KEY, null);

export async function ask({ token }, path, { method = "GET", body, raw } = {}) {
  let r;
  try {
    r = await fetch(`https://api.github.com/${path}`, {
      method, cache: "no-store", body: body && JSON.stringify(body),
      headers: { Authorization: `Bearer ${token}`, Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json" },
    });
  } catch { throw new Trouble("GitHub could not be reached. Your songs are safe on this device and will be saved online later."); }
  if (r.status === 401) throw Object.assign(new Trouble("The key no longer works. It may have expired. Make a new one and connect again."), { status: 401 });
  if (r.status === 429 || (r.status === 403 && r.headers.get("x-ratelimit-remaining") === "0")) throw new Trouble("GitHub asked for a pause. Songs will be saved online in a while.");
  return r;
}

/** Make sure the repository is there and private. Everything about it, as GitHub tells it. */
export async function inspect(where) {
  const r = await ask(where, `repos/${where.repo}`);
  if (!r.ok) throw new Trouble(`The key can't open a repository named ${NAME}. Check that step 1 is done, and that you chose that repository in step 2.`);
  const repo = await r.json();
  if (!repo.private) throw new Trouble(`${repo.full_name} is public, so anyone could read your songs. Make it private in its GitHub settings, then connect again.`);
  return repo;
}

/** Connect with a key. `repo` is known when the connection comes from another device. */
export async function connect(token, repo) {
  if (!/^[\w-]{20,300}$/.test(token)) throw new Trouble("That doesn't look like a GitHub key. It starts with github_pat_.");
  if (!repo) {
    const r = await ask({ token }, "user");
    if (!r.ok) throw new Trouble("GitHub didn't accept that key. Copy it again.");
    repo = `${(await r.json()).login}/${NAME}`;
  }
  const where = { repo, token };
  await inspect(where);
  if (place()?.repo !== repo) disconnect();
  write(KEY, where);
}
export function disconnect() { for (const k of Object.values(KEYS)) localStorage.removeItem(k); }

/** What a connecting device needs, for the part of an address after #. */
export const invitation = () => `library=${btoa(JSON.stringify(place())).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "")}`;
export function readInvitation(hash) {
  try {
    const { repo, token } = JSON.parse(atob(hash.slice(8).replaceAll("-", "+").replaceAll("_", "/")));
    if (/^[\w.-]+\/[\w.-]+$/.test(repo) && typeof token === "string") return { repo, token };
  } catch { /* said below */ }
  throw new Trouble("That connecting code is incomplete. Show it again on the other device.");
}

export const encode = (value) => {
  let s = "";
  for (const b of new TextEncoder().encode(JSON.stringify(value))) s += String.fromCharCode(b);
  return btoa(s);
};

/** Note a removal, to be passed on at the next sync. */
export function removed(id) { if (place()) write(GONE, { ...read(GONE, {}), [id]: Date.now() }); }

let line = Promise.resolve();
/** Do one thing to the repository at a time. GitHub refuses changes that arrive together. */
export const alone = (job) => { const mine = line.then(job); line = mine.catch(() => {}); return mine; };

let running = null, again = false;
/** Bring this device and the online copy together. The latest change to a song wins. Resolves to whether anything here changed. */
export function sync() {
  if (!place()) return Promise.resolve(false);
  if (running) { again = true; return running; }
  running = (async () => {
    let changed = false;
    do { again = false; changed = (await alone(once)) || changed; } while (again && place());
    return changed;
  })().finally(() => { running = null; });
  return running;
}

async function once() {
  const where = place(), root = `repos/${where.repo}/contents/songs`, seen = read(SEEN, {}), online = new Map();
  let changed = false;
  const list = await ask(where, root);
  if (list.ok) for (const f of await list.json()) { const id = f.name.replace(/\.json$/, ""); if (ID.test(id)) online.set(id, f.sha); }
  else if (list.status === 404) await inspect(where); // no songs yet, or no access: find out which
  else throw new Trouble("GitHub had a problem. Songs will be saved online later.");

  for (const [id, sha] of online) {
    if (seen[id]?.sha === sha) continue;
    const r = await ask(where, `repos/${where.repo}/git/blobs/${sha}`, { raw: true });
    if (!r.ok) throw new Trouble("A song could not be loaded from GitHub. It will be tried again.");
    const song = await r.json().catch(() => null), here = await library.get(id), gone = read(GONE, {})[id];
    if (!song || song.id !== id) continue; // not one of ours
    if (song.removed) {
      if (here && here.updated <= song.removed) { await library.remove(id); changed = true; }
    } else if (Array.isArray(song.chart?.chords) && !(gone > song.updated) && !(here?.updated >= song.updated)) {
      await library.put(song);
      changed = true;
    }
    seen[id] = { sha, updated: song.removed ?? song.updated };
    write(SEEN, seen);
  }

  const send = async (id, value, stamp, message) => {
    const r = await ask(where, `${root}/${id}.json`, { method: "PUT", body: { message, content: encode(value), ...(online.has(id) && { sha: online.get(id) }) } });
    if (r.status === 409 || r.status === 422) { again = tries++ < 3; return; } // another device got there first
    if (!r.ok) throw new Trouble("GitHub refused to save a song. Check that the key allows Contents: Read and write.");
    seen[id] = { sha: (await r.json()).content.sha, updated: stamp };
    write(SEEN, seen);
  };
  for (const song of await library.list()) {
    if (!(seen[song.id]?.updated >= song.updated)) await send(song.id, song, song.updated, "Save a song");
  }
  for (const [id, at] of Object.entries(read(GONE, {}))) {
    if (online.has(id) && !(seen[id]?.updated >= at)) await send(id, { id, removed: at }, at, "Remove a song");
    if (!online.has(id) || seen[id]?.updated >= at) { const left = read(GONE, {}); delete left[id]; write(GONE, left); }
  }
  if (!again) tries = 0;
  return changed;
}
let tries = 0;
