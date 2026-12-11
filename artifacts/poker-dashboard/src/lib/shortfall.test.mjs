import assert from "node:assert/strict";
import test from "node:test";
import { splitShortfall } from "./shortfall.ts";

test("splits a shortfall evenly, giving leftover cents to the first players", () => {
  assert.deepEqual(splitShortfall(1001, [{ name: "A", cashOutCents: 5000 }, { name: "B", cashOutCents: 5000 }]), [
    { name: "A", cents: 501 },
    { name: "B", cents: 500 },
  ]);
});

test("one player takes the whole shortfall", () => {
  assert.deepEqual(splitShortfall(700, [{ name: "A", cashOutCents: 5000 }]), [{ name: "A", cents: 700 }]);
});

test("caps a player at their cash-out and moves the rest to the others", () => {
  assert.deepEqual(splitShortfall(1000, [{ name: "A", cashOutCents: 200 }, { name: "B", cashOutCents: 5000 }]), [
    { name: "A", cents: 200 },
    { name: "B", cents: 800 },
  ]);
});

test("returns null when the picked players cashed out less than the shortfall", () => {
  assert.equal(splitShortfall(1000, [{ name: "A", cashOutCents: 300 }, { name: "B", cashOutCents: 0 }]), null);
});
