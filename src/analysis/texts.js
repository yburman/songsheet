// Many Hebrew religious songs sing words from the prayer book or the Bible. A speech model often mishears that old Hebrew,
// but mostly gets the sounds nearly right. This finds the passage that sounds like what was heard, and puts in its real words.
// Ordinary text matching: no AI, and songs with words of their own are left as they were heard.
// The same matching, in any language, finds words the app already knows from the person's other songs (see known.js).

const FINAL = { ך: "כ", ם: "מ", ן: "נ", ף: "פ", ץ: "צ" };
const letters = (w) => w.normalize("NFKD").replace(/[^א-ת]/g, "").replace(/[ךםןףץ]/g, (c) => FINAL[c]);
/** Other alphabets are compared too, but only with texts that use them (`any`). */
const spelled = (w, any) => letters(w) || (any ? w.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "") : "");
/** What is said aloud for a written word. God's name is never read as it is spelled. */
export function spoken(w, any) {
  const s = spelled(w, any);
  if (/^[ובכלמש]?(יהוה|השמ|יי)$/.test(s)) return `${s.length > 3 && !s.startsWith("יהוה") && !s.startsWith("השמ") ? s[0] : ""}אדני`;
  if (s === "ה" || s === "בה" || s === "לה") return /['’׳]/.test(w) ? `${s.slice(0, -1)}אדני` : s;
  return s.replace(/אלוק/, "אלוה").replace(/אלק(ימ|י|ינו|יכמ|יכ|יהמ)$/, "אלה$1");
}

// Rough sounds, for finding candidates: letters that are easily mistaken for each other share one, and vowels and breaths have none.
const ROUGH = { כ: 0, ק: 0, ח: 0, ג: 0, ט: 1, ת: 1, ד: 1, ס: 2, ש: 2, צ: 2, ז: 2, ב: 3, פ: 3, מ: 4, נ: 5, ל: 6, ר: 7, c: 0, k: 0, q: 0, g: 0, x: 0, j: 0, t: 1, d: 1, s: 2, z: 2, b: 3, p: 3, f: 3, v: 3, m: 4, n: 5, l: 6, r: 7 };
const SOFT = new Set("אהעויaeiouhwy"), rough = (c) => ROUGH[c] ?? c.charCodeAt(0) & 7; // in alphabets not listed, each letter only sounds like itself
const ALIKE = new Map();
for (const [group, cost] of [["כק", 0.1], ["כח", 0.1], ["קח", 0.5], ["טת", 0], ["תס", 0.25], ["סש", 0.35], ["שת", 0.5], ["סצ", 0.35], ["זס", 0.35], ["זצ", 0.5], ["בפ", 0.4], ["בו", 0.2], ["דת", 0.5], ["דט", 0.5], ["גק", 0.5], ["מנ", 0.5],
  ["ck", 0], ["kq", 0], ["cq", 0], ["cs", 0.35], ["sz", 0.2], ["cg", 0.5], ["gk", 0.5], ["gj", 0.35], ["kx", 0.35], ["dt", 0.35], ["bp", 0.4], ["fv", 0.3], ["bv", 0.4], ["fp", 0.5], ["mn", 0.5]]) {
  ALIKE.set(group, cost); ALIKE.set(group[1] + group[0], cost);
}
const SIGH = /^(אוי|יוי|הו|אוהו|אה|אהה|היי|ווי)[^א-ת]*$/; // sung in between, never part of a passage
export const swap = (a, b) => (a === b ? 0 : SOFT.has(a) && SOFT.has(b) ? 0.2 : ALIKE.get(a + b) ?? 1);
const alone = (a) => (SOFT.has(a) ? 0.15 : 1);
export const worth = (a) => (SOFT.has(a) ? 0.25 : 1); // what a letter that fits counts for

const SEED = 6;
/** Prepares the texts, one passage a line, for searching. With `any`, words in every alphabet count, not only Hebrew. */
export function openTexts(source, any = false) {
  const words = [], from = [], lines = []; // lines: the first word of each
  let chars = "", sounds = [], where = [];
  for (const line of source.split("\n")) { lines.push(words.length); for (const w of line.split(/\s+/)) {
    const s = spoken(w, any);
    if (!s) continue;
    from.push(chars.length);
    words.push(w);
    for (const c of s) { if (!SOFT.has(c)) { sounds.push(rough(c)); where.push(chars.length); } chars += c; }
  } }
  from.push(chars.length);
  const size = 8 ** SEED, head = new Int32Array(size + 1), at = new Int32Array(Math.max(0, sounds.length - SEED + 1)), codes = new Int32Array(at.length);
  for (let i = 0, code = 0; i < sounds.length; i++) { code = ((code << 3) | sounds[i]) & (size - 1); if (i >= SEED - 1) { codes[i - SEED + 1] = code; head[code + 1]++; } }
  for (let i = 0; i < size; i++) head[i + 1] += head[i];
  const next = head.slice();
  codes.forEach((code, i) => { at[next[code]++] = i; });
  const often = new Map(); // how many times each spelling is used
  for (const w of words) { const s = spelled(w, any); often.set(s, (often.get(s) || 0) + 1); }
  return { any, words, lines, often, from: Int32Array.from(from), chars, where: Int32Array.from(where), head, at };
}

const wordAt = (from, c) => { let lo = 0, hi = from.length - 1; while (lo < hi - 1) { const m = (lo + hi) >> 1; if (from[m] <= c) lo = m; else hi = m; } return lo; };

/** Best fitting stretch of `a` (heard) and `b` (written): { score, share, a0, a1, b0, b1, path } or null. */
function fit(a, b) {
  const w = b.length + 1, S = new Float32Array((a.length + 1) * w), D = new Uint8Array(S.length);
  let best = 0, end = 0;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    const at = i * w + j, cost = swap(a[i - 1], b[j - 1]);
    const take = S[at - w - 1] + (cost < 1 ? Math.min(worth(a[i - 1]), worth(b[j - 1])) * (1 - 2 * cost) : -1), up = S[at - w] - alone(a[i - 1]), left = S[at - 1] - alone(b[j - 1]);
    const v = Math.max(0, take, up, left);
    S[at] = v; D[at] = v === 0 ? 0 : v === take ? 1 : v === up ? 2 : 3;
    if (v > best) { best = v; end = at; }
  }
  if (!best) return null;
  const path = [];
  let i = Math.floor(end / w), j = end % w, whole = 0;
  const a1 = i, b1 = j;
  while (D[i * w + j]) {
    const d = D[i * w + j];
    if (d === 1) { i--; j--; path.push([i, j]); whole += Math.max(worth(a[i]), worth(b[j])); } else if (d === 2) { i--; whole += worth(a[i]); } else { j--; whole += worth(b[j]); }
  }
  return { score: best, share: best / whole, a0: i, a1, b0: j, b1, path: path.reverse() };
}

