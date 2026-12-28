// The first page: adding a song, the library, and moving between pages.
import { analyze, canSeparate, Problem } from "./analysis/index.js";
import { moved, parseLyrics } from "./analysis/lyrics.js";
import { languageOf } from "./analysis/words.js";
import { chartOf, checkAgainst, isTimed, LONGEST_LYRICS, makeChart, hasChords, retime, tabChart } from "./chart.js";
import * as library from "./data/library.js";
import { SITE } from "./data/lrclib.js";
import { removed } from "./data/online.js";
import { allowLook, lookUpAny, mayLook } from "./data/realwords.js";
import * as recordings from "./data/recordings.js";
import { startLearning, taught, withText } from "./data/spread.js";
import { kin, trust } from "./learn.js";
import { BadLink, isSent, receive } from "./share.js";
import { names, sources, videoDetails, videoId } from "./sources.js";
import { find, load, match, search, written } from "./songbook/book.js";
import { sameSong } from "./songbook/match.js";
import { chordPage, LONGEST_PASTE, pastedChart, readPaste, siteName } from "./songbook/pasted.js";
import { clean, hasTab, LONGEST_TAB } from "./tab/text.js";
import { chordName, keyName } from "./theory.js";
import { $, clock, closeBox, el, button, field, openBox, sureButton } from "./ui/dom.js";
import { canListen, listen, shareTab } from "./ui/listen.js";
import { accept, startOnline } from "./ui/online.js";
import { dropGuitar, findGuitar } from "./ui/guitar.js";
import { drawMove, startMove } from "./ui/move.js";
import { startShared, take } from "./ui/shared.js";
import { addSound, closeSong, openSong } from "./ui/song.js";
import { startStrumming } from "./ui/strum.js";
import { acceptKey, clearSearch, searchFor, startSearch } from "./ui/youtube.js";
import "@fontsource-variable/figtree/wght.css";
import "@fontsource/young-serif/400.css";
import "./style.css";

const TITLE = "Lyricord: chords for any song";
let work = null;
/** Remove a song here, and online when there is an online library. */
async function forget(id) { dropGuitar(id); await library.remove(id); removed(id); recordings.removed(id); library.changes.dispatchEvent(new Event("change")); }
const say = (message) => { $("error").textContent = message; $("error").hidden = !message; };

const fail = say;

/* ---------- Library ---------- */

const SOUND = { online: "recording on all your devices", here: "recording on this device only", big: "recording too large to carry over" };
async function drawLibrary() {
  const songs = await library.list(), sound = await recordings.whereabouts().catch(() => new Map());
  $("none").hidden = !!songs.length;
  drawMove(songs.length);
  $("songs").replaceChildren(...songs.map((s) => {
    const open = button("open", "", () => (location.hash = s.id));
    open.append(el("b", "", s.title), el("span", "", [s.artist, ...(hasChords(s.chart) ? [`Key of ${keyName(s.chart.key)}`, isTimed(s.chart) ? `${Math.round(s.chart.bpm)} bpm` : s.chart.book.source ? `from ${siteName(s.chart.book.source)}` : "from the chord database", s.chart.tab && "with guitar tab"] : ["Guitar tab"]), SOUND[sound.get(s.id)]].filter(Boolean).join(", ")));
    const del = sureButton("del", "Remove", "Remove for good?", async () => {
      try { await forget(s.id); await drawLibrary(); } catch (e) { fail(e.message); }
    });
    del.setAttribute("aria-label", `Remove ${s.title}`);
    const rename = button("name", "Rename", () => nameBox(s));
    rename.setAttribute("aria-label", `Rename ${s.title}`);
    return el("li", "", open, rename, del);
  }));
}

