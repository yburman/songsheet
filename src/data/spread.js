// Passes on what was learned: when a song is added or its words change, the songs already saved are looked at again.
// All of it happens on this device, with the person's own songs. Nothing is sent anywhere.
import { helper } from "../analysis/helper.js";
import { roundWords } from "../chart.js";
import { improve, stateAmong } from "../learn.js";
import * as library from "./library.js";

const SEEN = "lyricord-learned", WAIT = 3000;
export const news = new EventTarget(); // "learned" with the new song

/** Calls `use` with a `recognize` that runs in the background. */
async function withWorker(use) {
  let h = null;
  try {
    return await use((heard, sources) => { h ??= helper(new Worker(new URL("../analysis/known.worker.js", import.meta.url), { type: "module" })); return h.ask("recognize", { heard, sources }); });
  } finally { h?.stop(); }
}

/** A song about to be saved, with what the saved ones teach it. */
export async function taught(song) {
  try { return (await withWorker(async (r) => improve(song, await library.list(), r))) ?? song; } catch (e) { console.warn("learning", e); return song; }
}

/** A chart whose heard words are written the way a text from `site` has them, wherever the two sound alike. The rest stays as heard. */
export async function withText(chart, text, site) {
  try {
    const r = chart.heard.length ? await withWorker((recognize) => recognize(chart.heard, [{ id: site, text, trust: 3, kin: true }])) : null;
    return r ? { ...chart, heard: roundWords(r.words), lyricsFrom: site } : chart;
  } catch (e) { console.warn("looked up words", e); return chart; }
}

let running = false, again = false, due = 0;
async function spread() {
  if (running) { again = true; return; }
  running = true;
  try {
    let seen = {};
    try { seen = JSON.parse(localStorage.getItem(SEEN)) ?? {}; } catch { /* look at all of them */ }
    const songs = await library.list(), now = {}, stateOf = stateAmong(songs);
    await withWorker(async (recognize) => {
      for (const song of songs) {
        now[song.id] = stateOf(song);
        if (seen[song.id] === now[song.id]) continue;
        const next = await improve(song, songs, recognize);
        if (!next) continue;
        // Barely newer than before, so a change the person makes on any device always wins, and the order of the songs stays.
        next.updated = song.updated + 1;
        if (await library.swap(song, next)) { now[song.id] = stateOf(next); news.dispatchEvent(Object.assign(new Event("learned"), { song: next })); }
        else { delete now[song.id]; again = true; }
      }
    });
    try { localStorage.setItem(SEEN, JSON.stringify(now)); } catch { /* they will be looked at again next time */ }
  } catch (e) { console.warn("learning", e); }
  running = false;
  if (again) { again = false; soon(); }
}
const soon = () => { clearTimeout(due); due = setTimeout(spread, WAIT); };

export function startLearning() {
  library.changes.addEventListener("change", soon);
  soon();
}
