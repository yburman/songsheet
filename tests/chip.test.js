import test from "node:test";
import assert from "node:assert/strict";
import { agrees, tryChip } from "../src/analysis/chip.js";
import { pool } from "../src/analysis/helper.js";

const wait = (ms) => new Promise((go) => setTimeout(go, ms));
const trial = { job: "hear", input: 1, output: Float32Array.of(0.2, 0.8), took: 200 };
const beats = { job: "beats", input: 1, output: { beat: Float32Array.of(3), downbeat: Float32Array.of(-4) }, took: 200 };
const chip = (answers) => ({ stopped: 0, ask: async (job, x) => answers[job](x), stop() { this.stopped++; } });

test("answers are compared number by number", () => {
  assert.ok(agrees("hear", Float32Array.of(0.2, 0.81), trial.output));
  assert.ok(!agrees("hear", Float32Array.of(0.3, 0.7), trial.output));
  assert.ok(!agrees("hear", Float32Array.of(NaN, 0.8), trial.output));
  assert.ok(!agrees("beats", { beat: Float32Array.of(3), downbeat: Float32Array.of(-1) }, beats.output));
});
test("the chip gets only the jobs it does right and sooner", async () => {
  const right = { hear: () => trial.output, beats: () => beats.output };
  assert.deepEqual((await tryChip(chip(right), [trial, beats], null)).jobs, ["hear", "beats"]);
  assert.deepEqual((await tryChip(chip({ ...right, hear: () => Float32Array.of(0.8, 0.2) }), [trial, beats], null)).jobs, ["beats"]);
  assert.deepEqual((await tryChip(chip({ ...right, hear: async () => { await wait(300); return trial.output; } }), [trial, beats], null)).jobs, []);
});
test("the processor steps in when the chip fails later", async () => {
  let n = 0;
  const h = chip({ hear: () => { if (++n > 2) throw new Error("lost"); return trial.output; } }), spare = { ask: async () => "processor" };
  const { helper } = await tryChip(h, [trial], spare);
  assert.equal(await helper.ask("hear", 1), "processor");
  assert.equal(await helper.ask("hear", 1), "processor");
  assert.equal(h.stopped, 1);
});
test("a helper that joins gets only its own jobs, and gets them first", async () => {
  const did = [], one = (name, ms) => ({ ask: async (job) => { did.push(`${name} ${job}`); await wait(ms); return name; } }), share = pool([one("a", 20)]);
  const all = ["tune", "hear", "tune", "hear"].map((j) => share(j, 0));
  share.join(one("chip", 1), ["hear"]);
  await Promise.all(all);
  assert.deepEqual(did, ["a tune", "chip hear", "chip hear", "a tune"]);
  assert.equal(await share("hear", 0), "chip");
  assert.ok((await share("tune", 0, true)).took >= 15);
});