/** Change what a saved song is called. */
function nameBox({ id, title: was, artist: by }) {
  const title = field("Title", { value: was, maxLength: 200, required: true, dir: "auto" }), artist = field("Artist", { value: by, maxLength: 200, dir: "auto" });
  const error = el("p", "error"), f = el("form", "stack", title.node, artist.node, error, Object.assign(el("button", "primary", "Save"), { type: "submit" }));
  f.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const song = await library.get(id); // as it is now: it may have learned something, or been removed on another device
      if (song) await library.save({ ...song, title: title.input.value.trim() || was, artist: artist.input.value.trim() });
      closeBox();
      await drawLibrary();
    } catch (x) { error.textContent = x.message; }
  };
  openBox(el("h2", "", "Rename song"), f, button("done", "Cancel", closeBox));
}

/* ---------- Adding a song ---------- */

const form = $("add"), picked = { file: null, auto: { title: "", artist: "" }, found: [], replaces: null, guesses: [] };
let naming = null; // the search for the names of the video that was just pasted
const FILE_HINT = $("file-name").textContent;
$("lyrics").maxLength = LONGEST_LYRICS;
$("tab-text").maxLength = LONGEST_TAB;
$("page-text").maxLength = LONGEST_PASTE;

/** Fill in names we worked out, without touching anything the person typed. */
function suggest({ title, artist }) {
  for (const [id, v] of [["song-title", title], ["song-artist", artist]]) {
    const key = id.slice(5);
    if (!$(id).value || $(id).value === picked.auto[key]) { $(id).value = v; picked.auto[key] = v; }
  }
  askNames();
  return look();
}

/* Chords copied from another website. The app never opens the page itself: see "Other chord websites" in index.html. */

/** Show what to do with the link to a chord page, and take the names from it. */
function readPage() {
  const page = chordPage($("page-link").value);
  $("page-steps").hidden = !page;
  if (!page) return;
  $("page-help").textContent = `${page.name} has to be copied by hand. Open the page, select everything, copy it, and come back here.`;
  $("page-open").textContent = `Open the page on ${page.name}`;
  $("page-open").href = page.link;
  if (page.title) suggest(page);
}
$("page-link").oninput = readPage;
/** Say what was found in the pasted text. */
function readPageText() {
  const text = $("page-text").value, { text: sheet, tab, title, artist } = readPaste(text);
  if (title) suggest({ title, artist });
  const n = sheet && pastedChart(sheet).chords.length, capo = /^\{capo: (\d+)\}/.exec(sheet)?.[1];
  $("page-found").textContent = !text.trim() ? "" : n ? `Found ${n} chord${n > 1 ? "s" : ""}${capo ? `, capo on fret ${capo}` : ""}${tab ? ", and a guitar tab" : ""}.${tab && !$("tabs").checked ? " Tick “Also get the guitar tab” above to keep the tab too." : ""}` : tab ? "Found a guitar tab, but no chords." : "No chords found in that text. Copy the part of the page with the chords over the words.";
  return { sheet, tab };
}
$("page-text").oninput = $("tabs").onchange = readPageText;
$("page-paste").hidden = !navigator.clipboard?.readText;
$("page-paste").onclick = async () => {
  fail("");
  let text;
  try { text = await navigator.clipboard.readText(); } catch {
    $("page-found").textContent = "Your browser didn't let the app read what you copied. Paste it in the box instead.";
    return $("page-text").focus();
  }
  $("page-text").value = text.slice(0, LONGEST_PASTE);
  const { sheet, tab } = readPageText();
  if (!sheet && !tab) return;
  if (!$("song-title").value.trim()) { fail("Type the song's title, then press Get chords."); return $("song-title").focus(); }
  form.requestSubmit();
};

