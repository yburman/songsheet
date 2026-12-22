export const $ = (id) => document.getElementById(id);
export const el = (tag, cls, ...kids) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.append(...kids);
  return n;
};
/** For drawings only: `inner` is never text from a person or a song. */
export const svg = (view, inner, cls = "") => {
  const t = document.createElement("template");
  t.innerHTML = `<svg viewBox="${view}" class="${cls}" aria-hidden="true">${inner}</svg>`;
  return t.content.firstChild;
};
export const button = (cls, text, onclick) => Object.assign(el("button", cls, text), { type: "button", onclick });
export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const box = $("box");
box.onclick = (e) => { if (e.target === box) box.close(); };
export function openBox(...kids) {
  box.replaceChildren(...kids);
  if (!box.open) box.showModal();
}
export const closeBox = () => box.close();
export const boxOpen = () => box.open;
export const done = () => button("done", "Done", closeBox);

/** A labelled field: field("Title", { value }) or field("Lyrics", {}, "textarea"). */
export function field(label, props, tag = "input") {
  const input = Object.assign(document.createElement(tag), props);
  return { input, node: el("label", "entry", el("span", "", label), input) };
}
/** Ask twice before removing: the first press changes the label. */
export function sureButton(cls, text, sure, act) {
  let armed = false;
  const b = button(cls, text, () => {
    if (armed) return act();
    armed = true;
    b.textContent = sure;
    setTimeout(() => { armed = false; b.textContent = text; }, 4000);
  });
  return b;
}
