import test from "node:test";
import assert from "node:assert/strict";
import { tabChart } from "../src/chart.js";
import { pack, readKey, showKey, unpack } from "../src/data/shared.js";

const lock = () => crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
const song = (title) => ({ id: crypto.randomUUID(), title, artist: "Someone", youtube: null, updated: 1, chart: tabChart({ source: "pasted", text: "e|--0--|" }) });

test("keys are read however they are typed", () => {
  const want = { owner: "someone", key: "K7QF2M9XT0" };
  for (const t of ["K7QF2-M9XT0", " k7qf2 m9xto ", "Someone/K7QF2M9XTO", "https://someone.github.io/songsheet/#shared=K7QF2M9XT0"]) assert.deepEqual(readKey(t, "someone"), want, t);
  assert.deepEqual(readKey("https://x.github.io/app/#shared=other/K7QF2M9XT0", "someone").owner, "other");
  assert.equal(readKey("il7qf2m9xt", "a").key, "117QF2M9XT");
  for (const t of ["", "K7QF2", "K7QF2-M9XTU", "a/b/K7QF2M9XT0", "../K7QF2M9XT0", "https://example.com/"]) assert.throws(() => readKey(t, "someone"), /isn't complete/, t);
  assert.throws(() => readKey("K7QF2M9XT0", null), /isn't complete/);
  assert.equal(showKey(want, "someone"), "K7QF2-M9XT0");
  assert.deepEqual(readKey(showKey(want, "other"), "other"), want);
});
test("shared songs open with the right lock only", async () => {
  const songs = [song("One"), song("שיר")], right = await lock(), file = await pack(songs, right);
  const back = await unpack(file, right);
  assert.deepEqual(back.songs.map((s) => [s.id, s.title]), songs.map((s) => [s.id, s.title]));
  assert.equal(back.unread, 0);
  await assert.rejects(unpack(file, await lock()), /damaged/);
  file[40] ^= 1;
  await assert.rejects(unpack(file, right), /damaged/);
});
test("a song that can't be read doesn't stop the others", async () => {
  const bad = song("Bad"), right = await lock();
  bad.chart = { ...bad.chart, tab: undefined };
  const back = await unpack(await pack([song("One"), bad, song("Two")], right), right);
  assert.deepEqual([back.songs.map((s) => s.title), back.unread], [["One", "Two"], 1]);
});
