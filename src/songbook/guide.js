// Has a chord sheet that somebody wrote follow a recording: which line is sung when, on which beat each of its chords falls, and how far its
// key is from the recording's. A sheet gives a chorus once and leaves out solos, so lines may come back, and what it leaves out stays as heard.
import { readSheet } from "./pasted.js";

const minor = (q) => /^(m(?!aj)|dim)/.test(q);
const notes = ({ root, q }, up = 0) => { const r = root + up; return q === "5" ? [r % 12, (r + 7) % 12] : [r % 12, (r + (minor(q) ? 3 : 4)) % 12, (r + 7) % 12]; };
/** How well a written chord goes with a heard one: 1 when they are the same, some for the same root or two notes in common, and less than nothing for others. */
function goes(written, heard, up) {
  if (!heard) return 0;
  const a = notes(written, up), b = notes(heard), both = a.filter((n) => b.includes(n)).length;
  if (a[0] === b[0]) return both === b.length || both === a.length ? 1 : 0.5;
  return both > 1 ? 0.3 : -0.6;
}

// Words are compared by their consonants, as a sheet may spell Hebrew in Latin letters. Every sound is one letter here. "S" and "t" are close, because
// one Hebrew letter is said both ways, and so is "h" to nothing at all.
const SOUNDS = [[/tch|ch|kh|[חכךקkq]|c(?=[aou])/g, "k"], [/sh|ש/g, "S"], [/tz|ts|[צץסזsz]|c/g, "s"], [/ph|[פףfp]/g, "f"], [/[בוvwb]/g, "v"], [/ת/g, "T"], [/[טt]/g, "t"], [/[דd]/g, "d"], [/[לl]/g, "l"], [/[מםm]/g, "m"], [/[נןn]/g, "n"], [/[רr]/g, "r"], [/[גgj]/g, "g"]];
const sounds = (word) => { let s = word.toLowerCase().normalize("NFD").replace(/\p{M}|[^\p{L}]/gu, ""); for (const [from, to] of SOUNDS) s = s.replace(from, to); return s.replace(/[^kSsfvTtdlmnrg]/g, "").replace(/(.)\1+/g, "$1"); };
const same = (a, b) => (a === b ? 1 : (a === "T" && /[ts]/.test(b)) || (b === "T" && /[ts]/.test(a)) ? 1 : (a === "S" && b === "s") || (a === "s" && b === "S") ? 0.7 : -1);
/** How much of the heard sounds `b` can be found in one stretch of the line `a`, from 0 to 1. */
function found(a, b) {
  if (!a || b.length < 2) return 0;
  let row = new Float32Array(b.length + 1), best = 0;
  for (const x of a) {
    const next = new Float32Array(b.length + 1);
    for (let j = 1; j <= b.length; j++) { next[j] = Math.max(0, row[j - 1] + same(x, b[j - 1]), row[j] - 0.8, next[j - 1] - 0.8); if (next[j] > best) best = next[j]; }
    row = next;
  }
  return best / b.length;
}

/** The sheet cut where its chords change: [{ line, first, chord, words: [text] }]. Words before a line's first chord are sung over the one before. */
export function spans(sheet) {
  const lines = [], out = [];
  let chord = null, section = true;
  for (const l of sheet.lines) {
    if (l.name !== undefined && !l.words) { section = true; continue; }
    const line = { at: out.length, section, words: l.words.map((w) => w.w) }, parts = [];
    for (const w of l.words) {
      for (const c of w.c) { chord = c; parts.push({ chord, words: [] }); }
      if (!parts.length) parts.push({ chord, words: [] });
      parts.at(-1).words.push(w.w);
    }
    for (const c of l.tail) { chord = c; parts.push({ chord, words: [] }); }
    // Several chords on one word: the word is sung from the first of them on.
    for (let i = parts.length - 1; i > 0; i--) if (!parts[i - 1].words.length && parts[i].words.length === 1) { parts[i - 1].words = parts[i].words; parts[i].words = []; }
    if (!parts.length) continue;
    section = false;
    parts.forEach((p, i) => out.push({ ...p, line: lines.length, first: !i, last: i === parts.length - 1 }));
    lines.push(line);
  }
  for (const s of out) s.chord ??= out.find((x) => x.chord)?.chord ?? null;
  return { lines, spans: out };
}