/** Look the title and artist up in the chord database and offer what is there. */
let looking = 0;
async function look() {
  const mine = ++looking, title = $("song-title").value, artist = $("song-artist").value;
  Object.assign(picked, { found: [], refused: false });
  let found = [], trouble = "";
  if (title.trim()) {
    $("match-help").textContent = "Looking in the chord database…";
    try { found = await search(title, artist); } catch (e) { trouble = e.message; }
    if (mine !== looking) return;
  }
  if (found[0]?.sure || $("page-link").value) found = found.filter((s) => s.sure); // with a chord page at hand, near misses are only in the way
  picked.found = found;
  drawLook();
  $("hits").hidden = !found.length;
  $("match-help").textContent = trouble || (title.trim() && !found.length && !$("page-link").value ? `Not in the chord database. ${canListen() && videoId($("link").value) ? "Press Listen to this video, or add an audio file." : "Add an audio file and AI will listen for the chords."}` : "");
  const option = (value, name, about) => {
    const input = Object.assign(el("input"), { type: "radio", name: "match", value });
    return { input, node: el("label", "option", input, el("span", "", el("b", "", name), el("small", "", about))) };
  };
  const options = found.map((s, i) => option(i, `${s.title}, ${s.artist}`, !s.sure && artist.trim() ? "Not the same name or artist." : s.real ? "Timed by musicians on the real recording." : s.checked ? "Its key matches the real recording. The chords have no times." : "Unconfirmed: the chords may belong to another song."));
  if (found.length) {
    options.push(option("", "None of these", "Use only my recording."));
    // Only a match on title, artist and key is chosen without asking.
    (options.find((_, i) => found[i]?.sure && found[i].checked) ?? options.at(-1)).input.checked = true;
  }
  $("found").onchange = () => { picked.refused = !chosen(); };
  $("found").replaceChildren(...options.map((o) => o.node));
}
let typing = 0;
for (const id of ["song-title", "song-artist"]) $(id).oninput = () => { clearTimeout(typing); typing = setTimeout(() => { typing = 0; look(); }, 300); };
const chosen = () => picked.found[document.querySelector("#found input:checked")?.value || -1] ?? null;

function setFile(file) {
  if (!file) return;
  picked.file = file;
  $("file-name").textContent = file.name;
  $("drop").classList.add("full");
  $("sung").hidden = $("look-line").hidden = false;
  askNames();
  if (!videoId($("link").value)) suggest(names(file.name.replace(/\.[^.]+$/, "")));
  fail("");
  offerExisting(file);
}
/** A file for a song that is already here most likely belongs to it. */
async function offerExisting(file) {
  $("existing").hidden = true;
  const about = names(file.name.replace(/\.[^.]+$/, "")), song = (await library.list().catch(() => [])).find((s) => sameSong(s, about));
  if (!song || picked.file !== file || picked.replaces) return;
  $("existing").replaceChildren(`You already have “${song.title}”. `, button("inline", "Add the recording to it", () => { clearForm(); added = { id: song.id, file }; location.hash = song.id; }));
  $("existing").hidden = false;
}
let added = null; // a recording for the song that is about to open
$("file").onchange = () => setFile($("file").files[0]);
for (const e of ["dragover", "dragleave", "drop"]) {
  $("drop").addEventListener(e, (ev) => {
    ev.preventDefault();
    $("drop").classList.toggle("over", e === "dragover");
    if (e === "drop") setFile(ev.dataTransfer.files[0]);
  });
}
/* One box finds songs everywhere: the person's own and the chord database while they type, and YouTube when they press Search. */
let finding = 0, pause = 0;
const pickRow = (title, about, act) => { const b = button("find", "", act); b.append(el("b", "", title), el("small", "", about)); return el("li", "", b); };
async function findSongs() {
  const mine = ++finding, text = $("link").value.trim();
  const show = (...kids) => { $("finds").replaceChildren(...kids); $("finds").hidden = !kids.length; };
  if (!isWords(text)) return show();
  let own = [], book = [], trouble = "";
  try { own = match(await library.list(), text, 4); } catch { /* the library says so itself */ }
  try { book = (await find(text, 8)).filter((s) => !own.some((o) => sameSong(o, s))).slice(0, 6); } catch (e) { trouble = e.message; }
  if (mine !== finding) return;
  const from = (kind) => book.filter(kind).map((s) => pickRow(s.title, `${s.artist}${s.checked ? "" : ", may be another song"}`, () => addFromBook(s)));
  const part = (name, rows) => (rows.length ? [el("h3", "", name), el("ul", "", ...rows)] : []);
  show(...part("Your songs", own.map((s) => pickRow(s.title, s.artist, () => { clearForm(); location.hash = s.id; }))),
    ...part("Complete: chords, words and video", from((s) => s.whole)), ...part("Chords and words in time, may lack a video", from((s) => s.real && !s.whole)),
    ...part("Not checked: chords without their times", from((s) => !s.real)),
    ...(own.length || book.length ? [] : [el("p", "help", trouble || (text.length > 1 ? "Not in your songs or the chord database. Press Search to look on YouTube." : ""))]));
}
/** A song picked from the chord database opens right away. Its video and its lyrics are looked up there. */
let adding = false;
async function addFromBook(s) {
  if (adding || work) return;
  adding = true;
  fail("");
  try {
    const song = await library.save(await taught({ id: crypto.randomUUID(), title: s.title, artist: s.artist, youtube: null, chart: chartOf(s, await load(s)) }));
    clearForm();
    location.hash = song.id;
  } catch (e) { fail(e.message); } finally { adding = false; }
}
/** The title and artist can be left alone until something needs a name: a video, a recording, or pasted chords or lyrics. */
function askNames() {
  $("names").hidden = !(videoId($("link").value) || picked.file || $("song-title").value || $("song-artist").value || $("copied").open || $("own-tab").open);
}
for (const id of ["copied", "own-tab"]) $(id).addEventListener("toggle", askNames);

