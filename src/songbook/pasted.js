// Chord sheets copied from other websites. Those sites don't let apps read their pages, so the person copies the text over.
// Whatever way a site writes it, a sheet is kept in one form, with every chord in front of the word it is played on:
//   {capo: 3}
//   [Verse 1]
//   [G]Hello, it's [Em]me
// That form needs no fixed-width letters, and it reads the same for Hebrew, where rows of chords run the other way.
import { findKey } from "../analysis/chords.js";
import { hasTab, isString } from "../tab/text.js";

export const LONGEST_SHEET = 20000, LONGEST_PASTE = 200000;
const CHORDS = 5000; // as many as a sent song can hold

/* ---------- Links ---------- */

const NAMES = { "ultimate-guitar.com": "Ultimate Guitar", "tab4u.com": "Tab4U", "e-chords.com": "E-Chords", "cifraclub.com": "Cifra Club", "cifraclub.com.br": "Cifra Club", "chordify.net": "Chordify", "songsterr.com": "Songsterr", "chordie.com": "Chordie", "azchords.com": "AZChords", "nagnu.co.il": "Nagnu", "negina.co.il": "Negina", "ukutabs.com": "UkuTabs" };
const GENERIC = /^(tabs?|chords?|songs?|lyrics|guitar|ukulele|cifras?|artists?|a|wsa|[a-z]|\d+)$/i;
const words = (slug) => slug.replace(/[_+-]+/g, " ").replace(/\s+/g, " ").trim().replace(/(^|\s)[a-z]/g, (c) => c.toUpperCase());

