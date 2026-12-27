// Lets other people take a copy of songs from the online library, with a short key that can be typed or scanned.
// The key only opens a copy made for sharing. It never leads to the library itself, or to the GitHub key that opens it.
//
// The copy is one file in a public repository of the person sharing, because people without a GitHub account must be able to
// load it. So the file is encrypted: both its name and its lock are worked out from the key, and nothing public tells what is in it.
// What is shared, and the GitHub key that writes to the public repository, are kept in the private library, in sharing.json.
import { BadLink, expand, fromBytes, squeeze, toBytes } from "../share.js";
import * as library from "./library.js";
import { ask, encode, place, Trouble } from "./online.js";

export const SHARED = "songsheet-shared";
export const LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // no I, L, O or U, which are easily misread
const LENGTH = 10;
const VERSION = 1, MOST = 2000, LARGEST = 60_000_000;
/** Sharing has to be set up first, or again. */
export class NotReady extends Trouble {}

/* ---------- Keys ---------- */

/** The site's own address tells whose songs a key without a name belongs to. */
const host = () => /^([\w-]+)\.github\.io$/i.exec(globalThis.location?.hostname ?? "")?.[1].toLowerCase() ?? null;

/** What was typed, with easily mixed up letters put right. */
export const tidy = (text) => text.toUpperCase().replace(/[\s-]/g, "").replaceAll("O", "0").replace(/[IL]/g, "1");

/** Reads a key as typed, or a link that holds one: { owner, key }. */
export function readKey(text, home = host()) {
  const parts = text.trim().split("#shared=").at(-1).split("/"), key = tidy(parts.pop());
  const owner = (parts.length ? parts.pop().trim() : home)?.toLowerCase();
  if (parts.length || key.length !== LENGTH || [...key].some((c) => !LETTERS.includes(c)) || !/^[a-z\d][a-z\d-]{0,38}$/.test(owner ?? "")) throw new Trouble("That key isn't complete. It has 10 letters and numbers, like K7QF2-M9XTB.");
  return { owner, key };
}
/** The key as people read and type it. The owner's name is needed only when the site is someone else's. */
export function showKey({ owner, key }, home = host()) {
  const short = `${key.slice(0, 5)}-${key.slice(5)}`;
  return owner.toLowerCase() === home ? short : `${owner}/${short}`;
}
export const randomKey = (length = LENGTH) => [...crypto.getRandomValues(new Uint8Array(length))].map((b) => LETTERS[b % 32]).join("");

/** A name to store something under and its lock, both from a key. Slow on purpose: others can get at what is stored, so guessing keys has to be hopeless. */
export async function derive(key, salt) {
  const secret = await crypto.subtle.importKey("raw", new TextEncoder().encode(key), "PBKDF2", false, ["deriveBits"]);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-512", iterations: 250_000, salt: new TextEncoder().encode(salt) }, secret, 384));
  return {
    file: [...bits.subarray(32)].map((b) => b.toString(16).padStart(2, "0")).join(""),
    lock: await crypto.subtle.importKey("raw", bits.subarray(0, 32), "AES-GCM", false, ["encrypt", "decrypt"]),
  };
}

const deriveShared = ({ owner, key }) => derive(key, `lyricord-shared:${owner.toLowerCase()}`);

/* ---------- Songs to a locked file and back ---------- */

export async function pack(songs, lock) {
  const parts = [Uint8Array.of(VERSION)];
  for (const s of songs) { const b = toBytes(s), size = new Uint8Array(4); new DataView(size.buffer).setUint32(0, b.length); parts.push(size, b); }
  const plain = await squeeze(new Uint8Array(await new Blob(parts).arrayBuffer())), iv = crypto.getRandomValues(new Uint8Array(12));
  return new Uint8Array(await new Blob([iv, await crypto.subtle.encrypt({ name: "AES-GCM", iv }, lock, plain)]).arrayBuffer());
}
/** { songs, unread }. Every song is checked the way a sent one is; `unread` counts those that didn't pass. */
export async function unpack(file, lock) {
  const damaged = new Trouble("Those shared songs are damaged. Ask for them to be shared again.");
  let bytes;
  try { bytes = await expand(new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: file.subarray(0, 12) }, lock, file.subarray(12))), LARGEST); } catch { throw damaged; }
  if (bytes[0] !== VERSION) throw new Trouble("These songs were shared from a newer version. Reload the page and try again.");
  const songs = [], look = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  let unread = 0;
  for (let at = 1; at < bytes.length && songs.length + unread < MOST;) {
    const end = at + 4 <= bytes.length ? at + 4 + look.getUint32(at) : Infinity;
    if (end > bytes.length) throw damaged;
    try { songs.push(fromBytes(bytes.subarray(at + 4, end))); } catch (e) { if (!(e instanceof BadLink)) throw e; unread++; }
    at = end;
  }
  return { songs, unread };
}

/* ---------- Taking a copy ---------- */