/** Words to search for, rather than a link, even a broken one. */
const isWords = (text) => !!text && !videoId(text) && !/^(https?:|www\.|\S*youtu\.?be\S*\/)\S*$/i.test(text);
function searchNow() {
  const text = $("link").value.trim();
  if (isWords(text)) { fail(""); searchFor(text); } else if (!text) $("link").focus(); else if (!videoId(text)) fail("That doesn't look like a YouTube link.");
}
$("search").onclick = searchNow;
$("link").onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing && !videoId($("link").value)) { e.preventDefault(); searchNow(); } };
startSearch(async (id) => {
  $("link").value = `https://youtu.be/${id}`;
  await $("link").oninput(); // the chord database's answer goes above the button, so wait for it
  if (videoId($("link").value) === id && !$("listen-now").hidden && !document.activeElement?.matches("input, textarea, select, dialog *")) $("listen-now").focus();
});
$("link").oninput = () => {
  clearTimeout(pause);
  pause = setTimeout(findSongs, isWords($("link").value.trim()) ? 150 : 0);
  return (naming = readLink());
};
async function readLink() {
  clearSearch();
  picked.guesses = [];
  const sent = $("link").value.split("#")[1] || "";
  if (isSent(sent) || sent.startsWith("shared=")) { $("link").value = ""; location.hash = sent; return; } // sent or shared songs, pasted instead of opened
  const page = chordPage($("link").value);
  if (page) { // a chord page has its own place, which leaves this one free for a video
    $("link").value = "";
    $("page-link").value = page.link;
    $("copied").open = true;
    readPage();
    $("page-open").focus();
  }
  const id = videoId($("link").value), current = () => videoId($("link").value) === id;
  $("link-help").textContent = "";
  offerListening(id);
  $("search").hidden = !!id;
  askNames();
  if (!id) return;
  const mine = (await library.list().catch(() => [])).find((s) => s.youtube === id);
  if (mine && current()) $("link-help").replaceChildren("You already have this video as ", Object.assign(el("a", "", mine.title), { href: `#${mine.id}` }), ". You can still add it again.");
  try {
    const guesses = await videoDetails(id);
    if (!current()) return;
    picked.guesses = guesses;
    let best = guesses[0];
    suggest(best); // at once, since going through the database takes a moment
    for (const g of guesses) {
      const [top] = await search(g.title, g.artist).catch(() => []);
      if (top?.sure) { best = g; break; }
    }
    if (current()) await suggest(best);
  } catch (e) { if (current()) $("link-help").textContent = `${e.message} You can type the title and artist instead.`; }
}