/** What a link to a chord page tells by itself: { link, site, name, title, artist }, or null when it isn't a link to a website's page. */
export function chordPage(text) {
  const t = text.trim();
  if (/\s/.test(t) || !/^(https?:\/\/|www\.)/i.test(t) && !/^[\w-]+(\.[\w-]+)+\/\S/.test(t)) return null;
  let u;
  try { u = new URL(/^https?:\/\//i.test(t) ? t.replace(/^http:/i, "https:") : `https://${t}`); } catch { return null; }
  if (u.username || u.password || !u.hostname.includes(".") || /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be)$/.test(u.hostname)) return null;
  const host = u.hostname.replace(/^www\./, ""), site = Object.keys(NAMES).find((n) => host === n || host.endsWith(`.${n}`)) ?? host;
  const parts = u.pathname.split("/").filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
  const last = (parts.pop() ?? "").replace(/\.(html?|php|aspx?)$/i, "").replace(/^\d+_/, "").replace(/-s?\d+$/, "").replace(/[-_](?:guitar[-_])?(?:chords|tabs?|bass|ukulele|official|pro|power|drums|acordes)$/i, "");
  const both = last.split("_-_"), before = parts.at(-1) ?? "";
  const named = both.length === 2 ? { artist: words(both[0]), title: words(both[1]) } : { artist: GENERIC.test(before) ? "" : words(before), title: GENERIC.test(last) ? "" : words(last) };
  return { link: u.href, site, name: NAMES[site] ?? site, ...named };
}
export const siteName = (site) => NAMES[site] ?? site;

/* ---------- Chord names ---------- */

const NOTES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const CHORD = /^([A-G])([#b]?)((?:maj|Maj|MAJ|min|m|M|dim|aug|sus|add|no|omit|alt|°|º|ø|Δ|\+|[\d#b()])*(?:\/9)?)(?:\/([A-G])([#b]?))?$/;
const KINDS = {
  "": "", maj: "", m: "m", 7: "7", m7: "m7", maj7: "maj7", 6: "6", "6/9": "6", 69: "6", m6: "m6", 9: "9", 11: "11", 13: "13", maj9: "maj9", m9: "m9", m11: "m11", 5: "5",
  sus: "sus4", sus2: "sus2", sus4: "sus4", "4": "sus4", "2": "sus2", "7sus4": "7sus4", "7sus": "7sus4", "9sus4": "7sus4", "9sus": "7sus4", sus47: "7sus4", add9: "add9", add2: "add9", add4: "add11", add11: "add11", madd9: "madd9", madd2: "madd9",
  mmaj7: "mmaj7", dim: "dim", dim7: "dim7", aug: "aug", aug7: "aug", "7aug": "aug", "7#5": "aug", m7b5: "m7b5", no3: "5",
};
/** "F#m7/E" to { root, q, bass }, or null. Rare kinds become the nearest one the app can draw. */
export function readChord(text) {
  const m = CHORD.exec(text);
  if (!m) return null;
  const note = (n, sign) => (NOTES[n] + (sign === "#" ? 1 : sign === "b" ? 11 : 0)) % 12;
  const kind = m[3].replace(/[()]/g, "").replace(/Maj|MAJ|Δ|M/g, "maj").replace(/min/g, "m").replace(/[°º]/g, "dim").replace(/ø7?/g, "m7b5").replace(/\+/g, "aug");
  const q = KINDS[kind] ?? (/^m(?!aj)/.test(kind) ? (/7|9|1[13]/.test(kind) ? "m7" : "m") : /^dim/.test(kind) ? "dim" : /aug/.test(kind) ? "aug" : /^maj/.test(kind) ? (/7|9|1[13]/.test(kind) ? "maj7" : "") : /^(7|9|11|13)/.test(kind) ? (/sus/.test(kind) ? "7sus4" : "7") : /sus2/.test(kind) ? "sus2" : /sus/.test(kind) ? "sus4" : "");
  const root = note(m[1], m[2]);
  return { root, q, bass: m[4] ? note(m[4], m[5]) : root };
}

/* ---------- Copied text to the app's own form ---------- */

const PART = "(?:(?:pre|post)?-?\\s?chorus|verse|bridge|refrain|hook|riff|intro|outro|coda|ending|solo|instrumental|interlude|break|פזמון|בית|גשר|מעבר|פתיחה|סיום|סולו|אינטרו)";
const HEAD = new RegExp(`^[\\s[({]*(${PART}[\\s\\d'׳א-ד]{0,4}(?:\\s*[x×]\\s?\\d)?)[\\])}\\s]*:?\\s*$`, "iu"), LEAD = new RegExp(`^[\\s[(]*(${PART}\\s?\\d{0,2})(?:[\\])]\\s*:?|\\s*:)\\s*(\\S.*)$`, "iu");
const MARK = /^\s*\[([^\][|]{2,40})\]\s*$/, TIMES = /^[(\[]?(?:[x×]\s?([2-9])|([2-9])\s?[x×])[)\]]?$/i, HEBREW = /[\u05d0-\u05ea]/;
const JUNK = /^\s*(?:x|\*+|→|←|נגן טאב|advertisement|report bad tab|last update.*|please,? rate this tab.*|autoscroll|transpose|font|print|share|edit)\s*$/i;
const FACT = /\b(?:capo|key|tuning|tempo|bpm|difficulty|author|by|chords|tabs?)\b|קאפו|סולם/i;

/** Letters that only look different, and signs that show up in copies but not on the page. Spaces at the ends stay: Hebrew rows are lined up by them. */
const plainText = (text) => text.slice(0, LONGEST_PASTE).replace(/\r\n?/g, "\n").replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "").replace(/[\u00a0\u2007\u202f]/g, " ").replace(/\t/g, "    ")
  .replace(/\[\/?(?:tab|ch)\]/g, "").replace(/♭/g, "b").replace(/♯/g, "#").replace(/ₘ/g, "m").replace(/𝄽/gu, "").replace(/[⁰¹²³⁴-⁹]/g, (c) => c.normalize("NFKD")).replace(/נגן טאב/g, "");

/** The chords in a row of nothing but chords: { found: [{ at, name }], times, end }, or null. `end` is how long the row is. */
function chordRow(line) {
  const even = line.replace(/[|()[\],]|(?<=\S)[-–](?=[A-G])/g, (c, i) => (/[()]/.test(c) && /\w/.test(line[i - 1] ?? "") && c === "(" ? c : c === ")" && /\([^\s()]*$/.test(line.slice(0, i)) && /\w\([^\s()]*$/.test(line.slice(0, i)) ? c : " "));
  const found = [];
  let times = 1;
  for (const m of even.matchAll(/\S+/g)) {
    const again = TIMES.exec(m[0]), name = m[0].replace(/[*~]+$/, "");
    if (again) times = +(again[1] ?? again[2]);
    else if (CHORD.test(name)) found.push({ at: m.index, name });
    else if (!/^(?:[-–.:/%]+|N\.?C\.?)$/i.test(m[0])) return null;
  }
  return found.length && found.map((f) => f.name).join("") !== "EADGBE" ? { found, times, end: line.length } : null;
}
const inlineChord = /\[([A-G][^\]\s]{0,14})\]/g;
const count = (line) => [...line.matchAll(inlineChord)].filter((m) => CHORD.test(m[1])).length;

/** Put chords in front of the words they are over. `chords`: [{ at, name }], where `at` counts letters from the start of the line. */
function weave(line, chords) {
  const list = [...chords].sort((a, b) => a.at - b.at), out = [];
  let i = 0;
  for (const m of line.matchAll(/\S+/g)) {
    let word = "";
    while (i < list.length && list[i].at < m.index + m[0].length) word += `[${list[i++].name}]`;
    out.push(word + m[0]);
  }
  return [...out, ...list.slice(i).map((c) => `[${c.name}]`)].join(" ");
}
/** Over Hebrew, a row of chords is lined up at the right and read from there, so letters are counted from its end. */
const over = (line, { found, times, end }) => weave(line, HEBREW.test(line) ? found.map((c) => ({ ...c, at: Math.max(0, end - c.at - c.name.length) })) : found) + (times > 1 ? ` (x${times})` : "");

/** Some sites draw a box per chord, and a copy puts every box on lines of its own: the chord, then the words under it. */
function boxes(lines) {
  const filled = lines.filter((l) => l.trim()), rows = filled.filter(chordRow), other = filled.filter((l) => !chordRow(l) && !HEAD.test(l) && !JUNK.test(l));
  if (rows.length < 4 || other.length < 4) return null;
  if (rows.filter((l) => /^\S+\s*$/.test(l)).length < 0.9 * rows.length) return null;
  const hebrew = other.filter((l) => HEBREW.test(l)).length > other.length / 2, spaced = other.filter((l) => /^\s\S|\S\s$/.test(l)).length > 0.3 * other.length;
  if (!spaced && !(hebrew && other.reduce((n, l) => n + l.trim().split(/\s+/).length, 0) / other.length <= 3.5)) return null;
  const out = [];
  let cur = "";
  const close = () => { if (cur.trim()) out.push(cur.trim().replace(/\s+/g, " ")); cur = ""; };
  lines.forEach((l, i) => {
    const row = chordRow(l), next = lines[i + 1] ?? "";
    if (!l.trim() || /^\s*\*\s*$/.test(l)) { close(); return; }
    if (HEAD.test(l) || MARK.test(l)) { close(); out.push("", `[${(HEAD.exec(l) ?? MARK.exec(l))[1].trim()}]`); return; }
    if (JUNK.test(l)) return;
    // "A" can be a word: then the next box starts in the middle of one, as in "A" + "mazing".
    if (row && !(l.trim() === "A" && chordRow(next) && /^[a-z]/.test(lines[i + 2] ?? ""))) cur += (spaced ? "" : " ") + row.found.map((c) => `[${c.name}]`).join(" ") + (/\S/.test(next) && !chordRow(next) ? "" : " ");
    else {
      cur += (spaced ? "" : " ") + l.replace(/\*+$/, "") + (row ? " " : "");
      // Without the spaces, the ends of the lines are lost too. About eight words fit on one.
      if (!spaced && cur.trim().split(/\s+/).length >= 8) close();
    }
  });
  close();
  return out;
}

/** Cut away the menus, chord pictures and comments around the song in a copy of a whole page. */
function trim(lines) {
  const kinds = lines.map((l) => (!l.trim() ? "" : isString(l) ? "tab" : HEAD.test(l) || MARK.test(l) ? "head" : chordRow(l) || LEAD.test(l) && chordRow(LEAD.exec(l)[2]) ? "chords" : "words"));
  const lone = (i) => kinds[i] === "chords" && /^\s*\S+\s*$/.test(lines[i]), near = (i, step) => { let k = i + step; while (k >= 0 && k < lines.length && !kinds[k]) k += step; return k; };
  const sung = kinds.some((k, i) => k === "chords" && kinds[i + 1] === "words");
  const strong = kinds.flatMap((k, i) => ((k === "chords" && !(sung && lone(i) && (lone(near(i, 1)) || lone(near(i, -1))))) || k === "tab" ? [i] : []));
  if (!strong.length) return [];
  let from = strong[0], to = from;
  // A name just above belongs to the song. So does a first line without chords, when only the song was copied.
  const above = near(from, -1);
  if (kinds[above] === "head") from = above;
  else if (above === from - 1 && above >= 0 && above < 4 && kinds.slice(0, above + 1).every((k, i) => k === "words" && !FACT.test(lines[i]))) from = 0;
  let quiet = 0;
  for (let i = from; i < lines.length; i++) {
    if (strong.includes(i)) { to = i; quiet = 0; }
    else if (kinds[i] === "head" && MARK.test(lines[i]) && quiet < 40) { to = i; quiet = 0; }
    else if (kinds[i] && ++quiet > 40) break;
  }
  const rest = lines.slice(to + 1).filter((l) => l.trim() && !JUNK.test(l)).length;
  if (rest <= 12) to = lines.length - 1;
  else while (to + 1 < lines.length && kinds[to + 1]) to++;
  return lines.slice(from, to + 1).filter((l) => !JUNK.test(l));
}

/**
 * Text copied from a chord page: { text, tab, title, artist }. `text` is the sheet in the app's own form, or "" when there are no chords in it.
 * `tab` holds the guitar tab that was on the page. Text already in the app's own form comes back the same.
 */
export function readPaste(raw) {
  const all = plainText(raw), lines = all.split("\n"), by = /^\s*(.{1,120}?)\s+(?:chords|tabs?|ukulele chords)(?:\s*\(?ver(?:sion)?\.?\s*\d+\)?)?\s+by\s+(.{1,120}?)\s*$/im.exec(all);
  const said = (name) => new RegExp(`^\\s*\\{(?:${name})\\s*:\\s*([^}]*)\\}`, "im").exec(all)?.[1].trim();
  const about = { title: said("title|t") ?? by?.[1].trim() ?? "", artist: said("artist|subtitle|st") ?? by?.[2].trim() ?? "" };
  const fret = +(/(?:\bcapo\b|קאפו)[^\d\n]{0,20}(\d{1,2})/i.exec(all)?.[1] ?? 0), capo = fret >= 1 && fret <= 11 ? fret : 0;
  let body, tab = "";
  if (lines.filter((l) => count(l)).length >= 2 || lines.some((l) => count(l) && l.replace(inlineChord, "").trim())) {
    body = lines.flatMap((l) => {
      const named = /^\s*\{(?:start_of_|so)(chorus|verse|bridge|[cvb])\b[^}]*\}/i.exec(l);
      if (named) return [`[${{ c: "Chorus", v: "Verse", b: "Bridge" }[named[1][0].toLowerCase()]}]`];
      if (/^\s*[{#]/.test(l)) return [];
      const row = !count(l) && chordRow(l);
      if (row && (row.found.length > 1 || l.includes("|"))) return [row.found.map((c) => `[${c.name}]`).join(" ")];
      return [count(l) ? l : HEAD.test(l) ? `[${HEAD.exec(l)[1].trim()}]` : l];
    });
  } else if (!(body = boxes(lines))) {
    const kept = trim(lines), tabbed = [];
    body = [];
    for (let i = 0; i < kept.length; i++) {
      const line = kept[i], next = kept[i + 1] ?? "", head = HEAD.exec(line) ?? MARK.exec(line), lead = LEAD.exec(line);
      if (isString(line)) {
        const above = i && chordRow(kept[i - 1]) ? [kept[i - 1].trimEnd()] : [], last = body.filter((l) => l.trim()).at(above.length ? -2 : -1), title = last && MARK.test(last) && !count(last) ? last : "", strings = [];
        while (i < kept.length && isString(kept[i])) strings.push(kept[i++].trimEnd());
        i--;
        if (strings.length > 2) tabbed.push("", ...(title ? [title] : []), ...above, ...strings);
        continue;
      }
      if (head) { body.push(`[${head[1].trim()}]`); continue; }
      const row = chordRow(line) ?? (lead && chordRow(lead[2]));
      if (!row) { body.push(line.trim()); continue; }
      if (lead && !chordRow(line)) body.push(`[${lead[1].trim()}]`);
      else if (next.trim() && !chordRow(next) && !isString(next) && !HEAD.test(next) && !MARK.test(next) && !(LEAD.test(next) && chordRow(LEAD.exec(next)[2]))) { body.push(over(next, row)); i++; continue; }
      body.push(Array(row.times).fill(row.found.map((c) => `[${c.name}]`).join(" ")).join(" "));
    }
    // A list with one chord to a line is easier to read across.
    for (let i = 0; i < body.length; i++) while (/^\[\S+\]$/.test(body[i]) && count(body[i]) && /^\[\S+\]$/.test(body[i + 1] ?? "") && count(body[i + 1])) {
      let n = 1;
      while (n < 8 && /^\[\S+\]$/.test(body[i + n] ?? "") && count(body[i + n])) n++;
      body.splice(i, n, body.slice(i, i + n).join(" "));
    }
    tab = tabbed.join("\n").trim();
    if (!hasTab(tab)) tab = "";
  }
  const text = body.map((l) => l.trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (!body.some(count)) return { ...about, text: "", tab };
  const whole = (capo ? `{capo: ${capo}}\n` : "") + text;
  return { ...about, text: whole.length > LONGEST_SHEET ? whole.slice(0, whole.lastIndexOf("\n", LONGEST_SHEET)) : whole, tab };
}

/* ---------- The app's own form to a chart ---------- */

/** { capo, lines: [{ name } | { words: [{ w, c: [chord] }], tail: [chord] }] } */
export function readSheet(text) {
  let capo = 0, total = 0;
  const lines = [];
  for (const line of text.split("\n")) {
    const at = /^\{capo: (\d+)\}$/.exec(line.trim()), head = MARK.exec(line);
    if (at) { capo = Math.min(11, +at[1]); continue; }
    if (!line.trim()) continue;
    if (head && !count(line)) { lines.push({ name: head[1].trim() }); continue; }
    const words = [];
    let waiting = [], w = "", mine = [];
    const close = () => { if (w) { words.push({ w, c: mine }); w = ""; mine = []; } };
    for (const [piece, name] of line.matchAll(/\[([A-G][^\]\s]{0,14})\]|\s+|[^\s[]+|\[/g)) {
      const chord = name && readChord(name);
      if (chord) { if (total++ < CHORDS) (w ? mine : waiting).push(chord); } else if (!piece.trim()) close();
      else { if (!w) { mine = waiting; waiting = []; } w += piece; }
    }
    close();
    lines.push({ words, tail: waiting });
  }
  return { capo, lines };
}

/** A chart from a sheet. The site writes the shapes to finger, so a capo raises what is heard. Lengths are made up, as in charts from the database. */
export function pastedChart(text, { link = "", site = "", title = "", artist = "" } = {}) {
  const LENGTH = 2.4, { capo, lines } = readSheet(text), round = (x) => Math.round(x * 100) / 100, up = (pc) => (pc + capo) % 12;
  const chords = lines.flatMap((l) => (l.words ? [...l.words.flatMap((w) => w.c), ...l.tail] : [])).map((c, i) => ({ root: up(c.root), q: c.q, bass: up(c.bass), start: round(i * LENGTH), end: round((i + 1) * LENGTH) }));
  const lyrics = lines.flatMap((l) => (l.name ? ["", `[${l.name}]`] : l.words.length ? [l.words.map((w) => w.w).join(" ")] : [])).join("\n").trim();
  return {
    duration: round(chords.length * LENGTH), bpm: 100, beats: [], chords, key: findKey(chords), strum: null, heard: [], wordsFailed: false, lyrics: lyrics.slice(0, 12000), offset: 0, view: { capo, shift: 0, simple: false },
    book: { agree: null, checked: false, title, artist, sections: [{ name: "", count: chords.length }], source: site || "website", link, text },
  };
}

/** Rows for the page, in the shape buildSheet makes. */
export function layPasted({ chords, duration, book }) {
  const rows = [];
  let at = 0, name = "";
  const take = (list) => list.map(() => at++), start = () => chords[at]?.start ?? duration;
  const add = (row) => { rows.push({ ...row, name }); name = ""; };
  // A part that is only named, such as "Chorus x2", is shown as a line.
  const flush = () => { if (name) { const words = name.split(/\s+/).map((w) => ({ w, t: 0, c: [] })); name = ""; add({ type: "lyric", start: start(), words, tail: [] }); } };
  for (const l of readSheet(book.text).lines) {
    if (l.name) { flush(); name = l.name; continue; }
    if (l.words.length) { const from = start(); add({ type: "lyric", start: from, words: l.words.map(({ w, c }) => ({ w, t: 0, c: take(c) })), tail: take(l.tail) }); }
    else for (let i = 0; i < l.tail.length; i += 8) { const from = start(); add({ type: "inst", start: from, tail: take(l.tail.slice(i, i + 8)) }); }
  }
  flush();
  rows.forEach((r, i) => { r.end = rows[i + 1]?.start ?? duration; });
  return rows;
}

const several = (line) => HEBREW.test(line) && count(line) > 1;
/** Whether the order of the chords over Hebrew words is in question. */
export const canFlip = (text) => text.split("\n").some(several);
/** Read the chords over Hebrew words from the other side. */
export const flip = (text) => text.split("\n").map((line) => {
  if (!several(line)) return line;
  const found = [];
  let words = "";
  for (const [piece, name] of line.matchAll(/\[([A-G][^\]\s]{0,14})\]|[^[]+|\[/g)) if (name && CHORD.test(name)) found.push({ at: words.length, name }); else words += piece;
  words = words.trimEnd();
  return weave(words, found.reverse().map((c) => ({ ...c, at: Math.max(0, words.length - 1 - c.at) })));
}).join("\n");
