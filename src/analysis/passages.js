import { helper } from "./helper.js";
import { languageOf } from "./words.js";

export const isHebrew = (words) => languageOf(words.map((w) => w.w).join(" "), 0.5) === "he";

/** Goes up when songs that were looked at before should be looked at again. */
export const LOOKED = 2;

/** Heard Hebrew words, with prayers and Bible verses put right: { words, found }, where `found` is the part of the song that came from them. */
export async function rightPassages(words) {
  const h = helper(new Worker(new URL("./texts.worker.js", import.meta.url), { type: "module" }));
  try {
    return await h.ask("correct", { words, from: new URL(`${import.meta.env.BASE_URL}texts/he.txt`, document.baseURI).href });
  } finally { h.stop(); }
}
