// Packs a song into a link, so it can move between devices with no server in between.
// Everything after the # in an address stays in the browser: the site's host never receives it.
// Recordings are far too big for this, so only the chart travels.

import { LONGEST_SHEET, readSheet } from "./songbook/pasted.js";
import { LONGEST_TAB } from "./tab/text.js";

const VERSION = 1, LARGEST = 300_000;
// Sent songs refer to chord kinds by their place in this list, so only ever add to its end.
export const QUALITIES = ["7", "9", "11", "13", "", "m", "maj7", "m7", "dim", "aug", "sus2", "sus4", "7sus4", "maj9", "m9", "dim7", "m7b5", "add9", "5", "6", "m6", "add11", "m11", "madd9", "mmaj7"];
const BY = "by "; // before the name of the researchers who timed a chart
const COUNTS = { 2: ["", "&"], 4: ["", "e", "&", "a"] };
const PER_CODE = 1100; // bytes in one scannable code; more makes the squares too fine for a phone
export class BadLink extends Error {}
const broken = () => new BadLink("That song link is incomplete or damaged. Send the song again.");

/* ---------- Song to bytes and back ---------- */

class Writer {
  bytes = [];
  int(n) { n = Math.max(0, Math.round(n)); while (n > 127) { this.bytes.push((n % 128) | 128); n = Math.floor(n / 128); } this.bytes.push(n); }
  signed(n) { n = Math.round(n); this.int(n < 0 ? -2 * n - 1 : 2 * n); }
  text(s) { const b = new TextEncoder().encode(s); this.int(b.length); for (const x of b) this.bytes.push(x); }
}
class Reader {
  at = 0;
  constructor(bytes) { this.bytes = bytes; }
  byte() { if (this.at >= this.bytes.length) throw broken(); return this.bytes[this.at++]; }
  int(max = 1e7) {
    let n = 0, unit = 1, b;
    do { b = this.byte(); n += (b & 127) * unit; unit *= 128; } while (b & 128 && unit < 2 ** 42);
    if (n > max) throw broken();
    return n;
  }
  signed() { const n = this.int(); return n % 2 ? -(n + 1) / 2 : n / 2; }
  text(max) {
    const n = this.int(max * 4), end = this.at + n;
    if (end > this.bytes.length) throw broken();
    const s = new TextDecoder().decode(this.bytes.subarray(this.at, end));
    this.at = end;
    return s.slice(0, max);
  }
  list(max, read) { return Array.from({ length: this.int(max) }, (_, i) => read(i)); }
}

const hundredth = (t) => Math.round(t * 100);

export function toBytes(song) {
  const { chart: c } = song, w = new Writer(), view = { capo: 0, shift: 0, simple: false, ...c.view };
  w.int(VERSION);
  for (const pair of song.id.replaceAll("-", "").match(/../g)) w.bytes.push(parseInt(pair, 16));
  w.text(song.title); w.text(song.artist); w.text(song.youtube || "");
  // Lyrics and heard words sit side by side, where the compressor can spot the repeats.
  w.text(c.lyrics); w.text(c.heard.map((h) => h.w.replaceAll(" ", "")).join(" "));
  w.int(hundredth(c.duration)); w.int(c.bpm * 100);
  w.int(c.key.tonic * 2 + !!c.key.minor); w.int(!!c.wordsFailed); w.signed((c.offset || 0) * 100);
  w.int(view.capo); w.signed(view.shift); w.int(!!view.simple);
  let last = 0;
  w.int(c.beats.length);
  const beats = c.beats.map(hundredth);
  beats.forEach((b, i) => { if (i) w.int(b - last); else w.signed(b); last = b; }); // the first can fall just before zero
  // Chords: a table of the different ones, then for each its place in the table and where it starts.
  const keys = c.chords.map((x) => `${x.root},${QUALITIES.indexOf(x.q)},${x.bass}`), table = [...new Set(keys)];
  w.int(table.length);
  for (const k of table) for (const n of k.split(",")) w.int(+n);
  w.int(c.chords.length);
  last = 0;
  let beat = 0;
  c.chords.forEach((x, i) => {
    const start = hundredth(x.start), end = hundredth(x.end), on = beats.indexOf(start, beat), joined = end === (i + 1 < c.chords.length ? hundredth(c.chords[i + 1].start) : hundredth(c.duration));
    w.int(table.indexOf(keys[i]) * 4 + (on >= 0 ? 2 : 0) + (joined ? 1 : 0));
    if (on >= 0) { w.int(on - beat); beat = on; } else w.int(start - last);
    if (!joined) w.int(end - start);
    last = start;
  });
  const st = c.strum;
  w.int(st ? st.meter : 0);
  if (st) {
    w.int(st.slots.length / st.meter); w.int(st.phase); w.int(st.confidence * 100);
    for (const s of st.slots) w.int((s.hit ? 1 : 0) + (s.accent ? 2 : 0));
  }
  last = 0;
  for (const h of c.heard) { const t = Math.round(h.t * 50); w.signed(t - last); w.int((h.e - h.t) * 20); last = t; }
  if (!c.book && c.tab) w.int(103);
  if (c.book) {
    w.int(c.book.agree === null ? (c.book.checked ? 102 : 0) : 1 + c.book.agree * 100);
    w.text(c.book.title); w.text(c.book.artist);
    // A researchers' chart is sent as one part without chords, named after them, which earlier versions of the app can read too.
    const { real } = c.book, parts = real ? [{ name: `${BY}${real.sung ? "+" : "-"}${real.by}`.slice(0, 40), count: 0 }] : c.book.sections;
    w.int(parts.length);
    for (const s of parts) { w.text(s.name); w.int(s.count); }
  }
  if (c.tab) { w.int(c.tab.source === "ai" ? 1 : 0); w.text(c.tab.text); } else if (c.book?.text) w.int(2);
  if (c.book?.text) { w.text(c.book.source); w.text(c.book.link || ""); w.text(c.book.text); }
  return Uint8Array.from(w.bytes);
}

