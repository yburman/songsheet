// Looks for the guitar in a recording while the reader is already using the song.
import { hearGuitar } from "../analysis/index.js";
import * as library from "../data/library.js";
import { LONGEST_TAB } from "../tab/text.js";
import { writeTab } from "../tab/write.js";

export const news = new EventTarget(); // "change" when `state` moves on, "found" with the song's id when its tab is in
/** What is going on for each song: { step, f, slow }, or { over: "why there is no tab" }. */
export const state = new Map();
const line = [];
let work = null, current = null;

function tell(id, now) { state.set(id, now); news.dispatchEvent(new Event("change")); }

/** `sound` is a file, or what was heard from a video. Songs wait their turn. */
export function findGuitar(id, sound) {
  if (state.get(id)?.step) return;
  tell(id, { step: "Waiting to listen for the guitar", f: 0 });
  line.push({ id, sound });
  next();
}
export function dropGuitar(id) {
  if (current === id) work?.abort();
  const i = line.findIndex((l) => l.id === id);
  if (i >= 0) line.splice(i, 1);
  state.delete(id);
}

async function next() {
  if (current || !line.length) return;
  const { id, sound } = line.shift();
  current = id;
  work = new AbortController();
  try {
    const song = await library.get(id), { beats, meter, phase, strum } = song.chart;
    const heard = await hearGuitar(sound, { count: { beats, meter: strum?.meter ?? meter ?? 4, phase: strum?.phase ?? phase ?? 0 }, signal: work.signal, onStep: (step, f, slow) => tell(id, { step, f, slow }) });
    const latest = await library.get(id), { chart } = latest;
    // A few stray notes are leftovers of other instruments, not a guitar part.
    const { text, from } = heard.quiet || heard.notes.length < Math.max(8, chart.duration * 0.3) ? { text: "" } : writeTab(heard.notes, chart);
    if (!text) tell(id, { over: "No clear guitar part was heard in this recording." });
    else {
      const tab = chart.tab?.source === "pasted" ? chart.tab : { source: "ai", text: text.length < LONGEST_TAB ? text : text.slice(0, text.lastIndexOf("\n\n", LONGEST_TAB)), from };
      // With the guitar alone, its strumming can be read without the drums in the way.
      await library.save({ ...latest, chart: { ...chart, tab, strum: heard.strum ?? chart.strum } });
      state.delete(id);
      news.dispatchEvent(Object.assign(new Event("found"), { id }));
    }
  } catch (e) {
    if (e.name !== "AbortError") { console.warn("guitar", e); tell(id, { over: "The guitar could not be worked out on this device." }); }
  }
  current = null;
  next();
}
