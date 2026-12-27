// Goes through a song whose words were looked up or pasted with times, while the song is still arriving, and finds the moment of every word.
// It also checks that the words belong to the singing at all, and finds them when the recording starts earlier or later than the written times.
import { pieceFrom } from "./follow.js";
import { languageOf } from "./words.js";

const LOOSE = 1.5, TIGHT = 0.9; // seconds a line may be off its time, before and after the first piece was found
const SOONER = 0.6; // the share of that by which a line may come too soon: singers are late more often than early
const BELONGS = 1.2, DOUBT = 0.6, TRIAL = 3; // how much better the right words have to do than other lines of the same song, and over how many pieces
const STANDS = 0.9, SEEKS = 4, REACH = 50; // how clearly a place has to stand out; how often, and how many seconds around, to look for words that aren't where they should be
const LONGEST_WORD = 0.8;
const SAME = 0.2; // seconds the times may move before a piece that was read ahead has to be read again

const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const mean = (list) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);

/**
 * `lines` are { t, text } in order. `ask(job, input)` reaches the speech model (see lyrics.worker.js), `sound(from, to)` gives a stretch of the
 * song for it, and `until(t)` resolves to { length, over } once the song has arrived up to `t` or has ended. `onWord(t)` tells how far it got.
 * `crew()` gives more models like `ask`, when there are any to spare, to read ahead with. That is only for a song that is there from the start.
 * Returns { lines: [{ words: [{ w, t, e }] }], language, fit }, or null when these aren't the words of this song. A song may change its language
 * on the way: Hebrew, Greek, Korean and Hindi lines are told by their letters, and `language` is about the others, or about all when all look the same.
 */
