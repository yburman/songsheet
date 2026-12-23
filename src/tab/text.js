// Guitar tabs as plain text: six lines of dashes and fret numbers, the way they are shared online.
export const LONGEST_TAB = 20000;
const STRING = /^\s*(?:[A-Ga-g][#b]?\s*)?[|:]?(?=[-\d|:\s.()\[\]<>hpbrsxXtvmPM/\\~*=^]*$)(?=.*-{2})/;
const HEADING = /^\s*\[([^\]\d|][^\]|]{0,40})\]\s*$|^\s*((?:intro|verse|(?:pre-?)?chorus|bridge|solo|outro|interlude|riff|hook)\s*\d*)\s*:?\s*$/i;
const CHORD = /^\(?[A-G][#b]?(?:maj|min|m|M|dim|aug|sus|add|no|\+|°|ø|[\d#b()])*(?:\/[A-G][#b]?)?\)?\*?$/;

export const isString = (line) => STRING.test(line) && line.trim().length > 5;
export const isChords = (line) => {
  const words = line.trim().split(/\s+/).filter((w) => !/^(\||-|x\d+|\(x\d+\)|N\.?C\.?)$/i.test(w));
  return words.length > 0 && words.every((w) => CHORD.test(w));
};
export const clean = (text) => text.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").replace(/[\u2010-\u2015]/g, "-").replace(/\u00a0/g, " ").replace(/\[\/?(?:tab|ch)\]/g, "")
  .split("\n").map((l) => l.trimEnd()).join("\n").replace(/^\n+|\n+$/g, "").slice(0, LONGEST_TAB);
/** Whether text holds at least one group of string lines. */
export const hasTab = (text) => read(text).some((b) => b.type === "tab");

/**
 * Text to blocks: { type: "heading", text }, { type: "chords" | "words", text }, { type: "gap" },
 * and { type: "tab", over, strings, under }, where `over` and `under` are lines such as chord names that must stay lined up with the strings.
 */
export function read(text) {
  const lines = clean(text).split("\n"), out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], h = HEADING.exec(line);
    if (isString(line)) {
      const strings = [];
      while (i < lines.length && isString(lines[i]) && strings.length < 8) strings.push(lines[i++]);
      i--;
      if (strings.length < 3) { strings.forEach((s) => out.push({ type: "words", text: s })); continue; }
      const over = [], under = [];
      while (out.at(-1)?.type === "chords" || (out.at(-1)?.type === "words" && /^[\s\d&+.|PMxXhpb~v^-]+$/.test(out.at(-1).text))) over.unshift(out.pop().text);
      while (i + 1 < lines.length && /^[\s\d&+eaDUV^v.|]+$/.test(lines[i + 1]) && lines[i + 1].trim()) under.push(lines[++i]);
      out.push({ type: "tab", over, strings, under });
    } else if (h) out.push({ type: "heading", text: (h[1] || h[2]).trim() });
    else if (!line.trim()) { if (out.length && out.at(-1).type !== "gap") out.push({ type: "gap" }); }
    else out.push({ type: isChords(line) ? "chords" : "words", text: line });
  }
  return out;
}

/** Cuts a block of string lines into pieces at most `columns` wide, at bar lines where possible. Never inside a number. */
export function fit(block, columns) {
  const { strings, over, under } = block, width = Math.max(...strings.map((s) => s.length));
  const all = strings.map((s) => s.padEnd(width, " ")), heads = strings.map((s) => /^\s*(?:[A-Ga-g][#b]?\s*)?[|:]*/.exec(s)[0]), head = Math.max(...heads.map((h) => h.length));
  const extra = (ls, from, to, pad) => ls.map((l) => (" ".repeat(pad) + l.slice(from, to)).trimEnd());
  const room = Math.max(columns, head + 8), pieces = [];
  // Splitting a chord name in two would spoil it, so a cut also has to fall in a space above the strings.
  const free = (at) => all.every((s) => !(/[^\s|-]/.test(s[at - 1]) && /[^\s|-]/.test(s[at]))) && over.every((l) => !(l[at - 1]?.trim() && l[at]?.trim()));
  const bar = (at) => all.every((s) => s[at - 1] === "|") && free(at);
  for (let from = 0; from < width;) {
    const pad = from ? head : 0, most = from + room - pad;
    let to = width;
    if (most < width) {
      to = most;
      while (to > from + 4 && !bar(to)) to--;
      if (to <= from + Math.min(head + 4, 8)) { to = most; while (to > from + 4 && !free(to)) to--; }
      if (to <= from + 4) to = most;
    }
    pieces.push({
      over: extra(over, from, to, pad), under: extra(under, from, to, pad),
      strings: all.map((s, i) => (from ? heads[i].padEnd(head) : "") + s.slice(from, to)),
    });
    from = to;
  }
  return pieces.filter((p, i) => !i || p.strings.some((s) => /[\d-]/.test(s.slice(head))));
}
