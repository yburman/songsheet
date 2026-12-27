// Which model writes down the words. Each knows some languages much better than others.
import { strong } from "./helper.js";

/** Languages the page offers. */
export const LANGUAGES = {
  en: "English", ar: "Arabic", nl: "Dutch", fr: "French", de: "German", el: "Greek", he: "Hebrew", hi: "Hindi", id: "Indonesian", it: "Italian",
  ko: "Korean", pl: "Polish", pt: "Portuguese", ru: "Russian", es: "Spanish", sv: "Swedish", tr: "Turkish", uk: "Ukrainian",
};
const COHERE = new Set(["en", "ar", "nl", "fr", "de", "el", "it", "ko", "pl", "pt", "es"]), PARAKEET = new Set(["ru", "sv", "uk"]);

/** Models to try for a language, best first. The large ones need a computer with enough memory. */
export function earsFor(language, large = strong()) {
  if (!large) return ["whisper-base"];
  const best = language === "he" ? ["hebrew"] : COHERE.has(language) ? ["cohere-large", "cohere"] : PARAKEET.has(language) ? ["parakeet"] : ["whisper-turbo"];
  return [...best, "whisper-small", "whisper-base"];
}

/** Whether a model that is already open can write down this language too, when a song changes its language on the way. */
export function hears(kind, language) {
  if (kind === "hebrew") return language === "he";
  return kind.startsWith("cohere") ? COHERE.has(language) : kind === "parakeet" ? PARAKEET.has(language) : true;
}

const LETTERS = { he: /[\u05d0-\u05ea]/g, el: /[\u0370-\u03ff]/g, ko: /[\uac00-\ud7af]/g, hi: /[\u0900-\u097f]/g };
/** The language a text is written in, when its letters give it away. `share` is how much of the text must be in those letters. */
export function languageOf(text, share = 0) {
  const all = text.match(/\p{L}/gu)?.length || 1;
  for (const [l, own] of Object.entries(LETTERS)) { const n = text.match(own)?.length ?? 0; if (n && n / all >= share) return l; }
  return null; // Arabic and Cyrillic letters are shared by several languages
}

const FALLBACK = "en", SHARE = 0.2, RARE = { he: 0.1 }; // see mostLikely
/**
 * Adds up what several pieces of a song sounded like: [{ en: 0.9, he: 0.05, … }] to one language. The model says English when it is unsure, as
 * with an instrument, a noisy piece or an introduction that is spoken in English, but it hardly ever takes English for something else. So another
 * language wins as soon as a fair share of the song sounds like it. Of Hebrew, which it was taught little of, less is enough.
 */
export function mostLikely(pieces) {
  let best = FALLBACK, top = 1;
  for (const l of Object.keys(LANGUAGES)) {
    if (l === FALLBACK) continue;
    const share = pieces.reduce((s, p) => s + (p[l] ?? 0), 0) / Math.max(1, pieces.length) / (RARE[l] ?? SHARE);
    if (share >= top) { top = share; best = l; }
  }
  return best;
}

const CERTAIN = 0.9, SOUNDS_HEBREW = 0.6; // nothing else was ever taken for Hebrew
/** The language of one stretch of a song that is mostly in `usual`. Only a clear answer counts, since a wrong one spoils all its words. */
export function languageHere(piece, usual) {
  if (piece.he >= SOUNDS_HEBREW) return "he";
  return Object.keys(piece).find((l) => piece[l] >= CERTAIN) ?? usual;
}

/** A graphics chip that gets it wrong answers with signs instead of words. */
export const isNoise = (text) => { const t = text.replace(/\s/g, ""); return t.length > 12 && (t.match(/[\p{L}\p{M}\p{N}]/gu)?.length ?? 0) < t.length / 2; };

/**
 * Speech models sometimes get stuck and write one phrase over and over within a moment. Keeps the first few of such a run.
 * Real repeats take time to sing, so only words faster than anyone sings are dropped.
 */
export function unstick(words) {
  const out = [];
  for (const w of words) {
    const last = out.at(-1), before = out.at(-6);
    if (last && before && last.w === w.w && w.t - before.t < 0.6) continue;
    out.push(w);
  }
  return out;
}

const ROUNDS = 8; // a phrase sung more often than this in a row is worth hearing twice
/** Where a speech model may have got stuck on a phrase of up to four words: { at, size, times }, or null. */
export function loopIn(words) {
  const said = words.map((w) => w.w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""));
  for (let at = 0; at < said.length; at++) for (let size = 1; size <= 4; size++) {
    let n = at;
    while (n + size < said.length && said[n + size] === said[n]) n++;
    const times = Math.floor((n - at) / size) + 1;
    if (times > ROUNDS) return { at, size, times };
  }
  return null;
}

/** Cuts such a run short when it goes faster than people sing. A real "la la la" keeps all its words. */
export function unloop(words) {
  const loop = loopIn(words);
  if (!loop) return words;
  const { at, size, times } = loop, end = at + size * times, pace = (words[end - 1].t - words[at].t) / (end - at - 1);
  const keep = pace < 0.25 || times > 4 * ROUNDS ? at + size * ROUNDS : end;
  return [...words.slice(0, keep), ...unloop(words.slice(end))];
}
