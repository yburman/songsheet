// The guitar tab beside the chords: showing it, following along in it, and changing it.
import { clean, fit, hasTab, LONGEST_TAB, read } from "../tab/text.js";
import { $, button, closeBox, el, field, openBox, sureButton } from "./dom.js";

const ORIGIN = {
  pasted: ["Pasted tab, not checked.", " Lyricord shows it as it was written."],
  ai: ["Heard by AI in this recording, so expect wrong notes.", " It wrote down the guitar it could pick out. The string is wrong more often than the note."],
  made: ["Arranged by the app from the chords and rhythm.", " It fits the song, but it isn't what the musicians play."],
};
let shown = null, drawn = null, columns = 0, lines = [];

/** How many characters fit across the pane. */
function room() {
  const probe = el("pre", "", "-".repeat(50));
  probe.style.cssText = "position:absolute;visibility:hidden;width:max-content";
  $("tab-sheet").append(probe);
  const n = Math.floor($("tab-sheet").clientWidth / (probe.getBoundingClientRect().width / 50));
  probe.remove();
  return Math.max(24, n || 0);
}
const inked = (line) => line.split(/(\d+)/).map((part, i) => (i % 2 ? el("b", "", part) : part));

export function drawTab(tab, moved) {
  shown = tab;
  if (tab !== drawn) { drawn = null; lines = []; }
  if (!tab) return $("tab-sheet").replaceChildren();
  const [lead, rest] = ORIGIN[tab.source];
  $("tab-origin").replaceChildren(el("b", "", lead), rest, moved && tab.source !== "made" ? " Capo and key changes don't move the tab." : "");
  if (!$("pane-tab").clientWidth) return; // hidden: drawn when it is opened
  const fits = room();
  if (drawn && fits === columns) return; // still there from last time
  columns = fits;
  drawn = tab;
  $("tab-sheet").replaceChildren(...read(tab.text).map((b) => {
    if (b.type === "heading") return el("h3", "", b.text);
    if (b.type === "gap") return el("div", "gap");
    if (b.type !== "tab") return el("p", b.type, b.text);
    return el("div", "system", ...fit(b, columns).map((p) => el("pre", "",
      ...p.over.flatMap((l) => (l ? [el("span", "names", l), "\n"] : [])), ...p.strings.flatMap((l) => [...inked(l), "\n"]), ...p.under.flatMap((l) => (l ? [el("span", "names", l), "\n"] : [])))));
  }));
  lines = [...$("tab-sheet").querySelectorAll(".system")];
  lit = -1;
}
addEventListener("resize", () => { if (shown && $("pane-tab").clientWidth && room() !== columns) drawTab(shown, /move the tab/.test($("tab-origin").textContent)); });

/** Mark line `i` as the one being played, and return it. */
let lit = -1;
export function playLine(i) {
  if (i !== lit) { lines[lit]?.classList.remove("live"); lines[i]?.classList.add("live"); lit = i; }
  return lines[i];
}

/**
 * Paste or change a tab. `save(tab)` gets { source, text }, or null to remove it. `only`: the song is nothing but this tab.
 * `shown`: there is a tab on the page, which can also be one that isn't saved. `get` has the app make one: it can `arrange` the chords, `listen` for the guitar, or both.
 */
export function tabBox({ tab, shown, only, arrange, listen, get }, save) {
  const f = field("Your own tab", { value: tab?.text ?? "", rows: 10, maxLength: LONGEST_TAB, spellcheck: false, placeholder: "e|-----0---|\nB|---1---1-|\nG|-0-------|\nD|---------|\nA|-3-------|\nE|---------|" }, "textarea");
  f.input.classList.add("mono");
  f.input.wrap = "off";
  const error = el("p", "error"), form = el("form", "stack", f.node, error, Object.assign(el("button", "primary", "Save tab"), { type: "submit" }));
  form.onsubmit = (e) => {
    e.preventDefault();
    const text = clean(f.input.value);
    if (!hasTab(text)) { error.textContent = "No tab found in that text. A tab has six lines of dashes and fret numbers, one for each string."; return; }
    save({ source: tab?.source ?? "pasted", text });
    closeBox();
  };
  const says = [arrange && "The app can arrange a tab from the chords right away.", listen && `${arrange ? "It then pulls" : "The app can pull"} the guitar out of the recording and ${arrange ? "writes" : "write"} down what it plays. That takes a few minutes, and you can keep using the page.`].filter(Boolean).join(" ");
  const hear = says ? [el("p", "", says), button("primary", arrange ? "Get the tab" : "Listen for the guitar", () => { closeBox(); get(); })] : [];
  const remove = shown && !only ? [sureButton("plain danger", "Remove this tab", "Press again to remove it", () => { save(null); closeBox(); })] : [];
  openBox(el("h2", "", "Guitar tab"), ...hear, form, ...remove, button("plain", "Cancel", closeBox));
}
