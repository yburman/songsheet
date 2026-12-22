// A small plucked-string sound for hearing chord shapes and strums.
const OPEN = [40, 45, 50, 55, 59, 64];
let ctx = null;
const cache = new Map();
let ringing = [];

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
