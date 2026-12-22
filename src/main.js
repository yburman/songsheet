// The first page: adding a song, the library, the account, and moving between pages.
import { analyze, Problem } from "./analysis/index.js";
import { LONGEST_LYRICS, makeChart } from "./chart.js";
import { accountsOn, cloud, onUser } from "./data/account.js";
import * as library from "./data/library.js";
import { names, sources, videoDetails, videoId } from "./sources.js";
import { keyName } from "./theory.js";
import { accountBox } from "./ui/account.js";
import { $, closeBox, el, button, sureButton } from "./ui/dom.js";
import { closeSong, openSong } from "./ui/song.js";
import "./style.css";

let user = null, work = null;
const fail = (message) => { $("error").textContent = message; $("error").hidden = !message; };

/* ---------- Library ---------- */

async function drawLibrary() {
  const songs = await library.list();
  $("library").hidden = !songs.length && !user;
  $("songs").replaceChildren(...songs.map((s) => {
    const open = button("open", "", () => (location.hash = s.id));
    open.append(el("b", "", s.title), el("span", "", [s.artist, `Key of ${keyName(s.chart.key)}`, `${Math.round(s.chart.bpm)} bpm`].filter(Boolean).join(", ")));
    const del = sureButton("del", "Remove", "Remove for good?", async () => {
      try { await library.remove(s.id); await drawLibrary(); sync(); } catch (e) { fail(e.message); }
    });
    del.setAttribute("aria-label", `Remove ${s.title}`);
    return el("li", "", open, del);
  }));
}

let syncing = null, again = false;
function sync() {
  if (!user) return Promise.resolve();
  if (syncing) { again = true; return syncing; }
  const owner = user.id;
  $("where").textContent = "Saving to your account…";
  syncing = (async () => {
    try {
      do { again = false; await library.sync(cloud, owner); } while (again && user?.id === owner);
      $("where").textContent = "Saved to your account";
    } catch (e) {
      $("where").textContent = `Saved on this device. Your account could not be updated: ${e.message}`;
      throw e;
    } finally { syncing = null; await drawLibrary(); }
  })();
  syncing.catch(() => {});
  return syncing;
}
addEventListener("online", sync);

$("account").hidden = !accountsOn;
$("account").onclick = () => accountBox(user, { beforeLeaving: sync });
onUser(async (next) => {
  const last = user;
  user = next;
  $("account").textContent = user ? "Account" : "Sign in";
  $("where").textContent = accountsOn ? "Saved on this device. Sign in to keep them on all your devices." : "Saved in this browser";
  if (last && last.id !== user?.id) { await library.forget(last.id); location.hash = ""; }
  if (user) sync(); else drawLibrary().catch(() => {});
}).catch(() => {});

/* ---------- Adding a song ---------- */

const form = $("add"), picked = { file: null, auto: { title: "", artist: "" } };
$("lyrics").maxLength = LONGEST_LYRICS;

/** Fill in names we worked out, without touching anything the person typed. */
function suggest({ title, artist }) {
  for (const [id, v] of [["song-title", title], ["song-artist", artist]]) {
    const key = id.slice(5);
    if (!$(id).value || $(id).value === picked.auto[key]) { $(id).value = v; picked.auto[key] = v; }
  }
}
function setFile(file) {
  if (!file) return;
  picked.file = file;
  $("file-name").textContent = file.name;
  $("drop").classList.add("full");
  $("more").hidden = false;
  if (!videoId($("link").value)) suggest(names(file.name.replace(/\.[^.]+$/, "")));
  fail("");
}
$("file").onchange = () => setFile($("file").files[0]);
for (const e of ["dragover", "dragleave", "drop"]) {
  $("drop").addEventListener(e, (ev) => {
    ev.preventDefault();
    $("drop").classList.toggle("over", e === "dragover");
    if (e === "drop") setFile(ev.dataTransfer.files[0]);
  });
}
$("link").oninput = async () => {
  const id = videoId($("link").value);
  $("link-help").textContent = "";
  if (!id) return;
  $("more").hidden = false;
  try {
    const d = await videoDetails(id);
    if (videoId($("link").value) !== id) return;
    suggest(d);
    $("link-help").textContent = `${d.title}${d.artist ? ` by ${d.artist}` : ""}. The video will play beside the chords.`;
  } catch (e) { if (videoId($("link").value) === id) $("link-help").textContent = e.message; }
};

function busy(on) {
  $("progress").hidden = !on;
  form.hidden = on;
}
form.onsubmit = async (e) => {
  e.preventDefault();
  if (work) return;
  const link = $("link").value.trim(), youtube = link ? videoId(link) : null;
  if (link && !youtube) return fail("That doesn't look like a YouTube link.");
  if (!picked.file) {
    return fail(youtube ? "Add the song's audio file too. YouTube doesn't let apps take the sound from its videos, so the chords have to come from a file."
      : "Choose an audio file first.");
  }
  fail("");
  const file = picked.file, lyrics = $("lyrics").value, title = $("song-title").value.trim() || "Untitled", artist = $("song-artist").value.trim();
  const mine = (work = new AbortController());
  let awake = null;
  busy(true);
  $("doing").textContent = title;
  try {
    awake = await navigator.wakeLock?.request("screen").catch(() => null);
    const heard = await analyze(await sources.file.getAudio(file), {
      language: $("language").value || null, signal: mine.signal,
      onStep: (step, f) => { $("step").textContent = step; $("bar").value = f; },
    });
    const song = await library.save({ id: crypto.randomUUID(), title, artist, youtube, chart: makeChart(heard, lyrics) });
    // The chart is what matters. If the recording doesn't fit on the device, it can be added again later.
    await library.setAudio(song.id, file).catch(() => {});
    navigator.storage?.persist?.();
    form.reset();
    Object.assign(picked, { file: null, auto: { title: "", artist: "" } });
    $("file-name").textContent = $("link-help").textContent = "";
    $("drop").classList.remove("full");
    $("more").hidden = true;
    location.hash = song.id;
    sync();
  } catch (err) {
    if (err.name !== "AbortError") {
      console.error(err);
      fail(err instanceof Problem || /device|storage/.test(err.message) ? err.message : "Something went wrong while listening. Reload the page and try again. If it keeps happening on a phone, try a computer.");
    }
  } finally {
    awake?.release();
    work = null;
    busy(false);
  }
};
$("cancel").onclick = () => work?.abort();
addEventListener("beforeunload", (e) => { if (work) e.preventDefault(); });

/* ---------- Pages ---------- */

async function route() {
  const id = location.hash.slice(1);
  closeBox();
  if (id && id !== "about") {
    try { return await openSong(id, sync); } catch (e) { fail(e.message); return location.replace("#"); }
  }
  closeSong();
  document.title = id ? "How Songsheet works" : "Songsheet: chords for any song";
  $("about").hidden = !id;
  $("home").hidden = !!id;
  window.scrollTo(0, 0);
  if (!id) await drawLibrary().catch((e) => fail(e.message));
}
addEventListener("hashchange", () => { if (location.hash.length > 1) fail(""); route(); });
route();
