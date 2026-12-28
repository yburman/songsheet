// Hears a video while it plays in this tab, through the browser's own tab sharing. Nothing is downloaded from YouTube,
// and the sound is thrown away once the chords are worked out.
import { LONGEST, Problem, RATE } from "../analysis/audio.js";
import { SPAN, shiftAt } from "../analysis/drift.js";
import { heardEnough } from "../analysis/enough.js";
import { startHearing } from "../analysis/index.js";
import { youtubePlayer } from "./players.js";
import tap from "./tap.worklet.js?url";

const EXTRA = 1.2; // seconds heard before and after a stretch that is played again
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
 * Resolves to { hearing, offset, slid, part, sound }: the analysis to finish, the video's time at the start of what was heard, a function that
 * puts a time in the sound right when the video stalled on the way (see `retime` in chart.js),
 * whether the song was cut short, and the sound itself for finding the guitar.
 * `known` promises the song's own words (see startHearing), and `onLength(seconds, name)` tells how long the video is and, when the player knows, its { title, author }.
 * It stops by itself at the end of the video. When that played at double speed, the few parts the app is unsure of are then played once
 * more at normal speed: `onAgain({ nth, count, waiting })` tells how far that is. A song whose chords
 * get lost at double speed is started over at normal speed, after a call of `onSlower()`. With `chordsOnly` there are no words to miss, so it stops once the chords bring nothing new.
 */