const WINDOW = 16, STEP = 6;       // heard words looked up at a time
const SURE = 13, SHARE = 0.55;     // letters that must fit, beyond those that don't, and their part of the whole
const CLOSE = 0.62, WEAK = 0.15;   // the part that must fit near a passage already found, and at the ends of any passage
const NEAR = 30, FAMILIAR = 4.4;   // words around a passage already found, where less proof is enough

/** Puts the real words of prayers and verses in place of what was heard: [{ w, t, e }] in, and { words, found, sung } out. `sung` holds the places of the text's words that were heard. */
export function correct(heard, texts, { sure = SURE, share = SHARE, close = CLOSE, familiar = FAMILIAR } = {}) {
  const said = heard.map((h) => (SIGH.test(h.w) ? "" : spoken(h.w, texts.any))), taken = new Array(heard.length).fill(null);
  /** Heard words i..k as letters, each knowing its word. */
  const spell = (i, k) => { let s = ""; const of = []; for (; i < k; i++) for (const c of said[i]) { s += c; of.push(i); } return { s, of }; };
  const { words, from, chars, where, head, at } = texts;

  function near(s, lo, hi) { const f = fit(s, chars.slice(from[lo], from[hi])); return f && { ...f, b0: f.b0 + from[lo], b1: f.b1 + from[lo], path: f.path.map(([x, y]) => [x, y + from[lo]]) }; }
  function look(s) {
    const r = [...s].filter((c) => !SOFT.has(c)).map(rough), votes = new Map();
    for (let i = 0; i + SEED <= r.length; i++) {
      let code = 0;
      for (let k = 0; k < SEED; k++) code = (code << 3) | r[i + k];
      if (head[code + 1] - head[code] > 400) continue; // too common to tell anything
      for (let h = head[code]; h < head[code + 1]; h++) { const d = (at[h] - i + 64) >> 4; votes.set(d, (votes.get(d) || 0) + 1); }
    }
    const top = [...votes].map(([d, n]) => [d, n + 0.9 * (votes.get(d + 1) || 0)]).sort((x, y) => y[1] - x[1]).slice(0, 12);
    let best = null;
    for (const [d] of top) {
      const start = Math.max(0, (d << 4) - 64 - 12), lo = wordAt(from, where[Math.min(start, where.length - 1)]), hi = Math.min(words.length, wordAt(from, where[Math.min(start + r.length + 40, where.length - 1)]) + 1);
      const f = near(s, lo, hi);
      if (f && f.share >= share && (!best || f.score * f.share > best.score * best.share)) best = f;
    }
    return best;
  }
  const sung = new Set(); // written words already found in this song
  /** Drops words at either end that fit badly. A word this song has already sung is allowed to fit worse. */
  function trim(f, of) {
    const path = [...f.path], hard = (t) => [...t].filter((c) => !SOFT.has(c)).length, loose = (y) => {
      const n = of[path[y][0]], w = wordAt(from, path[y][1]), written = chars.slice(from[w], from[w + 1]);
      const fits = (own) => own.reduce((v, [x, c]) => v + (SOFT.has(chars[c]) ? 0 : 1 - swap(said[of[x]][x - of.indexOf(of[x])], chars[c])), 0), need = sung.has(w) ? 0.45 : 0.6;
      return fits(path.filter((p) => of[p[0]] === n)) < need * hard(said[n]) || fits(path.filter((p) => wordAt(from, p[1]) === w)) < need * hard(written);
    };
    // A good passage can drag along a stretch that hardly fits, up to a stray letter or two that does.
    const heardAs = (x) => said[of[x]][x - of.indexOf(of[x])], tail = (dir) => {
      let sum = 0, whole = 0, cut = 0;
      for (let n = 0; n < path.length; n++) {
        const [x, y] = path.at(dir > 0 ? n : -1 - n), next = path.at(dir > 0 ? n + 1 : -2 - n), c = heardAs(x);
        sum += Math.min(worth(c), worth(chars[y])) * (1 - 2 * swap(c, chars[y])); whole += Math.max(worth(c), worth(chars[y]));
        if (n + 1 === path.length) break;
        for (let i = x + dir; i !== next[0]; i += dir) { sum -= alone(heardAs(i)); whole += worth(heardAs(i)); }
        for (let i = y + dir; i !== next[1]; i += dir) { sum -= alone(chars[i]); whole += worth(chars[i]); }
        if (whole >= 3 && sum < WEAK * whole) cut = n + 1;
      }
      return cut;
    };
    path.splice(0, tail(1));
    const end = tail(-1);
    if (end) path.splice(-end);
    while (path.length && loose(0)) path.shift();
    while (path.length && loose(path.length - 1)) path.pop();
    return path.length ? { ...f, path, a0: path[0][0], a1: path.at(-1)[0] + 1, b0: path[0][1], b1: path.at(-1)[1] + 1 } : null;
  }
  function take(whole, of) {
    const f = trim(whole, of);
    if (!f) return false;
    const i = of[f.a0], k = of[f.a1 - 1] + 1;
    if (taken.slice(i, k).some((x) => x && x.score >= f.score)) return false;
    const passage = { score: f.score, i, k, lo: wordAt(from, f.b0), hi: wordAt(from, f.b1 - 1) + 1, path: f.path.map(([x, y]) => [of[x], x - of.indexOf(of[x]), y]) };
    // A better fit that overlaps an older one replaces it.
    for (const old of new Set(taken.slice(i, k).filter(Boolean))) for (let n = old.i; n < old.k; n++) taken[n] = null;
    for (let n = i; n < k; n++) taken[n] = passage;
    for (let w = passage.lo; w < passage.hi; w++) sung.add(w);
    return true;
  }

  for (let i = 0; i < heard.length; i += STEP) {
    const { s, of } = spell(i, Math.min(heard.length, i + WINDOW)), f = look(s);
    if (f && f.score >= sure) take(f, of);
    if (i + WINDOW >= heard.length) break;
  }
  // Songs repeat themselves, and stay close to where they started. So the rest is compared with those passages alone.
  const spots = [];
  for (const p of new Set(taken.filter(Boolean))) { const lo = Math.max(0, p.lo - NEAR), hi = Math.min(words.length, p.hi + NEAR), old = spots.find((o) => lo <= o.hi && hi >= o.lo); if (old) { old.lo = Math.min(old.lo, lo); old.hi = Math.max(old.hi, hi); } else spots.push({ lo, hi }); }
  for (let again = spots.length > 0; again;) {
    again = false;
    for (let i = 0; i < heard.length; i++) {
      if (taken[i] || !said[i]) continue;
      let k = i;
      while (k < heard.length && !taken[k] && said[k] && k - i < WINDOW) k++;
      const { s, of } = spell(i, k);
      let best = null, most = 0;
      for (const { lo, hi } of spots) {
        const f = near(s, lo, hi);
        if (!f || f.share < close) continue;
        let known = true;
        for (let w = wordAt(from, f.b0); known && w <= wordAt(from, f.b1 - 1); w++) known = sung.has(w);
        const v = f.score * f.share * (known ? 1.4 : 1); // rather a line sung again than one never sung
        if (v > most) { most = v; best = f; }
      }
      if (best && best.score * best.share >= familiar && take(best, of)) again = true; else i = k - 1;
    }
  }

  const out = [];
  let found = 0;
  for (let i = 0; i < heard.length; i++) {
    const p = taken[i];
    if (!p) { out.push(heard[i]); continue; }
    out.push(...written(p, heard, said, texts));
    found += p.k - p.i;
    i = p.k - 1;
  }
  return { words: out, found: heard.length ? found / heard.length : 0, sung };
}

