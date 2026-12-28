import test from "node:test";
import assert from "node:assert/strict";
import { onYouTube, pickVideo, plain, readKeyLink, trouble, videos } from "../src/data/youtube.js";

test("search results", () => {
  const item = (videoId, more = {}) => ({ id: { videoId }, snippet: { title: "Rock &amp; Roll &#39;n&quot;", channelTitle: "A &lt;B&gt;", publishedAt: "2009-10-25T06:57:33Z", thumbnails: { medium: { url: "https://i.ytimg.com/vi/x/mqdefault.jpg" } }, ...more } });
  assert.deepEqual(videos({ items: [item("abcdefghi_-"), item("bad"), { id: {} }] }), [{ id: "abcdefghi_-", title: `Rock & Roll 'n"`, channel: "A <B>", year: "2009", picture: "https://i.ytimg.com/vi/x/mqdefault.jpg" }]);
  assert.equal(videos({ items: [item("abcdefghi_-", { thumbnails: { medium: { url: "https://example.com/a.jpg" } } })] })[0].picture, null);
  assert.deepEqual(videos({}), []);
  assert.equal(plain("&amp;lt;"), "&lt;"); // decoded once, not twice
});
test("search trouble", () => {
  const say = (reason, status = 403) => trouble(status, { error: { errors: [{ reason: "forbidden" }], details: [{ reason }] } });
  assert.match(say("API_KEY_INVALID", 400), /doesn't accept/);
  assert.match(say("API_KEY_HTTP_REFERRER_BLOCKED"), /website address/);
  assert.match(say("SERVICE_DISABLED"), /switched on/);
  assert.match(trouble(403, { error: { errors: [{ reason: "quotaExceeded" }] } }), /used up/);
  assert.match(trouble(500, null), /isn't working/);
});
test("search links", () => {
  assert.equal(onYouTube("a & b"), "https://www.youtube.com/results?search_query=a%20%26%20b");
  assert.equal(readKeyLink("search=AIzaSyFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKE0"), "AIzaSyFAKEFAKEFAKEFAKEFAKEFAKEFAKEFAKE0");
  assert.equal(readKeyLink("search=<b>"), null);
});
test("the video of a song is only picked when both names fit", () => {
  const v = (id, title, channel) => ({ id, title, channel }), song = { title: "Let Her Go", artist: "Passenger" };
  const pick = (...found) => pickVideo(found, song)?.id;
  assert.equal(pick(v(1, "Let Her Go (Live)", "Passenger"), v(2, "Let Her Go cover", "Someone"), v(3, "Passenger | Let Her Go (Official Video)", "Passenger")), 3);
  assert.equal(pick(v(1, "Let Her Go", "Passenger - Topic")), 1);
  assert.equal(pick(v(1, "Let Her Go", "Mac DeMarco"), v(2, "Holes", "Passenger")), undefined);
  assert.equal(pickVideo([v(1, "Hello (Live)", "X")], { title: "Hello - Live", artist: "X" })?.id, 1);
});
