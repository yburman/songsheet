// The guitar tab beside the chords: showing it, pasting one, and having AI draft one.
import { hearGuitar, Problem } from "../analysis/index.js";
import { clean, fit, hasTab, LONGEST_TAB, read } from "../tab/text.js";
import { writeTab } from "../tab/write.js";
import { $, button, closeBox, el, field, openBox, sureButton } from "./dom.js";

const ORIGIN = {
  pasted: ["Pasted tab, not checked.", " Songsheet shows it as it was written."],
  ai: ["Drafted by AI, so expect wrong notes.", " It is meant for one guitar playing alone. The string is wrong more often than the note."],
};
let shown = null, columns = 0;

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
  if (!tab) return $("tab-sheet").replaceChildren();
  const [lead, rest] = ORIGIN[tab.source];
  $("tab-origin").replaceChildren(el("b", "", lead), rest, moved ? " Capo and key changes don't move the tab." : "");
  if (!$("pane-tab").clientWidth) return; // hidden: drawn when it is opened
  columns = room();
  $("tab-sheet").replaceChildren(...read(tab.text).map((b) => {
    if (b.type === "heading") return el("h3", "", b.text);
    if (b.type === "gap") return el("div", "gap");
    if (b.type !== "tab") return el("p", b.type, b.text);
    return el("div", "system", ...fit(b, columns).map((p) => el("pre", "",
      ...p.over.flatMap((l) => (l ? [el("span", "names", l), "\n"] : [])), ...p.strings.flatMap((l) => [...inked(l), "\n"]), ...p.under.flatMap((l) => (l ? [el("span", "names", l), "\n"] : [])))));
  }));
}
addEventListener("resize", () => { if (shown && $("pane-tab").clientWidth && room() !== columns) drawTab(shown, /move the tab/.test($("tab-origin").textContent)); });

/** Paste or change a tab. `save(tab)` gets { source, text }, or null to remove it. `audio` is the recording, when it has been timed. `only`: the song is nothing but this tab. */
export function tabBox({ tab, chart, only, audio }, save) {
  const f = field("Guitar tab", { value: tab?.text ?? "", rows: 10, maxLength: LONGEST_TAB, spellcheck: false, placeholder: "e|-----0---|\nB|---1---1-|\nG|-0-------|\nD|---------|\nA|-3-------|\nE|---------|" }, "textarea");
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
  const extra = only ? [] : tab ? [sureButton("plain danger", "Remove this tab", "Press again to remove it", () => { save(null); closeBox(); })]
    : [el("div", "draft", el("h3", "", "No tab to paste?"), audio
      ? el("p", "", "AI can draft one from your recording. It only works when one guitar plays alone, with no singing or band. Treat the result as a first draft.")
      : el("p", "", "With a recording of one guitar playing alone, AI can draft a tab. Add a recording to this song first."),
    ...(audio ? [button("done", "Draft with AI", () => draft(chart, audio, save))] : []))];
  openBox(el("h2", "", tab ? "Edit tab" : "Add a tab"), form, ...extra, button("plain", "Cancel", closeBox));
}

async function draft(chart, audio, save) {
  const work = new AbortController(), step = el("p", "", "Reading the audio"), bar = Object.assign(el("progress"), { max: 1, value: 0 });
  bar.setAttribute("aria-label", "Progress");
  const stop = () => work.abort();
  openBox(el("h2", "", "Drafting a tab"), step, bar, el("p", "small", "Keep this page open. Your device does the listening."), button("done", "Cancel", closeBox));
  $("box").addEventListener("close", stop, { once: true });
  try {
    const notes = await hearGuitar(audio, { signal: work.signal, onStep: (s, f) => { step.textContent = s; bar.value = f; } });
    const text = notes.length < 8 ? "" : writeTab(notes, chart).slice(0, LONGEST_TAB);
    if (!text) throw new Problem("Too few guitar notes could be heard to write a tab.");
    save({ source: "ai", text: text.slice(0, text.length < LONGEST_TAB ? undefined : text.lastIndexOf("\n\n")) });
    $("box").removeEventListener("close", stop);
    closeBox();
  } catch (e) {
    $("box").removeEventListener("close", stop);
    if (e.name === "AbortError") return;
    console.error(e);
    openBox(el("h2", "", "No tab this time"), el("p", "", e instanceof Problem ? e.message : "Something went wrong while listening. Reload the page and try again."), button("done", "Close", closeBox));
  }
}