export async function listen(stream, id, holder, { speed, language, known, chordsOnly, onLength, onHeard, onAgain, onSlower, signal, ready }) {
  const context = new AudioContext({ sampleRate: FULL });
  let hearing = startHearing({ language, known, signal }), player = null, timer = 0, finished = false;
  try {
    await context.audioWorklet.addModule(tap);
    if (signal.aborted) throw new DOMException("Stopped", "AbortError");
    const node = new AudioWorkletNode(context, "tap", { numberOfOutputs: 0 });
    context.createMediaStreamSource(new MediaStream(stream.getAudioTracks())).connect(node);
    await context.resume();
    const play = (speed) => new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => reject(new DOMException("Stopped", "AbortError")));
      const onError = (m) => reject(new Problem(m));
      youtubePlayer(id, holder, { onChange: () => {}, onError, controls: 0 }).then((p) => {
        if (signal.aborted) return p.close();
        player = p;
        p.mute(false); // YouTube may remember that a song was muted, and then there would be nothing to hear
        const left = [], right = [], halve = halver(), asked = performance.now();
        let waiting = [], rate = null, taken = 0, offset = -Infinity, last = p.time, moved = -Infinity, moves = [], closing = false;
        const drift = []; // the same difference as `offset`, for every 10 s of the song
        let again = null; // the stretch being played once more: { from, start, pieces, length, need, asked, done }
        let sofar = { chords: [], enough: false }, looking = false, looked = 0, ticked = 0;
        const seconds = () => (taken / FULL) * (rate ?? 1);
        const keep = (l, r) => {
          // The player settles on its speed once it plays, and may not offer the one we asked for.
          rate ??= p.speed;
          left.push(l); right.push(r);
          taken += l.length;
          const mono = new Float32Array(l.length);
          for (let i = 0; i < l.length; i++) mono[i] = (l[i] + r[i]) / 2;
          hearing.add(halve(mono), rate);
        };
        // An advert or a pause to load holds the video's own clock still. Sound from such moments is left out, so the rest stays in step.
        const live = (w) => moves.some((m) => m > w.at - 150 && m < w.at + 350);
        /** Plays each stretch at normal speed and hands over its sound. One that won't play is skipped, since its words were heard once already. */
        const playAgain = async (stretches) => {
          for (const [i, s] of stretches.entries()) {
            if (stopped) return;
            const shift = shiftAt(drift, s.from) ?? offset, from = Math.max(0, s.from + shift - EXTRA), need = s.to + shift + EXTRA - from, slim = halver();
            const tell = setInterval(() => onAgain({ nth: i + 1, count: stretches.length }), 250);
            p.rate(1);
            p.seek(from);
            p.play();
            const got = await new Promise((done) => { again = { from, need, pieces: [], length: 0, start: null, done }; setTimeout(done, 1000 * (need + 12)); });
            clearInterval(tell);
            again = null;
            if (got && !stopped) lates.push(hearing.correct(s, slim(joined(got.pieces)), got.start - shift));
          }
        };
        const lates = [];
        /**
         * Sound reaches us a moment after the player's clock, and that moment holds `rate` times as much song when it plays fast. So a part
         * played again at normal speed seems to come (rate - 1) such moments late, which tells how long they are.
         */
        const inTime = () => {
          const late = lates.sort((a, b) => a - b)[lates.length >> 1] ?? 0;
          return rate > 1 && late > 0 && late < 0.4 ? offset - (late * rate) / (rate - 1) : offset;
        };
        let stopped = false; // no more sound will come
        const finish = async () => {
          if (closing) return;
          for (const w of waiting) if (live(w)) keep(w.l, w.r);
          waiting = [];
          if (seconds() < LEAST) return reject(new Problem("Too little of the video was heard. Let it play for at least 20 seconds."));
          closing = true;
          onLength(p.length || seconds(), p.name); // nobody should wait for a length that never came
          const part = !p.ended && p.length - p.time > 15;
          p.pause();
          if (!part && !stopped) {
            onAgain({ nth: 0, count: 0 });
            try { await playAgain(await hearing.doubtful()); } catch (e) { console.warn("playing again", e); }
          }
          resolve({ hearing, offset: Math.round(inTime() * 100) / 100, slid: (t) => t + (shiftAt(drift, t) ?? offset) - offset, part, sound: { left: joined(left), right: joined(right), speed: rate } });
        };
        node.port.onmessage = ({ data: [l, r] }) => { if (again) return keepAgain(l, r); if (closing) return; waiting.push({ at: performance.now(), l, r }); tick(); };
        ready(finish);
        stream.getAudioTracks()[0].addEventListener("ended", () => { stopped = true; again?.done(); finish(); });
        /** Sound of a stretch played again. It counts from the moment the video is at the right place and moving at normal speed. */
        const keepAgain = (l, r) => {
          const t = p.time, a = again;
          if (a.start === null) {
            const moving = p.running && a.last !== undefined && t > a.last && t - a.last < 0.5;
            a.last = t;
            if (!moving || p.speed !== 1 || Math.abs(t - a.from) > 3) return;
            a.start = t;
          }
          const mono = new Float32Array(l.length);
          for (let i = 0; i < l.length; i++) mono[i] = (l[i] + r[i]) / 2;
          a.pieces.push(mono);
          a.length += l.length;
          if (a.length / FULL >= a.need - (a.start - a.from)) a.done(a);
        };
        // Browsers slow the timers of a tab that isn't in front, but not the sound arriving, so both keep this going.
        const tick = () => {
          const t = p.time, at = performance.now();
          if (t > 0 && p.length) onLength(p.length, p.name); // only the first time counts. An advert has a length too, but the player doesn't tell it.
          if (closing || at - ticked < 40) return;
          ticked = at;
          if (t !== last) { moved = at; last = t; moves.push(at); while (moves[0] < at - 3000) moves.shift(); p.speed !== speed && !taken && p.rate(speed); }
          const running = p.running && t > 0 && at - moved < 900;
          while (waiting.length && at - waiting[0].at > HOLD) {
            const w = waiting.shift();
            if (live(w)) keep(w.l, w.r);
          }
          // The player reports its time a little late, never early, so the largest difference is the closest.
          if (running && taken) {
            const ahead = t - seconds() - (waiting.reduce((n, w) => n + w.l.length, 0) / FULL) * rate, k = Math.floor(seconds() / SPAN);
            drift[k] = Math.max(drift[k] ?? -Infinity, ahead);
            if (seconds() < 20) offset = Math.max(offset, ahead);
          }
          // Some videos stop on their last frame without saying that they ended.
          const over = p.ended || (taken && p.length && p.length - t < 1 && at - moved > 3000);
          if (hearing.lost && !over) { closing = true; return resolve(null); }
          if (over || seconds() > LONGEST - 5 || (chordsOnly && sofar.enough)) return finish();
          if (!taken && at - asked > 90_000) return reject(new Problem("The video didn't start playing. Reload the page and try again."));
          if (!looking && at - looked > 3000) {
            looking = true;
            hearing.sketch().then((s) => { if (s) sofar = { enough: sofar.enough, ...heardEnough(s.chords, s.upTo) }; }).catch(() => {}).finally(() => { looking = false; looked = performance.now(); });
          }
          onHeard({ ...sofar, seconds: seconds(), length: p.length, waiting: !running });
        };
        p.rate(speed);
        p.play();
        timer = setInterval(tick, 50);
      }, (e) => onError(e.message));
    });
    let result = await play(speed);
    if (!result) { // this song's chords don't survive being played fast
      clearInterval(timer);
      hearing.stop();
      player.close();
      hearing = startHearing({ language, known, signal });
      onSlower();
      result = await play(1);
    }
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
