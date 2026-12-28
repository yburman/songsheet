// The song page: chords over lyrics, strumming, capo, key and playback.
import { bookChart, chartOf, followSheet, hasChords, isTimed, layOut, LONGEST_LYRICS, roundWords, unfollow, withLyrics } from "../chart.js";
import { canSeparate } from "../analysis/index.js";
import { findKey } from "../analysis/chords.js";
import { isHebrew, LOOKED, rightPassages } from "../analysis/passages.js";
import * as library from "../data/library.js";
import { fetchRecording, news as arrivals, waiting } from "../data/recordings.js";
import { SITE } from "../data/lrclib.js";
import { bare, mayLook, missing } from "../data/realwords.js";
import { news as lessons } from "../data/spread.js";
import { unlearn } from "../learn.js";
import { canFlip, flip, LONGEST_PASTE, pastedChart, readPaste, readSheet, siteName } from "../songbook/pasted.js";
import { load, search, videosOf } from "../songbook/book.js";
import { videoId } from "../sources.js";
import { lengthsOf, pickVideo, searchKey, searchVideos } from "../data/youtube.js";
import { arrangeTab } from "../tab/arrange.js";
import { BARS } from "../tab/write.js";
import { capoOptions, chordName, fingerings, INTERVALS, keyName, same, shared, speller, voicings } from "../theory.js";
import { diagram } from "./diagram.js";
import { $, boxOpen, button, clock, closeBox, done, el, field, openBox, sureButton, svg } from "./dom.js";
import { dropGuitar, findGuitar, news, state as guitar } from "./guitar.js";
import { filePlayer, silentPlayer, steady, youtubePlayer } from "./players.js";
import { sendBox } from "./send.js";
import { pluckChord } from "./sound.js";
import { suggest } from "../analysis/suggest.js";
import { videoBox } from "./youtube.js";
import { drawTab, playLine, tabBox } from "./tab.js";

let song = null, chart = null, sheet = [], view = null, useRecording = null, removeSong = null;
let shown = [];       // the shape for each chord, or null where simplifying made it a repeat
let plan = [];        // what to finger for each chord, with easier stand-ins (see fingerings)
let marks = [];       // elements for each chord
let paced = false;    // whether the lines have times from the lyrics, though nothing was heard
let rows = [], loop = null;
let voiced = [], voicedRow = -1, voicedCount = 0; // the words of each row, and how many are lit in the row being sung
let live = { chord: -1, row: -1, slot: -1 };
let scrolledAt = 0, away = false; // when the reader last scrolled, and whether they may have left the line being played
let ours = 0, settled = 0;        // where we put the page, and when its contents last changed
let began = null, resting = 0, fingers = 0, handled = 0; // where the reader's scrolling began, the wait for it to end, fingers on the screen, and when they last moved the page
let aim = null, sent = 0, had = null; // the time the reader scrolled to, until the sound is there, when the sound was sent there, and `aim` before this scrolling
let drift = null;                 // where the page is and how fast it moves, more finely than the browser tells
let browsedAt = 0;                // when the reader last moved the row of chord shapes
let player = null, clockwork = null, made = null, audio = null, mode = "silent", speed = 1, opened = 0, wasPlaying = false;

export async function openSong(id, { addRecording, forget }) {
  const found = await library.get(id);
  if (!found) throw new Error("That song isn't on this device.");
  closeSong();
  const mine = ++opened;
  song = found;
  useRecording = addRecording;
  removeSong = forget;
  chart = song.chart;
  view = { capo: 0, shift: 0, ...chart.view, simple: true }; // every song opens simplified, with the original chords one tap away
  if (isTimed(chart) && !chart.book) chart.key = findKey(chart.chords); // how it is worked out got better since some songs were saved
  delete view.show; // every song opens on its chords, with the tab one tap away
  loop = null;
  looked = false;
  const sound = await library.getAudio(id).catch(() => null);
  if (mine !== opened) return;
  audio = sound;
  $("home").hidden = $("about").hidden = true;
  $("player").hidden = false;
  setSpeed(1);
  muted = false; // every song opens with its sound on
  head();
  relay();
  tab("chords");
  getting = null;
  picked = false;
  if (expected()) bring(); else usePlayer(best());
  chordsAt = 0;
  put(0);
  lookForPassages(song).then(() => lookForTimes(song)).then(() => lookForVideo(song)).then(() => lookForWords(song));
}

const CLOSE = 4; // seconds that a video may be longer or shorter than the recording whose chords it goes with
/** A song that came from the chord database before its chords had times gets the timed ones, unless the person wrote words for it. */
async function lookForTimes(mine) {
  const { book, lyrics, lyricsFrom, tab: own, learned } = chart;
  if (mine !== song || audio || !book?.others || isTimed(chart) || (lyrics.trim() && !lyricsFrom) || learned) return;
  try {
    const [top] = await search(song.title, song.artist);
    if (!top?.sure || !top.real) return;
    const next = chartOf(top, await load(top));
    if (mine !== song) return;
    song.youtube = null; // it was found by name alone, and may be another recording
    chart = { ...next, ...(own && { tab: own }) };
    Object.assign(view, { capo: 0, shift: 0 });
    delete view.swaps;
    head();
    await usePlayer("silent");
    steadily(relay);
    saveSoon();
  } catch (e) { console.warn("looking for times", e); } // tried again next time
}

/** Songs from the chord database get their video when they are opened: from the database, or else from YouTube's search when that is set up. */
async function lookForVideo(mine) {
  const real = chart.book?.real;
  if (mine !== song || song.youtube || audio || (isTimed(chart) && !real) || !chart.book || chart.book.text || chart.videoless) return;
  try {
    const dead = chart.dead ?? [], good = (id) => !dead.includes(id), { title, artist } = song;
    let id = (await videosOf(title, artist)).find(good);
    if (!id && searchKey()) {
      let found = (await searchVideos([title, artist].filter(Boolean).join(" "))).filter((v) => good(v.id));
      if (real && found.length) { const long = await lengthsOf(found.map((v) => v.id)); found = found.filter((v) => Math.abs((long[v.id] ?? 0) - chart.duration) <= CLOSE); }
      id = pickVideo(found, song)?.id;
    }
    if (id && mine === song && !song.youtube) { chart.found = true; useVideo(id); }
  } catch (e) { console.warn("looking for a video", e); } // tried again next time
}
/** Play the song through this video from now on. */
function useVideo(id) {
  song.youtube = id;
  chart.offset = 0;
  delete chart.videoless;
  saveSoon();
  if ((player?.paused ?? true) && !audio && !getting) { delete view.sound; usePlayer("video"); }
}
const chooseVideo = () => videoBox(song, (id) => { picked = false; delete chart.found; useVideo(id); });
/** A video that the app found can't play here, as its owner may have it: try the next one. */
async function videoFailed(why) {
  const mine = song;
  chart.dead = [...(chart.dead ?? []), song.youtube];
  delete chart.found;
  song.youtube = null;
  saveSoon();
  await usePlayer("silent");
  await lookForVideo(mine);
  if (mine === song && !song.youtube) note(why, button("inline", "Find another video", chooseVideo));
}
/** The times come with the lyrics, so a video of another length may not go with them. */
function checkFit() {
  const real = chart.book?.real;
  if (!(paced || real) || mode !== "video" || chart.offset || lining || !player?.length) return;
  if (Math.abs(player.length - chart.duration) > (real ? CLOSE : 5)) note(`This video isn't as long as the recording the ${real ? "chords" : "lyrics"} were timed on, so the lines may be off.`, button("inline", "Line them up", () => { lining = true; drawSource(); }));
}

/** Songs saved without a name or with misheard words get their real ones when they are opened. */
async function lookForWords(mine) {
  if (mine !== song) return;
  const wordless = bare({ chart });
  try {
    const found = await missing({ ...song, chart }, videoLength);
    if (mine !== song || (wordless && !bare({ chart }))) return; // they pasted some in the meantime
    if (!found) { if (wordless) { looked = true; relay(); } return; }
    if (found.title) Object.assign(song, { title: found.title, artist: found.artist });
    if (found.lyrics !== undefined) chart.looked = true;
    if (found.lyrics) chart = { ...(wordless && !isTimed(chart) ? withLyrics(chart, found.lyrics, found.seconds) : { ...chart, lyrics: found.lyrics }), lyricsFrom: SITE };
    names();
    if (found.lyrics) { lengths(); steadily(relay); }
    saveSoon();
  } catch (e) { console.warn("looking up words", e); } // tried again next time
}
/** How long the song's video is, or 0 when there is none or it doesn't say within a few seconds. */
async function videoLength() {
  const mine = song;
  for (let i = 0; i < 12 && song === mine && mine.youtube && ["video", "silent"].includes(mode); i++) {
    if (mode === "video" && player?.length) return player.length;
    await new Promise((go) => setTimeout(go, 200));
  }
  return 0;
}

/** Hebrew songs heard before the app knew the prayer book get their prayers and verses put right when they are opened. */
async function lookForPassages(mine) {
  // Songs without any prayer in them have nothing more to find.
  if (chart.passages === 0 || (chart.passages !== undefined && chart.passagesBy === LOOKED) || chart.learned?.words || !chart.heard.length || !isHebrew(chart.heard)) return;
  try {
    const { words, found } = await rightPassages(chart.heard);
    if (mine !== song || chart.learned?.words) return;
    Object.assign(chart, { passages: found, passagesBy: LOOKED });
    if (found) { chart.heard = roundWords(words); steadily(relay); }
    saveSoon();
  } catch (e) { console.warn("texts", e); } // tried again next time
}

/** Another song taught this one something while it was open. */
lessons.addEventListener("learned", ({ song: { id, chart: c } }) => {
  if (song?.id !== id) return;
  const { learned, raw, book, ...rest } = chart, typed = chart.lyrics.trim() && !learned?.lyrics; // typed a moment ago, and not saved yet
  chart = { ...rest, heard: c.heard, chords: c.chords, ...(c.book && { book: c.book }), ...(c.raw && { raw: c.raw }), ...(c.learned && { learned: c.learned }), ...(!typed && { lyrics: c.lyrics }) };
  steadily(relay);
});

