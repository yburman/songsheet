// A strumming pattern to start with, for songs whose strumming nobody heard. It follows from the beats in a bar, the tempo and how often the chords
// change. It is made up when it is shown, never saved or sent, so it can't be taken for what is played on a recording.
import { hasChords, isTimed } from "../chart.js";

const FAST = 150; // beats a minute: too quick to fill every half beat
const PATTERNS = { slow: "D-DU-UDU", often: "D-DUD-DU", fast: "D---D-DU", 2: "D-DU", 3: "D-DUDU", 5: "D-DUD-D-DU", 6: "D--D-U", 7: "D-DUD-D-D-D-DU", 12: "D--D-UD--D-U" };

/** Half the bars or more have a new chord in the middle, on the third of four beats. */
function changesOften({ chords, beats, phase = 0 }) {
  if (beats.length < 8) return false;
  let b = 0, middle = 0, first = 0;
  for (const c of chords) {
    while (b + 1 < beats.length && Math.abs(beats[b + 1] - c.start) <= Math.abs(beats[b] - c.start)) b++;
    const at = (((b - phase) % 4) + 4) % 4;
    if (at === 2) middle++; else if (at === 0) first++;
  }
  return middle > 0.5 * first;
}

/** { meter, phase, slots, bpm, steady, eighths } for a chart, or null when nothing is known about its rhythm. `steady` says whether its bars can be followed in time. */
export function suggest(chart) {
  if (!hasChords(chart) || chart.strum || chart.book?.text) return null;
  const real = chart.book?.real, meter = (real ? chart.meter : chart.book?.meter) || 4, bpm = (real ? chart.bpm : isTimed(chart) ? 0 : chart.book?.tempo) || 0;
  if (!real && !bpm) return null;
  const text = PATTERNS[meter === 4 ? (bpm >= FAST ? "fast" : isTimed(chart) && changesOften(chart) ? "often" : "slow") : meter] ?? "D-".repeat(meter), per = text.length / meter;
  const slots = [...text].map((s, i) => ({ count: i % per ? "&" : String(i / per + 1), hit: s !== "-", dir: s === "U" ? "U" : "D", accent: i === 0 }));
  return { meter, phase: chart.phase ?? 0, slots, bpm, steady: !!real && chart.even === true && chart.beats.length > meter, eighths: !!chart.eighths };
}