const bare = (s) => s.replace(/[וי]/g, "");
/** The words of a passage, timed by the letters that were heard. */
function written({ i, k, lo, hi, path }, heard, said, { any, words, from, often }) {
  // When each written letter was heard. The rest falls evenly in between.
  const time = new Map(path.map(([n, x, y]) => [y, heard[n].t + ((heard[n].e - heard[n].t) * x) / said[n].length]));
  const same = new Map(); // written word -> heard word, when one was heard for it
  for (const [n, , y] of path) { const w = wordAt(from, y); if (!same.has(w)) same.set(w, new Set()); same.get(w).add(n); }
  const list = [];
  for (let w = lo; w < hi; w++) {
    let t;
    for (let c = from[w]; c < from[w + 1] && t === undefined; c++) t = time.get(c);
    const from1 = [...(same.get(w) || [])], h = from1.length === 1 ? heard[from1[0]] : null;
    // Heard right, only spelled the modern way: keep that spelling. One that is rare in these texts is more likely another word, such as
    // "builders" for "sons", which sound alike in some accents.
    const a = h && spoken(h.w, any), b = spoken(words[w], any), usual = h && (/אלו[הק]/.test(h.w) || (often.get(spelled(h.w, any)) || 0) * 5 >= often.get(spelled(words[w], any)));
    const keep = usual && bare(a) === bare(b) && a[0] === b[0] && a.at(-1) === b.at(-1);
    list.push({ w: keep ? h.w : words[w].replace(/יהוה/, "ה'").replace(/[.,:;]+$/, "") + (h ? /[.,?!]*$/.exec(h.w)[0] : ""), t });
  }
  if (list[0].t === undefined) list[0].t = heard[i].t;
  const end = heard[k - 1].e;
  for (let a = 0; a < list.length;) {
    let b = a + 1;
    while (b < list.length && list[b].t === undefined) b++;
    const stop = b < list.length ? list[b].t : end;
    for (let n = a + 1; n < b; n++) list[n].t = list[a].t + ((stop - list[a].t) * (n - a)) / (b - a);
    a = b;
  }
  // Sighs sung in the middle of a passage are kept.
  for (let n = i; n < k; n++) if (SIGH.test(heard[n].w)) { const at = list.findIndex((x) => x.t > heard[n].t); list.splice(at < 0 ? list.length : at, 0, { w: heard[n].w, t: heard[n].t }); }
  // Pauses inside a line stay where they were heard.
  return list.map((x, n) => {
    const next = list[n + 1]?.t ?? end, last = heard.slice(i, k).filter((h) => h.t < next - 0.01).at(-1);
    return { w: x.w, t: x.t, e: Math.max(x.t + 0.05, Math.min(next, last ? last.e : next)) };
  });
}
