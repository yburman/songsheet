import test from "node:test";
import assert from "node:assert/strict";
import { names, videoId } from "../src/sources.js";

const ID = "abcdefghi_-";
test("YouTube links", () => {
  for (const u of [`https://www.youtube.com/watch?v=${ID}&t=4s`, `youtu.be/${ID}?si=x`, `https://music.youtube.com/watch?v=${ID}`, `https://m.youtube.com/shorts/${ID}`]) assert.equal(videoId(u), ID);
  for (const u of ["", "hello", `https://example.com/watch?v=${ID}`, `https://youtube.com.evil.io/watch?v=${ID}`, "https://youtube.com/", "https://youtu.be/../etc"]) assert.equal(videoId(u), null);
});
test("names", () => {
  assert.deepEqual(names("Some Band - A Song (Official Video) [HD]"), { artist: "Some Band", title: "A Song" });
  assert.deepEqual(names("A Song", "Some Band - Topic"), { artist: "Some Band", title: "A Song" });
  assert.deepEqual(names("03 - Some_Band - Alive"), { artist: "Some Band", title: "Alive" });
  assert.deepEqual(names("Some Band | A Song (Official Video)", "Some Band"), { artist: "Some Band", title: "A Song" });
  assert.deepEqual(names("Some Band - A Song | Live at Home", "TV"), { artist: "Some Band", title: "A Song" });
  assert.deepEqual(names("99 Red Things"), { artist: "", title: "99 Red Things" });
});
