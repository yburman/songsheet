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

/** The language a title or a name is written in, when its letters give it away. */
export function languageOf(text) {
  if (/[\u0590-\u05ff]/.test(text)) return "he";
  if (/[\u0370-\u03ff]/.test(text)) return "el";
  if (/[\uac00-\ud7af]/.test(text)) return "ko";
  if (/[\u0900-\u097f]/.test(text)) return "hi";
  return null; // Arabic and Cyrillic letters are shared by several languages
}

/** Adds up what several pieces of a song sounded like: [{ en: 0.9, he: 0.05, … }] to one language. */
export function mostLikely(pieces) {
  let best = "en", top = -Infinity;
  for (const l of Object.keys(LANGUAGES)) {
    const score = pieces.reduce((s, p) => s + Math.log((p[l] ?? 0) + 0.02), 0); // one odd piece can't decide alone
    if (score > top) { top = score; best = l; }
  }
  return best;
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
