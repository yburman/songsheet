// Decides when a song has been heard long enough: when a good stretch of it brought nothing new.
const LEAST = 60, STRETCH = 30, SHORT = 1.2; // seconds

const plain = (c) => `${c.root}${/^m(?!aj)|dim/.test(c.q) ? "m" : ""}`;

/** `segments` are { start, chord } up to `upTo`. Returns { enough, chords }, the chords as { root, q, bass } in order of appearance. */
export function heardEnough(segments, upTo) {
  const held = segments.map((s, i) => ({ ...s, long: (segments[i + 1]?.start ?? upTo) - s.start })).filter((s) => s.chord && s.long >= SHORT);
  const seen = new Map();
  for (const s of held) { const k = plain(s.chord); if (!seen.has(k)) seen.set(k, s); }
  const chords = [...seen.values()].map((s) => ({ root: s.chord.root, q: plain(s.chord).endsWith("m") ? "m" : "", bass: s.chord.root }));
  const from = upTo - STRETCH, recent = held.filter((s) => s.start + s.long > from);
  return { chords, enough: upTo >= LEAST && seen.size > 1 && recent.length > 2 && recent.every((s) => seen.get(plain(s.chord)).start < from) };
}
