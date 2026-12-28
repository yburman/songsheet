// Two ways to play along, with the same controls: { play, pause, time, seek, paused, rate, close }. The two with sound also have { mute, muted }.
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
    mute: (on) => { audio.muted = on; }, get muted() { return audio.muted; },
    close: () => { audio.pause(); audio.removeAttribute("src"); URL.revokeObjectURL(url); },
  };
}

let api;
function loadApi() {
  api ??= new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = () => resolve(window.YT);
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.onerror = () => { api = null; s.remove(); reject(new Error("YouTube could not be reached.")); };
    document.head.append(s);
  });
  return api;
}

/** YouTube's official player, shown in `holder` and left untouched. */
export async function youtubePlayer(id, holder, { onChange, onError, controls = 1, start = 0 }) {
  const YT = await loadApi(), spot = document.createElement("div");
  holder.replaceChildren(spot);
  const player = await new Promise((resolve, reject) => {
    const p = new YT.Player(spot, {
      videoId: id, width: "100%", height: "100%", playerVars: { playsinline: 1, rel: 0, controls, ...(start >= 1 && { start: Math.floor(start) }) },
      events: {
        onReady: () => resolve(p), onStateChange: onChange,
        onError: ({ data }) => { const e = [101, 150].includes(data) ? "The owner of this video doesn't allow it to play on other sites." : "YouTube could not play this video."; reject(new Error(e)); onError(e); },
      },
    });
  });
  return {
    /** { title, author } of the video, or null: YouTube doesn't promise to tell. */
    get name() { const d = player.getVideoData?.(); return d?.title ? { title: d.title, author: d.author ?? "" } : null; },
    play: () => player.playVideo(), pause: () => player.pauseVideo(),
    get time() { return player.getCurrentTime() || 0; }, get length() { return player.getDuration() || 0; }, get speed() { return player.getPlaybackRate?.() || 1; }, get running() { return player.getPlayerState() === 1; }, get ended() { return player.getPlayerState() === 0; },
    get paused() { return ![1, 3].includes(player.getPlayerState()); },
    seek: (t) => player.seekTo(t, true), rate: (r) => player.setPlaybackRate(r),
    mute: (on) => (on ? player.mute() : player.unMute()), get muted() { return player.isMuted?.(); },
    close: () => { player.destroy(); holder.replaceChildren(); },
  };
}

/** No sound: keeps time so the page still follows along when the recording isn't on this device. `duration` is a function, since looked up words can change it. */
export function silentPlayer(duration, { onChange }) {
  let from = 0, since = null, speed = 1;
  const time = () => Math.min(duration(), from + (since === null ? 0 : ((performance.now() - since) / 1000) * speed));
  const move = (t, playing) => { from = t; since = playing ? performance.now() : null; onChange(); };
  return {
    play: () => move(time() >= duration() ? 0 : time(), true), pause: () => move(time(), false),
    get time() { return time(); }, get paused() { return since === null || time() >= duration(); },
    seek: (t) => move(t, since !== null), rate: (r) => { from = time(); if (since !== null) since = performance.now(); speed = r; },
    close: () => { since = null; },
  };
}

/**
 * Players report their time in steps, and YouTube's arrives late and uneven. This fills in the moments between,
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
