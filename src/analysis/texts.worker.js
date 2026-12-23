// Compares heard words with prayers and verses, away from the page so it stays smooth.
import { correct, openTexts } from "./texts.js";

onmessage = async ({ data: { id, input } }) => {
  try {
    const r = await fetch(input.from);
    if (!r.ok) throw new Error(`texts: ${r.status}`);
    postMessage({ id, output: correct(input.words, openTexts(await r.text())) });
  } catch (e) {
    postMessage({ id, error: String(e?.message || e) });
  }
};
