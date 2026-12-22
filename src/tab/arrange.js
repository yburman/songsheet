// Makes a playable tab out of the chords and the rhythm. This is plain arranging, not something heard in the song.
import { writeTab } from "./write.js";

// Which string follows which when the chord is picked one note at a time: 0 is the lowest one that sounds, the rest count from the thinnest.
const PICKED = { 4: [0, 3, 2, 1, 2, 3, 2, 3], 3: [0, 3, 2, 1, 2, 3], 6: [0, 3, 2, 1, 2, 3, 0, 3, 2, 1, 2, 3] };

/** `frets(i)` gives the fingering of chord `i`, lowest string first with -1 for silent strings; `names(i)` its name. Returns { text, from }. */
export function arrangeTab(chart, frets, names) {
  const { beats, chords, strum } = chart, meter = strum?.meter ?? chart.meter ?? 4, phase = strum?.phase ?? chart.phase ?? 0;
  if (!chords.length || beats.length < meter) return null;
  // No clear strum, or a stroke on every step without a break, is how picked and broken chords look.
  const picked = !strum || strum.slots.every((s) => s.hit), per = picked ? 2 : strum.slots.length / meter, notes = [];
  const pattern = PICKED[meter] ?? PICKED[4], length = meter * per;
  let c = 0;
  for (let b = 0; b + 1 < beats.length; b++) for (let k = 0; k < per; k++) {
    const t = beats[b] + ((beats[b + 1] - beats[b]) * k) / per, slot = ((((b - phase) % meter) + meter) % meter) * per + k;
    const before = c;
    while (c + 1 < chords.length && chords[c + 1].start <= t + 0.05) c++;
    if (t + 0.05 < chords[c].start || t > chords[c].end) continue;
    const shape = frets(c), sounding = shape.map((f, s) => ({ string: 6 - s, fret: f })).filter((n) => n.fret >= 0);
    let play;
    if (picked) {
      const at = c !== before ? 0 : pattern[slot % length];
      play = [at === 0 ? sounding[0] : sounding.at(-at)];
    } else if (!strum.slots[slot].hit && c === before) play = [];
    else play = strum.slots[slot].dir === "U" && c === before ? sounding.slice(-3) : sounding;
    for (const n of play) if (n) notes.push({ onset: t, ...n });
  }
  return { picked, ...writeTab(notes, chart, names) };
}