function offerListening(id) {
  const can = !!id && canListen();
  $("listen").hidden = !id;
  $("listen-now").hidden = $("fast-line").hidden = !can;
  $("listen-help").textContent = can ? "Plays the video here and works out the chords, words and rhythm while it runs. The song opens by itself when it's finished. Choose Share when your browser asks. The sound is not kept."
    : "To have AI listen to a video, open this page in Chrome or Edge on a computer.";
  $("sung").hidden = !can && !picked.file;
  drawLook();
}
/** Words are looked up for whatever is about to be added, so the choice shows with it. */
const drawLook = () => { $("look-line").hidden = !picked.found.length && $("listen-now").hidden && !picked.file; };
$("listen-now").onclick = () => { fail(""); picked.shared = shareTab(); picked.shared.catch(() => {}); form.requestSubmit(); };

const readLook = () => { $("look-up").checked = mayLook(); };
$("look-up").onchange = () => allowLook($("look-up").checked);
readLook();

function clearForm() {
  form.reset();
  readLook();
  Object.assign(picked, { file: null, auto: { title: "", artist: "" }, found: [], replaces: null, guesses: [] });
  naming = null;
  $("file-name").textContent = FILE_HINT;
  $("link-help").textContent = "";
  $("drop").classList.remove("full");
  $("existing").hidden = true;
  offerListening(null);
  clearSearch();
  $("search").hidden = false;
  $("own-tab").open = $("copied").open = false;
  clearTimeout(pause);
  findSongs();
  askNames();
  $("page-steps").hidden = true;
  $("page-found").textContent = "";
  look();
}
/** Bring a song back to the form with a recording, to be listened to, or start right away. */
async function addRecording(song, file, now = false) {
  clearForm();
  $("link").value = song.youtube ? `https://youtu.be/${song.youtube}` : "";
  $("search").hidden = !!song.youtube;
  $("lyrics").value = song.chart.book?.text || (!isTimed(song.chart) && song.chart.lyricsFrom) ? "" : song.chart.lyrics; // words that were looked up are looked up again, to fit this recording
  if (song.chart.book?.text) {
    $("page-link").value = song.chart.book.link;
    $("page-text").value = song.chart.book.text;
    $("copied").open = true;
    readPageText();
  }
  if (song.chart.tab?.source === "pasted") $("tab-text").value = song.chart.tab.text;
  $("tabs").checked = !!(song.chart.tabs || song.chart.tab?.source === "ai"); // it has one already
  $("own-tab").open = !!($("lyrics").value || $("tab-text").value);
  $("song-title").value = song.title;
  $("song-artist").value = song.artist;
  picked.replaces = song;
  setFile(file);
  const looked = look();
  homeAt = 0;
  location.hash = "";
  if (!now) return;
  await looked;
  if (picked.replaces === song) form.requestSubmit();
}

