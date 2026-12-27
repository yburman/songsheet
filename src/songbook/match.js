// Comparing song names, and comparing one chord chart with another. Shared by the app and tools/build-songbook.mjs.

/** A name with accents, brackets, "Remastered 2009" and guest artists taken away, for comparing. */
export function plain(text) {
  return text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/[([].*?[)\]]/g, " ").replace(/\s[-–—/|]\s.*$/, "")
    .replace(/\b(feat|ft|featuring)\b.*$/, "").replace(/&/g, "and").replace(/[^\p{L}\p{N}]+/gu, "") || text.toLowerCase().trim();
}
const artists = (text) => text.split(/,|;| & | x | and | feat\.? | ft\.? /i).map((a) => plain(a.trim().replace(/^the\s+/i, ""))).filter(Boolean);

/** Do two artist credits name the same act? "Bob Marley" and "Bob Marley & The Wailers" do. */
export function sameArtist(a, b) {
  const x = artists(a), y = artists(b), whole = plain(a.replace(/^the\s+/i, ""));
  return whole === plain(b.replace(/^the\s+/i, "")) || x[0] === y[0] || (x.length > 0 && y.includes(x[0])) || (y.length > 0 && x.includes(y[0]));
}

/** Is a saved song the one that a file's name is about? Files are named both "Artist - Song" and "Song - Artist", or just "Song". */
export function sameSong(song, { title, artist }) {
  const same = (t, a) => !!t && plain(t) === plain(song.title) && (!a || !song.artist || sameArtist(a, song.artist));
  return same(title, artist) || same(title.replace(/^\d{1,3}\s+/, ""), artist) || (!!song.artist && !!artist && same(artist, title));
}

/* ---------- Charts ---------- */

// Charts of unrelated songs score above this less than 1 time in 100 (measured on the database).
const FITS = 0.8;

const NOTES = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
// The database spells chords its own way. Rare ones fall back to the nearest chord the app can draw.
const KINDS = {
  "": "", min: "m", 7: "7", min7: "m7", maj7: "maj7", no3d: "5", add9: "add9", add13: "6", sus2: "sus2", sus4: "sus4", 9: "9", dim: "dim", add11: "add11",
  "7sus4": "7sus4", min9: "m9", minadd13: "m6", dim7: "dim7", maj9: "maj9", aug: "aug", min11: "m11", 11: "11", 13: "13", minadd9: "madd9", "7sus2": "7sus4",
  minmaj7: "mmaj7", "7b9": "7", majs9: "maj7", maj7sus2: "sus2", augmaj7: "aug", minadd11: "m", maj911s: "maj9", min13: "m7", maj13: "maj7", "13b": "7", maj7sus4: "sus4", maj11: "maj7", dimb7: "m7b5", min7b5: "m7b5",
};
const note = (text) => { const m = /^([A-G])(s(?!us)|b)?/.exec(text); return m ? { pc: (NOTES[m[1]] + (m[2] === "s" ? 1 : m[2] === "b" ? 11 : 0)) % 12, rest: text.slice(m[0].length) } : null; };

export function parseChord(text) {
  const [name, low] = text.split("/"), top = note(name), bass = low ? note(low) : null;
  if (!top) return null;
  const { pc: root, rest } = top, q = KINDS[rest] ?? (/^min/.test(rest) ? "m" : /^dim/.test(rest) ? "dim" : /^aug/.test(rest) ? "aug" : "");
  return { root, q, bass: bass ? bass.pc : root };
}

/** "<verse_1> C G <chorus_1> F" to [{ name: "Verse 1", chords: [...] }]. */
export function parseChart(text) {
  const parts = [{ name: "", chords: [] }];
  for (const t of text.split(/\s+/)) {
    const m = /^<([a-z-]+)_(\d+)>$/.exec(t);
    if (m) parts.push({ name: `${m[1][0].toUpperCase()}${m[1].slice(1)}`, chords: [] });
    else { const c = parseChord(t); if (c) parts.at(-1).chords.push(c); }
  }
  const full = parts.filter((p) => p.chords.length), many = {}, seen = {};
  for (const p of full) many[p.name] = (many[p.name] || 0) + 1;
  return full.map((p) => ({ ...p, name: p.name && many[p.name] > 1 ? `${p.name} ${(seen[p.name] = (seen[p.name] || 0) + 1)}` : p.name }));
}

const minor = (q) => /^(m(?!aj)|dim)/.test(q);
const triad = (c) => (c.q === "5" ? -1 - c.root : c.root * 2 + minor(c.q));
const alike = (a, b, shift) => {
  const x = triad(a), y = triad(b);
  if (x < 0 || y < 0) return (a.root + shift) % 12 === b.root; // a power chord fits major or minor
  return (x + 2 * shift) % 24 === y;
};
const collapse = (chords) => chords.filter((c, i) => !i || triad(c) !== triad(chords[i - 1]));

/** The longest run of chords both share in order, with `a` moved up by `shift`: pairs of positions. */
function inOrder(a, b, shift) {
  const w = b.length + 1, best = new Uint16Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    best[i * w + j] = alike(a[i], b[j], shift) ? best[(i + 1) * w + j + 1] + 1 : Math.max(best[(i + 1) * w + j], best[i * w + j + 1]);
  }
  return { size: best[0], pairs() {
    const out = [];
    for (let i = 0, j = 0; i < a.length && j < b.length;) {
      if (alike(a[i], b[j], shift)) out.push([i++, j++]); else if (best[(i + 1) * w + j] >= best[i * w + j + 1]) i++; else j++;
    }
    return out;
  } };
}

/** How often each chord, and each step from one chord to the next, turns up. Unlike order, this forgives repeats left out. */
function habits(chords, shift) {
  const t = chords.map((c) => (c.root + shift) % 12 + (minor(c.q) ? "m" : "")), h = new Map(), add = (k, v) => h.set(k, (h.get(k) || 0) + v);
  t.forEach((x, i) => { add(x, 0.5); if (i) add(`${t[i - 1]} ${x}`, 1); });
  return h;
}
function overlap(a, b) {
  let dot = 0;
  for (const [k, v] of a) dot += v * (b.get(k) || 0);
  const size = (h) => Math.sqrt([...h.values()].reduce((s, v) => s + v * v, 0));
  return dot / (size(a) * size(b));
}

/**
 * How well two charts agree in the best of the twelve keys.
 * { agree: share of chords in the same order, fits: is it surely the same song?, shift, pairs() }
 */
export function compare(chartA, chartB) {
  const a = collapse(chartA), b = collapse(chartB);
  let top = { agree: 0, score: 0, shift: 0, pairs: () => [] };
  if (!a.length || !b.length) return { ...top, fits: false };
  const other = habits(b, 0);
  for (let shift = 0; shift < 12; shift++) {
    const { size, pairs } = inOrder(a, b, shift), agree = (2 * size) / (a.length + b.length), score = (agree + overlap(habits(a, shift), other)) / 2;
    if (score > top.score) top = { agree, score, shift, pairs: () => pairs().map(([i, j]) => [a[i], b[j]]) };
  }
  return { ...top, fits: top.score >= FITS };
}
