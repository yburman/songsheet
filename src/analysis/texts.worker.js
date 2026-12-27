// Compares heard words with prayers and verses, away from the page so it stays smooth.
import { retell } from "./retell.js";
import { correct, openTexts } from "./texts.js";

onmessage = async ({ data: { id, input } }) => {
  try {
    const r = await fetch(input.from);
    if (!r.ok) throw new Error(`texts: ${r.status}`);
    const texts = openTexts(await r.text()), { words, found, sung } = correct(input.words, texts), more = retell(words, texts, sung);
    postMessage({ id, output: { words: more.words.map((x) => ({ ...x, w: x.w.replace(/(\p{L})\1{3,}/gu, "$1$1$1") })), found: Math.max(found, more.share) } });
  } catch (e) {
    postMessage({ id, error: String(e?.message || e) });
  }
};