function busy(on) {
  $("progress").hidden = !on;
  form.hidden = on;
}
const NAMING = 6000; // ms
let starting = false;
form.onsubmit = async (e) => {
  e.preventDefault();
  if (work || starting) return;
  // Someone who starts right after pasting a link would otherwise get a song without a name, and without a name its words can't be looked up.
  if (naming) { starting = true; await Promise.race([naming, new Promise((go) => setTimeout(go, NAMING))]); starting = false; }
  const { shared } = picked, fail = (m) => { if (m) shared?.then((s) => s.getTracks().forEach((t) => t.stop()), () => {}); say(m); };
  picked.shared = null;
  const link = $("link").value.trim(), youtube = link ? videoId(link) : null;
  if (link && !youtube && !isWords(link)) return fail("That doesn't look like a YouTube link.");
  clearTimeout(typing);
  if (typing) { typing = 0; await look(); } // names typed a moment ago
  // "None of these" is preset when we're unsure of the database's chart; then comparing it with the recording is still worthwhile.
  const refused = picked.refused && !chosen();
  const match = chosen(), { file: added, found, replaces, guesses } = picked;
  const copied = readPaste($("page-text").value), page = chordPage($("page-link").value);
  if ($("page-text").value.trim() && !copied.text && !copied.tab) return fail("No chords found in the text you pasted from the website.");
  const title = $("song-title").value.trim() || "Untitled", artist = $("song-artist").value.trim();
  const pasted = copied.text ? pastedChart(copied.text, { link: page?.link, site: page?.site, title, artist }) : null;
  const lyrics = $("lyrics").value.trim() ? $("lyrics").value : pasted?.lyrics ?? "";
  // Tabs only come with a song when asked for. A tab that was typed in, or is all there is on a page, was.
  const tabs = $("tabs").checked, text = clean($("tab-text").value) || (tabs || !copied.text ? copied.tab : "");
  if (text && !hasTab(text)) return fail("No tab found in the text you pasted. A tab has six lines of dashes and fret numbers, one for each string.");
  const tab = text ? { source: "pasted", text } : tabs && replaces?.chart.tab?.source === "ai" ? replaces.chart.tab : null;
  if (!added && !shared && !match && !tab && !pasted) {
    if (page) { $("copied").open = true; return fail("Copy the chords from that page, then paste them here."); }
    if (isWords(link) && !$("song-title").value.trim()) return searchNow();
    return fail(found.length ? "Choose one of the songs found in the chord database, or add an audio file."
      : $("song-title").value.trim() ? "This song isn't in the chord database, so add an audio file for AI to listen to, or listen to its video in Chrome or Edge on a computer."
        : "Search for a song, paste a YouTube link, or add an audio file.");
  }
  // Chords someone copied are never replaced by what AI hears: with a recording they become a song of their own.
  const about = { id: (pasted ? null : replaces?.id) ?? crypto.randomUUID(), title, artist, youtube };
  if (!added && !shared) {
    fail("");
    try {
      const song = await library.save(await taught({ ...about, chart: pasted ? { ...pasted, ...(tab && { tab }) } : match ? { ...chartOf(match, await load(match), lyrics), ...(tab && { tab }) } : tabChart(tab) }));
      clearForm();
      location.hash = song.id;
    } catch (err) { fail(err.message); }
    return;
  }
  fail("");
  const mine = (work = new AbortController());
  let awake = null;
  busy(true);
  $("doing").textContent = title;
  try {
    // A song that was heard before is in the same language, so there is no need to find that out again.
    const before = async () => (await library.list().catch(() => [])).find((s) => kin(s, about) && s.chart.language && trust(s.chart) > 1)?.chart.language;
    const asked = $("language").value, language = (asked === "auto" && (languageOf(`${title} ${artist}`) ?? languageOf(lyrics, 0.5) ?? (await before()))) || asked || null, onStep = (step, f) => { $("step").textContent = step; $("bar").value = f; };
    // Words that are known are followed through the song instead of written down by ear, which is quicker and makes no mistakes.
    const stamped = parseLyrics(lyrics), said = (text) => languageOf(text, 0.5);
    let video = null, tellLength, looked = null;
    const length = new Promise((go) => { tellLength = (seconds, name) => go({ seconds, name }); });
    const known = !language ? null : stamped.length && stamped[0].t !== null ? Promise.resolve({ lines: stamped, language: said(lyrics) })
      : lyrics.trim() || !$("look-up").checked ? null
        : length.then(async ({ seconds, name }) => {
          if (name && title === "Untitled") { const g = names(name.title, name.author); Object.assign(about, { title: g.title, artist: artist || g.artist }); $("doing").textContent = g.title; guesses.push(g); }
          looked = await lookUpAny(about, guesses, seconds, mine.signal);
          return looked && { lines: looked.timed ? parseLyrics(looked.text) : null, language: said(looked.text), others: looked.others.map((t) => ({ lines: parseLyrics(t), language: said(t) })) };
        });
    if (shared) {
      $("watch").hidden = false;
      slower = false;
      video = await listen(await shared, youtube, $("watch-screen"), { speed: $("fast").checked ? 2 : 1, language, chordsOnly: !language && !lyrics.trim(), known, onLength: tellLength, signal: mine.signal, onHeard, onAgain, onSlower: () => { slower = true; }, ready: (finish) => { $("enough").onclick = finish; } });
      $("watch").hidden = $("ready").hidden = true;
      document.title = "Working out the song…";
    }
    awake = await navigator.wakeLock?.request("screen").catch(() => null);
    const heard = video ? retime(await video.hearing.finish(onStep), video.slid) : await analyze(await sources.file.getAudio(added), { language, known, onLength: tellLength, signal: mine.signal, onStep });
    if (mine.signal.aborted) return;
    let chart = makeChart(heard, lyrics.trim() ? lyrics : heard.known);
    if (looked && heard.known) chart.lyricsFrom = SITE;
    else if (looked?.timed && !lyrics.trim() && (chart.lyrics = moved(looked.text, chart.heard, chart.duration) ?? "")) chart.lyricsFrom = SITE;
    else if (looked) chart = await withText(chart, looked.text.replace(/\[[^\]]*\]/g, ""), SITE);
    const same = match ?? (refused ? null : found.find((s) => s.sure));
    if (pasted) chart = checkAgainst(chart, { title, artist }, [pasted.chords]);
    else if (same) {
      try { chart = checkAgainst(chart, same, await written(same)); } catch (err) { console.warn("chord database", err); }
    }
    if (video) { chart.offset = video.offset; if (video.part) chart.part = true; }
    if (tab) chart.tab = tab;
    if (tabs) chart.tabs = true;
    if (replaces) chart.view = { ...chart.view, ...replaces.chart.view };
    if (!video) delete chart.view.sound; // a recording that was just added is what they want to hear
    onStep("Comparing it with your other songs", 0.99);
    const song = await library.save(await taught({ ...about, chart }));
    // The chart is what matters. If the recording doesn't fit on the device, it can be added again later.
    let lost = null;
    if (!video) await library.setAudio(song.id, added).catch((x) => { lost = x; console.warn("recording", x); });
    // The guitar takes longest to find, so that happens while the song is already open.
    if (tabs && canSeparate() && tab?.source !== "pasted") findGuitar(song.id, video?.sound ?? added);
    navigator.storage?.persist?.();
    clearForm();
    finished = song.id;
    unkept = lost && "The song is saved, but this device had no room for its recording.";
    location.hash = song.id;
  } catch (err) {
    if (err.name !== "AbortError" && !mine.signal.aborted) {
      console.error(err);
      fail(err instanceof Problem || /device|storage/.test(err.message) ? err.message : "Something went wrong while listening. Reload the page and try again. If it keeps happening on a phone, try a computer.");
    }
  } finally {
    awake?.release();
    work = null;
    $("watch").hidden = $("ready").hidden = true;
    if (!$("home").hidden) document.title = TITLE;
    $("so-far").textContent = "";
    busy(false);
  }
};
let slower = false; // whether the song had to be started over at normal speed
/** While a video plays: how far it is, the chords so far, and word when only the lyrics are still coming. */
function onHeard({ seconds, length, chords, enough, waiting }) {
  $("bar").value = length ? seconds / length : 0;
  $("step").textContent = waiting ? "Waiting for the video to play" : `Heard ${clock(seconds)}${length ? ` of ${clock(length)}` : ""}${slower ? ". Double speed blurs this song's chords, so it plays at normal speed" : ""}`;
  document.title = waiting ? "Waiting for the video" : `Listening ${clock(seconds)}`; // seen from other tabs
  $("so-far").textContent = chords.map((c) => chordName(c)).join("  ");
  $("ready").hidden = !enough;
}
/** The song has ended, and its doubtful lines are played once more. */
function onAgain({ nth, count }) {
  $("bar").value = count ? (nth - 0.5) / count : 1;
  $("step").textContent = count ? `Hearing ${count === 1 ? "one unclear part" : `unclear part ${nth} of ${count}`} again at normal speed` : "Checking for parts it wasn't sure of";
  document.title = "Checking the song…";
  $("ready").hidden = true;
}
$("cancel").onclick = () => work?.abort();
addEventListener("beforeunload", (e) => { if (work) e.preventDefault(); });

