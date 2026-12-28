// Step 2 of making public/songbook: check each chart, group them by song, and cut them into small files.
import fs from "node:fs";
import { gzipSync } from "node:zlib";
import { findKey } from "../src/analysis/chords.js";
import { parseChart, plain } from "../src/songbook/match.js";
import { harte } from "./harte.js";
import { PER_FILE } from "../src/songbook/book.js";

const actOf = (artist) => plain(artist.split(/,/)[0].replace(/^the\s+/i, "").replace(/ (and|&) /gi, " "));
const OUT = new URL("../public/songbook/", import.meta.url), songs = new Map();
const major = (tonic, minor) => (tonic + (minor ? 3 : 0)) % 12;
let charts = 0;
for (const line of fs.readFileSync(process.argv[2], "utf8").split("\n")) {
  if (!line) continue;
  const r = JSON.parse(line), chords = parseChart(r.chords).flatMap((p) => p.chords).map((c, i) => ({ ...c, start: i, end: i + 1 }));
  if (chords.length < 8 || new Set(chords.map((c) => c.root)).size < 2) continue;
  // Many of the database's song IDs are wrong. A chart in the key measured from the real recording is very likely the right song.
  const key = findKey(chords), checked = r.key !== null && r.key >= 0 && major(key.tonic, key.minor) === major(r.key, r.mode === 0);
  const id = `${plain(r.title)}|${actOf(r.artist)}`;
  if (!songs.has(id)) songs.set(id, { title: r.title, artist: r.artist, charts: [], tempo: r.tempo, meter: r.meter });
  const s = songs.get(id);
  if (!s.charts.some((c) => c.text === r.chords)) { s.charts.push({ text: r.chords, checked }); charts++; }
}
// Songs whose chords, words and recording were checked against each other (see complete.py). They come first.
let whole = 0, timed = 0;
const first = new Map();
for (const line of process.argv[4] ? fs.readFileSync(process.argv[4], "utf8").split("\n") : []) {
  if (!line) continue;
  const c = JSON.parse(line), id = `${plain(c.title)}|${actOf(c.artist)}`, chords = [];
  c.chords.forEach(([t, name], i) => { const x = harte(name), end = c.chords[i + 1]?.[0] ?? c.duration; if (!x || end - t <= 0.05) return;
    // A riff that drops the third for a moment is still played over the chord around it.
    const near = [harte(c.chords[i - 1]?.[1] ?? "N"), harte(c.chords[i + 1]?.[1] ?? "N")].find((n) => n && n[0] === x[0] && n[1] !== "5"), last = chords.at(-1);
    if (x[1] === "5" && near) x.splice(1, 2, near[1], near[2]);
    if (last && last.slice(1, 4).join() === x.join() && Math.abs(last[0] + last[4] - Math.round(t * 100)) < 3) last[4] = Math.round(end * 100) - last[0];
    else chords.push([Math.round(t * 100), ...x, Math.round((end - t) * 100)]); });
  if (new Set(chords.map((x) => x[1])).size < 2) continue;
  if (first.get(id)?.whole) continue; // two collections have it
  const beats = c.beats.map((b) => Math.round(b * 100)), s = songs.get(id) ?? { title: c.title, artist: c.artist, charts: [] };
  s.real = { by: c.by, words: c.words, seconds: c.duration, sung: c.sung, meter: c.meter ?? 0, even: c.even, eighths: c.eighths, beats: beats.map((b, i) => b - (beats[i - 1] ?? 0)), chords: chords.map((x, i) => [x[0] - (chords[i - 1]?.[0] ?? 0), ...x.slice(1)]) };
  s.title = c.title;
  s.ids = c.videos;
  s.whole = c.plays;
  if (first.has(id)) timed--;
  first.set(id, s);
  songs.delete(id);
  c.plays ? whole++ : timed++;
}
const list = [...[...first.values()].sort((a, b) => b.whole - a.whole), ...songs.values()];
for (const s of list) { if (s.real) s.charts = []; s.charts.sort((a, b) => b.checked - a.checked || b.text.includes("<") - a.text.includes("<")); s.charts.length = Math.min(4, s.charts.length); }

// The video of a song goes with it when both names are the same, and it is just as much a concert, a remix or a cover.
// Many may not play on other sites, which only the player can tell, so up to three are kept.
const act = (artist) => plain(artist.split(/,|;| feat\.? | ft\.? | & /i)[0].replace(/^the\s+/i, "")), nameOf = (title, artist) => `${plain(title)}|${act(artist)}`;
const special = (title) => (/\b(live|remix|acoustic|cover|karaoke|instrumental|demo|unplugged|session|version|edit|mix|orchestra\w*|lyric)\b/i.exec(title)?.[0] ?? "").toLowerCase();
const videos = new Map();
for (const line of [process.argv[3], process.argv[5]].filter(Boolean).flatMap((f) => fs.readFileSync(f, "utf8").split("\n"))) {
  if (!line) continue;
  const v = JSON.parse(line), name = `${nameOf(v.title, v.artist)}|${special(v.title)}`;
  if (/^[\w-]{11}$/.test(v.video) && !(videos.get(name)?.length >= 3 || videos.get(name)?.includes(v.video))) videos.set(name, [...(videos.get(name) ?? []), v.video]); // the best come first
}
for (const s of list) s.videos = s.ids ?? videos.get(`${nameOf(s.title, s.artist)}|${special(s.title)}`) ?? [];

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const write = (name, text) => fs.writeFileSync(new URL(name, OUT), gzipSync(text, { level: 9 }));
const flat = (s) => s.replace(/\s+/g, " ").trim();
write("index.bin", list.map((s) => `${flat(s.title)}\t${flat(s.artist)}\t${s.real ? (s.whole ? 3 : 2) : s.charts[0].checked ? 1 : 0}`).join("\n"));
for (let i = 0; i * PER_FILE < list.length; i++) {
  write(`${i}.bin`, list.slice(i * PER_FILE, (i + 1) * PER_FILE).map((s) => (s.videos.length ? `@${s.videos}\t` : "") + (s.tempo ? `~${s.tempo},${s.meter ?? 4}\t` : "") + (s.real ? `=${JSON.stringify(s.real)}` : "") + s.charts.map((c) => `${c.checked ? "+" : "-"}${flat(c.text)}`).join("\t")).join("\n"));
}
console.log(`${list.length} songs, ${charts} charts, ${list.filter((s) => s.charts[0]?.checked).length} songs with a checked chart, ${whole} complete, ${timed} complete but for a video, ${list.filter((s) => s.videos.length).length} with a video`);
