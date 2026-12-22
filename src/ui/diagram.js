import { barre } from "../theory.js";
import { svg } from "./dom.js";

export function diagram(v) {
  if (!v) return "";
  const high = Math.max(...v), low = Math.min(...v.filter((f) => f > 0), 99);
  const base = high <= 4 ? 1 : low, x = (s) => 12 + s * 10, y = (f) => 16 + (f - base) * 14 + 7;
  let g = "";
  for (let s = 0; s < 6; s++) g += `<path class="g" d="M${x(s)} 16v56"/>`;
  for (let f = 0; f <= 4; f++) g += `<path class="${!f && base === 1 ? "nut" : "g"}" d="M12 ${16 + f * 14}h50"/>`;
  if (base > 1) g += `<text x="4" y="${y(base) + 3}">${base}</text>`;
  const b = barre(v);
  if (b) g += `<path class="bar" d="M${x(b.from)} ${y(b.fret)}H${x(b.to)}"/>`;
  v.forEach((f, s) => {
    if (f > 0) g += `<circle class="dot" cx="${x(s)}" cy="${y(f)}" r="4.5"/>`;
    else g += `<text x="${x(s)}" y="10">${f ? "×" : "○"}</text>`;
  });
  return svg("-2 0 76 74", g, "diagram");
}