/* ---------- Pages ---------- */

/** A song sent from another device, all at once or one code at a time. */
async function takeIn(hash) {
  let next = "";
  try {
    const { song, missing, total } = await receive(hash, localStorage);
    if (song) { await library.save(song); next = song.id; }
    else {
      $("arriving").textContent = `Got ${total - missing.length} of ${total} codes. Now scan code ${missing[0]} on the other device.`;
      $("arriving").hidden = false;
    }
  } catch (e) { fail(e instanceof BadLink || /device|storage/.test(e.message) ? e.message : "That song could not be opened here. Update this browser and try again."); }
  history.replaceState(null, "", `#${next}`);
  return route();
}

/** The song that was just listened to, until its page has said so. */
let finished = null, unkept = null;
function sayFinished({ title, chart }) {
  $("finished-about").textContent = unkept ? unkept : chart.part ? `Heard the first ${clock(chart.duration)}.` : chart.heard.length ? "The whole song was heard, words included." : "The whole song was heard.";
  $("finished").hidden = false;
  // Seen from another tab, the title is the only sign. The message waits until someone is there to read it.
  const name = document.title;
  const seen = () => {
    if (document.hidden) return;
    document.removeEventListener("visibilitychange", seen);
    if (document.title.startsWith("✓")) document.title = name;
    setTimeout(() => { $("finished").hidden = true; }, 6000);
  };
  if (document.hidden) document.title = `✓ Ready: ${title}`;
  document.addEventListener("visibilitychange", seen);
  seen();
}