/** Bars aren't sent. The strumming pattern knows them, and without one they start where most chords do. Beats are in hundredths. */
function barsOf(beats, chords) {
  const ones = [0, 0, 0, 0];
  for (const c of chords) { const i = beats.findIndex((b) => Math.abs(b / 100 - c.start) < 0.05); if (i >= 0) ones[i % 4]++; }
  return { meter: 4, phase: ones.indexOf(Math.max(...ones)) };
}

/** Links can come from anyone, so every value is checked on the way in. */
export function fromBytes(bytes) {
  const r = new Reader(bytes);
  if (r.int() !== VERSION) throw new BadLink("This song was sent from a newer version. Reload the page and try again.");
  const hex = Array.from({ length: 16 }, () => r.byte().toString(16).padStart(2, "0")).join("");
  const id = hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
  const title = r.text(200) || "Untitled", artist = r.text(200), youtube = r.text(20), lyrics = r.text(12000), words = r.text(60000);
  const duration = r.int(100_000) / 100, bpm = r.int(100_000) / 100 || 100, k = r.int(23), wordsFailed = r.int(1) === 1, offset = r.signed() / 100;
  const view = { capo: r.int(11), shift: Math.max(-5, Math.min(6, r.signed())), simple: r.int(1) === 1 };
  let last = 0;
  const beats = r.list(10_000, (i) => (last += i ? r.int() : r.signed()));
  const table = r.list(300, () => ({ root: r.int(11), q: QUALITIES[r.int(QUALITIES.length - 1)], bass: r.int(11) }));
  last = 0;
  let beat = 0;
  const chords = r.list(5000, () => {
    const n = r.int(), chord = table[n >> 2];
    if (!chord) throw broken();
    if (n & 2) { beat += r.int(); if (beat >= beats.length) throw broken(); last = beats[beat]; } else last += r.int();
    return { start: last / 100, end: n & 1 ? null : (last + r.int()) / 100, ...chord };
  });
  chords.forEach((c, i) => { c.end ??= chords[i + 1]?.start ?? duration; });
  const meter = r.int(12);
  let strum = null;
  if (meter) {
    const per = r.int(4), names = COUNTS[per];
    if (!names) throw broken();
    strum = { meter, phase: r.int(12), confidence: r.int(100) / 100 };
    strum.slots = Array.from({ length: meter * per }, (_, i) => {
      const s = r.int(3);
      return { count: names[i % per] || String(i / per + 1), hit: !!(s & 1), dir: i % 2 ? "U" : "D", accent: !!(s & 2) };
    });
  }
  last = 0;
  const heard = (words ? words.split(" ") : []).map((w) => { last += r.signed(); const t = last / 50; return { w, t, e: Math.round((t + r.int() / 20) * 100) / 100 }; });
  // Songs sent by earlier versions end here, or after the database part.
  let book = null, tab = null;
  if (r.at < bytes.length) {
    const n = r.int(103);
    if (n < 103) book = { ...(n % 102 ? { agree: (n - 1) / 100 } : { agree: null, checked: n === 102 }), title: r.text(200), artist: r.text(200), sections: r.list(200, () => ({ name: r.text(40), count: r.int(5000) })) };
  }
  const real = book?.sections.length === 1 && !book.sections[0].count && book.sections[0].name.startsWith(BY) ? book.sections.pop().name.slice(BY.length) : null;
  if (real) book.real = { by: real.slice(1), words: 0, sung: real[0] === "+" };
  if (r.at < bytes.length) { const n = r.int(2); if (n < 2) tab = { source: n ? "ai" : "pasted", text: r.text(LONGEST_TAB) }; }
  if (r.at < bytes.length) { // copied from a website
    const source = r.text(100) || "website", link = r.text(1000), text = r.text(LONGEST_SHEET);
    const count = readSheet(text).lines.reduce((n, l) => n + (l.words ? l.tail.length + l.words.reduce((m, x) => m + x.c.length, 0) : 0), 0);
    if (book?.agree !== null || count !== chords.length) throw broken();
    Object.assign(book, { source, link: /^https:\/\/[^\s]+$/.test(link) ? link : "", text });
  }
  if (!chords.length && !tab) throw broken();
  return {
    id, title, artist, youtube: /^[\w-]{11}$/.test(youtube) ? youtube : null,
    chart: { duration, bpm, beats: beats.map((b) => b / 100), chords, key: { tonic: k >> 1, minor: k % 2 === 1 }, strum, ...(!strum && beats.length && barsOf(beats, chords)), heard, wordsFailed, lyrics, offset, view, ...(book && { book }), ...(tab && { tab }) },
  };
}

