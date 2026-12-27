import { createHash } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { gitSha, kindOf } from "../src/data/recordings.js";
import { names } from "../src/sources.js";
import { sameSong } from "../src/songbook/match.js";

const bytes = (...parts) => new Uint8Array(Buffer.concat(parts.map((p) => Buffer.from(p))));

test("a recording has the same name here as in Git", async () => {
  const b = bytes("some sound");
  assert.equal(await gitSha(b), createHash("sha1").update("blob 10\0some sound").digest("hex"));
});
test("kinds of sound files are told apart by how they start", () => {
  assert.equal(kindOf(bytes([0, 0, 0, 32], "ftypM4A ")), "audio/mp4");
  assert.equal(kindOf(bytes("ID3", [4])), "audio/mpeg");
  assert.equal(kindOf(bytes([0xff, 0xfb, 0x90])), "audio/mpeg");
  assert.equal(kindOf(bytes([0xff, 0xf1, 0x50])), "audio/aac");
  assert.equal(kindOf(bytes("RIFF")), "audio/wav");
  assert.equal(kindOf(bytes("fLaC")), "audio/flac");
});
test("a file finds the saved song it is named after", () => {
  const song = { title: "Someone Like You", artist: "Adele" }, find = (file) => sameSong(song, names(file));
  for (const f of ["Adele - Someone Like You", "03 Someone Like You", "Someone Like You - Adele", "11 - Adele - Someone Like You (Official Audio)", "someone like you"]) assert.ok(find(f), f);
  for (const f of ["Adele - Hello", "Someone Like You - Van Morrison", "track 3"]) assert.ok(!find(f), f);
});
