// Sharing songs from the online library with other people, and taking a copy of theirs.
import * as library from "../data/library.js";
import { place, Trouble } from "../data/online.js";
import { isCode } from "../data/code.js";
import { find, NotReady, prepare, readKey, share, SHARED, shares, showKey, stop } from "../data/shared.js";
import { $, button, closeBox, done, el, field, openBox, sureButton } from "./dom.js";
import { bringBox } from "./move.js";
import { setUp } from "./online.js";
import { code } from "./send.js";

const REPO = `https://github.com/new?name=${SHARED}&visibility=public`;
const TOKEN = `https://github.com/settings/personal-access-tokens/new?name=${encodeURIComponent("Lyricord sharing")}&description=${encodeURIComponent("Shares copies of songs from the Lyricord app")}&contents=write`;
const link = (href, text) => Object.assign(el("a", "", text), { href, target: "_blank", rel: "noopener" });
const why = (e) => { if (!(e instanceof Trouble)) console.error(e); return e instanceof Trouble || /device|storage/.test(e.message) ? e.message : "Something went wrong. Reload the page and try again."; };
const some = (n) => `${n} song${n === 1 ? "" : "s"}`;

let redraw = () => {};
export function startShared(draw) {
  redraw = draw;
  $("share").onclick = open;
  $("take").onclick = () => take();
}

/** Ticks beside songs, all on at first. `chosen()` lists the ticked ones; `onchange` hears how many there are. */
function picker(songs, onchange) {
  const boxes = songs.map((s) => Object.assign(el("input"), { type: "checkbox", checked: true }));
  const chosen = () => songs.filter((_, i) => boxes[i].checked);
  const all = button("plain", "", () => { const on = chosen().length < songs.length; for (const b of boxes) b.checked = on; tell(); });
  const tell = () => { all.textContent = chosen().length < songs.length ? "Select all" : "Select none"; onchange(chosen().length); };
  const list = el("ul", "picks", ...songs.map((s, i) => { const name = el("span", "", el("b", "", s.title), s.artist && ` ${s.artist}`); name.dir = "auto"; return el("li", "", el("label", "check", boxes[i], name)); }));
  list.onchange = tell;
  tell();
  return { nodes: songs.length > 1 ? [all, list] : [list], chosen };
}
/** Run `act` for a pressed button, with a word on what is happening and what went wrong. */
async function working(pressed, error, text, act) {
  const was = pressed.textContent;
  pressed.disabled = true;
  pressed.textContent = text;
  error.textContent = "";
  try { await act(); } catch (e) {
    if (e instanceof NotReady) return prepareBox(e.message);
    error.textContent = why(e);
  }
  pressed.disabled = false;
  pressed.textContent = was;
}

/* ---------- Sharing ---------- */

const TITLE = "Share my songs";
async function open() {
  if (!place()) return openBox(el("h2", "", TITLE), el("p", "", "People load the songs from the internet, so your songs have to be kept online first."), button("primary", "Keep my songs online", setUp), button("done", "Not now", closeBox));
  const wait = el("p", "", "Checking what you share…");
  openBox(el("h2", "", TITLE), wait, done());
  try {
    const now = await shares();
    if (!wait.isConnected) return; // closed in the meantime
    if (now.length) listBox(now); else await pickBox();
  } catch (e) {
    if (!wait.isConnected) return;
    if (e instanceof NotReady) prepareBox(e.message); else wait.replaceWith(el("p", "error", why(e)));
  }
}

function prepareBox(problem) {
  const key = field("3. Paste the key here", { type: "password", autocomplete: "off", spellcheck: false, placeholder: "github_pat_…" });
  const error = el("p", "error", problem), go = Object.assign(el("button", "primary", "Continue"), { type: "submit" }), form = el("form", "stack", key.node, error, go);
  form.onsubmit = (e) => { e.preventDefault(); working(go, error, "Checking…", async () => { await prepare(key.input.value.trim()); await open(); }); };
  openBox(el("h2", "", "Set up sharing"),
    el("p", "", "You do this once. Shared songs go into a second, public storage space, encrypted so that only people with your key can read them. Your own library stays private."),
    el("ol", "steps",
      el("li", "", link(REPO, "Create the space for shared songs"), ". Check that it says Public, then press Create repository."),
      el("li", "", link(TOKEN, "Create a key for it"), ". Set Expiration as late as you can. Under Repository access, choose Only select repositories, then ", el("b", "", SHARED), ". Press Generate token and copy it.")),
    form, button("plain", "Cancel", closeBox));
}

