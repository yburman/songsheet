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

/** Both channels at 44.1 kHz, as the model that separates instruments wants them. */
export async function decodeStereo(blob) {
  const sound = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await blob.arrayBuffer());
  return { left: sound.getChannelData(0), right: sound.getChannelData(sound.numberOfChannels > 1 ? 1 : 0) };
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

/** Where to cut a piece of sound so words are not split: the quietest moment in its last 6 seconds. */
export function quietest(sound, rate) {
  const hop = Math.round(rate / 20), n = sound.length;
  let quiet = Infinity, at = n;
  for (let i = Math.max(0, n - 6 * rate); i + 4 * hop <= n; i += hop) {
    let v = 0;
    for (let k = i; k < i + 4 * hop; k += 4) v += sound[k] * sound[k];
    if (v < quiet) { quiet = v; at = i + 2 * hop; }
  }
  return at;
}