export function closeSong() {
  opened++;
  stage(false);
  preview.stop();
  saveNow();
  player?.close();
  player = song = null;
  began = null;
  dock(false);
  $("player").hidden = true;
  playing(false);
}

/* ---------- Saving ---------- */

let saving = 0;
function saveSoon() { clearTimeout(saving); saving = setTimeout(saveNow, 1200); }
async function saveNow() {
  if (!saving || !song) return;
  clearTimeout(saving);
  saving = 0;
  const { id } = song, next = { ...song, chart: { ...chart, view: { ...view } } };
  try {
    if (await library.get(id)) await library.save(next); // not if another tab removed it
  } catch (e) { note(e.message); }
}
addEventListener("pagehide", saveNow);
document.addEventListener("visibilitychange", () => { if (document.hidden) saveNow(); }); // phones may close a page in the background without another word

/* ---------- Drawing ---------- */

function names() {
  $("title").textContent = song.title;
  $("by").textContent = [song.artist, isTimed(chart) && chart.bpm > 0 && `${Math.round(chart.bpm)} bpm`].filter(Boolean).join(", ");
}
function head() {
  document.title = `${song.title} ${hasChords(chart) ? "chords" : "tab"}`;
  names();
  lengths();
  $("seek").value = 0;
}
function lengths() { $("total").textContent = clock(chart.duration); $("seek").max = chart.duration; }

function note(text, act) { $("note").replaceChildren(text, ...(act ? [" ", act] : [])); $("note").hidden = !text; }

const WEAK = {
  "whisper-base": "A small lyrics model wrote down these words, so expect many mistakes. Add the song on a computer with 8 GB of memory or more to use a stronger one, or paste the lyrics.",
  "whisper-small": "The best lyrics model for this language could not be loaded, so a weaker one wrote down these words. Add the song again to retry, or paste the lyrics.",
};

let looked = false; // whether this song's words were looked for and not found
/** Whether the lines have times, so the page can follow the music and the music the page. */
const lined = () => isTimed(chart) || paced;
function drawTrack() { $("track").hidden = $("loop").hidden = !lined(); $("pulse").hidden = !isTimed(chart) || !chart.beats.length; }

/** Work out the rows again after the lyrics change. */
function relay() {
  const { rows: r, timing } = layOut(chart);
  sheet = r;
  paced = timing === "paced";
  drawTrack();
  drawOrigin();
  const real = chart.book?.real, quiet = mayLook() && !looked && bare({ chart }) ? "Looking for the lyrics…" : "No lyrics were found for this song.";
  note(real ? (timing === "none" ? quiet : "") : timing === "none" ? (chart.wordsFailed ? "The lyrics model could not be loaded, so here are the chords in order. You can paste the lyrics instead."
      : "No words were heard in this song, so here are the chords in order. You can paste the lyrics.")
    : timing === "hand" ? (chart.lyrics.trim() ? "Which word each chord sits on is a guess. Verses and choruses are matched to the chart, and chords are spread out evenly." : quiet)
    : timing === "paced" ? "The lines follow the song, but nobody timed the chords. They are only spread out over the lines, so many sit in the wrong place. Add a recording and the app will time them by listening."
    : timing === "pasted" && canFlip(chart.book.text) ? "Sites write chords over Hebrew in different directions. If the order looks backwards, turn it around."
    : timing === "words" && WEAK[chart.model] && !chart.lyrics.trim() && !chart.learned?.words ? WEAK[chart.model]
    : timing === "rough" ? "These lyrics could not be matched to the singing, so chords may sit over the wrong words."
      : timing === "lines" ? "Lines are placed by their time stamps. Within a line, the chord positions are estimates." : "", timing === "pasted" && canFlip(chart.book.text) ? button("inline", "Turn the chords around", () => { rewrite(flip(chart.book.text)); relay(); saveSoon(); }) : (timing === "hand" || (real && timing === "none")) && !chart.lyrics.trim() && (looked || !mayLook() || !bare({ chart })) && button("inline", "Paste them", editBox));
  render();
  checkFit();
}

/** Lay out a copied sheet again after its text changed, keeping the reader's own settings. */
function rewrite(text) {
  const { book, offset, tab: own } = chart, next = pastedChart(text, { ...book, site: book.source });
  if (next.view.capo !== pastedChart(book.text).view.capo) view.capo = next.view.capo;
  chart = { ...next, offset, ...(own && { tab: own }) };
}

/** Says where the chords came from, and how far to trust them. */
function drawOrigin() {
  drawLearned();
  const { book } = chart, timed = isTimed(chart), kids = [], more = [];
  const was = $("origin").querySelector("details")?.open;
  if (!hasChords(chart)) return $("origin").replaceChildren();
  if (!timed && book.text) {
    kids.push(el("b", "", `Copied from ${book.source === "website" ? "a website" : siteName(book.source)}, not checked.`), " The page shows what you pasted. You can correct it under Edit song.");
    if (book.link) kids.push(" ", Object.assign(el("a", "inline", "Open the original page"), { href: book.link, target: "_blank", rel: "noopener" }));
  } else if (!timed) {
    kids.push(el("b", "", "From the chord database, not verified."), ` Written by people for “${book.title}” by ${book.artist}. ${book.checked ? "Its key matches the real recording, so it is probably the right song, but single chords can be wrong." : "Its key doesn't match the real recording, so it may be written for a capo, or belong to another song."}`);
    const n = book.others?.versions.length ?? 1;
    if (chart.lyricsFrom && chart.lyrics.trim()) more.push(` The words come from ${chart.lyricsFrom}, where people write lyrics down.${paced ? ` Their times fit a recording of ${clock(chart.duration)}. If your video or recording starts earlier or later, use “Line up” in the options.` : ""}`);
    if (n > 1) {
      kids.push(" ", button("inline", `Version ${book.others.pick + 1} of ${n}: show next`, () => {
        const next = bookChart(book, book.others.versions, (book.others.pick + 1) % n, chart.lyrics, paced ? chart.duration : 0);
        chart = { ...next, book: { ...next.book, ...(book.tempo && { tempo: book.tempo, meter: book.meter }) }, offset: chart.offset, ...(chart.looked && { looked: true }), ...(chart.lyricsFrom && { lyricsFrom: chart.lyricsFrom }), ...(chart.tab && { tab: chart.tab }), ...(chart.learned && { learned: chart.learned }) };
        head();
        relay();
        saveSoon();
      }));
    }
  } else {
    if (chart.passages) more.push(" Some of the words were recognized as a prayer or a Bible passage, so they were written from the text.");
    if (chart.lyricsFrom) more.push(chart.lyrics.trim() ? ` The words come from ${chart.lyricsFrom}, where people write lyrics down, and AI found when each one is sung.` : ` Words that sounded like the lyrics on ${chart.lyricsFrom} were written from there.`);
    if (chart.model === "cohere") more.push(" This browser could not run the strongest lyrics model, so a smaller one wrote down the words and may have made more mistakes. The strongest one needs Chrome or Edge on a computer with a recent graphics chip.");
    if (chart.part) more.push(` Only the first ${clock(chart.duration)} of this song was heard. Add it again and keep listening to get the rest.`);
  }
  if (timed && book?.real) {
    const { by, sung } = book.real;
    kids.push(el("b", "", "Chords timed by musicians."), ` Researchers listened to this recording and wrote down each chord when it is played (${by}). Two experts can still hear a chord differently.`,
      chart.lyrics.trim() ? (chart.lyricsFrom ? ` The words come from ${chart.lyricsFrom}. Their recording is as long as this one${sung ? ", and they are sung where the researchers heard singing" : ""}.` : "") + " Each line has its real time. Within a line, when each word is sung is an estimate." : "");
  } else if (timed && book?.agree) kids.push(el("b", "", book.site ? `Heard by AI, checked against the chords from ${siteName(book.site)}.` : "Heard by AI, checked against the chord database."), ` ${Math.round(book.agree * 100)}% of the chords agree with a chart people wrote for “${book.title}”. The timing, and any other chords, are the AI's estimate.`);
  else if (timed && chart.guided) {
    const { up, sure } = chart.guided, off = Math.abs(up), far = `${off} half step${off > 1 ? "s" : ""} ${up > 0 ? "higher" : "lower"}`;
    kids.push(el("b", "", "Chords from the chart you pasted, not checked."), " AI found when each one is played. Where your chart leaves something out, such as a solo, the chords are the ones it heard.");
    if (!sure) kids.push(" The words in your chart don't match what was heard very well, so check that it is for this song.");
    if (up) kids.push(` The recording is ${far} than your chart. `, view.shift === -up
      ? button("inline", "Play in the recording's key", () => { change({ shift: 0, capo: 0 }); drawOrigin(); }) : button("inline", "Play in your chart's key", () => { change({ shift: -up, capo: readSheet(chart.guided.text).capo }); drawOrigin(); }));
    kids.push(" ", button("inline", "Go back to the chords AI heard", () => { use(unfollow(chart)); }));
  } else if (timed) kids.push(el("b", "", "Heard by AI, so expect some mistakes."), book ? " The chord database has a chart under this name, but it doesn't fit your recording, so it wasn't used." : "");
  const box = el("details", "", el("summary", "", kids.shift().textContent.replace(/\.$/, "")), el("p", "", ...kids, ...more));
  box.open = !!was;
  $("origin").replaceChildren(box);
}

/** Shows another version of the chart, with its own settings. */
function use(next) {
  const { sound, simple } = view;
  chart = next;
  view = { capo: 0, shift: 0, ...next.view, simple, ...(sound && { sound }) };
  loop = null;
  head();
  steadily(relay);
  saveSoon();
}