async function pickBox() {
  const songs = await library.list();
  if (!songs.length) return openBox(el("h2", "", TITLE), el("p", "", "Add a song first."), done());
  const error = el("p", "error"), go = button("primary", "", () => working(go, error, "Sharing…", async () => {
    const picked = list.chosen();
    showBox(await share({ ids: picked.map((s) => s.id), all: picked.length === songs.length }));
  }));
  const list = picker(songs, (n) => { go.textContent = n ? `Share ${some(n)}` : "Choose a song"; go.disabled = !n; });
  openBox(el("h2", "", TITLE), el("p", "", "People you give the key to get their own copy. They can't change yours."), ...list.nodes, error, go, button("done", "Cancel", closeBox));
}

function showBox(made) {
  const key = showKey(made), address = `${location.href.split("#")[0]}#shared=${key.replace("-", "")}`, status = el("p", "small");
  status.setAttribute("role", "status");
  const copy = button("done", "Copy link", async () => {
    try { await navigator.clipboard.writeText(address); status.textContent = "Copied."; } catch { status.textContent = "This browser didn't allow copying."; }
  });
  const send = navigator.share ? [button("done", "Send link", () => navigator.share({ title: "Songs on Lyricord", url: address }).catch(() => {}))] : [];
  openBox(el("h2", "", `${some(made.count)} shared`), el("p", "", "Scan this with a phone's camera."), code(address),
    el("p", "", "Or open Lyricord, press Add shared songs, and type this key:"), el("p", "key", key), ...send, copy, status,
    el("p", "small", "Anyone with the key can take a copy. Recordings are not included."), button("plain", "All shared songs", open), done());
}

function listBox(now) {
  const error = el("p", "error");
  openBox(el("h2", "", TITLE), el("p", "", "Each key gives a copy of the songs as they were when you shared them. Press Update to pass on what changed since."),
    el("ul", "shares", ...now.map((s) => {
      const update = button("plain", "Update", () => working(update, error, "Updating…", async () => showBox(await share(s))));
      const end = sureButton("plain danger", "Stop sharing", "Press again to stop", () => working(end, error, "Stopping…", async () => { await stop(s.key); await open(); }));
      return el("li", "", el("b", "key", showKey(s)), el("span", "", `${s.all ? `All songs (${s.count})` : some(s.count)}, ${new Date(s.made).toLocaleDateString()}`), el("div", "", button("plain", "Show code", () => showBox(s)), update, end));
    })), error, button("primary", "Share under a new key", pickBox), done());
}

/* ---------- Taking a copy ---------- */

/** Ask for a key, or use the one in a link that was opened. */
export function take(hash = "") {
  const key = field("Key", { value: hash.replace("shared=", ""), autocomplete: "off", autocapitalize: "characters", spellcheck: false, placeholder: "K7QF2-M9XTB", required: true });
  const error = el("p", "error"), go = Object.assign(el("button", "primary", "Find songs"), { type: "submit" }), form = el("form", "stack", key.node, error, go);
  form.onsubmit = (e) => {
    e.preventDefault();
    if (isCode(key.input.value)) return bringBox(key.input.value); // a code for connecting one's own device, typed in the wrong place
    working(go, error, "Looking…", async () => { const got = await find(readKey(key.input.value)); if (form.isConnected && $("box").open) await foundBox(got); });
  };
  openBox(el("h2", "", "Add shared songs"), el("p", "", "Type the key you were given, or paste the link."), form, button("done", "Cancel", closeBox));
  if (hash) form.requestSubmit();
}

async function foundBox({ songs, unread }) {
  const mine = new Set((await library.list()).map((s) => s.id)), fresh = songs.filter((s) => !mine.has(s.id)), have = songs.length - fresh.length;
  const notes = [have && `${some(have)} already in your list will stay as ${have === 1 ? "it is" : "they are"}.`, unread && `${some(unread)} could not be read.`].filter(Boolean).join(" ");
  if (!fresh.length) return openBox(el("h2", "", "Nothing new"), el("p", "", notes || "There are no songs under that key."), done());
  const error = el("p", "error"), go = button("primary", "", () => working(go, error, "Adding…", async () => {
    for (const s of list.chosen().reverse()) await library.save(s); // the first one last, so it ends up on top
    closeBox();
    await redraw();
  }));
  const list = picker(fresh, (n) => { go.textContent = n ? `Add ${some(n)}` : "Choose a song"; go.disabled = !n; });
  openBox(el("h2", "", `${some(fresh.length)} shared with you`), el("p", "", `You get your own copy, to change as you like. ${notes}`), ...list.nodes, error, go, button("done", "Cancel", closeBox));
}