export async function singAlong(lines, { ask, sound, until, language = null, onWord = () => {}, crew = () => [] }) {
  const all = lines.map((l) => ({ t: l.t, words: l.text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)) })).filter((l) => l.words.length);
  const own = new Map(all.map((l) => [l, languageOf(l.words.join(" "), 0.5)])), mixed = new Set(own.values()).size > 1;
  let plain = mixed && [...own.values()].includes(language) ? null : language; // of the lines whose letters don't tell
  /** The language most of these lines are in. The sound has to be in the model's hands already, or be given, in case it has to say. */
  async function tongue(list, audio, model = ask) {
    const count = new Map();
    for (const l of list) count.set(own.get(l), (count.get(own.get(l)) ?? 0) + l.words.length);
    const [top] = [...count].sort((a, b) => b[1] - a[1])[0];
    if (top) return top;
    if (!plain && audio) { plain = await model("language", { audio }); if (mixed && [...own.values()].includes(plain)) plain = null; }
    return plain ?? "en";
  }
  let shift = 0, loose = LOOSE, seeks = 0, slides = 0, scores = [], done = [];
  const text = (list) => list.map((l) => l.words.join(" ")).join(" ");

  /** Compares what the model hears with every place in the words nearby. Returns how far the times are off, or null when nothing stands out. */
  async function seek(from, to) {
    const near = all.map((l, i) => i).filter((i) => Math.abs(all[i].t + shift - from) < REACH), parts = near.map((i) => all.filter((l, k) => k >= i && l.t < all[i].t + (to - from) - 2)), texts = [];
    for (const list of parts) texts.push({ text: text(list), language: await tongue(list) });
    if (near.length < 3) return null;
    const fits = await ask("fits", { texts });
    // The model is surer of some languages than of others, so a place only has to beat others in its own.
    const usual = texts.map(({ language }) => { const like = fits.filter((_, k) => texts[k].language === language); return middle(like.length < 3 ? fits : like); });
    const worth = fits.map((f, k) => f - usual[k] - 0.01 * Math.abs(all[near[k]].t + shift - from)), k = worth.indexOf(Math.max(...worth)), start = all[near[k]].t;
    if (fits[k] - usual[k] < STANDS) return null;
    // The end of the line before may be in the piece too, so it is given something to hold on to. The first line can start anywhere, so its words get room.
    const some = all.slice(Math.max(0, near[k] - 1)).filter((l) => l.t < start + (to - from) - 3);
    return place(some, from, to, start);
  }
  /** How far the times are off when these lines are in this piece, whose first moment would be `start` in their times. */
  async function place(some, from, to, start, early = 6) {
    const r = await ask("follow", { language: await tongue(some), seconds: to - from, lines: some.map((l) => ({ words: l.words, from: l.t - start - early, to: l.t - start + 14 })) });
    if (!r) return null;
    let n = 0;
    const off = some.map((l) => { const t = from + r.times[n] - l.t; n += l.words.length; return t; });
    return middle(off.slice(Math.floor(off.length / 2))); // the first lines are the least certain
  }

  /** The piece from line `i` on, with the times as they are known now, or null when the rest isn't in this recording. */
  async function pieceAt(i) {
    const now = all.map((l) => ({ t: Math.max(0, l.t + shift) })), p = pieceFrom(now, i), { length } = await until(p.to), to = Math.min(p.to, length);
    if (now[i].t > length - 1) return null;
    let last = p.last;
    while (last > i && now[last].t > length - 0.5) last--;
    return { now, p, to, last, mine: all.slice(i, last + 1) };
  }
  async function read({ now, p, to, mine }, i, ask) {
    const said = new Set(mine.map((l) => text([l]))), audio = await sound(p.from, to);
    // Other lines of the same song for comparison, from about half the song away.
    const rest = all.map((_, k) => all[(i + (all.length >> 1) + k) % all.length]).filter((l) => !said.has(text([l])) && own.get(l) === own.get(mine[0])).slice(0, mine.length);
    const known = plain, language = await tongue(mine, audio, ask); // a model that was asked for the language has heard this sound already
    return ask("follow", {
      audio: plain === known ? audio : null, language, seconds: to - p.from, other: rest.length ? text(rest) : null,
      lines: mine.map((l, k) => ({ words: l.words, at: now[i + k].t - p.from, from: now[i + k].t - p.from - SOONER * loose, to: (now[i + k + 1]?.t ?? now[i + k].t + 12) - p.from + loose })),
    });
  }
  const ahead = new Map(); // what was read ahead: { shift, part, r } by first line
  /** Has everybody read a piece of what is left. That can start once a first piece has settled the times. */
  async function readAhead(i, crew) {
    const parts = [], readers = [ask, ...crew];
    for (let part; i < all.length && (part = await pieceAt(i)); i = part.last + 1) parts.push([i, part]);
    let next = 0;
    const answers = parts.map(() => { let go; const r = new Promise((ok) => { go = ok; }); return { r, go }; }), at = shift;
    parts.forEach(([k, part], n) => ahead.set(k, { shift: at, part, r: answers[n].r }));
    for (const ask of readers) (async () => { while (next < parts.length) { const n = next++; answers[n].go(await read(parts[n][1], parts[n][0], ask).catch(() => undefined)); } })();
  }

  for (let i = 0; i < all.length;) {
    if (!ahead.size && loose === TIGHT) { const more = crew(); if (more.length) await readAhead(i, more); }
    const early = ahead.get(i), kept = early && Math.abs(early.shift - shift) < SAME ? await early.r : undefined;
    let part = kept === undefined ? await pieceAt(i) : early.part, r = kept;
    if (!part) break;
    const good = (r) => (r ? (r.other === null ? BELONGS : r.fit - r.other) : 0) >= DOUBT;
    // Looking around for the words goes on from the piece the first model has just heard, so a doubtful one is read again by it.
    if (r === undefined || !good(r)) { part = await pieceAt(i); if (!part) break; r = await read(part, i, ask); }
    const { now, p, to, last, mine } = part;
    const score = r ? (r.other === null ? BELONGS : r.fit - r.other) : 0;
    if (score < DOUBT && seeks < SEEKS) {
      seeks++;
      const found = await seek(p.from, to);
      if (found !== null && Math.abs(found - shift) > 1) {
        shift = found;
        loose = 2 * LOOSE;
        if (mean(scores) < DOUBT) { scores = []; done = []; i = 0; } // nothing so far was in its place
        const reached = done.at(-1)?.words.at(-1).t ?? -1;
        while (i < all.length && (all[i].t + shift < 0 || all[i].t + shift < reached)) i++;
        continue;
      }
    }
    // Words can fit a piece and still not be where the times say. The first piece that fits settles that.
    if (score >= DOUBT && loose >= LOOSE && slides < 2 && mine.length > 1) {
      slides++;
      const found = await place(mine, p.from, to, p.from - shift, 10);
      if (found !== null && Math.abs(found - shift) > 1.5) {
        shift = found;
        loose = 2 * LOOSE;
        if (!done.length) i = Math.max(0, all.findIndex((l) => l.t + shift >= 0));
        continue;
      }
    }
    scores.push(score);
    if (scores.length === TRIAL && mean(scores) < BELONGS) return null;
    let n = 0;
    const off = [];
    for (const [k, l] of mine.entries()) {
      const words = l.words.map((w, x) => ({ w, t: r ? p.from + r.times[n + x] : now[i + k].t + 0.3 * x }));
      n += words.length;
      off.push(words[0].t - now[i + k].t);
      done.push({ words });
    }
    if (score >= DOUBT) { const late = middle(off); if (Math.abs(late) > 0.15) shift += 0.7 * late; loose = TIGHT; }
    onWord(done.at(-1).words.at(-1).t);
    i = last + 1;
  }
  if (!done.length || mean(scores) < (scores.length >= TRIAL ? BELONGS - 0.2 : BELONGS)) return null;
  const flat = done.flatMap((l) => l.words);
  for (let k = 1; k < flat.length; k++) flat[k].t = Math.max(flat[k].t, flat[k - 1].t + 0.02);
  flat.forEach((w, k) => { w.e = Math.max(w.t + 0.02, Math.min(w.t + LONGEST_WORD, flat[k + 1]?.t ?? Infinity)); });
  return { lines: done, language: await tongue(all.slice(0, done.length)), fit: mean(scores) };
}