/** Says what came from the person's other songs, and offers to go without it. */
function drawLearned() {
  const { words, lyrics, chords } = chart.learned ?? {}, from = (x) => (x.title === song.title ? "your other copy of this song" : `your song “${x.title}”`);
  const text = [words && !chart.lyrics.trim() && `Recognized from ${from(words)}, so the words that match were written from it.`, lyrics && `The lyrics come from ${from(lyrics)}.`,
    chords && `The chord names were filled in from ${from(chords)}.`].filter(Boolean).join(" ");
  $("learned").hidden = !text;
  $("learned").replaceChildren(text, " ", button("inline", lyrics ? "Remove them" : "Use only what was heard", () => { chart = unlearn(chart); steadily(relay); saveSoon(); }));
}

const bend = () => view.capo - view.shift; // how far shapes sit below the recorded chords
const name = (s) => chordName(s, speller(chart.key, bend()));
const sounding = () => keyName(chart.key, -view.shift);
const shortKey = (k) => k.replace(" major", "").replace(" minor", "m");

function render() {
  let last = null;
  plan = fingerings(chart.chords, bend(), view.simple, view.swaps);
  shown = plan.map(({ s }) => {
    if (same(s, last)) return null;
    return (last = s);
  });
  drawCapo();
  $("key").textContent = `Key ${shortKey(sounding())}`;
  $("key").classList.toggle("on", !!view.shift);
  $("simple").setAttribute("aria-pressed", view.simple);
  $("full").setAttribute("aria-pressed", !view.simple);
  $("shift-note").hidden = !view.capo && !view.shift;
  $("shift-note").textContent = [
    view.capo && `Capo on fret ${view.capo}: play ${keyName(chart.key, bend())} shapes, and it sounds in ${sounding()}.`,
    view.shift && isTimed(chart) && `The recording is still in ${keyName(chart.key)}, so these chords won't match it.`,
  ].filter(Boolean).join(" ");
  drawShapes();
  drawSheet();
  drawStrum();
  arrange();
  live = { chord: -1, row: -1, slot: -1 };
  voicedRow = -1;
  counted = "";
  tick();
}

/** A song with both opens on its chords. The tab can be shown beside them or alone. `fresh` is false when only what to show has changed. */
function arrange(fresh = true) {
  if (fresh) made = null;
  if (fresh && chart.tabs && !chart.tab && isTimed(chart)) {
    const tab = arrangeTab(chart, (i) => voicings(plan[i].s, view.simple)[0], (i) => name(plan[i].s));
    if (tab?.text) made = { source: "made", ...tab };
  }
  const tab = chart.tab ?? made, both = hasChords(chart) && !!tab;
  const show = both ? view.show ?? "chords" : tab ? "tab" : "chords";
  $("tab-chords").textContent = both ? "Chords & Tab" : tab ? "Tab" : "Chords";
  $("tab-strum").hidden = !hasChords(chart);
  $("add-tab").hidden = !!tab;
  $("show").hidden = !both;
  for (const b of $("show").children) b.setAttribute("aria-pressed", b.dataset.show === show);
  $("pane-chords").hidden = show === "tab";
  $("pane-tab").hidden = show === "chords";
  $("tools").hidden = show === "tab";
  $("player").classList.toggle("both", show === "both");
  $("pane-tab").scrollTop = 0;
  measure();
  drawTab(tab, view.capo || view.shift);
  drawGuitar();
}
/** Tells the tab's own pane, the boxes and the video how much room the bars leave. */
const narrow = matchMedia("(max-width: 640px)"), flat = matchMedia("(max-height: 480px)"), sizes = {};
let clear = 0; // how far down the video reaches on a phone, where it is over the words
function measure() {
  for (const [n, tag] of [["head", "header"], ["foot", "footer"]]) {
    const size = document.querySelector(`#player ${tag}`).offsetHeight;
    if (sizes[n] !== size) document.documentElement.style.setProperty(`--${n}`, `${sizes[n] = size}px`); // setting it restyles everything
  }
  clear = mode === "video" && narrow.matches && !flat.matches && corner().startsWith("top") ? $("video").offsetHeight : 0;
}
addEventListener("resize", () => { if (song) { foldPanel(); measure(); } });
/** The height on the screen of the line being played: a little above the middle, and below a video at the top. */
const eye = () => Math.max(innerHeight * 0.38, clear && clear + 80);

/* ---------- The video's place ---------- */

const CORNER = "lyricord-corner", CORNERS = ["top right", "bottom right", "bottom left", "top left"];
let placed = null;
try { placed = CORNERS.find((c) => c === localStorage.getItem(CORNER)) ?? null; } catch { /* no storage: it starts at the top each time */ }
/** Until someone moves it, the video sits at the top, over words already sung, on the side where lines end. */
const corner = () => placed ?? (rows.some((r) => r.dir === "rtl") ? "top left" : "top right");
function dock(on) {
  $("video").hidden = !on;
  $("player").classList.toggle("video", on);
  document.documentElement.classList.toggle("docked", on);
  document.documentElement.dataset.corner = corner();
}
function moveVideo(to) {
  placed = to;
  try { localStorage.setItem(CORNER, to); } catch { /* it just won't be remembered */ }
  steadily(() => { dock(mode === "video"); measure(); });
}
{
  const box = $("video"), grip = $("grip");
  let from = null, moved = false;
  grip.addEventListener("pointerdown", (e) => {
    if (!e.isPrimary || e.button) return;
    const { left, top, width, height } = box.getBoundingClientRect();
    from = { x: e.clientX, y: e.clientY, left, top, width, height };
    moved = false;
    grip.setPointerCapture(e.pointerId);
  });
  grip.addEventListener("pointermove", (e) => {
    if (!from) return;
    const x = e.clientX - from.x, y = e.clientY - from.y;
    if (!moved && Math.hypot(x, y) < 8) return;
    moved = true;
    box.classList.add("held");
    // It never leaves the screen, not even while it is dragged.
    box.style.left = `${Math.max(0, Math.min(document.documentElement.clientWidth - from.width, from.left + x))}px`;
    box.style.top = `${Math.max(0, Math.min(innerHeight - from.height, from.top + y))}px`;
  });
  const drop = () => {
    if (!from) return;
    from = null;
    if (!moved) return;
    const { left, top, width, height } = box.getBoundingClientRect();
    box.classList.remove("held");
    void box.offsetWidth; // so it glides from here to its corner
    box.style.left = box.style.top = "";
    moveVideo(`${top + height / 2 < innerHeight / 2 ? "top" : "bottom"} ${left + width / 2 < innerWidth / 2 ? "left" : "right"}`);
  };
  grip.addEventListener("pointerup", drop);
  grip.addEventListener("pointercancel", drop);
  grip.onclick = () => { if (moved) moved = false; else moveVideo(CORNERS[(CORNERS.indexOf(corner()) + 1) % 4]); };
}

/* ---------- Lowering the panel ---------- */

const PANEL = "lyricord-panel";
let wish = null; // "up" or "down" once someone moved the panel. Until then a phone lowers it while the chords play.
try { wish = localStorage.getItem(PANEL); } catch { /* no storage: it moves by itself */ }
function foldPanel() {
  const asks = $("source").classList.contains("need") && !$("source").hidden; // the panel holds buttons that are needed now
  const low = !asks && (wish ? wish === "down" : wasPlaying && (narrow.matches || flat.matches) && !$("view-chords").hidden);
  $("fold").hidden = asks;
  $("player").classList.toggle("low", low);
  $("fold").setAttribute("aria-label", low ? "Raise the panel" : "Lower the panel");
  $("fold").setAttribute("aria-expanded", !low);
}
function movePanel(down) {
  const foot = document.querySelector("#player footer"), was = foot.offsetHeight;
  if ($("fold").hidden || $("player").classList.contains("low") === down) return;
  wish = down ? "down" : "up";
  try { localStorage.setItem(PANEL, wish); } catch { /* it just won't be remembered */ }
  foldPanel();
  measure();
  if (!down && !matchMedia("(prefers-reduced-motion: reduce)").matches) foot.animate([{ translate: `0 ${foot.offsetHeight - was}px` }, { translate: "0 0" }], { duration: 200, easing: "ease-out" });
}
$("fold").onclick = () => movePanel(!$("player").classList.contains("low"));
// It can also be swiped, from anywhere on it but the slider.
{
  const foot = document.querySelector("#player footer");
  let from = null, swiped = false;
  foot.addEventListener("pointerdown", (e) => { swiped = false; from = e.isPrimary && e.target !== $("seek") ? { x: e.clientX, y: e.clientY } : null; });
  addEventListener("pointermove", (e) => {
    if (!from || !e.isPrimary) return;
    const y = e.clientY - from.y;
    if (Math.abs(y) < 24 || Math.abs(y) < Math.abs(e.clientX - from.x)) return;
    from = null;
    swiped = true;
    movePanel(y > 0);
  });
  for (const e of ["pointerup", "pointercancel"]) addEventListener(e, () => { from = null; });
  foot.addEventListener("click", (e) => { if (swiped) { swiped = false; e.preventDefault(); e.stopPropagation(); } }, true); // the end of a swipe is not a press
}

/** How the search for the guitar is going, above the tab. */
function drawGuitar() {
  const now = song && guitar.get(song.id);
  $("tab-work").hidden = !now;
  if (now) $("tab-work").textContent = now.over ?? `${now.step}, ${Math.round(now.f * 100)}%.${now.slow ? " This computer has no fast graphics for it, so it takes several minutes." : ""} You can keep playing.`;
}
news.addEventListener("change", drawGuitar);
news.addEventListener("found", async ({ id }) => {
  if (song?.id !== id) return;
  const { chart: { tab, strum } } = await library.get(id);
  if (song?.id !== id) return;
  chart = { ...chart, tab, strum };
  steadily(render);
});
function changeTab(tab) {
  const { tab: _, tabs, ...rest } = chart;
  chart = tab ? { ...rest, ...(tabs && { tabs }), tab } : rest; // removing it also ends the wish for one
  if (tab && !_) view.show = "both";
  if (song && tab) guitar.delete(song.id); else if (song) dropGuitar(song.id);
  steadily(render);
  saveSoon();
}
/** Tabs are only made for songs whose reader asked for one, here or when adding the song. */
function getTab(listen) {
  if (!chart.tab && !chart.tabs) {
    chart.tabs = true;
    view.show = "both";
    steadily(render);
    saveSoon();
  }
  if (listen) findGuitar(song.id, audio);
}
function openTab() {
  const listen = !!audio && isTimed(chart) && canSeparate() && !guitar.get(song.id)?.step, arrange = isTimed(chart) && !chart.tab && !chart.tabs;
  tabBox({ tab: chart.tab, shown: !!(chart.tab ?? made), only: !hasChords(chart), arrange, listen, get: () => getTab(listen) }, changeTab);
}
$("add-tab").onclick = $("edit-tab").onclick = openTab;
for (const b of $("show").children) b.onclick = () => { view.show = b.dataset.show; steadily(() => arrange(false)); tick(); saveSoon(); };

