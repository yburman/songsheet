// Hears a video while it plays in this tab, through the browser's own tab sharing. Nothing is downloaded from YouTube,
// and the sound is thrown away once the chords are worked out.
import { LONGEST, Problem, RATE } from "../analysis/audio.js";
import { heardEnough } from "../analysis/enough.js";
import { startHearing } from "../analysis/index.js";
import { stretcher } from "../analysis/stretch.js";
import { youtubePlayer } from "./players.js";
import tap from "./tap.worklet.js?url";

const LEAST = 20, FULL = 44100, HOLD = 1000; // seconds, samples a second, and ms that sound waits to be sure the video was really moving
/** Only Chrome, Edge and their relatives on a computer can share a tab's sound. */
export const canListen = () => !!navigator.mediaDevices?.getDisplayMedia && !!window.MediaRecorder && navigator.userAgentData?.mobile === false && navigator.userAgentData.brands.some((b) => b.brand === "Chromium");

/** Asks to share this tab. Has to be called straight from a press of a button. */
export async function shareTab() {
  let stream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 1 }, preferCurrentTab: true, systemAudio: "exclude",
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false },
    });
  } catch { throw new Problem("The app needs you to share this tab, so it can hear the video. Press the button again and choose Share."); }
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
 * Plays the video from the start, faster than normal if `speed` says so, and works the song out while it plays.
 * `onHeard({ seconds, length, chords, enough, waiting })` reports what is known so far. `ready(finish)` hands over a way to stop early.
 * Resolves to { hearing, offset, part, sound }: the analysis to finish, the video's time at the start of what was heard,
 * whether the song was cut short, and the sound itself for finding the guitar.
 * It stops by itself at the end of the video. With `chordsOnly` there are no words to miss, so it stops once the chords bring nothing new.
 */
export async function listen(stream, id, holder, { speed, language, chordsOnly, onHeard, signal, ready }) {
  const context = new AudioContext({ sampleRate: FULL }), hearing = startHearing({ language, signal });
  let player = null, timer = 0, finished = false;
  try {
    await context.audioWorklet.addModule(tap);
    if (signal.aborted) throw new DOMException("Stopped", "AbortError");
    const node = new AudioWorkletNode(context, "tap", { numberOfOutputs: 0 });
    context.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(node);
    await context.resume();
    const result = await new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => reject(new DOMException("Stopped", "AbortError")));
      const onError = (m) => reject(new Problem(m));
      youtubePlayer(id, holder, { onChange: () => {}, onError, controls: 0 }).then((p) => {
        if (signal.aborted) return p.close();
        player = p;
        const left = [], right = [], halve = halver(), asked = performance.now();
        let waiting = [], slow = null, taken = 0, offset = -Infinity, last = p.time, moved = -Infinity, moves = [], closing = false;
        let known = { chords: [], enough: false }, looking = false, looked = 0, ticked = 0;
        const seconds = () => (taken / FULL) * (slow?.speed ?? 1);
        const keep = (l, r) => {
          // The player settles on its speed once it plays, and may not offer the one we asked for.
          slow ??= { speed: p.speed, ...stretcher(p.speed, RATE) };
          left.push(l); right.push(r);
          taken += l.length;
          const mono = new Float32Array(l.length);
          for (let i = 0; i < l.length; i++) mono[i] = (l[i] + r[i]) / 2;
          hearing.add(slow.push(halve(mono)));
        };
        // An advert or a pause to load holds the video's own clock still. Sound from such moments is left out, so the rest stays in step.
        const live = (w) => moves.some((m) => m > w.at - 150 && m < w.at + 350);
        const finish = () => {
          if (closing) return;
          for (const w of waiting) if (live(w)) keep(w.l, w.r);
          waiting = [];
          if (seconds() < LEAST) return reject(new Problem("Too little of the video was heard. Let it play for at least 20 seconds."));
          closing = true;
          resolve({ hearing, offset: Math.round(offset * 100) / 100, part: !p.ended && p.length - p.time > 15, sound: { left: joined(left), right: joined(right), speed: slow.speed } });
        };
        node.port.onmessage = ({ data: [l, r] }) => { if (closing) return; waiting.push({ at: performance.now(), l, r }); tick(); };
        ready(finish);
        stream.getAudioTracks()[0].addEventListener("ended", finish);
        // Browsers slow the timers of a tab that isn't in front, but not the sound arriving, so both keep this going.
        const tick = () => {
          const t = p.time, at = performance.now();
          if (closing || at - ticked < 40) return;
          ticked = at;
          if (t !== last) { moved = at; last = t; moves.push(at); while (moves[0] < at - 3000) moves.shift(); p.speed !== speed && !taken && p.rate(speed); }
          const running = p.running && t > 0 && at - moved < 900;
          while (waiting.length && at - waiting[0].at > HOLD) {
            const w = waiting.shift();
            if (live(w)) keep(w.l, w.r);
          }
          // The player reports its time a little late, never early, so the largest difference is the closest.
          if (running && taken && seconds() < 20) offset = Math.max(offset, t - seconds() - (waiting.reduce((n, w) => n + w.l.length, 0) / FULL) * slow.speed);
          // Some videos stop on their last frame without saying that they ended.
          const over = p.ended || (taken && p.length && p.length - t < 1 && at - moved > 3000);
          if (over || seconds() > LONGEST - 5 || (chordsOnly && known.enough)) return finish();
          if (!taken && at - asked > 90_000) return reject(new Problem("The video didn't start playing. Reload the page and try again."));
          if (!looking && at - looked > 3000) {
            looking = true;
            hearing.sketch().then((s) => { if (s) known = { enough: known.enough, ...heardEnough(s.chords, s.upTo) }; }).catch(() => {}).finally(() => { looking = false; looked = performance.now(); });
          }
          onHeard({ ...known, seconds: seconds(), length: p.length, waiting: !running });
        };
        p.rate(speed);
        p.play();
        timer = setInterval(tick, 50);
      }, (e) => onError(e.message));
    });
    finished = true;
    return result;
  } finally {
    clearInterval(timer);
    if (!finished) hearing.stop();
    stream.getTracks().forEach((t) => t.stop());
    context.close().catch(() => {});
    player?.close();
  }
}
