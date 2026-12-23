// The guitar on the first page can be strummed: move the mouse across its strings, or drag a finger over them.
import { pluckHarp, wake } from "./sound.js";

const NOTES = [67, 71, 74, 76, 79, 83]; // G B D E G B, high up: a bright G6 chord
const LEFT = 118, LENGTH = 982; // the strings in the drawing, from bridge to nut
const NEAR = 4;

/** How far string `s` (0 is the lowest) lies below the middle of the neck, `along` the way from bridge (0) to nut (1). */
const height = (s, along) => (s - 2.5) * (8 - 1.44 * along);

/** The strings passed on the way between two points, in the order they are met. A point is { along, down } in the drawing's units. */
export function crossed(from, to) {
  const met = [];
  for (let s = 0; s < 6; s++) {
    const before = from.down - height(s, from.along), after = to.down - height(s, to.along);
    if (before < 0 === after < 0) continue;
    const part = before / (before - after), along = from.along + part * (to.along - from.along);
    if (along >= 0 && along <= 1) met.push({ s, part });
  }
  return met.sort((a, b) => a.part - b.part).map((m) => m.s);
}

/** The string right under a point, or -1. */
export function under({ along, down }) {
  if (along < 0 || along > 1) return -1;
  return NOTES.findIndex((_, s) => Math.abs(down - height(s, along)) <= NEAR);
}

export function startStrumming(hero) {
  const middle = hero.querySelector(".middle"), strings = [...hero.querySelectorAll(".strings path")];
  const still = matchMedia("(prefers-reduced-motion: reduce)"), last = new Array(6).fill(-Infinity);
  let from = null;

  // The guitar is drawn tilted upwards, so the box around its middle line runs from the bridge (bottom left) to the nut (top right).
  function place(e) {
    const box = middle.getBoundingClientRect(), size = Math.hypot(box.width, box.height), cos = box.width / size, sin = box.height / size;
    const x = e.clientX - box.left, y = e.clientY - box.bottom;
    return { along: (x * cos - y * sin) / size, down: ((x * sin + y * cos) / size) * LENGTH };
  }
  function pluck(s, touch) {
    const now = performance.now();
    if (now - last[s] < 60) return;
    last[s] = now;
    // Browsers keep a page silent until it is clicked or touched. A first touch is heard when the finger lifts.
    if (touch || navigator.userActivation?.hasBeenActive !== false) pluckHarp(NOTES[s]);
    if (!still.matches) strings[s].animate({ transform: [0, 3, -2.4, 1.8, -1.2, 0.6, 0].map((y) => `translateY(${y}px)`) }, 380);
  }

  hero.addEventListener("pointerdown", (e) => {
    from = place(e);
    const s = under(from);
    if (s >= 0) pluck(s, true);
  });
  hero.addEventListener("pointermove", (e) => {
    const to = place(e);
    if (from) for (const s of crossed(from, to)) pluck(s, e.pointerType !== "mouse");
    from = to;
  });
  for (const end of ["pointerleave", "pointercancel"]) hero.addEventListener(end, () => { from = null; });
  // A finger that lands on the strings strums instead of scrolling. (touch-action has no effect inside a drawing.)
  hero.querySelector(".reach").addEventListener("touchstart", (e) => { if (e.touches.length === 1) e.preventDefault(); }, { passive: false });
  hero.addEventListener("touchend", wake);
}
