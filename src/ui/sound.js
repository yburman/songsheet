// A small plucked-string sound for hearing chord shapes and strums.
const OPEN = [40, 45, 50, 55, 59, 64];
let ctx = null;
const cache = new Map();
let ringing = [];
let held = 0;

function string(midi) {
  if (cache.has(midi)) return cache.get(midi);
  const sr = ctx.sampleRate, n = Math.floor(sr * 1.8), period = Math.round(sr / (440 * 2 ** ((midi - 69) / 12)));
  const buffer = ctx.createBuffer(1, n, sr), d = buffer.getChannelData(0);
  let soft = 0;
  for (let i = 0; i < period; i++) d[i] = soft = 0.5 * soft + 0.5 * (Math.random() * 2 - 1);
  for (let i = period; i < n; i++) d[i] = 0.498 * (d[i - period] + d[i - period + 1 < i ? i - period + 1 : i - period]);
  for (let i = 0; i < 2000; i++) d[n - 1 - i] *= i / 2000;
  cache.set(midi, buffer);
  return buffer;
}

export function pluckChord(frets, capo = 0, up = false, level = 1) {
  ctx ??= new AudioContext();
  ctx.resume();
  const now = ctx.currentTime + 0.01;
  for (const g of ringing) g.gain.setTargetAtTime(0, now, 0.02);
  ringing = [];
  let strings = frets.map((f, s) => (f < 0 ? null : OPEN[s] + f + capo)).filter((m) => m !== null);
  if (up) strings = strings.reverse().slice(0, 4);
  strings.forEach((m, i) => {
    const src = ctx.createBufferSource(), gain = ctx.createGain();
    src.buffer = string(m);
    gain.gain.value = 0.3 * level;
    src.connect(gain).connect(ctx.destination);
    src.start(now + i * 0.014);
    ringing.push(gain);
  });
}

const harp = new Map();
/** A soft harp note: a rounded start, few overtones, and the high ones fading first. */
function harpNote(midi) {
  if (harp.has(midi)) return harp.get(midi);
  const sr = ctx.sampleRate, n = Math.floor(sr * 2.4), hz = 440 * 2 ** ((midi - 69) / 12);
  const buffer = ctx.createBuffer(1, n, sr), d = buffer.getChannelData(0);
  [1, 0.42, 0.16, 0.07, 0.03].forEach((loud, k) => {
    const turn = (2 * Math.PI * hz * (k + 1)) / sr, fade = (1.6 + 1.7 * k) / sr;
    // Each value follows from the two before it, which is much quicker than working out every sine.
    const r = Math.exp(-fade), a = 2 * r * Math.cos(turn), b = r * r;
    let before = 0, now = loud * r * Math.sin(turn);
    for (let i = 1; i < n; i++) { const next = a * now - b * before; d[i] += now; before = now; now = next; }
  });
  const rise = sr * 0.004, end = sr * 0.3;
  for (let i = 0; i < rise; i++) d[i] *= i / rise;
  for (let i = 0; i < end; i++) d[n - 1 - i] *= i / end;
  harp.set(midi, buffer);
  return buffer;
}

const single = new Map();
/** One harp note on its own. While the browser still holds sound back, notes wait in line and are heard as a strum after `wake`. */
export function pluckHarp(midi) {
  ctx ??= new AudioContext();
  const waiting = ctx.state !== "running";
  if (waiting) ctx.resume();
  const now = ctx.currentTime + (waiting ? 0.02 + 0.03 * held++ : 0.002);
  if (!waiting) held = 0;
  single.get(midi)?.gain.setTargetAtTime(0, now, 0.03);
  const src = ctx.createBufferSource(), gain = ctx.createGain();
  src.buffer = harpNote(midi);
  gain.gain.value = 0.022;
  src.connect(gain).connect(ctx.destination);
  src.start(now);
  single.set(midi, gain);
}

/** Ask the browser to let sound through. Only works from a click or the end of a touch. */
export function wake() { if (ctx && ctx.state !== "running") ctx.resume(); }