function change(next) { Object.assign(view, next); steadily(render); saveSoon(); }

function drawShapes() {
  const seen = [];
  shown.forEach((s) => { if (s && !seen.some((o) => same(o, s))) seen.push(s); });
  $("shapes").replaceChildren(...seen.map((s) => {
    const b = button("shape", name(s), () => chordBox(s));
    b.append(diagram(voicings(s, view.simple)[0]));
    const { offer, instead, only } = standIns(s);
    if (offer) b.append(el("small", "", `or ${name(offer)}`));
    else if (only) b.append(el("small", "", `for ${name(instead[0].was)}`));
    b.shape = s;
    return b;
  }));
}

/** The easier chord on offer for a shape, and the chords it already stands in for, each with its name in the recording. */
function standIns(s) {
  const here = plan.flatMap((p, i) => (same(p.s, s) ? [{ was: p.instead, offer: p.easier, recorded: chordName(chart.chords[i]) }] : []));
  const instead = here.filter((h, i) => h.was && here.findIndex((o) => o.was && o.recorded === h.recorded) === i), offered = here.find((h) => h.offer);
  const only = here.every((h) => h.was); // false when the song also has this chord itself
  return { offer: offered?.offer, recorded: offered?.recorded, instead, only };
}

function chordTag(i) {
  const s = shown[i];
  if (!s) return null;
  const b = button("chord", name(s), (e) => { e.stopPropagation(); chordBox(s); });
  b.dir = "ltr";
  return (marks[i] = b);
}

function drawSheet() {
  marks = [];
  const tags = (list) => list.map(chordTag).filter(Boolean), sung = sheet.some((r) => r.type === "lyric");
  const toLeft = (words) => /[\u0590-\u08ff]/.test(words.map((w) => w.w).join("")), sungRows = sheet.filter((r) => r.type === "lyric");
  const usual = sungRows.filter((r) => toLeft(r.words)).length > sungRows.length / 2 ? "rtl" : "ltr"; // chords between the lines run the same way as the lines
  rows = sheet.map((r, i) => {
    const row = el("div", "row");
    if (r.type === "inst") {
      row.classList.add("inst");
      row.dir = usual;
      const t = tags(r.tail);
      if (!t.length) row.hidden = true;
      if (r.name) row.append(el("small", "", r.name));
      else if (r.name === undefined && sung && sheet[i - 1]?.type !== "inst") row.append(el("small", "", i ? "Instrumental" : "Intro"));
      row.append(...t);
    } else {
      row.dir = toLeft(r.words) ? "rtl" : "ltr";
      const chorded = r.words.some((w) => w.c.some((c) => shown[c])) || r.tail.some((c) => shown[c]);
      const above = r.words.map((w) => tags(w.c));
      for (let k = 0; k < r.words.length; k++) {
        const word = el("span", "word", el("span", "", r.words[k].w));
        if (!chorded) { row.append(word); continue; }
        const over = el("span", "over", ...above[k]), group = el("span", "group", over, word);
        // A chord may reach over the next word when that has none of its own, so that a wide chord doesn't tear the line apart.
        if (above[k].length && above[k + 1]?.length === 0) group.append(el("span", "word", el("span", "", r.words[++k].w)));
        row.append(group);
      }
      const t = tags(r.tail);
      if (t.length) row.append(el("span", "tail", ...t));
    }
    if (lined()) row.onclick = () => { seek(r.start); rejoin(); tick(); };
    return row;
  });
  voiced = rows.map((row) => [...row.querySelectorAll(".word")]);
  // Sung sections get their name on a line of its own.
  $("sheet").replaceChildren(...rows.flatMap((row, i) => (sheet[i].name && sheet[i].type === "lyric" ? [el("p", "section", sheet[i].name), row] : [row])));
  showLoop();
}

/* ---------- Boxes: capo, key, chord, song details ---------- */

const LAST_FRET = 11;
/** Minus, the fret, plus. Tapping the fret shows the easiest positions. */
function capoStepper() {
  const step = (by, sign, label) => { const b = button("step", sign, () => change({ capo: Math.max(0, Math.min(LAST_FRET, view.capo + by)) })); b.setAttribute("aria-label", label); return b; };
  const fret = button("fret", "", capoBox), box = el("div", "stepper", step(-1, "−", "Capo down a fret"), fret, step(1, "+", "Capo up a fret"));
  fret.setAttribute("aria-haspopup", "dialog");
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", "Capo");
  return box;
}
/** Every capo button on the page shows the same fret: the one in the bar and the one in the options. */
function drawCapo() {
  for (const box of document.querySelectorAll(".stepper")) {
    const [down, fret, up] = box.children;
    fret.textContent = view.capo ? `Capo ${view.capo}` : "No capo";
    box.classList.toggle("on", !!view.capo);
    down.disabled = view.capo <= 0;
    up.disabled = view.capo >= LAST_FRET;
  }
}

function capoBox() {
  const { capo } = view, options = capoOptions(chart.chords, view.simple, { shift: view.shift, swaps: view.swaps }).slice(0, 3);
  const ties = options.filter((o) => o.close).length;
  const list = el("div", "capos", ...options.map((o, i) => {
    const names = o.shapes.slice(0, 6).map((s) => chordName(s, speller(chart.key, o.capo - view.shift))), more = o.shapes.length - names.length;
    const b = button("", "", () => { change({ capo: o.capo }); capoBox(); $("box").querySelectorAll(".capos button")[i].focus(); });
    const verdict = !o.close ? "" : ties > 1 ? "About equally easy" : "Easiest";
    b.append(el("b", "", o.capo ? `Capo ${o.capo}` : "No capo"), el("span", "", names.join("  ") + (more ? ` +${more}` : "")),
      el("small", "", [verdict, o.barres ? `${o.barres} barre chord${o.barres > 1 ? "s" : ""}` : "no barre chords"].filter(Boolean).join(", ")));
    b.setAttribute("aria-pressed", o.capo === capo);
    return b;
  }));
  openBox(el("h2", "", "Easiest capo positions"), el("p", "", `The chords change to match, and the song still sounds in ${sounding()}.`), list, done());
}

function keyBox() {
  const keys = el("div", "keys");
  for (let shift = -5; shift <= 6; shift++) {
    const b = button("", shortKey(keyName(chart.key, -shift)), () => { change({ shift }); keyBox(); });
    b.append(el("small", "", shift ? `${shift > 0 ? "+" : "−"}${Math.abs(shift)}` : "original"));
    b.setAttribute("aria-pressed", shift === view.shift);
    keys.append(b);
  }
  openBox(el("h2", "", `Key of ${sounding()}`), el("p", "", "Move the whole song up or down to suit your voice. Numbers are half steps from the recording."), keys, done());
}

function chordBox(s) {
  const ways = el("div", "ways", ...voicings(s, view.simple).map((v, i) => {
    const b = button("", "", () => pluckChord(v, view.capo));
    b.append(diagram(v), i ? "Another way" : "Easiest way");
    b.setAttribute("aria-label", `Hear ${name(s)}, version ${i + 1}`);
    return b;
  }));
  const { offer, recorded, instead, only } = standIns(s), swaps = view.swaps ?? [], more = [];
  if (offer) {
    const v = voicings(offer)[0], hear = button("", "", () => pluckChord(v, view.capo));
    hear.append(diagram(v), name(offer));
    hear.setAttribute("aria-label", `Hear ${name(offer)}`);
    const common = shared(s, offer), of = INTERVALS[s.q].length;
    more.push(el("div", "easier", hear, el("div", "", el("h3", "", `Easier: ${name(offer)}`),
      el("p", "", `It has ${common === of ? `all ${of}` : `${common} of the ${of}`} notes of ${name({ ...s, bass: s.root })}, so it should fit here. Let your ear decide.`),
      button("pill on", `Use ${name(offer)} in this song`, () => { change({ swaps: [...swaps, recorded] }); chordBox(offer); }))));
  }
  for (const { was, recorded: r } of instead) {
    more.push(el("div", "easier", el("div", "", el("p", "", `${name(s)} ${only ? "" : "also "}stands in for ${name(was)}, which is harder to play.${view.simple ? " Choose Original to see it." : ""}`),
      ...(view.simple ? [] : [button("pill", `Go back to ${name(was)}`, () => { change({ swaps: swaps.filter((x) => x !== r) }); chordBox(was); })]))));
  }
  openBox(el("h2", "", name(s)), el("p", "", `Tap a diagram to hear it.${view.capo ? " Fret numbers count from the capo." : ""}`), ways, ...more, done());
}

