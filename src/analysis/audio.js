// Turns a file into plain samples, using the browser's own decoder.
export const RATE = 22050, SPEECH_RATE = 16000, LONGEST = 12 * 60;

export class Problem extends Error {}

export async function decode(blob) {
  let sound;
  try {
    sound = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await blob.arrayBuffer());
  } catch {
    throw new Problem("This browser can't read that file. Try an MP3, M4A or WAV.");
  }
  if (sound.duration > LONGEST) throw new Problem("That recording is longer than 12 minutes. Choose a single song.");
  if (sound.duration < 5) throw new Problem("That recording is too short to analyze.");
  const y = new Float32Array(sound.length), parts = Array.from({ length: sound.numberOfChannels }, (_, i) => sound.getChannelData(i));
  let peak = 0;
  for (let i = 0; i < y.length; i++) {
    for (const p of parts) y[i] += p[i] / parts.length;
    peak = Math.max(peak, Math.abs(y[i]));
  }
  if (peak < 0.001) throw new Problem("That recording is silent.");
  if (peak < 0.3) for (let i = 0; i < y.length; i++) y[i] *= 0.6 / peak;
  return y;
}

export async function forSpeech(y) {
  const ctx = new OfflineAudioContext(1, Math.ceil((y.length * SPEECH_RATE) / RATE), SPEECH_RATE);
  const buffer = ctx.createBuffer(1, y.length, RATE), source = ctx.createBufferSource();
  buffer.copyToChannel(y, 0);
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.start();
  return (await ctx.startRendering()).getChannelData(0);
}

/** Cut into pieces of at most 28 s at the quietest nearby moment, so words are not split. */
export function pieces(audio, rate = SPEECH_RATE, longest = 28) {
  const out = [], hop = rate / 20;
  for (let from = 0; from < audio.length;) {
    let to = Math.min(audio.length, from + longest * rate);
    if (to < audio.length) {
      let quiet = Infinity, at = to;
      for (let i = to - 6 * rate; i + 4 * hop <= to; i += hop) {
        let v = 0;
        for (let k = i; k < i + 4 * hop; k += 4) v += audio[k] * audio[k];
        if (v < quiet) { quiet = v; at = i + 2 * hop; }
      }
      to = Math.round(at);
    }
    if (to - from > rate / 2) out.push({ start: from / rate, audio: audio.slice(from, to) });
    from = to;
  }
  return out;
}
