import test from "node:test";
import assert from "node:assert/strict";
import { layOut, makeChart } from "../src/chart.js";
import { BadLink, fromBytes, receive, toBytes, toCodes, toLink } from "../src/share.js";

const PAGE = "https://example.test/songsheet/";
const VOCAB = "love night heart walking down river when the and you never shine again over moon road home a I to me my tonight baby gone slow fire rain שלום".split(" ");
/** A made-up four-minute song with different words, timing and chords throughout. */
function example(seconds = 240) {
  let seed = 5;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, ms = (x) => Math.round(x * 1000) / 1000;
  const beats = Array.from({ length: Math.floor(seconds / 0.52) }, (_, i) => ms(-0.07 + i * 0.52 + rnd() * 0.02));
  const starts = beats.filter((_, i) => i % 4 === 0), kinds = [["", 7], ["", 2], ["m", 4], ["maj7", 0], ["7", 9], ["", 7, 11]];
  const chords = starts.map((s, i) => { const [q, root, bass = root] = kinds[Math.floor(rnd() * 6)]; return { start: s, end: starts[i + 1] ?? seconds, root, q, bass }; });
  const heard = [];
  for (let t = 9; t < seconds - 12; t += 0.25 + rnd() * 0.8) heard.push({ w: VOCAB[Math.floor(rnd() * VOCAB.length)], t: ms(t), e: ms(t + 0.2) });
  const lyrics = heard.map((h, i) => h.w + (i % 7 === 6 ? "\n" : " ")).join("");
  const names = ["", "&"], slots = Array.from({ length: 8 }, (_, i) => ({ count: names[i % 2] || String(i / 2 + 1), hit: i !== 1, dir: i % 2 ? "U" : "D", accent: i === 2 }));
  return { id: "3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90", title: "Example שיר", artist: "Someone", youtube: "abcdefghi_-", updated: 1,
    chart: { duration: seconds, bpm: 115.38, beats, chords, key: { tonic: 7, minor: false }, strum: { meter: 4, phase: 1, confidence: 0.91, slots }, heard, wordsFailed: false, lyrics, offset: -1.4, view: { capo: 3, shift: -2, simple: true } } };
}
const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const after = (link) => link.split("#")[1];

test("a song survives the trip", async () => {
  const song = example(), { song: back } = await receive(after(await toLink(song, PAGE)), memory());
  for (const k of ["id", "title", "artist", "youtube"]) assert.equal(back[k], song[k]);
  for (const k of ["duration", "bpm", "key", "strum", "lyrics", "offset", "view", "wordsFailed"]) assert.deepEqual(back.chart[k], song.chart[k], k);
  assert.equal(back.chart.beats.length, song.chart.beats.length);
  back.chart.chords.forEach((c, i) => {
    const was = song.chart.chords[i];
    assert.deepEqual([c.root, c.q, c.bass], [was.root, was.q, was.bass]);
    assert.ok(Math.abs(c.start - was.start) <= 0.0051 && Math.abs(c.end - was.end) <= 0.0051);
  });
  back.chart.heard.forEach((h, i) => { assert.equal(h.w, song.chart.heard[i].w); assert.ok(Math.abs(h.t - song.chart.heard[i].t) <= 0.0101); });
  const a = layOut(song.chart), b = layOut(back.chart);
  assert.equal(a.timing, b.timing);
  assert.equal(a.rows.length, b.rows.length);
});
test("a finished song looks identical after the trip", async () => {
  const song = example();
  song.chart = { ...makeChart(song.chart, song.chart.lyrics), view: song.chart.view };
  const { song: back } = await receive(after(await toLink(song, PAGE)), memory());
  assert.deepEqual(back.chart, song.chart);
  assert.deepEqual(layOut(back.chart), layOut(song.chart));
});
test("codes can be scanned in any order", async () => {
  const song = example(), codes = await toCodes(song, PAGE), store = memory();
  assert.ok(codes.length > 1);
  let last;
  for (const c of [...codes].reverse()) last = await receive(`code=${c.digits}`, store);
  assert.equal(last.song.title, song.title);
  assert.deepEqual(last.song.chart.view, song.chart.view);
  const again = await receive(`code=${codes[0].digits}`, store);
  assert.equal(again.missing.length, codes.length - 1);
});
test("a song with no strumming, words or video", async () => {
  const song = example(20);
  Object.assign(song, { youtube: null, artist: "" });
  Object.assign(song.chart, { strum: null, heard: [], lyrics: "" });
  const { song: back } = await receive(after(await toLink(song, PAGE)), memory());
  assert.equal(back.youtube, null);
  assert.equal(back.chart.strum, null);
  assert.deepEqual(back.chart.heard, []);
});
test("damaged and hostile links are refused", async () => {
  const link = after(await toLink(example(), PAGE)), good = toBytes(example());
  for (const h of ["song=", "song=%%%", link.slice(0, 400), "code=12", "code=1234560203", "code=12345600011"]) await assert.rejects(receive(h, memory()), BadLink, h.slice(0, 20));
  for (let i = 0; i < 3000; i++) { // whatever the bytes, the result is a valid song or a refusal
    const b = Uint8Array.from(good); b[17 + ((i * 7919) % (b.length - 17))] = (i * 31) % 256;
    try { const s = fromBytes(b); assert.ok(s.chart.chords.every((c) => c.root >= 0 && c.root < 12 && c.q !== undefined && Number.isFinite(c.start))); } catch (e) { assert.ok(e instanceof BadLink, String(e.stack)); }
  }
  const bomb = new Uint8Array(await new Response(new Blob([new Uint8Array(5e6)]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
  await assert.rejects(receive(`song=${Buffer.from(bomb).toString("base64url")}`, memory()), BadLink);
});