function editBox() {
  const title = field("Title", { value: song.title, maxLength: 200, required: true }), artist = field("Artist", { value: song.artist, maxLength: 200 });
  const link = field("YouTube link", { value: song.youtube ? `https://youtu.be/${song.youtube}` : "", type: "text", inputMode: "url" });
  const words = field("Lyrics", { value: chart.lyrics, rows: 8, maxLength: LONGEST_LYRICS, placeholder: "Paste the lyrics, one line per line. Leave empty to use the words that were heard." }, "textarea");
  words.input.dir = "auto";
  const { text: sheet } = chart.book ?? {};
  if (sheet) {
    Object.assign(words.input, { value: sheet, rows: 12, maxLength: LONGEST_PASTE, spellcheck: false, placeholder: "" });
    words.node.firstChild.textContent = "Chords and lyrics";
    words.node.append(el("small", "", "Each chord is in square brackets before its word."));
  }
  const error = el("p", "error"), save = Object.assign(el("button", "primary", "Save"), { type: "submit" });
  const f = el("form", "stack", title.node, artist.node, link.node, ...(hasChords(chart) ? [words.node] : []), error, save);
  f.onsubmit = (e) => {
    e.preventDefault();
    const youtube = link.input.value.trim() ? videoId(link.input.value) : null;
    if (link.input.value.trim() && !youtube) { error.textContent = "That doesn't look like a YouTube link."; return; }
    const copied = sheet && words.input.value !== sheet ? readPaste(words.input.value).text : sheet;
    if (sheet && !copied) { error.textContent = "There are no chords in that text. Write them in square brackets, such as [G]."; return; }
    const moved = youtube !== song.youtube;
    Object.assign(song, { title: title.input.value.trim() || song.title, artist: artist.input.value.trim(), youtube });
    if (!sheet) {
      if (chart.learned?.lyrics && words.input.value !== chart.lyrics) { const { lyrics: _, ...rest } = chart.learned; chart.learned = words.input.value.trim() ? rest : { off: true }; } // theirs now
      if (words.input.value !== chart.lyrics) { delete chart.lyricsFrom; if (!isTimed(chart)) chart.looked = true; chart = withLyrics(chart, words.input.value); }
    } else if (copied !== sheet) rewrite(copied);
    if (moved) { chart.offset = 0; delete chart.found; if (youtube) delete chart.videoless; else chart.videoless = true; delete view.sound; picked = false; usePlayer(best()); }
    head();
    relay();
    saveSoon();
    closeBox();
  };
  const remove = sureButton("plain danger", "Remove this song", "Press again to remove it", async () => {
    clearTimeout(saving); saving = 0;
    await removeSong(song.id);
    location.hash = "";
  });
  openBox(el("h2", "", "Edit song"), f, remove, button("done", "Cancel", closeBox));
}

/** For chords that somebody wrote down: they are laid over the recording that is already here. */
function betterChords() {
  const text = field("Chords and lyrics", { value: chart.guided?.text ?? "", rows: 10, maxLength: LONGEST_PASTE, spellcheck: false, placeholder: "Copy the whole chart from the website and paste it here" }, "textarea");
  text.input.dir = "auto";
  const error = el("p", "error"), f = el("form", "stack", text.node, error, Object.assign(el("button", "primary", "Use these chords"), { type: "submit" }));
  f.onsubmit = (e) => {
    e.preventDefault();
    const { text: written } = readPaste(text.input.value);
    if (!written) { error.textContent = "There are no chords in that text."; return; }
    const next = followSheet({ ...chart, view: { ...view } }, written);
    if (!next) { error.textContent = "These chords don't fit this recording, so nothing was changed. Check that the chart is for this song."; return; }
    closeBox();
    use(next);
  };
  openBox(el("h2", "", "Paste better chords"), el("p", "", "Found a chart you like better, on Ultimate Guitar or anywhere else? Paste it, and its chords follow your recording. You can go back at any time."), f, button("done", "Cancel", closeBox));
}

/** Everything that isn't needed while playing. */
function optionsBox() {
  const row = (text, now, act) => { const b = button("", text, act); if (now) b.append(el("small", "", now)); return b; };
  const list = el("div", "menu"), chords = hasChords(chart), recording = picker(audio ? "Use another recording" : chords ? "Add a recording" : "Add a recording to get chords", (file) => { closeBox(); addSound(file); });
  if (chords) {
    const pick = (simple, text) => { const b = button("", text, () => { change({ simple }); optionsBox(); }); b.setAttribute("aria-pressed", view.simple === simple); return b; };
    const which = el("div", "switch", pick(false, "Original"), pick(true, "Simplified"));
    which.setAttribute("role", "group");
    which.setAttribute("aria-label", "Chord detail");
    list.append(el("div", "line", "Chords", which), el("div", "line", "Capo", capoStepper()), row("Key", sounding(), keyBox));
  }
  if (isTimed(chart) && chart.beats.length) list.append(row(chart.guided ? "Edit the pasted chords" : "Paste better chords", "", betterChords));
  const smaller = button("pill", "A−", () => resize(-1)), larger = button("pill", "A+", () => resize(1));
  smaller.setAttribute("aria-label", "Smaller text");
  larger.setAttribute("aria-label", "Larger text");
  list.append(el("div", "line", "Text size", el("span", "", smaller, larger)));
  list.append(row(chart.tab ?? made ? "Edit guitar tab" : "Add guitar tab", "", openTab));
  const sounds = [(audio || waiting(song.id, false)) && ["file", "Recording"], song.youtube && ["video", "YouTube"], ["silent", "Off"]].filter(Boolean);
  if (sounds.length > 1) {
    const from = el("div", "switch", ...sounds.map(([m, text]) => { const b = button("", text, () => { view.sound = m; picked = true; saveSoon(); getting = null; if (m === "file" && !audio) bring(); else usePlayer(m); optionsBox(); }); b.setAttribute("aria-pressed", (getting ? "file" : mode) === m); return b; }));
    from.setAttribute("role", "group");
    from.setAttribute("aria-label", "Sound from");
    list.append(el("div", "line", "Sound", from));
  } else list.append(row("Find a video for sound", "", () => chooseVideo()));
  if (song.youtube) list.append(row("Choose another video", "", () => chooseVideo()));
  if (mode === "video" || (mode === "file" && song.youtube)) list.append(row(`Line up with the ${mode === "file" ? "recording" : "video"}`, "", () => { closeBox(); lining = true; drawSource(); }));
  list.append(recording);
  list.append(row("Edit song and lyrics", "", editBox), row("Send to another device", "", () => sendBox({ ...song, chart: { ...chart, view: { ...view } } })));
  if (song.youtube) list.append(Object.assign(el("a", "", "Open on YouTube"), { href: `https://www.youtube.com/watch?v=${song.youtube}`, target: "_blank", rel: "noopener" }));
  openBox(el("h2", "", "Options"), list, done());
  drawCapo();
}

/* ---------- Text size and full screen ---------- */

const SIZE = "lyricord-size";
let size = 1;
try { size = Math.min(1.8, Math.max(0.7, +localStorage.getItem(SIZE) || 1)); } catch { /* no storage: start at the usual size */ }
function resize(step) {
  size = Math.round(Math.min(1.8, Math.max(0.7, size + step * 0.1)) * 10) / 10;
  steadily(() => $("player").style.setProperty("--size", size));
  try { localStorage.setItem(SIZE, size); } catch { /* it just won't be remembered */ }
}
resize(0);
$("smaller").onclick = () => resize(-1);
$("larger").onclick = () => resize(1);

/** Only the song and a few controls. iPhones can't hide the browser's own bars, so there it clears just the page. */
let awake = null;
async function stage(on) {
  const root = document.documentElement;
  if ($("player").classList.contains("stage") === on) return;
  $("player").classList.toggle("stage", on);
  measure();
  $(on ? "leave" : "stage").focus({ preventScroll: true });
  if (!on) {
    awake?.release().catch(() => {});
    awake = null;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    return;
  }
  root.requestFullscreen?.({ navigationUI: "hide" })?.catch(() => {});
  const lock = await navigator.wakeLock?.request("screen").catch(() => null);
  if ($("player").classList.contains("stage")) awake = lock; else lock?.release();
}
$("stage").onclick = () => stage(true);
$("leave").onclick = () => stage(false);
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement) stage(false); });
addEventListener("keydown", (e) => { if (e.key === "Escape" && !boxOpen()) stage(false); });

$("capo").replaceWith(Object.assign(capoStepper(), { id: "capo" }));
$("key").onclick = keyBox;
$("options").onclick = optionsBox;
$("simple").onclick = () => change({ simple: true });
$("full").onclick = () => change({ simple: false });
$("back").onclick = () => (location.hash = "");

/* ---------- Strumming ---------- */

let chordsAt = 0; // where the chords were left when the strumming was opened
function tab(which) {
  if (!$("view-chords").hidden) chordsAt = scrollY;
  for (const t of ["chords", "strum"]) {
    $(`tab-${t}`).setAttribute("aria-selected", t === which);
    $(`tab-${t}`).tabIndex = t === which ? 0 : -1;
    $(`view-${t}`).hidden = t !== which;
  }
  if (which === "chords") drawTab(chart.tab ?? made, view.capo || view.shift);
  if (which !== "strum") preview.stop();
  foldPanel();
  measure();
  put(which === "chords" ? chordsAt : 0);
}
for (const [t, other] of [["chords", "strum"], ["strum", "chords"]]) {
  $(`tab-${t}`).onclick = () => tab(t);
  $(`tab-${t}`).onkeydown = (e) => { if (/^Arrow(Left|Right)$/.test(e.key)) { tab(other); $(`tab-${other}`).focus(); } };
}

let slots = [], idea = { chart: null, strum: null };
/** The strumming that was heard, or else a suggestion. */
function strum() {
  if (chart.strum) return chart.strum;
  if (idea.chart !== chart.chords) idea = { chart: chart.chords, strum: suggest(chart) };
  return idea.strum;
}
const preview = {
  timer: 0, at: 0, bpm: 0,
  stop() { clearTimeout(this.timer); this.timer = 0; const b = $("hear"); if (b) b.textContent = "Hear the pattern"; mark(-1); },
  start() {
    player?.pause();
    this.at = 0;
    $("hear").textContent = "Stop";
    const v = voicings(shown.find(Boolean), view.simple)[0], { slots: s, meter } = strum();
    let due = performance.now();
    const beat = () => {
      const i = this.at++ % s.length;
      mark(i);
      if (s[i].hit) pluckChord(v, view.capo, s[i].dir === "U", s[i].accent ? 1 : 0.7);
      due = Math.max(due + 60000 / this.bpm / (s.length / meter), performance.now());
      this.timer = setTimeout(beat, due - performance.now());
    };
    beat();
  },
};
function mark(i) {
  if (live.slot === i) return;
  slots[live.slot]?.classList.remove("now");
  slots[i]?.classList.add("now");
  live.slot = i;
}