/** The songs behind a key. No GitHub account or key is needed for this. */
export async function find(where) {
  const { file, lock } = await deriveShared(where);
  let r;
  try { r = await fetch(`https://api.github.com/repos/${where.owner}/${SHARED}/contents/${file}`, { cache: "no-store", headers: { Accept: "application/vnd.github.raw+json" } }); } catch { throw new Trouble("GitHub could not be reached. Check your connection and try again."); }
  if (r.status === 404) throw new Trouble("No songs were found with that key. Check it for a typing mistake, or ask whether the songs are still shared.");
  if (r.status === 403 || r.status === 429) throw new Trouble("Too many keys were tried from this connection. Wait an hour and try again.");
  if (!r.ok) throw new Trouble("GitHub had a problem. Try again in a while.");
  return unpack(new Uint8Array(await r.arrayBuffer()), lock);
}

/* ---------- Sharing ---------- */

const owner = () => place().repo.split("/")[0];
const record = () => `repos/${place().repo}/contents/sharing.json`;
const target = (path) => `repos/${owner()}/${SHARED}/contents/${path}`;
const refused = "GitHub refused to save that. Check that the key allows Contents: Read and write, and that it is for ";

/** The private record of what is shared: { token, shares: [{ key, ids, all, count, made }] }. */
async function load() {
  const r = await ask(place(), record());
  if (r.status === 404) return { value: { token: null, shares: [] } };
  if (!r.ok) throw new Trouble("GitHub had a problem. Try again in a while.");
  const { content, sha } = await r.json();
  try { return { sha, value: JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(content.replace(/\s/g, "")), (c) => c.charCodeAt(0)))) }; } catch { throw new Trouble(`sharing.json in ${place().repo} is damaged. Delete it on GitHub, then set up sharing again.`); }
}
/** Change the record. `edit` runs again when another device saved in between. */
async function change(edit) {
  for (let tries = 0; ; tries++) {
    const { value, sha } = await load();
    const r = await ask(place(), record(), { method: "PUT", body: { message: "Change what is shared", content: encode(edit(value)), ...(sha && { sha }) } });
    if (r.ok) return;
    if ((r.status !== 409 && r.status !== 422) || tries === 3) throw new Trouble(refused + place().repo.split("/")[1] + ".");
  }
}

/** Ask GitHub about the public repository, with the key made for it. */
async function publicly(token, path, options) {
  try { return await ask({ token }, target(path), options); } catch (e) {
    if (e.status === 401) throw new NotReady("The key for sharing no longer works. It may have expired. Make a new one.");
    throw e;
  }
}
/** Put `content` (base64) at `path`, whether or not something is there; null removes it. */
async function publish(token, path, content, message) {
  const there = await publicly(token, path), sha = there.ok ? (await there.json()).sha : undefined;
  if (content === null && there.status === 404) return;
  const r = await publicly(token, path, { method: content === null ? "DELETE" : "PUT", body: { message, ...(content !== null && { content }), ...(sha && { sha }) } });
  if (!r.ok) throw r.status === 409 ? new Trouble("Another device was sharing at the same moment. Try again.") : new NotReady(`${refused}${SHARED}.`);
}
const letters = (bytes) => { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };

/** What is shared now, newest first. Throws NotReady until sharing is set up. */
export async function shares() {
  const { token, shares: all } = (await load()).value;
  if (!token) throw new NotReady("");
  return all.map((s) => ({ ...s, owner: owner() })).sort((a, b) => b.made - a.made);
}

/** Remember the key for the public repository, once it has proved that it can write there. */
export async function prepare(token) {
  if (!/^[\w-]{20,300}$/.test(token)) throw new Trouble("That doesn't look like a GitHub key. It starts with github_pat_.");
  if (token === place().token) throw new Trouble("That is the key to your own songs. Make a separate one for sharing.");
  const r = await ask({ token }, `repos/${owner()}/${SHARED}`);
  if (!r.ok) throw new Trouble(`There is no repository named ${SHARED} yet. Check that step 1 is done.`);
  if ((await r.json()).private) throw new Trouble(`${SHARED} is private, so nobody could load the songs. Make it public in its GitHub settings, then try again. The songs in it are encrypted.`);
  await publish(token, "README.md", letters(new TextEncoder().encode("Songs shared from Lyricord. Each file is encrypted, and opens only in the app with the key its owner gave out.\n")), "Explain what this is");
  await change((v) => ({ ...v, token }));
}

/** Share these songs under a new key, or bring an earlier share up to date. `all` means every song, also ones added before a later update. */
export async function share({ ids, all, key = randomKey() }) {
  const songs = (await library.list()).filter((s) => all || ids.includes(s.id)).slice(0, MOST);
  if (!songs.length) throw new Trouble("None of those songs are on this device any more.");
  const { token } = (await load()).value, where = { owner: owner(), key };
  if (!token) throw new NotReady("");
  const { file, lock } = await deriveShared(where);
  await publish(token, file, letters(await pack(songs, lock)), "Share songs");
  const entry = { key, ids: songs.map((s) => s.id), all: !!all, count: songs.length, made: Date.now() };
  await change((v) => ({ ...v, shares: [...v.shares.filter((s) => s.key !== key), entry] }));
  return { ...entry, owner: where.owner };
}

/** The key stops working. Copies that people already have stay theirs. */
export async function stop(key) {
  await publish((await load()).value.token, (await deriveShared({ owner: owner(), key })).file, null, "Stop sharing");
  await change((v) => ({ ...v, shares: v.shares.filter((s) => s.key !== key) }));
}
