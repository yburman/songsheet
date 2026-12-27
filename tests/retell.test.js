import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { retell } from "../src/analysis/retell.js";
import { correct, openTexts } from "../src/analysis/texts.js";

const texts = openTexts(readFileSync(new URL("../public/texts/he.txt", import.meta.url), "utf8"));
const timed = (text) => text.split(" ").map((w, i) => ({ w, t: i, e: i + 0.8 })), said = (words) => words.map((w) => w.w).join(" ");
// The second half of Psalm 23:1-3, heard well once and then badly, as speech models do with old Hebrew.
const WELL = "מזמור לדוד יהוה רעי לא אחסר בנאות דשא ירביצני על מי מנחות ינהלני נפשי ישובב", BADLY = "בין אות דשה ירביץ ני אל מי מנוחות ין הלני נבשי ישו בב";

test("a passage that was heard well once is recognized where it was heard badly", () => {
  const heard = timed(`${WELL} ${BADLY}`), found = correct(heard, texts), r = retell(found.words, texts, found.sung);
  assert.equal(said(r.words).split(/בנאות דשא ירביצני על מי מנו?חות ינהלני נפשי ישובב/).length, 3, said(r.words));
  assert.ok(r.share > 0.9);
  assert.ok(r.words.every((w, i) => w.e > w.t && (!i || w.t >= r.words[i - 1].t)));
});
test("a song that only quotes a passage keeps its own words", () => {
  const own = "היום אני הולך לים עם החברים שלי והשמש זורחת מעל העיר הגדולה אנחנו שרים ביחד ורוקדים כל הלילה עד הבוקר ואמא אמרה לי לא לשכוח את המפתחות על השולחן במטבח";
  const found = correct(timed(`${WELL} ${own}`), texts), r = retell(found.words, texts, found.sung);
  assert.ok(said(r.words).endsWith(own));
  assert.equal(r.share, 0);
});
test("nothing recognized, nothing changed", () => {
  const heard = timed("שיר של יום");
  assert.deepEqual(retell(heard, texts, new Set()), { words: heard, share: 0 });
  assert.deepEqual(retell([], texts, new Set()), { words: [], share: 0 });
});
