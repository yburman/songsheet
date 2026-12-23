// Ordinary text matching: puts the times the speech model heard onto the words you know.
const token = (w) => w.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "");
const clean = (x) => Math.round(x * 1000) / 1000;

/** Break a long run of heard words into singable lines: at pauses, at the end of a sentence, and where a capital starts a new one. */
export function toLines(words, longest = 9) {
  const lines = [], starts = (w) => /^\p{Lu}/u.test(w) && !/^I\b/.test(w); // "I" and "I'm" are capitals anywhere
  let cur = [];
  const close = (n = cur.length) => { lines.push({ words: cur.slice(0, n) }); cur = cur.slice(n); };
  for (const w of words) {
    if (!token(w.w)) continue;
    const last = cur.at(-1), gap = last ? w.t - last.e : 0;
    if (last && (gap > 0.7 || (cur.length >= 4 && (/[.?!,]$/.test(last.w) || (starts(w.w) && gap > 0.1))))) close();
    else if (cur.length >= longest) {
      // Nothing marks the end of the line, so breathe at the longest pause, leaving at least three words on either side.
      let at = cur.length, most = gap + 0.05;
      for (let i = 3; i <= cur.length - 3; i++) { const pause = cur[i].t - cur[i - 1].e; if (pause > most) { most = pause; at = i; } }
      close(at);
    }
    cur.push(w);
  }
  if (cur.length) close();
  return lines;
}

