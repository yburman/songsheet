import test from "node:test";
import assert from "node:assert/strict";

// A tiny stand-in for the browser's database: one value, whatever is asked for.
let kept;
globalThis.indexedDB = { open() {
  const r = {}, store = { get: () => ({ result: kept }) };
  r.result = { transaction() { const tx = { objectStore: () => store }; setTimeout(() => tx.oncomplete()); return tx; } };
  setTimeout(() => r.onsuccess());
  return r;
} };
const { getAudio, SMALLEST } = await import("../src/data/library.js");
const sound = new Uint8Array(SMALLEST * 2).fill(7), same = async (blob) => assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), sound);

test("a recording comes back whole, whether it was kept as a file or as bytes", async () => {
  kept = new File([sound], "a.mp3", { type: "audio/mpeg" });
  kept.bytes ??= () => {}; // newer browsers have this on every file
  await same(await getAudio("x"));
  kept = { type: "audio/mpeg", bytes: sound.buffer };
  await same(await getAudio("x"));
  assert.equal((await getAudio("x")).type, "audio/mpeg");
});
test("a few letters are not a recording", async () => {
  kept = { type: "audio/mpeg", bytes: new TextEncoder().encode("function bytes() { [native code] }").buffer };
  assert.equal(await getAudio("x"), undefined);
  kept = undefined;
  assert.equal(await getAudio("x"), undefined);
});