/* ---------- Bytes to links ---------- */

async function through(bytes, stream, most = Infinity) {
  const out = [];
  let size = 0;
  try {
    for (const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();;) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((size += value.length) > most) throw broken();
      out.push(value);
    }
  } catch { throw broken(); }
  return new Uint8Array(await new Blob(out).arrayBuffer());
}
export const squeeze = (b) => through(b, new CompressionStream("deflate-raw"));
export const expand = (b, most = LARGEST) => through(b, new DecompressionStream("deflate-raw"), most);

export function toLetters(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
export function fromLetters(text) {
  try { return Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0)); } catch { throw broken(); }
}
// Codes hold digits far more tightly than letters: 29 bytes fit exactly in 70 digits.
function toDigits(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 29) {
    const piece = bytes.subarray(i, i + 29);
    let n = 0n;
    for (const b of piece) n = n * 256n + BigInt(b);
    s += n.toString().padStart(Math.ceil(piece.length * 2.40824), "0");
  }
  return s;
}
function fromDigits(text) {
  const out = [];
  for (let i = 0; i < text.length; i += 70) {
    const piece = text.slice(i, i + 70), size = Math.floor(piece.length / 2.40824);
    let n = BigInt(piece);
    const bytes = new Array(size);
    for (let k = size - 1; k >= 0; k--) { bytes[k] = Number(n & 255n); n >>= 8n; }
    out.push(...bytes);
  }
  return Uint8Array.from(out);
}

/** One address holding the whole song, for copying or sharing. */
export const toLink = async (song, page) => `${page}#song=${toLetters(await squeeze(toBytes(song)))}`;

/** The same song as one or more scannable codes: [{ address, digits }]. */
export async function toCodes(song, page) {
  const bytes = await squeeze(toBytes(song)), total = Math.ceil(bytes.length / PER_CODE), size = Math.ceil(bytes.length / total);
  const tag = String(bytes.reduce((a, b) => (a * 31 + b) % 1_000_000, 7)).padStart(6, "0"), two = (n) => String(n).padStart(2, "0");
  return Array.from({ length: total }, (_, i) => ({ address: `${page}#code=`, digits: tag + two(i + 1) + two(total) + toDigits(bytes.subarray(i * size, (i + 1) * size)) }));
}

export const isSent = (hash) => /^(song|code)=/.test(hash);

/**
 * Reads what follows the # of a sent song. Returns { song }, or { missing, total } while more codes are needed.
 * `store` keeps codes scanned so far: anything with getItem, setItem and removeItem.
 */
export async function receive(hash, store) {
  const [kind, data = ""] = hash.split("=");
  if (kind === "song") return { song: fromBytes(await expand(fromLetters(data))) };
  const m = /^(\d{6})(\d\d)(\d\d)(\d+)$/.exec(data);
  if (!m || +m[3] < 1 || +m[2] < 1 || +m[2] > +m[3]) throw broken();
  const [, tag, part, count, digits] = m, total = +count, where = "songsheet:codes";
  let got = {};
  try { got = JSON.parse(store.getItem(where)) || {}; } catch { /* start again */ }
  if (got.tag !== tag) got = { tag, parts: {} };
  got.parts[+part] = digits;
  const missing = Array.from({ length: total }, (_, i) => i + 1).filter((i) => !got.parts[i]);
  if (missing.length) { store.setItem(where, JSON.stringify(got)); return { missing, total }; }
  store.removeItem(where);
  const pieces = Array.from({ length: total }, (_, i) => fromDigits(got.parts[i + 1]));
  return { song: fromBytes(await expand(Uint8Array.from(pieces.flatMap((p) => [...p])))) };
}