const PART = /^[\s[({]*(?:(?:pre|post)?-?\s?chorus|verse|bridge|refrain|hook|intro|outro|solo|instrumental|interlude|ad[\s-]?libs?|פזמון|בית|גשר|מעבר|פתיחה|סיום)[\s\d'׳א-ד]{0,4}[\])}\s]*:?\s*$/iu;
const SHOUT = /^[\s[(]*(?=.*\p{Lu})[^\p{Ll}\p{Lo}]{2,24}:\s*$/u; // "BALLAD:"
const AGAIN = /(?:[[(]\s*(?:[x×]\s*([2-9])|([2-9])\s*[x×])\s*[\])]|(?<!\S)[x×]([2-9]))[\s.,]*$/iu;

/**
 * Pasted lyrics the way they are sung. Names of parts are put in square brackets, so they are not taken for singing.
 * "(x2)" writes out again what it stands for: its line, or the lines above it when it stands alone. In text copied from
 * right to left pages, punctuation often lands at the wrong end of the line, so it is moved back.
 */
export function tidyLyrics(text) {
  const out = [];
  let top = 0, open = false; // where the current block starts
  for (let line of text.split(/\r?\n/)) {
    line = line.trim();
    if (!line) { out.push(""); open = false; continue; }
    if (/\[\d+:[\d.]+\]/.test(line)) { out.push(line); continue; }
    if (PART.test(line) || SHOUT.test(line)) { out.push(`[${line.replace(/[[\](){}:]/g, "").trim()}]`); open = false; continue; }
    const again = /^\[.*\p{L}{2}/u.test(line) ? null : AGAIN.exec(line), times = again ? +(again[1] || again[2] || again[3]) : 1;
    if (again) line = line.slice(0, again.index).trim();
    if (!line) {
      const block = out.slice(top).filter(Boolean);
      while (out.length && !out.at(-1)) out.pop();
      for (let i = 1; i < times; i++) out.push(...block);
      top = out.length;
      open = false;
      continue;
    }
    if (/[א-ת]/.test(line)) {
      const [, stray, rest] = /^([.,;:!?]*[’‘'׳]?)\s*(.*)$/u.exec(line);
      // The mark that shortens God's name belongs to the last word.
      if (stray) line = rest + (/[’‘'׳]/.test(stray) && /(?:^|\s)[\u0591-\u05c7בלמכוש]*ה[\u0591-\u05c7]*$/u.test(rest) ? "'" : "") + stray.replace(/[’‘'׳]/g, "");
    }
    if (!open) { top = out.length; open = true; }
    for (let i = 0; i < times; i++) out.push(line);
  }
  return out.join("\n");
}

/** Pasted text to lines. Understands [01:23.45] time stamps; skips headings such as [Chorus]. */
export function parseLyrics(text) {
  const out = [];
  for (const raw of tidyLyrics(text).split(/\r?\n/)) {
    const stamps = [...raw.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)], words = raw.replace(/\[[^\]]*\]|<[^>]*>/g, "").trim();
    if (!words) continue;
    if (stamps.length) for (const [, m, s] of stamps) out.push({ t: 60 * m + +s, text: words });
    else out.push({ t: null, text: words });
  }
  const timed = out.length > 0 && out.every((l) => l.t !== null);
  return timed ? out.sort((a, b) => a.t - b.t) : out.map((l) => ({ t: null, text: l.text }));
}

/** What two spellings of a word have in common. Hebrew is written with or without vowel letters, and God's name in several ways. */
function key(w) {
  const t = token(w);
  if (!/^[א-ת]+$/.test(t)) return t;
  const name = /^([ובכלמש]?)(?:ה|השם|אדוני|אדני|יהוה)$/.exec(t);
  return name ? `${name[1]}השם` : t.replace(/אלוק|אלק/, "אלה").replace(/[וי]/g, "") || t;
}

/** Longest common run of words in order, favouring unbroken stretches. */
function match(a, b) {
  const w = b.length + 1, score = new Float32Array((a.length + 1) * w), run = new Uint8Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    const at = i * w + j, skip = Math.max(score[at + w], score[at + 1]);
    const take = a[i] && a[i] === b[j] ? score[at + w + 1] + (run[at + w + 1] ? 1.5 : 1) : -1;
    score[at] = Math.max(skip, take);
    run[at] = take >= skip ? 1 : 0;
  }
  const pairs = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    const at = i * w + j;
    if (run[at]) pairs.push([i++, j++]);
    else if (score[at + w] >= score[at + 1]) i++;
    else j++;
  }
  return pairs;
}

/**
 * `known`: lines from parseLyrics. `heard`: words [{w, t, e}] from the speech model.
 * Returns { lines, timing } where timing is "words" (matched), "lines" (from time stamps) or "rough" (spread out).
 */
export function align(known, heard, duration) {
  if (!known.length) return { lines: toLines(heard), timing: "words" };
  const lines = known.map((l) => ({ t: l.t, words: l.text.split(/\s+/).map((w) => ({ w })) })), flat = lines.flatMap((l) => l.words);
  const pairs = match(flat.map((x) => key(x.w)), heard.map((x) => key(x.w)));
  const matched = pairs.length >= 0.25 * Math.min(flat.length, heard.length) && pairs.length >= 3;
  if (matched) for (const [i, j] of pairs) Object.assign(flat[i], { t: heard[j].t, e: heard[j].e });
  const stamped = known[0].t !== null;
  if (stamped) {
    // The stamps may come from another edit of the song, so slide them to where the words were heard.
    const gaps = lines.filter((l) => l.words[0].t !== undefined).map((l) => l.words[0].t - l.t).sort((a, b) => a - b);
    const shift = gaps.length >= 3 ? gaps[gaps.length >> 1] : 0;
    for (const l of lines) l.t = Math.max(0, l.t + shift);
    lines.forEach((l, i) => {
      const next = lines[i + 1]?.t ?? duration;
      for (const w of l.words) if (w.t !== undefined && (w.t < l.t - 2 || w.t > next + 2)) { delete w.t; delete w.e; }
      l.words[0].t ??= l.t;
    });
  } else if (!matched) {
    // Nothing to go on: spread the lines over the part of the song that has singing.
    const from = heard[0]?.t ?? Math.min(8, duration * 0.05), to = Math.max(from + 1, heard.at(-1)?.e ?? duration * 0.95);
    let n = 0;
    for (const l of lines) { l.words[0].t = from + ((to - from) * n) / flat.length; n += l.words.length; }
  }
  fill(flat, duration);
  return {
    lines: lines.map((l) => ({ words: l.words.map((w) => ({ w: w.w, t: clean(w.t), e: clean(w.e) })) })),
    timing: matched ? "words" : stamped ? "lines" : "rough",
  };
}

/** Give words that were not matched a time between their neighbours. */
function fill(words, duration, each = 0.32) {
  let last = 0;
  for (const w of words) if (w.t !== undefined) { if (w.t < last) { delete w.t; delete w.e; } else last = w.t; }
  for (let i = 0; i < words.length; i++) {
    if (words[i].t !== undefined) continue;
    let j = i;
    while (j < words.length && words[j].t === undefined) j++;
    const end = words[j]?.t ?? duration, start = i ? words[i - 1].t : Math.max(0, end - each * (j - i)), step = Math.min(each, (end - start) / (j - i + 1));
    for (let k = i; k < j; k++) words[k].t = start + step * (k - i + (i ? 1 : 0));
  }
  words.forEach((w, i) => {
    const next = words[i + 1]?.t ?? duration;
    w.e = Math.max(w.t, Math.min(w.e ?? w.t + 0.6, Math.max(next, w.t + 0.05)));
  });
}
