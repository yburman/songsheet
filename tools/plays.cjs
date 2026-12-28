// Finds out which videos in ask.json play on other sites, and how long they are, by loading each in YouTube's own player on the app's page: only the
// player knows. YouTube sometimes refuses a video that it allowed a minute before, so each is tried three times. Adds { id: seconds } to plays.json, with a
// minus when it was refused once or twice and 0 when it was refused every time. Run in the folder of complete.py: node tools/plays.cjs [seconds to spend]
const { chromium } = require("playwright"), fs = require("node:fs");
const seen = fs.existsSync("plays.json") ? JSON.parse(fs.readFileSync("plays.json")) : {}, ask = JSON.parse(fs.readFileSync("ask.json")).filter((id) => !(id in seen));
const left = [...ask, ...ask, ...ask], tries = {};
const until = Date.now() + 1000 * (process.argv[2] ?? 300);

const tryAll = (ids) => {
  const one = (id) => new Promise((done) => {
    const box = document.body.appendChild(document.createElement("div"));
    const end = (seconds) => { done([id, seconds]); setTimeout(() => { try { player.destroy(); } catch { /* gone */ } }, 50); };
    // Many refusals come only after play is pressed, so a video passes when it has been told to play and nothing was refused for 6 seconds.
    const player = new YT.Player(box, { videoId: id, events: { onReady: () => { player.mute(); player.playVideo(); setTimeout(() => end(player.getDuration() || null), 6000); }, onError: () => end(0) } });
    setTimeout(() => end(null), 20000);
  });
  const ready = window.YT?.Player ? Promise.resolve() : new Promise((go) => { window.onYouTubeIframeAPIReady = go; document.head.append(Object.assign(document.createElement("script"), { src: "https://www.youtube.com/iframe_api" })); });
  return ready.then(() => Promise.all(ids.map(one)));
};
(async () => {
  const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  await Promise.all([1, 2, 3].map(async () => {
    const page = await browser.newPage();
    await page.goto("https://yburman.github.io/songsheet/");
    while (left.length && Date.now() < until) for (const [id, seconds] of await page.evaluate(tryAll, left.splice(0, 6))) if (seconds !== null) (tries[id] ??= []).push(seconds);
  }));
  for (const [id, all] of Object.entries(tries)) if (all.length >= 3) seen[id] = all.every(Boolean) ? all[0] : -Math.max(...all) || 0;
  fs.writeFileSync("plays.json", JSON.stringify(seen));
  console.log(left.length, "left,", Object.values(seen).filter((s) => s > 0).length, "of", Object.keys(seen).length, "play every time");
  await browser.close();
})();
