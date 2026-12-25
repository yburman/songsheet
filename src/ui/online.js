// Setting up the online library, and saying how it is doing.
import { connect, disconnect, invitation, NAME, place, readInvitation, sync, Trouble } from "../data/online.js";
import { $, button, closeBox, done, el, field, openBox, sureButton } from "./dom.js";
import { code } from "./send.js";

const REPO = `https://github.com/new?name=${NAME}&visibility=private`;
const TOKEN = `https://github.com/settings/personal-access-tokens/new?name=Lyricord&description=${encodeURIComponent("Saves my songs from the Lyricord app")}&contents=write`;
const link = (href, text) => Object.assign(el("a", "", text), { href, target: "_blank", rel: "noopener" });
const why = (e) => { if (!(e instanceof Trouble)) console.error(e); return e instanceof Trouble || /device|storage/.test(e.message) ? e.message : "Something went wrong while saving online. It will be tried again."; };

let redraw = () => {};
function say(text) { $("where").textContent = text; $("online").textContent = place() ? "Online library" : "Keep my songs online"; }

/** Sync now and report it. */
export async function refresh() {
  if (!place()) return say("Saved in this browser only");
  say("Checking your online library…");
  try {
    if (await sync()) await redraw();
    say("Saved online. Every device you connect has these songs.");
  } catch (e) { say(why(e)); }
}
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
  openBox(el("h2", "", "Keep my songs online"),
    el("p", "", "Songs go into a private storage space on your own GitHub account. It is free, and nobody else can see it."),
    el("ol", "steps",
      el("li", "", link(REPO, "Create the storage space"), ". Check that it says Private, then press Create repository."),
      el("li", "", link(TOKEN, "Create a key for it"), ". Set Expiration as late as you can. Under Repository access, choose Only select repositories, then ", el("b", "", NAME), ". Press Generate token and copy it.")),
    form, button("plain", "Cancel", closeBox));
}

function manage() {
  const page = location.href.split("#")[0], holder = el("div");
  const show = button("done", "Connect another device", () => {
    show.remove();
    holder.replaceChildren(el("p", "", "Point the other device's camera at this code and open what it finds. You only do this once per device."), code(`${page}#${invitation()}`),
      el("p", "small", "This code is the key to your songs, so don't share a picture of it."));
  });
  openBox(el("h2", "", "Online library"), el("p", "", `Your songs are kept in ${place().repo}, a private repository on GitHub. Recordings are not, so they stay on the device you added them on.`),
    show, holder, sureButton("plain danger", "Disconnect this device", "Press again to disconnect. Songs stay here and online.", () => { disconnect(); refresh(); closeBox(); }), done());
}

/** A connecting code opened on this device. Asks first, because songs on this device will be added to that library. */
export function accept(hash) {
  let where;
  try { where = readInvitation(hash); } catch (e) { return openBox(el("h2", "", "Not connected"), el("p", "", why(e)), done()); }
  const error = el("p", "error"), yes = button("primary", "Connect this device", async () => {
    yes.disabled = true;
    try { await connect(where.token, where.repo); closeBox(); refresh(); } catch (e) { error.textContent = why(e); yes.disabled = false; }
  });
  openBox(el("h2", "", "Connect this device?"), el("p", "", `It will show the songs in ${where.repo}, and songs you add here will be saved there. Only continue if that is your own library.`), error, yes, button("done", "Not now", closeBox));
}
