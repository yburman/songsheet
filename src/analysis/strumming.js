// Approximation, not AI: measures how hard each part of the bar is hit, averaged over the song.
// Whether a stroke goes down or up is a rule (the hand keeps swinging), not something heard.
import { HOP, median, melDb, nearest } from "./beats.js";

/** Sudden rises in the range where a strummed guitar speaks, about 160 Hz to 4 kHz. */
function attacks(y, sr) {
  const { db, frames, bands } = melDb(y, sr, { size: 1024, bands: 64, low: 160, high: 4000, range: 70, fromPeak: true });
  const env = new Float64Array(frames);
  for (let t = 2; t < frames; t++) {
    let v = 0;
    for (let m = 0; m < bands; m++) v += Math.max(0, db[t * bands + m] - db[(t - 2) * bands + m]);
    env[t] = v / bands;
  }
  const cap = Float64Array.from(env).sort()[Math.floor(0.995 * (frames - 1))];
  return env.map((v) => Math.min(v, cap));
}

/** Beats per bar (3 or 4) and which beat is "one", judged by where chords change. */
function findBars(beats, changes) {
  if (changes.length < 4) return { meter: 4, phase: 0 };
  const at = changes.map((c) => nearest(beats, c));
  const [four, three] = [4, 3].map((meter) => {
    const counts = Array(meter).fill(0);
    at.forEach((i) => counts[i % meter]++);
    const top = Math.max(...counts);
    return { meter, phase: counts.indexOf(top), lift: top / at.length - 1 / meter };
  });
  return three.lift - 0.12 > four.lift ? three : four; // waltz time has to earn it
}

/** The line between struck and ringing: the widest gap in a sensible range. */
function threshold(values) {
  const v = [...values].sort((a, b) => a - b);
  let gap = 0.12, cut = 0.35;
  for (let i = 1; i < v.length; i++) {
    const mid = (v[i] + v[i - 1]) / 2;
    if (mid >= 0.15 && mid <= 0.62 && v[i] - v[i - 1] > gap) { gap = v[i] - v[i - 1]; cut = mid; }
  }
  return cut;
}

export function strumming(y, sr, beats, changes) {
  const env = attacks(y, sr), rate = sr / HOP, { meter, phase } = findBars(beats, changes);
  const step = median(beats.slice(1).map((b, i) => b - beats[i])), reach = step * 0.09;
  let bars = [];
  for (let b = phase; b + meter < beats.length; b += meter) {
    const row = [];
    for (let k = 0; k < meter; k++) for (let q = 0; q < 4; q++) {
      const t = beats[b + k] + ((beats[b + k + 1] - beats[b + k]) * q) / 4;
      let top = 0;
      for (let i = Math.max(0, Math.trunc((t - reach) * rate)); i <= Math.trunc((t + reach) * rate) && i < env.length; i++) top = Math.max(top, env[i]);
      row.push(top);
    }
    bars.push(row);
  }
  const loud = bars.map((r) => Math.max(...r)).filter((v) => v > 0);
  if (loud.length) { const cut = 0.35 * median(loud); bars = bars.filter((r) => Math.max(...r) > cut); }
  if (bars.length < 2) return null;
  const norm = bars.map((r) => { const top = [...r].sort((a, b) => b - a).slice(0, 4).reduce((a, b) => a + b, 0) / 4 + 1e-9; return r.map((v) => v / top); });
  const typical = norm[0].map((_, i) => median(norm.map((r) => r[i])));
  const sixteenths = step >= 0.5 && typical.filter((v, i) => i % 2 && v > 0.5).length >= 2;
  const pick = (r) => (sixteenths ? r : r.filter((_, i) => i % 2 === 0));
  const slots = pick(typical), cut = threshold(slots), hit = slots.map((v, i) => i === 0 || v >= cut);
  const names = sixteenths ? ["", "e", "&", "a"] : ["", "&"], per = names.length;
  const struck = slots.filter((_, i) => hit[i]).sort((a, b) => a - b), mean = struck.reduce((a, b) => a + b, 0) / struck.length;
  const high = struck[Math.floor(0.75 * (struck.length - 1))];
  let agree = 0;
  norm.forEach((r) => pick(r).forEach((v, i) => { if (v >= cut === hit[i]) agree++; }));
  return {
    meter, phase, confidence: Math.round((100 * agree) / (norm.length * slots.length)) / 100,
    slots: slots.map((v, i) => ({ count: names[i % per] || String(i / per + 1), hit: hit[i], dir: i % 2 ? "U" : "D", accent: hit[i] && v >= high && v > 1.12 * mean })),
  };
}