function drawStrum() {
  const panel = $("view-strum"), st = strum();
  preview.stop();
  if (!st) {
    panel.replaceChildren(el("h2", "", isTimed(chart) ? "No clear pattern" : "No strumming yet"), el("p", "", !isTimed(chart) ? "These chords came without strumming. Add a recording and the app will work the pattern out by listening." : "The rhythm in this recording was too loose to read a repeating strum from. Try one slow downstroke per chord."));
    slots = [];
    return;
  }
  slots = st.slots.map((s) => {
    const down = s.dir === "D";
    const n = el("div", `slot${s.hit ? (down ? "" : " up") : " rest"}${s.accent ? " accent" : ""}${/\d/.test(s.count) ? " beat" : ""}`);
    n.append(svg("0 0 24 48", s.hit ? (down ? '<path d="M12 5v38M4 34l8 9 8-9"/>' : '<path d="M12 43V5M4 14l8-9 8 9"/>') : '<path d="M9 24h6"/>'),
      el("b", "", s.hit ? (down ? "Down" : "Up") : ""), el("i", "", s.count));
    return n;
  });
  const grid = el("div", `strum${slots.length > 8 ? " many" : ""}`, ...slots);
  grid.setAttribute("role", "img");
  grid.setAttribute("aria-label", "Pattern: " + st.slots.filter((s) => s.hit).map((s) => `${s.dir === "D" ? "down" : "up"} on ${s.count === "&" ? "and" : s.count}`).join(", "));
  const hear = button("pill", "Hear the pattern", () => (preview.timer ? preview.stop() : preview.start()));
  hear.id = "hear";
  const made = !chart.strum, bpm = Math.round(made ? st.bpm : chart.bpm);
  preview.bpm = bpm || 90;
  const pace = el("input"), label = el("span", "", `${preview.bpm} bpm`);
  Object.assign(pace, { type: "range", min: 40, max: Math.max(180, preview.bpm), value: preview.bpm });
  pace.oninput = () => { preview.bpm = +pace.value; label.textContent = `${pace.value} bpm`; };
  const sure = st.confidence >= 0.85 ? "The recording holds this pattern steadily."
    : st.confidence >= 0.7 ? "This is the most common pattern. The recording varies it in places."
      : "The recording varies a lot, so treat this as a starting point.";
  panel.replaceChildren(
    ...(made ? [el("p", "tag", "Suggested, not the song's own strumming")] : []),
    el("h2", "", [st.eighths ? `${st.meter}/8 time` : `${st.meter} beats to a bar`, bpm && `${bpm} bpm`].filter(Boolean).join(", ")),
    el("p", "", "Strum on the arrows and let your hand pass over the strings on the dashes."),
    grid, el("div", "act", hear, el("label", "", "Practice speed", pace, label)),
    el("p", "hint", made ? `Nobody has listened to how the guitar is strummed in this song. This pattern fits its ${bpm ? "tempo and " : ""}time signature${isTimed(chart) ? " and how often the chords change" : ""}. Add a recording and the app will work out the real one by listening.` : `This is an estimate. ${sure} The hits are measured from the recording. Down or up is not heard: it follows the usual rule of a hand that never stops moving. In songs with drums, a drum hit can hide a rest.`));
}

/* ---------- Playback ---------- */

/** The player's time when the song's own clock starts. */
const offset = () => (mode === "video" ? chart.offset || 0 : mode === "file" ? chart.lead || 0 : 0);
const heard = () => (player && !(place && !player.time) ? Math.max(0, clockwork.time - offset()) : place);
const now = () => aim ?? heard();
let place = 0; // where a video that hasn't started yet will start
const seek = (t) => { place = 0; aim = null; player?.seek(Math.max(0, t + offset())); clockwork?.jump(); };
let picked = false; // whether the person chose the sound since they opened the song
/** What this song plays: their recording whenever there is one, unless they just chose otherwise. Then what they chose last time, YouTube, or nothing. */
const best = () => { if (audio && !picked) return "file"; const can = [audio && "file", song.youtube && "video", "silent"].filter(Boolean); return can.includes(view.sound) ? view.sound : can[0]; };
let lining = false, stuck = 0; // whether the line-up buttons show, and the wait for a video that didn't start

async function usePlayer(want, start = 0) {
  const { id } = song, at = ++opened, events = { onChange: changed, onError: (m) => { if (at === opened) { if (want === "video" && chart.found) videoFailed(m); else note(m); } } };
  player?.close();
  player = null;
  playing(false);
  clearTimeout(stuck);
  mode = want;
  lining = false;
  glided = { t: 0, rest: 0 };
  lead = 0;
  aim = null;
  dock(want === "video");
  place = want === "video" ? Math.max(0, start - offset()) : 0;
  $("away").hidden = want === "file" || !!getting;
  $("away").textContent = want === "video" ? "Hide video and sound" : song.youtube ? "Show video" : "Find a video for sound";
  $("play").disabled = true;
  $("mute").hidden = want === "silent";
  drawTrack();
  drawSource();
  let next;
  try {
    next = want === "file" ? filePlayer(audio, events) : want === "video" ? await youtubePlayer(song.youtube, $("screen"), { ...events, start }) : silentPlayer(() => chart.duration, events);
  } catch (e) {
    if (at !== opened) return;
    await usePlayer(audio ? "file" : "silent");
    if (song?.id === id) note(`${e.message} The page can still scroll without sound.`);
    return;
  }
  if (at !== opened) return next.close();
  player = next;
  clockwork = steady(player);
  player.rate(speed);
  setMute(muted);
  clockwork.rate(speed);
  $("play").disabled = !!getting;
  measure();
  tick();
  checkFit();
}

/** YouTube's rules don't let a hidden video play on, so hiding it stops its sound. The page carries on from the same place without it. */
$("away").onclick = async () => {
  if (!song.youtube) return chooseVideo();
  const { id } = song, t = now(), on = !player?.paused, want = mode === "video" ? "silent" : "video";
  view.sound = want;
  picked = true;
  saveSoon();
  await usePlayer(want, t + (chart.offset || 0));
  if (song?.id !== id || mode !== "silent" || want !== "silent") return;
  seek(t);
  if (on) player.play();
};

/* A recording that was added on another device is loaded the first time the song is opened. */
let getting = null; // { part } while that goes on
const expected = () => !getting && !(picked && ["video", "silent"].includes(view.sound)) && waiting(song.id, !!audio);
async function bring() {
  const mine = song, turn = (getting = { part: 0 });
  usePlayer("silent");
  try {
    const got = await fetchRecording(mine.id, (f) => { turn.part = f; if (getting === turn && $("getting")) $("getting").textContent = `${Math.round(f * 100)}%`; });
    if (song !== mine) return;
    audio = got;
    if (getting === turn) { getting = null; usePlayer("file"); } // otherwise they chose not to wait, and find it in the options or next time
  } catch (e) {
    if (song !== mine || getting !== turn) return;
    getting = null;
    await usePlayer(best());
    if (song === mine) note(e.message);
  }
}
arrivals.addEventListener("listed", () => { if (song && !audio && (player?.paused ?? true) && now() < 1 && expected()) bring(); });

function picker(label, use) {
  const pick = Object.assign(el("input"), { type: "file", accept: "audio/*,video/mp4" });
  pick.onchange = () => pick.files[0] && use(pick.files[0]);
  return el("label", "file", el("span", "", label), pick);
}

/** A song without timing is listened to again. One that was heard already can also just get its sound. */
export async function addSound(file) {
  if (!song || !file) return;
  const again = (now) => useRecording({ ...song, chart: { ...chart, view: { ...view } } }, file, now);
  if (!isTimed(chart)) return again(false);
  if (!song.youtube || !canSeparate()) return keepSound(file); // phones hear worse than the computer that heard the video
  openBox(el("h2", "", "Add this recording"), el("p", "", "Listening to the file can give better chords than the video did, and it fits the recording exactly. It takes a while, and replaces the chords, words and tab the app heard. Lyrics you typed stay."),
    button("primary", "Listen to it", () => { closeBox(); again(true); }), button("done", "Only use its sound", () => { closeBox(); keepSound(file); }), button("plain", "Cancel", closeBox));
}
async function keepSound(file) {
  const mine = song;
  getting = null;
  audio = file;
  delete view.sound;
  delete chart.lead;
  saveSoon();
  try { await library.setAudio(mine.id, file); } catch (e) { if (song === mine) note(e.message); }
  if (song === mine) usePlayer("file");
}
// On a computer, dropping a file anywhere on a song's page adds it.
for (const e of ["dragover", "drop"]) {
  $("player").addEventListener(e, (ev) => {
    if (!ev.dataTransfer?.types.includes("Files")) return;
    ev.preventDefault();
    const [file] = ev.dataTransfer.files;
    if (e === "drop" && /^(audio\/|video\/mp4)/.test(file?.type)) addSound(file);
    else if (e === "drop") note("That isn't an audio file. Try an MP3, M4A or WAV.");
  });
}
/** The line above the controls: lining up with the video, or what to do when there is no sound. */
function drawSource() {
  const kids = [];
  if (lining) {
    const which = mode === "file" ? "lead" : "offset", nudge = (d) => () => { chart[which] = Math.round(((chart[which] || 0) + d) * 100) / 100; saveSoon(); tick(); };
    const first = button("pill", paced ? "First words are now" : "First chord is now", () => { if (player) { chart[which] = Math.round((player.time - (paced ? sheet.find((r) => r.words).start : chart.chords[0].start)) * 100) / 100; saveSoon(); tick(); } });
    const sooner = button("plain", "Earlier", nudge(-0.2)), later = button("plain", "Later", nudge(0.2));
    sooner.setAttribute("aria-label", "Move the chords earlier");
    later.setAttribute("aria-label", "Move the chords later");
    kids.push(el("span", "", `Play the ${mode === "file" ? "recording" : "video"}, and press this when you hear the first ${paced ? "words" : "chord"}.`), first, ...(lined() ? [sooner, later] : []), button("plain", "Done", () => { lining = false; drawSource(); }));
  } else if (getting) {
    kids.push(el("span", "", "Getting your recording… ", Object.assign(el("span"), { id: "getting", textContent: `${Math.round(getting.part * 100)}%` })), button("plain", "Don't wait", () => { getting = null; usePlayer(best()); }));
  } else if (mode === "silent") {
    kids.push(el("span", "", "No sound. Play scrolls the page."));
    if (!song.youtube) kids.push(button("inline", "Find its video", chooseVideo));
    kids.push(picker("Add a recording", addSound));
  }
  $("source").classList.toggle("need", lining || !!getting);
  $("source").replaceChildren(...kids);
  $("source").hidden = !kids.length;
  foldPanel();
  measure();
}

