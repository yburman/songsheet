// Two ways to play along, with the same controls: { play, pause, time, seek, paused, rate, close }.
export function filePlayer(blob, { onChange, onError }) {
  const audio = new Audio(), url = URL.createObjectURL(blob);
  audio.src = url;
  audio.preservesPitch = true;
  for (const e of ["play", "pause", "seeked", "ended"]) audio.addEventListener(e, onChange);
  audio.addEventListener("error", () => onError("This browser can't play that recording."));
  return {
    play: () => audio.play().catch(() => {}), pause: () => audio.pause(),
    get time() { return audio.currentTime; }, get paused() { return audio.paused; },
    seek: (t) => { audio.currentTime = t; }, rate: (r) => { audio.defaultPlaybackRate = audio.playbackRate = r; },
    close: () => { audio.pause(); audio.removeAttribute("src"); URL.revokeObjectURL(url); },
  };
}

/** No sound: keeps time so the page still follows along when the recording isn't on this device. */
export function silentPlayer(duration, { onChange }) {
  let from = 0, since = null, speed = 1;
  const time = () => Math.min(duration, from + (since === null ? 0 : ((performance.now() - since) / 1000) * speed));
  const move = (t, playing) => { from = t; since = playing ? performance.now() : null; onChange(); };
  return {
    play: () => move(time() >= duration ? 0 : time(), true), pause: () => move(time(), false),
    get time() { return time(); }, get paused() { return since === null || time() >= duration; },
    seek: (t) => move(t, since !== null), rate: (r) => { from = time(); if (since !== null) since = performance.now(); speed = r; },
    close: () => { since = null; },
  };
}

/**
 * Players report their time in steps. This fills in the moments between,
 * and eases small differences away, so whatever follows the music moves evenly.
 */
export function steady(player) {
  let base = 0, since = performance.now(), last = -1, pace = 1;
  return {
    get time() {
      const at = performance.now(), told = player.time;
      if (player.paused) { base = told; since = at; last = told; return told; }
      let t = base + ((at - since) / 1000) * pace;
      if (told !== last) {
        const off = told - t;
        t += Math.abs(off) > 0.35 ? off : off * 0.08;
        last = told;
        base = t; since = at;
      } else if (at - since > 700) return base + 0.7 * pace; // the player has stopped to load
      return t;
    },
    rate: (r) => { base += ((performance.now() - since) / 1000) * pace; since = performance.now(); pace = r; },
    jump: () => { last = -1; base = -9; },
  };
}
