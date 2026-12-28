// Finding a video by name on the first page: the search, its results, and setting it up once.
import { forgetKey, keepKey, keyLink, onYouTube, readKeyLink, searchKey, SearchTrouble, searchVideos } from "../data/youtube.js";
import { videoId } from "../sources.js";
import { $, button, closeBox, done, el, field, openBox, sureButton } from "./dom.js";
import { code } from "./send.js";

const link = (href, text) => Object.assign(el("a", "", text), { href, target: "_blank", rel: "noopener" });
const why = (e) => { if (!(e instanceof SearchTrouble)) console.error(e); return e instanceof SearchTrouble ? e.message : "The search didn't work. Reload the page and try again."; };

let asked = 0, choose = () => {};
/** `onChoose` gets the id of the video that was picked. */
export function startSearch(onChoose) { choose = onChoose; }

const show = (...kids) => { $("videos").replaceChildren(...kids); $("videos").hidden = !kids.length; };
export function clearSearch() { asked++; show(); }

const about = (v) => [el("b", "", v.title), el("small", "", [v.channel, v.year].filter(Boolean).join(", "))];
function picture(v) {
  const img = Object.assign(el("img"), { alt: "", width: 320, height: 180, loading: "lazy", referrerPolicy: "no-referrer" });
  if (v.picture) img.src = v.picture;
  return img;
}

export async function searchFor(words) {
  const mine = ++asked;
  if (!searchKey()) {
    return show(el("p", "help", link(onYouTube(words), `See “${words}” on YouTube`), ", then copy the video's link and paste it here."),
      button("plain", "Show results here instead (set up once)", () => setUp(words)));
  }
  show(el("p", "help", "Searching YouTube…"));
  let found;
  try { found = await searchVideos(words); } catch (e) {
    if (mine === asked) show(Object.assign(el("p", "help", why(e), " ", link(onYouTube(words), "Search on YouTube")), { role: "alert" }), settings());
    return;
  }
  if (mine !== asked) return;
  if (!found.length) return show(el("p", "help", "YouTube found no videos for that. Try the song's name with the artist."));
  results(words, found);
}

function results(words, found) {
  const list = el("ul", "videos", ...found.map((v) => {
    const b = button("", "", () => {
      const again = button("plain", "Choose another video", () => { results(words, found); $("videos").querySelector("li button").focus(); });
      choose(v.id);
      show(el("div", "video-row", picture(v), el("span", "", ...about(v))), again);
    });
    b.className = "video-row";
    b.append(picture(v), el("span", "", ...about(v)));
    return el("li", "", b);
  }));
  show(el("div", "bar", el("p", "", "Results from ", link(onYouTube(words), "YouTube")), settings()), list);
}

/* ---------- The video of one song ---------- */

/** Finds a video for a song that is open. `use` gets its id. */
export function videoBox({ title, artist }, use) {
  const words = [title, artist].filter(Boolean).join(" "), found = el("div"), pick = (id) => { closeBox(); use(id); };
  const pasted = field("Paste the video's link", { type: "text", inputMode: "url", placeholder: "https://…" }), error = Object.assign(el("p", "error"), { role: "alert" });
  const form = el("form", "stack", pasted.node, error, Object.assign(el("button", "primary", "Use this video"), { type: "submit" }));
  form.onsubmit = (e) => { e.preventDefault(); const id = videoId(pasted.input.value); if (id) pick(id); else error.textContent = "That doesn't look like a YouTube link."; };
  const search = async () => {
    found.replaceChildren(el("p", "", "Searching YouTube…"));
    try {
      const list = await searchVideos(words);
      found.replaceChildren(el("p", "", "Results from ", link(onYouTube(words), "YouTube")), el("ul", "videos", ...list.map((v) => { const b = button("video-row", "", () => pick(v.id)); b.append(picture(v), el("span", "", ...about(v))); return el("li", "", b); })));
    } catch (e) { found.replaceChildren(el("p", "error", why(e))); }
  };
  if (searchKey()) search();
  else found.append(el("p", "", link(onYouTube(words), "Look for it on YouTube"), ", then copy the video's link and paste it below."),
    button("done", "Find videos by itself from now on (set up once)", () => setUp(words, () => videoBox({ title, artist }, use))));
  openBox(el("h2", "", "Choose a video"), found, form, button("done", "Cancel", closeBox));
}

/* ---------- Setting up ---------- */

const settings = () => button("plain", "Search settings", manage);

export function setUp(words, then = () => words && searchFor(words)) {
  const key = field("4. Paste the key here", { type: "password", autocomplete: "off", spellcheck: false });
  const error = Object.assign(el("p", "error"), { role: "alert" }), go = Object.assign(el("button", "primary", "Turn on search"), { type: "submit" }), form = el("form", "stack", key.node, error, go);
  form.onsubmit = async (e) => {
    e.preventDefault();
    go.disabled = true;
    error.textContent = "";
    try { await keepKey(key.input.value.trim()); closeBox(); then(); } catch (x) { error.textContent = why(x); } finally { go.disabled = false; }
  };
  openBox(el("h2", "", "Search YouTube here"),
    el("p", "", "YouTube asks for a free key from your own Google account. It allows 100 searches a day and needs no payment card. You do this once."),
    el("ol", "steps",
      el("li", "", link("https://console.cloud.google.com/apis/library/youtube.googleapis.com", "Open YouTube Data API v3"), ". Create a project if Google asks for one, with any name. Then press ", el("b", "", "Enable"), "."),
      el("li", "", link("https://console.cloud.google.com/apis/credentials", "Open Credentials"), ". Press Create credentials, then ", el("b", "", "API key"), "."),
      el("li", "", "So nobody else can use the key, limit it to websites and add ", el("b", "", `${location.origin}/*`), ". Under API restrictions, choose YouTube Data API v3. Save, then copy the key.")),
    form, el("p", "small", "The key stays in this browser and, if you keep your songs online, in that private storage, so your other devices can search too. Searches go to YouTube, under ", link("https://www.youtube.com/t/terms", "YouTube's terms"), " and ", link("https://policies.google.com/privacy", "Google's privacy policy"), "."),
    button("plain", "Cancel", closeBox));
}

function manage() {
  const holder = el("div"), other = button("done", "Use it on another device", () => {
    other.remove();
    holder.replaceChildren(el("p", "", "Point the other device's camera at this code and open what it finds."), code(`${location.href.split("#")[0]}#${keyLink()}`),
      el("p", "small", "The code holds your key, so don't share a picture of it."));
  });
  openBox(el("h2", "", "YouTube search"), el("p", "", "Your key allows 100 searches a day. Looking at the same results again doesn't count."),
    other, holder, button("done", "Use a different key", () => setUp()),
    sureButton("plain danger", "Turn off on this device", "Press again to turn it off", () => { forgetKey(); clearSearch(); closeBox(); }), done());
}

/** A key opened from another device's code. */
export function acceptKey(hash) {
  const key = readKeyLink(hash);
  if (!key) return openBox(el("h2", "", "Search isn't on yet"), el("p", "", "That code is incomplete. Show it again on the other device."), done());
  const error = Object.assign(el("p", "error"), { role: "alert" }), yes = button("primary", "Turn on search", async () => {
    yes.disabled = true;
    try { await keepKey(key); closeBox(); $("link").focus(); } catch (e) { error.textContent = why(e); yes.disabled = false; }
  });
  openBox(el("h2", "", "Search YouTube on this device?"), el("p", "", "This saves the key from your other device in this browser. Only continue if the code is your own."), error, yes, button("done", "Not now", closeBox));
}