function find(list, t, start) {
  let lo = 0, hi = list.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (start(list[m]) <= t) lo = m + 1; else hi = m; }
  return lo - 1;
}

function tick() {
  if (!song) return;
  // Right after a jump a video still tells its old time, so the page waits for it at the new place.
  if (aim !== null && sent && (Math.abs(heard() - aim) < 1 || Date.now() - sent > 2000)) aim = null;
  const t = now(), paused = player?.paused ?? true;
  offerTop(paused);
  // The video has a mute button of its own, and tells late about ours.
  if (mode === "video" && Date.now() - mutedAt > 1500 && player?.muted === !muted) { muted = !muted; drawMute(); }
  if (!exact()) glide(t, paused);
  if (!lined()) return;
  if (loop?.to != null && !paused && aim === null && (t >= loop.end - 0.03 || t < loop.start - 0.5)) seek(loop.start);
  // Touching the page only when something changed keeps the browser from laying it out again for every frame.
  if ($("now").textContent !== clock(t)) $("now").textContent = clock(t);
  if ((document.activeElement !== $("seek") || !paused) && (paused || Math.abs($("seek").value - t) >= 0.2)) $("seek").value = t;

  let c = paced ? -1 : find(chart.chords, t + 0.02, (x) => x.start); // a guess isn't worth lighting up
  if (c >= 0 && t > chart.chords[c].end) c = -1;
  while (c >= 0 && !shown[c]) c--;
  if (c !== live.chord) {
    marks[live.chord]?.classList.remove("live");
    marks[c]?.classList.add("live");
    live.chord = c;
    for (const b of $("shapes").children) {
      const on = c >= 0 && same(b.shape, shown[c]);
      b.classList.toggle("on", on);
      if (on && !paused && Date.now() - browsedAt > 4000) $("shapes").scrollTo({ left: b.offsetLeft - $("shapes").clientWidth / 2 + 42, behavior: "smooth" });
    }
  }
  const r = find(sheet, t + 0.05, (x) => x.start);
  if (r !== live.row) {
    rows[live.row]?.classList.remove("live");
    rows[r]?.classList.add("live");
    live.row = r;
  }
  sing(r, t);
  const line = tabLine(t);
  if (!paused && !$("view-chords").hidden) {
    if (!$("pane-chords").hidden) {
      if (line.node && $("player").classList.contains("both")) followTab(line);
      if (r >= 0) follow(rows[r], rows[r + 1], (t - sheet[r].start) / (sheet[r].end - sheet[r].start));
    }
    else if (line.node) follow(line.node, line.node.nextElementSibling, line.part);
  } else drift = null;
  if (!paced) pulse(t, paused, c);
  const st = strum();
  if (st && st.steady !== false && !preview.timer) {
    const b = find(chart.beats, t, (x) => x);
    if (paused || b < st.phase || b + 1 >= chart.beats.length) mark(-1);
    else {
      const per = st.slots.length / st.meter, part = (t - chart.beats[b]) / (chart.beats[b + 1] - chart.beats[b]);
      mark(((b - st.phase) % st.meter) * per + Math.min(per - 1, Math.floor(part * per)));
    }
  }
}

/** Light up the words as they are sung. */
function sing(r, t) {
  const count = sheet[r]?.words?.filter((w) => t + 0.05 >= w.t).length ?? 0;
  if (r === voicedRow && count === voicedCount) return;
  if (r !== voicedRow) voiced[voicedRow]?.forEach((w) => w.classList.remove("sung"));
  voiced[r]?.forEach((w, k) => w.classList.toggle("sung", t + 0.05 >= sheet[r].words[k].t));
  voicedRow = r;
  voicedCount = count;
}

const lineBeats = () => BARS * (chart.strum?.meter ?? chart.meter ?? 4);
/** The line of the tab being played, for tabs written on this song's beats: { node, part }. */
function tabLine(t) {
  const from = (chart.tab ?? made)?.from;
  if (from === undefined || $("pane-tab").hidden) return {};
  const size = lineBeats(), b = find(chart.beats, t, (x) => x), i = Math.floor((b - from) / size);
  if (b < 0 || i < 0) return {};
  const within = b + 1 < chart.beats.length ? (t - chart.beats[b]) / (chart.beats[b + 1] - chart.beats[b]) : 0;
  return { node: playLine(i), part: (b - from - i * size + within) / size };
}

/* The page moves with the music, and the music with the reader: where their scrolling comes to rest, the song goes on from the
   line there. Where it can't, such as outside a loop, the page stays with the reader and joins in again when the line being
   played comes into view, or when they ask for it. */

const NUDGE = 24, REST = 350; // pixels too few to mean another line, and how long the page lies still before the song moves
/** Whether every line on the page has its own time. */
const exact = () => lined() && !($("pane-chords").hidden && (chart.tab ?? made)?.from === undefined);

function put(y) { window.scrollTo({ top: y, behavior: "instant" }); ours = scrollY; drift = null; }
function rejoin() { scrolledAt = 0; away = false; drift = null; $("follow").hidden = true; }
function wander() {
  if (began === null) { began = ours; had = aim; }
  scrolledAt = Date.now();
  away = true;
  drift = null;
  rest();
}
function rest() { clearTimeout(resting); resting = setTimeout(land, REST); }
for (const e of ["wheel", "touchmove"]) {
  $("player").addEventListener(e, (ev) => {
    if (ev.target.closest("#shapes") && (e === "touchmove" || Math.abs(ev.deltaX) > Math.abs(ev.deltaY))) browsedAt = Date.now();
    else if (!ev.target.closest("footer")) wander();
  }, { passive: true });
}
for (const e of ["touchstart", "touchend", "touchcancel"]) addEventListener(e, (ev) => { fingers = ev.touches.length; if (began !== null) rest(); }, { passive: true });
// The scroll bar, keys and a page still coasting after a swipe only show up as movement that isn't ours.
let tall = 0;
addEventListener("scroll", () => {
  if (!song) return;
  const { scrollHeight } = document.documentElement;
  if (scrollHeight !== tall) { tall = scrollHeight; if (began === null) settled = Date.now(); } // the browser moved the page because its contents changed
  if (Math.abs(scrollY - ours) > 2 && Date.now() - settled > 200) wander();
  ours = scrollY;
  if (began !== null) { handled = Date.now(); point(); }
  offerTop(player?.paused ?? true);
}, { passive: true });

/** The time of the line that the reader has scrolled to: null if it is the one being played, undefined if the song can't go there. */
function pointed() {
  const here = scrollY <= 2 ? { t: 0 } : reading(), t = here?.t, line = (x) => ($("pane-chords").hidden ? tabLine(x).node : find(sheet, x + 0.05, (y) => y.start));
  if (t === undefined || lining || (loop?.to != null && (t < loop.start || t >= loop.end))) return undefined;
  return line(t) === line(heard()) ? null : t;
}
/** While the page is being scrolled, the line it would go on from lights up, and the sound plays on. */
function point() {
  if (!exact() || $("view-chords").hidden) return;
  aim = Math.abs(scrollY - began) < NUDGE ? had : pointed() ?? null;
  sent = 0;
  if (player?.paused ?? true) tick();
}
/** The page has come to rest: go on from here. */
function land() {
  if (!song || began === null || fingers) return;
  const by = scrollY - began;
  began = null;
  if (!player || $("view-chords").hidden || Math.abs(by) < 2) return;
  if (!exact()) return landRoughly(by);
  if (aim !== null) go();
  else if (Math.abs(by) >= NUDGE && pointed() === undefined) return;
  rejoin();
  tick();
}
/** Without real times the reader knows the place better than we do. A short scroll only puts the page right, and a long one takes the sound along. */
function landRoughly(by) {
  const { top, height } = span(), whole = length();
  if (scrollY <= 2) aim = 0;
  else if (mode === "silent") aim = ((eye() - top) / height) * whole;
  else if (Math.abs(by) > innerHeight / 2 && whole) aim = heard() + (by / height) * whole;
  if (aim !== null) { aim = Math.max(0, Math.min(whole - 1, aim)); go(); }
  scrolledAt = 0; // the page carries on from where it is
}
/** Send the sound to where the reader is. A video that isn't playing goes there once it plays, because moving it could start it. */
function go() {
  const t = aim, still = player.paused;
  if (still && mode === "video") { sent = 0; return; }
  if (still) player.pause(); // one that ran to its end would play again
  seek(t);
  if (!still) { aim = t; sent = Date.now(); }
}

/** The way back to the top. While playing it only shows for a moment after the page was scrolled by hand. */
function offerTop(paused) {
  const no = scrollY < innerHeight * 0.4 || $("view-chords").hidden || (!paused && Date.now() - handled > 5000);
  if ($("to-top").hidden !== no) $("to-top").hidden = no;
}
$("to-top").onclick = () => {
  if (loop) { loop = null; showLoop(); }
  clearTimeout(resting);
  began = null;
  lead = 0;
  put(0);
  if (player && !lining) { aim = 0; go(); }
  rejoin();
  tick();
  $("play").focus({ preventScroll: true });
};
$("follow").onclick = () => { rejoin(); tick(); $("play").focus({ preventScroll: true }); };