history.scrollRestoration = "manual"; // the pages share one address, so the browser would put them at each other's place
let homeAt = 0;
async function route() {
  const id = location.hash.slice(1);
  if (!$("home").hidden && id) homeAt = scrollY;
  closeBox();
  if (isSent(id)) return takeIn(id);
  if (id.startsWith("library=")) {
    history.replaceState(null, "", "#"); // the key shouldn't linger in the address
    await route();
    return accept(id);
  }
  if (id.startsWith("search=")) {
    history.replaceState(null, "", "#"); // nor this one
    await route();
    return acceptKey(id);
  }
  if (id.startsWith("shared=")) {
    history.replaceState(null, "", "#");
    await route();
    return take(id);
  }
  if (id) $("arriving").hidden = true;
  if (id && id !== "about") {
    try {
      await openSong(id, { addRecording, forget });
      if (finished === id) sayFinished(await library.get(id));
      finished = null;
      if (added?.id === id) addSound(added.file);
      added = null;
      return;
    } catch (e) { fail(e.message); return location.replace("#"); }
  }
  closeSong();
  document.title = id ? "How Lyricord works" : TITLE;
  $("about").hidden = !id;
  $("home").hidden = !!id;
  if (!id) await drawLibrary().catch((e) => fail(e.message));
  if (!id) renew();
  if (location.hash.slice(1) === id) window.scrollTo(0, id ? 0 : homeAt);
}
addEventListener("hashchange", () => { if (location.hash.length > 1 && !isSent(location.hash.slice(1))) fail(""); route(); });
route();
startStrumming(document.querySelector(".hero"));
startLearning();
/* An app on the Home Screen, or a tab, can stay open for days. When someone comes back to it and a newer version is out, it starts over with that. */
let stale = false; // whether a newer version is out
function renew() {
  const typed = [...form.querySelectorAll("input[type=text], textarea")].some((f) => f.value) || !!picked.file;
  if (stale && !work && !recordings.sending() && !$("box").open && !$("home").hidden && !typed) location.reload(); // otherwise the next time they are on the first page
}
document.addEventListener("visibilitychange", async () => {
  const mine = document.querySelector("script[type=module][src]")?.getAttribute("src");
  if (document.hidden || !mine || !import.meta.env.PROD) return;
  const page = await fetch("./", { cache: "no-cache" }).then((r) => (r.ok ? r.text() : ""), () => ""), newest = /<script[^>]+src="([^"]*assets\/index-[^"]+)"/.exec(page)?.[1];
  stale = !!newest && newest !== mine;
  renew();
});
const drawIfHome = async () => { if (!$("home").hidden) await drawLibrary(); };
startOnline(library.changes, drawIfHome);
startShared(drawIfHome);
startMove(drawIfHome);
if (import.meta.env.PROD) addEventListener("load", () => navigator.serviceWorker?.register("./sw.js").catch((e) => console.warn("offline copy", e)));