const WORDS = 1.6, OUTSIDE = 0.35, LEAVE = 2.5, AGAIN = 2, ELSEWHERE = 5, SKIP = 1.5, LONG = 0.25;
const SAID = 0.2; // the right words score 0.3 to 0.4, and those of another song up to 0.17
const QUIET = 0.3; // against finding lines where nobody has been singing for some beats
const OFTEN = 0.5; // how well the chords have to go with the recording's, on average
/**
 * `text`: a sheet in the app's own form. `heard`: { chords, beats, heard, duration } of the recording.
 * Returns { chords, heard, lyrics, up, agree }, or null when the sheet doesn't seem to be of this song. `sure` tells whether the words fit too. `up` is how far the recording is above the
 * sheet, as it sounds with the sheet's capo.
 */
export function guide(text, { chords, beats, heard, duration }) {
  const sheet = readSheet(text), { lines, spans: all } = spans(sheet);
  if (!all.length || !all[0].chord || beats.length < 8 || !chords.length) return null;
  const n = all.length, steps = beats.length, end = (b) => beats[b + 1] ?? duration;
  const heardAt = beats.map((t, b) => { const mid = (t + end(b)) / 2; return chords.find((c) => c.start <= mid && mid < c.end) ?? null; });
  const sung = beats.map((t, b) => heard.filter((w) => w.t >= t - 0.2 && w.t < end(b) - 0.2).map((w) => sounds(w.w)).filter((s) => s.length > 1));
  const own = lines.map((l) => sounds(l.words.join(" ")));
  const word = sung.map((list) => lines.map((l, i) => (list.length ? list.reduce((s, w) => s + found(own[i], w) - 0.55, 0) / list.length : 0)));
  const quiet = sung.map((_, b) => heard.length > 0 && !sung.slice(Math.max(0, b - 3), b + 4).some((l) => l.length));
  let top = null;
  for (let up = 0; up < 12; up++) {
    const back = new Int16Array(steps * (n + 1)), fit = heardAt.map((h) => all.map((s) => goes(s.chord, h, up)));
    let prev = new Float64Array(n + 1).fill(-LEAVE), age = new Uint16Array(n + 1); // the last place is for what the sheet leaves out
    prev[n] = 0;
    for (let b = 0; b < steps; b++) {
      const next = new Float64Array(n + 1), old = new Uint16Array(n + 1);
      let done = -1, any = n;
      for (let k = 0; k < n; k++) { if (all[k].last && (done < 0 || prev[k] > prev[done])) done = k; if (prev[k] > prev[any]) any = k; }
      for (let k = 0; k <= n; k++) {
        let from = k, v = prev[k] - (k < n && age[k] > 8 ? LONG * (age[k] - 8) : 0);
        const by = (f, cost) => { if (prev[f] - cost > v) { v = prev[f] - cost; from = f; } };
        if (k === n) by(done, LEAVE / 2);
        else {
          if (k) by(k - 1, 0);
          if (k > 1 && !all[k].first && !all[k - 1].first) by(k - 2, SKIP);
          if (all[k].first) { by(done, lines[all[k].line].section ? AGAIN : ELSEWHERE); by(n, lines[all[k].line].section ? LEAVE / 2 : LEAVE); }
          by(any, 2 * ELSEWHERE);
        }
        next[k] = v + (k === n ? OUTSIDE : fit[b][k] + (quiet[b] && all[k].words.length ? -QUIET : WORDS * word[b][all[k].line]));
        old[k] = from === k ? age[k] + 1 : 1;
        back[b * (n + 1) + k] = from;
      }
      prev = next;
      age = old;
    }
    let k = prev.indexOf(Math.max(...prev));
    const score = prev[k];
    if (top && score <= top.score) continue;
    const way = new Int16Array(steps);
    for (let b = steps - 1; b >= 0; b--) { way[b] = k; k = back[b * (n + 1) + k]; }
    top = { up, score, way, fit };
  }
  const { up, way, fit } = top, inside = [...way.keys()].filter((b) => way[b] < n);
  const agree = inside.reduce((s, b) => s + Math.max(0, fit[b][way[b]]), 0) / Math.max(1, inside.length);
  // Chords alone fit many songs. The words tell whether it is this one: they have to be found better than in lines picked at random.
  const spoken = inside.filter((b) => sung[b].length && all[way[b]].words.length), mean = (f) => spoken.reduce((s, b) => s + f(b), 0) / Math.max(1, spoken.length);
  const said = mean((b) => word[b][all[way[b]].line] - word[b].reduce((s, x) => s + x, 0) / lines.length);
  if (inside.length < 0.25 * steps || agree < OFTEN) return null;

  // Where one line ends and the next begins over the same chord, the chords can't tell. The words then share the time by their number.
  for (let b = 0; b < steps;) {
    const group = [], equal = (x, y) => x < n && y < n && all[x].chord.root === all[y].chord.root && all[x].chord.q === all[y].chord.q;
    let to = b;
    for (; to < steps && (to === b || way[to] === way[to - 1] || equal(way[to], way[to - 1])); to++) if (to === b || way[to] !== way[to - 1]) group.push(way[to]);
    const total = group.reduce((s, k) => s + (all[k]?.words.length ?? 0), 0);
    if (group.length > 1 && to - b >= group.length && group.every((k) => all[k].words.length)) {
      let at = b, count = 0;
      group.forEach((k, i) => { count += all[k].words.length; const stop = Math.max(at + 1, Math.min(to - (group.length - 1 - i), b + Math.round(((to - b) * count) / total))); way.fill(k, at, stop); at = stop; });
    }
    b = to;
  }

  const move = (c) => ({ root: (c.root + up) % 12, q: c.q, bass: (c.bass + up) % 12 }), out = [], words = [], rows = [];
  const add = (start, stop, c) => { const l = out.at(-1); if (l && l.root === c.root && l.q === c.q && l.bass === c.bass && Math.abs(l.end - start) < 0.05) l.end = stop; else if (stop > start) out.push({ start, end: stop, ...c }); };
  for (let b = 0; b < steps;) {
    let to = b;
    while (to + 1 < steps && way[to + 1] === way[b]) to++;
    const from = beats[b], stop = end(to), k = way[b];
    if (k === n) for (const c of chords) { const x = Math.max(from, c.start), y = Math.min(stop, c.end); if (y > x) add(x, y, { root: c.root, q: c.q, bass: c.bass }); }
    else {
      add(from, stop, move(all[k].chord));
      if (all[k].first || !rows.length) rows.push([]);
      // A chord that the recording leaves out still has its words.
      const missed = b && k - way[b - 1] === 2 && !all[k].first && !all[k - 1].first ? all[k - 1].words : [], mine = [...missed, ...all[k].words];
      // The words of a stretch start with its chord and are spread out over it, or over the most that they would need.
      const each = Math.min(1.1, (stop - from) / Math.max(1, mine.length));
      mine.forEach((w, i) => { words.push({ w, t: from + i * each, e: from + (i + 0.9) * each }); rows.at(-1).push(w); });
    }
    b = to + 1;
  }
  return { chords: out, heard: words, lyrics: rows.filter((l) => l.length).map((l) => l.join(" ")).join("\n"), up: (up + 12 - sheet.capo) % 12, capo: sheet.capo, agree, sure: spoken.length >= 12 && said >= SAID };
}