/** Do something that redraws the page while what is being read stays where it is. */
function steadily(work) {
  const here = song && scrollY > 0 && !$("view-chords").hidden ? reading() : null;
  settled = Date.now();
  work();
  if (!here) return;
  const node = $("pane-chords").hidden ? tabLineAt(sheet[here.row]?.start) : rows[here.row];
  if (node) put(scrollY + node.getBoundingClientRect().top - here.top);
  else put($("pane-chords").hidden ? 0 : scrollY);
}
/** The row being read, a little above the middle of the screen, and its height on the screen. */
function reading() {
  const mark = eye(), at = (n) => n.getBoundingClientRect().top;
  if (!$("pane-chords").hidden) {
    let row = -1;
    rows.forEach((n, i) => { if (!n.hidden && (row < 0 || at(n) <= mark)) row = i; });
    if (row < 0) return null;
    const top = at(rows[row]);
    return { row, top, t: top > mark ? 0 : sheet[row].start };
  }
  const from = (chart.tab ?? made)?.from, lines = [...document.querySelectorAll("#tab-sheet .system")];
  if (from === undefined || !lines.length) return null;
  const i = Math.max(0, lines.findLastIndex((n) => at(n) <= mark)), top = at(lines[i]), t = chart.beats[Math.max(0, from + i * lineBeats())] ?? 0;
  return { row: Math.max(0, find(sheet, t, (x) => x.start)), top, t: top > mark ? 0 : t };
}
function tabLineAt(t) {
  const from = (chart.tab ?? made)?.from;
  if (from === undefined || t === undefined) return null;
  return document.querySelectorAll("#tab-sheet .system")[Math.max(0, Math.floor((find(chart.beats, t, (x) => x) - from) / lineBeats()))];
}

/** Glide so that the point being played stays at the same height, moving with the music instead of jumping from line to line. */
function follow(here, next, part) {
  const top = here.getBoundingClientRect().top, down = next && !next.hidden ? next.getBoundingClientRect().top : top + here.offsetHeight;
  const y = top + (down - top) * Math.min(1, Math.max(0, part));
  if (away) {
    const seen = y > innerHeight * 0.12 && y < innerHeight * 0.75;
    if ($("follow").hidden !== seen) $("follow").hidden = seen;
    if (!seen || Date.now() - scrolledAt < 4000) return;
    rejoin();
  }
  glideTo(y + scrollY);
}
function glideTo(y) {
  const at = performance.now(), want = Math.max(0, Math.min(document.documentElement.scrollHeight - innerHeight, y - eye()));
  if (!drift) drift = { y: scrollY, v: 0, at };
  // A spring without bounce: it sets off and arrives gently.
  const gone = Math.min(0.05, (at - drift.at) / 1000);
  drift.v += (16 * (want - drift.y) - 8 * drift.v) * gone;
  drift.y += drift.v * gone;
  drift.at = at;
  // Sharp screens can move by less than a whole pixel.
  if (Math.abs(drift.y - scrollY) < 0.5 / devicePixelRatio) return;
  window.scrollTo({ top: drift.y, behavior: "instant" });
  ours = scrollY;
}

/** Beside the words, the tab keeps its own place in its own pane. */
let tabAt = null;
function followTab({ node, part }) {
  const pane = $("pane-tab");
  if (pane.scrollHeight <= pane.clientHeight + 4 || Date.now() - scrolledAt < 4000) { tabAt = null; return; }
  const top = node.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop, want = Math.max(0, top + node.offsetHeight * part - pane.clientHeight * 0.4);
  if (tabAt === null || Math.abs(tabAt - pane.scrollTop) > 3) tabAt = pane.scrollTop;
  tabAt = Math.min(tabAt + (want - tabAt) * 0.05, pane.scrollHeight - pane.clientHeight);
  pane.scrollTop = tabAt;
}

/** The count of the bar, and which chord comes next in how many beats. */
let counted = "";
function pulse(t, paused, c) {
  const meter = chart.strum?.meter ?? chart.meter ?? 4, phase = chart.strum?.phase ?? chart.phase ?? 0, b = find(chart.beats, t + 0.02, (x) => x);
  let n = chart.chords.findIndex((x, i) => i > c && x.start > t + 0.02 && shown[i]);
  const left = n < 0 ? 0 : Math.max(0, find(chart.beats, chart.chords[n].start - 0.0501, (x) => x) - b) + 1;
  const say = [b < 0 ? -1 : (((b - phase) % meter) + meter) % meter, meter, c, left <= 2 * meter ? n : -1, left].join();
  if (say === counted) return;
  counted = say;
  const dots = $("count");
  if (dots.children.length !== meter) dots.replaceChildren(...Array.from({ length: meter }, (_, i) => el("i", "", String(i + 1))));
  [...dots.children].forEach((d, i) => d.classList.toggle("on", !paused && i === +say.split(",")[0]));
  $("coming").textContent = n >= 0 && left <= 2 * meter ? `${c >= 0 ? `${name(shown[c])}, then ` : ""}${name(shown[n])} in ${left}` : c >= 0 ? name(shown[c]) : "";
}

/** With no real timing, just move the page along evenly: over the length of the video if there is one, or at an easy pace. */
let glided = { t: 0, rest: 0 }, lead = 0; // `lead`: how far the reader has moved the page from where we would have it
const length = () => (mode === "video" ? Math.max(0, player.length - offset()) : chart.duration);
/** Where the words, or the tab, begin on the screen, and how tall they are. */
function span() {
  const { top, height } = $("panes").getBoundingClientRect();
  return { top, height: height - parseFloat(getComputedStyle($("pane-chords").hidden ? $("pane-tab") : $("sheet")).paddingBottom) };
}
function glide(t, paused) {
  const gone = t - glided.t, whole = chart.duration;
  glided.t = t;
  if (mode === "video") {
    if (paused || !player.length || $("view-chords").hidden) { drift = null; return; }
    const { top, height } = span(), y = top + scrollY + height * Math.min(1, t / Math.max(1, length()));
    // The place is only a guess, so a reader who scrolls knows better: carry on from there.
    if (away) {
      lead = scrollY + eye() - y;
      if (Date.now() - scrolledAt < 1500) return;
      rejoin();
    }
    return glideTo(y + lead);
  }
  if (paused || gone <= 0 || gone > 1 || Date.now() - scrolledAt < 1500 || $("view-chords").hidden) return;
  glided.rest += (gone * $("panes").offsetHeight) / whole;
  const step = Math.floor(glided.rest); // browsers only scroll by whole pixels
  glided.rest -= step;
  if (step) put(scrollY + step);
}

let running = false;
function frame() {
  tick();
  if (player && !player.paused) requestAnimationFrame(frame);
  else { running = false; playing(false); }
}
function playing(on) {
  if (on && !wasPlaying) { preview.stop(); if (exact()) rejoin(); }
  if (!on) $("follow").hidden = true;
  const was = wasPlaying;
  wasPlaying = on;
  document.body.classList.toggle("playing", on);
  if (on !== was && song) { foldPanel(); measure(); }
  if (was && !on && song && clear && scrollY > sizes.head && !$("view-chords").hidden) put(scrollY - sizes.head); // the bar at the top is back and moves the video down, so the words go with it
  $("play").setAttribute("aria-label", on ? "Pause" : "Play");
}
function changed() {
  const on = player && !player.paused;
  if (on && mode === "video" && !lining && !$("source").hidden && player.running) drawSource();
  if (on && mode === "video" && player.running) checkFit();
  playing(!!on);
  if (on && aim !== null && !sent && began === null) go();
  if (on && !running) { running = true; frame(); } else tick();
}

function pressPlay() {
  if (!player?.paused) return player?.pause();
  if (aim !== null && !sent && began === null && mode === "video") seek(aim);
  player.play();
  // Some phones only start a video that was tapped itself.
  const mine = player, from = mine.time;
  clearTimeout(stuck);
  if (mode === "video") stuck = setTimeout(() => {
    if (player !== mine || !mine.paused || mine.time > from || lining) return;
    $("source").replaceChildren(el("span", "", "Tap the video itself to start it."));
    $("source").classList.add("need");
    $("source").hidden = false;
    foldPanel();
    measure();
  }, 3000);
}
$("play").onclick = pressPlay;
$("seek").oninput = () => { seek(+$("seek").value); lead = 0; rejoin(); };

const SPEEDS = [1, 0.75, 0.5]; // YouTube's player only offers these below full speed
function setSpeed(s) {
  speed = s;
  player?.rate(s);
  if (player) clockwork.rate(s);
  $("speed").textContent = `${s}×`;
  $("speed").classList.toggle("on", s !== 1);
}
$("speed").onclick = () => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]);

/** Without its sound the song plays on, so the page keeps moving in time with it. */
let muted = false, mutedAt = 0;
function setMute(on) {
  muted = on;
  mutedAt = Date.now();
  player?.mute?.(on);
  drawMute();
}
function drawMute() {
  $("mute").classList.toggle("on", muted);
  $("mute").title = muted ? "Turn the sound on" : "Mute";
  $("mute").setAttribute("aria-label", $("mute").title);
}
$("mute").onclick = () => setMute(!muted);

// First press marks the start line, the second the end line, the third clears it.
$("loop").onclick = () => {
  const here = Math.max(0, live.row);
  if (!loop) loop = { from: here, to: null };
  else if (loop.to == null) {
    const from = Math.min(loop.from, here), to = Math.max(loop.from, here);
    loop = { from, to, start: sheet[from].start, end: Math.min(sheet[to].end, chart.duration - 0.1) };
  } else loop = null;
  showLoop();
};
function showLoop() {
  if (loop && Math.max(loop.from, loop.to ?? 0) >= rows.length) loop = null;
  $("loop").textContent = !loop ? "Loop" : loop.to == null ? "Set loop end" : "Clear loop";
  $("loop").classList.toggle("on", !!loop);
  rows.forEach((r, i) => r.classList.toggle("looped", !!loop && i >= loop.from && i <= (loop.to ?? loop.from)));
}
addEventListener("keydown", (e) => {
  if (e.code === "Space" && song && !boxOpen() && !/^(INPUT|BUTTON|TEXTAREA)$/.test(e.target.tagName)) { e.preventDefault(); pressPlay(); }
});
