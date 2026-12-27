// Getting songs into the app on an iPhone's Home Screen, which can't see what Safari has saved.
import * as library from "../data/library.js";
import { collect, isCode, leave, showCode } from "../data/code.js";
import { fromText, toText } from "../data/move.js";
import { invitation, place, Trouble } from "../data/online.js";
import { $, button, closeBox, done, el, field, openBox } from "./dom.js";
import { accept, setUp } from "./online.js";

const some = (n) => `${n} song${n === 1 ? "" : "s"}`;
const why = (e) => { if (!(e instanceof Trouble)) console.error(e); return e instanceof Trouble || /device|storage/.test(e.message) ? e.message : "Something went wrong. Close the app, open it again and try once more."; };
/** Only Apple's browsers have `navigator.standalone`; it is true in an app opened from the Home Screen. */
const onHomeScreen = navigator.standalone === true;
export const inPhoneBrowser = navigator.standalone === false && navigator.maxTouchPoints > 0;

let count = 0, redraw = () => {};
/** Show the way in or out, whichever this place needs. `songs` is how many are saved here, when that changed. */
export function drawMove(songs = count) {
  count = songs;
  $("bring").hidden = !(onHomeScreen && !place() && !count);
  $("to-home").hidden = !(inPhoneBrowser && (place() || count));
}
export function startMove(draw) {
  redraw = draw;
  $("bring-now").onclick = bringBox;
  $("to-home").onclick = toHomeBox;
  drawMove();
}

/** The link that connects another device. It is copied as is, since it holds the key. */
export const connectingLink = () => `${location.href.split("#")[0]}#${invitation()}`;

/** A button that copies `text`, and says so. The text has to be ready before the press: Safari allows no waiting in between. */
export function copyButton(cls, label, text, copied) {
  const status = el("p", "small");
  status.setAttribute("role", "status");
  return [button(cls, label, async () => {
    try { await navigator.clipboard.writeText(text); status.textContent = copied; } catch { status.textContent = "This browser didn't allow copying."; }
  }), status];
}

/** Makes a code to type on the other device, and shows it as soon as it is ready. */
export function codeLine(how) {
  const line = el("p", "key", "Making a code…");
  line.setAttribute("role", "status");
  leave().then((code) => { line.textContent = showCode(code); }, (e) => { line.className = "error"; line.textContent = why(e); });
  return [el("p", "", how), line, el("p", "small", "Capitals and dashes don't matter. It works for 12 hours.")];
}

/** In Safari: what the Home Screen app needs. */
export async function toHomeBox() {
  const title = el("h2", "", "Use on the Home Screen"), intro = "The Home Screen app keeps its songs apart from Safari, so it has to get them once. If it isn't there yet, use Safari's Share menu, then Add to Home Screen.";
  if (place()) {
    return openBox(title, el("p", "", intro), ...codeLine("Open Lyricord from your Home Screen, press Bring my songs here, and type this code:"),
      ...copyButton("done", "Copy instead of typing", connectingLink(), "Copied. In the Home Screen app, press Paste."),
      el("p", "small", "This is the key to your songs, so type or paste it only in Lyricord."), done());
  }
  let text;
  try { text = await toText(await library.list()); } catch (e) { return openBox(title, el("p", "error", why(e)), done()); }
  openBox(title, el("p", "", intro),
    el("p", "", "Press Copy, open Lyricord from your Home Screen, press Bring my songs here, then Paste."),
    ...copyButton("primary", "Copy my songs", text, "Copied. Now open Lyricord from your Home Screen."),
    el("p", "small", "This copies the songs you have now. Recordings and chord swaps stay here. To keep both places the same from now on, and get a code you can type, keep your songs online."),
    button("plain", "Keep my songs online", setUp), done());
}

/** In the Home Screen app, or on any device that can't open a connecting link: type the code, or paste what was copied. */
export function bringBox(typed) {
  const box = field("Code", { value: typeof typed === "string" ? typed : "", autocomplete: "off", autocapitalize: "characters", spellcheck: false, placeholder: "K7QF-2M9X-TB4D" });
  const error = el("p", "error"), go = Object.assign(el("button", "primary", "Continue"), { type: "submit" });
  const use = async (text) => {
    if (go.disabled) return;
    error.textContent = "";
    go.disabled = true;
    go.textContent = "Looking…";
    try {
      const got = isCode(text) ? { library: await collect(text) } : await fromText(text);
      if (!error.isConnected || !$("box").open) return; // closed in the meantime
      if (got.library) return accept(got.library);
      await add(got);
    } catch (e) { error.textContent = why(e); } finally { go.disabled = false; go.textContent = "Continue"; }
  };
  const paste = button("done", "Paste", async () => {
    let text;
    try { text = await navigator.clipboard.readText(); } catch { error.textContent = "The app wasn't allowed to read what you copied. Hold your finger on the box and choose Paste."; return box.input.focus(); }
    await use(text);
  });
  const form = el("form", "stack", box.node, error, go);
  form.onsubmit = (e) => { e.preventDefault(); use(box.input.value); };
  openBox(el("h2", "", "Bring my songs here"),
    el("p", "", "Where your songs are, such as your computer, open Lyricord and press Online library, then Connect another device. Type the code it shows."),
    form, ...(navigator.clipboard?.readText ? [paste] : []),
    ...(onHomeScreen ? [el("p", "small", "Songs only in Safari on this phone? There, press Use on the Home Screen under Your songs. Then come back and press Paste.")] : []),
    button("plain", "Cancel", closeBox));
}

/** Save pasted songs. One that is already here stays, unless the pasted one was changed later. */
async function add({ songs, unread }) {
  const here = new Map((await library.list()).map((s) => [s.id, s.updated]));
  const fresh = songs.filter((s) => !(here.get(s.id) >= s.updated));
  for (const s of fresh) await library.put(s);
  if (fresh.length) library.changes.dispatchEvent(new Event("change"));
  await redraw();
  const left = unread ? ` ${some(unread)} could not be read.` : "";
  openBox(el("h2", "", fresh.length ? `${some(fresh.length)} added` : "Nothing new"),
    el("p", "", (fresh.length ? "Songs you add later in Safari or on your computer won't show up here by themselves, unless you keep your songs online." : "These songs are already here.") + left),
    ...(place() ? [] : [button("plain", "Keep my songs online", setUp)]), done());
}
