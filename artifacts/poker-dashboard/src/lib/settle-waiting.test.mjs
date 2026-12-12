import assert from "node:assert/strict";
import test from "node:test";
import { totalWaiting } from "./settle-waiting.ts";

test("adds a person up across games, biggest first", () => {
  const entries = [
    { waiting: [{ name: "Ben", cents: 1500 }, { name: "Cat", cents: 1000 }] },
    { waiting: [{ name: "ben", cents: 500 }] },
    { waiting: [] },
    {},
  ];
  assert.deepEqual(totalWaiting(entries), [
    { name: "Ben", cents: 2000 },
    { name: "Cat", cents: 1000 },
  ]);
});

test("nobody waiting gives an empty list", () => {
  assert.deepEqual(totalWaiting([{ waiting: [] }, {}]), []);
});
