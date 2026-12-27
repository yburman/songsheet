import { createServer } from "node:http";
import test from "node:test";
import assert from "node:assert/strict";
import { tabChart } from "../src/chart.js";
import { collect, isCode, leave, showCode, useRelay } from "../src/data/code.js";
import { fromText, toText } from "../src/data/move.js";

const song = (title, updated) => ({ id: crypto.randomUUID(), title, artist: "Someone", youtube: null, updated, chart: tabChart({ source: "pasted", text: "e|--0--|" }) });

test("copied songs arrive with their names and dates", async () => {
  const songs = [song("One", 1000), song("שיר", 1766900000123)], text = await toText(songs);
  const got = await fromText(` ${text.slice(0, 40)}\n${text.slice(40)} `);
  assert.equal(got.unread, 0);
  assert.deepEqual(got.songs.map((s) => [s.id, s.title, s.updated]), songs.map((s) => [s.id, s.title, s.updated]));
});
test("a date in the future can't outrank later changes", async () => {
  assert.equal((await fromText(await toText([song("One", 9e15)]), 5000)).songs[0].updated, 5000);
});
test("a connecting link is recognized, with or without the address", async () => {
  const library = `library=${btoa(JSON.stringify({ repo: "a/songsheet-songs", token: "github_pat_x" })).replace(/=+$/, "")}`;
  for (const t of [library, `https://example.test/songsheet/#${library}\n`]) assert.deepEqual(await fromText(t), { library });
  await assert.rejects(fromText("https://example.test/#library=abcd"), /incomplete/);
});
test("other text is refused with a reason", async () => {
  await assert.rejects(fromText(" "), /Type the code/);
  await assert.rejects(fromText("https://example.com/"), /isn't a code/);
  const text = await toText([song("One", 1), song("Two", 2)]);
  await assert.rejects(fromText(text.slice(0, -20)), /didn't come through whole/);
});

test("a typed code finds the connection, and the message service can't read it", async () => {
  const topics = new Map();
  let busy = 1;
  const server = createServer(async (q, r) => {
    if (busy-- > 0) { r.statusCode = 503; return r.end(); } // turned away once
    const topic = q.url.slice(1).split("/")[0];
    if (q.method === "POST") { let body = ""; for await (const c of q) body += c; topics.set(topic, body); return r.end("{}"); }
    r.end(topics.has(topic) ? `${JSON.stringify({ event: "message", message: topics.get(topic) })}\n` : "");
  }).listen(0);
  await new Promise((ok) => server.once("listening", ok));
  useRelay(`http://localhost:${server.address().port}`);
  const what = `library=${btoa(JSON.stringify({ repo: "a/songsheet-songs", token: "github_pat_secret" })).replace(/=+$/, "")}`;
  const code = await leave(what), shown = showCode(code);
  assert.match(shown, /^\w{4}-\w{4}-\w{4}$/);
  assert.ok(isCode(shown.toLowerCase().replaceAll("0", "o").replaceAll("-", " ")));
  assert.ok(!isCode("K7QF2-M9XTB"));
  assert.equal(await collect(shown.toLowerCase().replaceAll("0", "o")), what);
  const [[topic, body]] = topics;
  assert.ok(!topic.includes(code) && !body.includes(code) && !atob(body).includes("github_pat"));
  await assert.rejects(collect(code.slice(1) + (code[0] === "2" ? "3" : "2")), /Nothing was found/);
  server.closeAllConnections();
  server.close();
  await assert.rejects(collect(code), /could not be looked up/);
});
