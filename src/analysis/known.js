// Tells whether a song that was just heard is one whose words the app already has, from the person's other songs.
// Then the words that sound alike are written from there. Ordinary text matching, in any language.
import { correct, openTexts } from "./texts.js";

const PART = 0.35, KIN = 0.2; // how much of what was heard has to be found in the other song; less when it has the same name or video
const LEAST = 8;              // different words that have to be found, so "la la la" doesn't make two songs the same
const TRIES = 3;
const LOOSE = { sure: 6, share: 0.5, close: 0.55, familiar: 3 }; // once the song is certain, less proof is enough for each of its lines

/**
 * `sources` are { id, text, trust, kin }: the words of other songs, how good they are, and whether it is the same song by name.
 * Returns { id, words, found } for the best source the heard words belong to, or null.
 */
export function recognize(heard, sources) {
  if (!heard.length || !sources.length) return null;
  const texts = sources.map((s) => s.text.replace(/\s+/g, " ").trim()), all = openTexts(texts.join("\n"), true), shared = sources.map(() => 0);
  for (const w of correct(heard, all).sung) { let k = all.lines.length - 1; while (all.lines[k] > w) k--; shared[k]++; }
  const likely = sources.map((s, i) => ({ ...s, text: texts[i], shared: shared[i] })).filter((s) => s.kin || s.shared)
    .sort((a, b) => b.kin - a.kin || b.shared - a.shared || (a.id < b.id ? -1 : 1)).slice(0, TRIES);
  const fits = likely.map((s) => {
    const known = openTexts(s.text, true), { words, found, sung } = correct(heard, known);
    return { ...s, words, found, different: new Set([...sung].map((w) => known.words[w].toLowerCase())).size };
  }).filter((s) => s.different >= LEAST && s.found >= (s.kin ? KIN : PART));
  const best = fits.sort((a, b) => b.trust - a.trust || b.found - a.found || (a.id < b.id ? -1 : 1))[0];
  return best ? { id: best.id, words: correct(heard, openTexts(best.text, true), LOOSE).words, found: best.found } : null;
}
