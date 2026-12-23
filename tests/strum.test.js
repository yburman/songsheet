import assert from "node:assert/strict";
import { test } from "node:test";
import { crossed, under } from "../src/ui/strum.js";

test("strumming meets the strings in order", () => {
  assert.deepEqual(crossed({ along: 0.3, down: -40 }, { along: 0.35, down: 40 }), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(crossed({ along: 0.3, down: 40 }, { along: 0.3, down: 0 }), [5, 4, 3]);
  assert.deepEqual(crossed({ along: 0.1, down: 0 }, { along: 0.9, down: 0 }), []);
  assert.deepEqual(crossed({ along: -0.2, down: -40 }, { along: -0.1, down: 40 }), []);
});

test("a tap finds the string under it", () => {
  assert.equal(under({ along: 0, down: -20 }), 0);
  assert.equal(under({ along: 1, down: 16.4 }), 5);
  assert.equal(under({ along: 0.5, down: 40 }), -1);
});
