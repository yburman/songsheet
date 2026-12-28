// Setting up the online library, and saying how it is doing.
import { connect, disconnect, NAME, place, readInvitation, sync, Trouble } from "../data/online.js";
import { LARGEST, sending, syncRecordings, used } from "../data/recordings.js";
import { carryKey } from "../data/youtube.js";
import { $, button, closeBox, done, el, field, openBox, sureButton } from "./dom.js";
import { bringBox, codeLine, connectingLink, copyButton, drawMove, inPhoneBrowser, toHomeBox } from "./move.js";
import { code } from "./send.js";

const REPO = `https://github.com/new?name=${NAME}&visibility=private`;
const TOKEN = `https://github.com/settings/personal-access-tokens/new?name=Lyricord&description=${encodeURIComponent("Saves my songs from the Lyricord app")}&contents=write`;
const link = (href, text) => Object.assign(el("a", "", text), { href, target: "_blank", rel: "noopener" });
const why = (e) => { if (!(e instanceof Trouble)) console.error(e); return e instanceof Trouble || /device|storage/.test(e.message) ? e.message : "Something went wrong while saving online. It will be tried again."; };

let redraw = () => {};
function say(text) { $("where").textContent = text; $("online").textContent = place() ? "Online library" : "Keep my songs online"; drawMove(); }

/** Sync now and report it. */
export async function refresh() {
  if (!place()) return say("Saved in this browser only");
  say("Checking your online library…");
  try {
    if (await sync()) await redraw();
    await carryKey().catch((e) => console.warn("search key", e));
    const saved = "Saved online. Every device you connect has these songs.";
    say(saved);
    const big = await syncRecordings((nth, count) => say(`Songs are saved online. Saving recording ${nth} of ${count}. Keep this page open.`));
    await redraw();
    say(big ? `${saved} ${big === 1 ? "One recording is" : `${big} recordings are`} over ${LARGEST / 1e6} MB and ${big === 1 ? "stays" : "stay"} on this device. An MP3 or M4A of the song would fit.` : saved);
  } catch (e) { say(why(e)); }
}
addEventListener("beforeunload", (e) => { if (sending()) e.preventDefault(); });
let due = 0;
const soon = () => { clearTimeout(due); due = setTimeout(refresh, 2500); };

export function startOnline(changes, draw) {
  redraw = draw;
  $("online").onclick = () => (place() ? manage() : setUp());
  changes.addEventListener("change", soon);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  addEventListener("online", refresh);
  refresh();
}

export function setUp() {
  const key = field("3. Paste the key here", { type: "password", autocomplete: "off", spellcheck: false, placeholder: "github_pat_…" });
  const error = el("p", "error"), go = Object.assign(el("button", "primary", "Connect"), { type: "submit" }), form = el("form", "stack", key.node, error, go);
  form.onsubmit = async (e) => {
    e.preventDefault();
    go.disabled = true;
    error.textContent = "";
    try { await connect(key.input.value.trim()); refresh(); manage(); } catch (x) { error.textContent = why(x); } finally { go.disabled = false; }
  };
  openBox(el("h2", "", "Keep my songs online"), button("second", "I already did this on another device", bringBox),
    el("p", "", "Songs and their recordings go into a private storage space on your own GitHub account. It is free, and nobody else can see it."),
    el("ol", "steps",
      el("li", "", link(REPO, "Create the storage space"), ". Check that it says Private, then press Create repository."),
      el("li", "", link(TOKEN, "Create a key for it"), ". Set Expiration as late as you can. Under Repository access, choose Only select repositories, then ", el("b", "", NAME), ". Press Generate token and copy it.")),
    form, button("plain", "Cancel", closeBox));
}

const kept = () => { const { count, size } = used(); return count ? ` So far: ${count} recording${count > 1 ? "s" : ""}, ${Math.max(1, Math.round(size / 1e6))} MB.` : ""; };
function manage() {
  const holder = el("div");
  const show = button("done", "Connect another device", () => {
    show.remove();
    holder.replaceChildren(...codeLine("On the other device, open Lyricord and press Bring my songs here. If you don't see that, press Keep my songs online, then I already did this on another device. Type this code:"),
      el("p", "", "Or point the other device's camera at this one and open what it finds."), code(connectingLink()),
      ...copyButton("done", "Copy link", connectingLink(), "Copied. Paste it in Lyricord on the other device."),
      el("p", "small", "The codes and the link are the key to your songs, so don't share them. You do this once per device."));
  });
  openBox(el("h2", "", "Online library"), el("p", "", `Your songs are kept in ${place().repo}, a private repository on GitHub. Recordings are kept there too, and load on your other devices when you open the song.${kept()}`),
    show, holder, sureButton("plain danger", "Disconnect this device", "Press again to disconnect. Songs stay here and online.", () => { disconnect(); refresh(); closeBox(); }), done());
}

/** A connecting code opened on this device. Asks first, because songs on this device will be added to that library. */
export function accept(hash) {
  let where;
  try { where = readInvitation(hash); } catch (e) { return openBox(el("h2", "", "Not connected"), el("p", "", why(e)), done()); }
  const error = el("p", "error"), yes = button("primary", "Connect this device", async () => {
    yes.disabled = true;
    try { await connect(where.token, where.repo); closeBox(); refresh(); if (inPhoneBrowser) toHomeBox(); } catch (e) { error.textContent = why(e); yes.disabled = false; }
  });
  openBox(el("h2", "", "Connect this device?"), el("p", "", `It will show the songs in ${where.repo}, and songs you add here will be saved there. Only continue if that is your own library.`), error, yes, button("done", "Not now", closeBox));
}
