// Hears a video while it plays in this tab, through the browser's own tab sharing. Nothing is downloaded from YouTube,
// and the sound is thrown away once the chords are worked out.
import { LONGEST, Problem } from "../analysis/audio.js";
import { youtubePlayer } from "./players.js";

const LEAST = 20; // seconds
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

/**
 * Plays the video from the start and records what the tab plays. Resolves to { blob, offset } when it ends or `enough()` is called,
 * where `offset` is the video's time at the start of the recording.
 */
export async function listen(stream, id, holder, { onStep, signal, ready }) {
  const type = ["audio/webm;codecs=opus", "audio/mp4"].find((t) => MediaRecorder.isTypeSupported(t));
  const recorder = new MediaRecorder(new MediaStream(stream.getAudioTracks()), { mimeType: type, audioBitsPerSecond: 192000 }), parts = [];
  let player = null, timer = 0;
  recorder.ondataavailable = (e) => parts.push(e.data);
  try {
    return await new Promise((resolve, reject) => {
      const stop = () => reject(new DOMException("Stopped", "AbortError"));
      if (signal.aborted) return stop();
      signal.addEventListener("abort", stop);
      const onError = (m) => reject(new Problem(m));
      youtubePlayer(id, holder, { onChange: () => {}, onError, controls: 0 }).then((p) => {
        if (signal.aborted) return p.close();
        player = p;
        let heard = 0, since = null, last = p.time, moved = 0, offset = -Infinity, asked = performance.now(), closing = false;
        const total = () => heard + (since === null ? 0 : (performance.now() - since) / 1000);
        const finish = () => {
          if (closing) return;
          if (total() < LEAST) return reject(new Problem("Too little of the video was heard. Let it play for at least 20 seconds."));
          closing = true;
          recorder.onstop = () => resolve({ blob: new Blob(parts, { type }), offset: Math.round(offset * 100) / 100 });
          recorder.stop();
        };
        ready(finish);
        stream.getAudioTracks()[0].addEventListener("ended", finish);
        p.play();
        timer = setInterval(() => {
          const t = p.time, at = performance.now();
          if (t !== last) { moved = at; last = t; }
          // An advert or a pause to load holds the video's own clock still. Recording waits for it, so the sound stays in step.
          const running = p.running && t > 0 && at - moved < 900;
          if (running && since === null) {
            try { if (recorder.state === "inactive") recorder.start(); else recorder.resume(); } catch { return reject(new Problem("The tab's sound could not be recorded. Reload the page and try again.")); }
            since = at;
          } else if (!running && since !== null) { heard = total(); since = null; recorder.pause(); }
          // The player reports its time a little late, never early, so the largest difference is the closest.
          if (since !== null && total() < 15) offset = Math.max(offset, t - total());
          if (p.ended || total() > LONGEST - 3) return finish();
          if (recorder.state === "inactive" && at - asked > 90_000) return reject(new Problem("The video didn't start playing. Reload the page and try again."));
          onStep(since === null ? "Waiting for the video to play" : "Listening to the video", p.length ? t / p.length : 0);
        }, 50);
      }, (e) => onError(e.message));
    });
  } finally {
    clearInterval(timer);
    if (recorder.state !== "inactive") recorder.stop();
    stream.getTracks().forEach((t) => t.stop());
    player?.close();
  }
}
