// Hears a video while it plays in another tab, through the browser's own tab sharing. Nothing is downloaded from YouTube,
// and the sound is thrown away once the chords are worked out.
import { LONGEST, Problem, RATE } from "../analysis/audio.js";
import { heardEnough } from "../analysis/enough.js";
import { startHearing } from "../analysis/index.js";
import { stretcher } from "../analysis/stretch.js";
import tap from "./tap.worklet.js?url";

const LEAST = 20, FULL = 44100; // seconds, and samples a second
const GAP = 1, OVER = 5, QUIET = 1e-4; // seconds of silence that mean a pause, and that mean the end, and what counts as silence
/** Only Chrome, Edge and their relatives on a computer can share a tab's sound. */
export const canListen = () => !!navigator.mediaDevices?.getDisplayMedia && !!window.MediaRecorder && navigator.userAgentData?.mobile === false && navigator.userAgentData.brands.some((b) => b.brand === "Chromium");

/** Asks which tab to hear. Has to be called straight from a press of a button. */
export async function shareTab() {
  const controller = window.CaptureController ? new CaptureController() : undefined;
  let stream;
  try {
    controller?.setFocusBehavior?.("focus-captured-surface"); // go to the video, to press play
    stream = await navigator.mediaDevices.getDisplayMedia({
      ...(controller && { controller }), video: { frameRate: 1, displaySurface: "browser" }, selfBrowserSurface: "exclude", surfaceSwitching: "exclude", systemAudio: "exclude",
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false },
    });
  } catch { throw new Problem("The app needs you to share the video's tab, so it can hear it. Press the button again, pick the YouTube tab and choose Share."); }
  if (!stream.getAudioTracks().length) {
    stream.getTracks().forEach((t) => t.stop());
    throw new Problem("The tab was shared without its sound. Press the button again and turn on “Also share tab audio”.");
  }
  return stream;
}

/** Halves the rate of a stream of sound, softening what the lower rate can't hold. */
function halver() {
  let held = new Float32Array(6);
  return (x) => {
    const all = new Float32Array(held.length + x.length), out = new Float32Array(x.length >> 1);
    all.set(held); all.set(x, held.length);
    for (let i = 0; i < out.length; i++) { const k = 2 * i; out[i] = (16 * all[k + 3] + 9 * (all[k + 2] + all[k + 4]) - all[k] - all[k + 6]) / 32; }
    held = all.slice(-6);
    return out;
  };
}
function joined(parts) {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/**
 * Works a song out while it plays in the shared tab. `speed` is how fast the person set the video to play.
 * Listening begins with the first sound and ends when it stays quiet.
 * `onHeard({ seconds, chords, enough, waiting })` reports what is known so far. `ready(finish)` hands over a way to stop early.
 * Resolves to { hearing, part, sound }: the analysis to finish, whether the song may have been cut short,
 * and the sound itself for finding the guitar.
 */
export async function listen(stream, { speed, language, onHeard, signal, ready }) {
  const context = new AudioContext({ sampleRate: FULL }), hearing = startHearing({ language, signal });
  let timer = 0, finished = false;
  try {
    await context.audioWorklet.addModule(tap);
    if (signal.aborted) throw new DOMException("Stopped", "AbortError");
    const node = new AudioWorkletNode(context, "tap", { numberOfOutputs: 0 });
    context.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(node);
    await context.resume();
    const result = await new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => reject(new DOMException("Stopped", "AbortError")));
      const left = [], right = [], halve = halver(), slow = stretcher(speed, RATE), asked = performance.now();
      let taken = 0, quiet = [], hushed = 0, loud = 0, closing = false, checked = 0;
      let known = { chords: [], enough: false }, looking = false, looked = 0;
      const seconds = () => (taken / FULL) * speed;
      const keep = (l, r) => {
        left.push(l); right.push(r);
        taken += l.length;
        const mono = new Float32Array(l.length);
        for (let i = 0; i < l.length; i++) mono[i] = (l[i] + r[i]) / 2;
        hearing.add(slow.push(halve(mono)));
      };
      const finish = (part) => {
        if (closing) return;
        if (seconds() < LEAST) return reject(new Problem("Too little of the video was heard. Let it play for at least 20 seconds."));
        closing = true;
        resolve({ hearing, part, sound: { left: joined(left), right: joined(right), speed } });
      };
      const check = () => {
        const at = performance.now();
        if (closing || at - checked < 50) return;
        checked = at;
        const still = at - loud > GAP * 1000;
        if (seconds() > LONGEST - 5) return finish(true);
        if (seconds() >= LEAST && at - loud > OVER * 1000) return finish(false);
        if (!taken && at - asked > 120_000) return reject(new Problem("No sound came from that tab. Check that the video is playing and isn't muted, then try again."));
        if (taken && !looking && at - looked > 3000) {
          looking = true;
          hearing.sketch().then((s) => { if (s) known = { enough: known.enough, ...heardEnough(s.chords, s.upTo) }; }).catch(() => {}).finally(() => { looking = false; looked = performance.now(); });
        }
        onHeard({ ...known, seconds: seconds(), waiting: still });
      };
      node.port.onmessage = ({ data: [l, r] }) => {
        if (closing) return;
        if (l.some((x) => Math.abs(x) > QUIET) || r.some((x) => Math.abs(x) > QUIET)) {
          loud = performance.now();
          // A short silence belongs to the song. A longer one was the video pausing or loading, and is left out.
          if (hushed <= GAP * FULL) for (const [a, b] of quiet) keep(a, b);
          quiet = []; hushed = 0;
          keep(l, r);
        } else if (taken) { hushed += l.length; if (hushed <= GAP * FULL) quiet.push([l, r]); }
        check(); // timers run slowly while this tab is in the background, but messages don't
      };
      ready(() => finish(true));
      stream.getAudioTracks()[0].addEventListener("ended", () => finish(true));
      timer = setInterval(check, 500);
    });
    finished = true;
    return result;
  } finally {
    clearInterval(timer);
    if (!finished) hearing.stop();
    stream.getTracks().forEach((t) => t.stop());
    context.close().catch(() => {});
  }
}
