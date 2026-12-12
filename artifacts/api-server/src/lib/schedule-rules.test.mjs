import assert from "node:assert/strict";
import test from "node:test";
import { checkScheduleInput, nextOccurrence, sortRsvps } from "./schedule-rules.ts";

const now = new Date("2026-12-11T09:00:00Z");

test("schedule input is checked and tidied", () => {
  const ok = checkScheduleInput({ startsAt: "2026-12-12T09:00:00Z", buyIn: "$20", seats: "9", repeat: "weekly", title: "  Friday   night ", kind: "tournament", stakes: " 5c/10c " }, now);
  assert.equal(ok.value.buyInCents, 2000);
  assert.equal(ok.value.seats, 9);
  assert.equal(ok.value.repeat, "weekly");
  assert.equal(ok.value.title, "Friday night");
  assert.equal(ok.value.kind, "tournament");
  assert.equal(ok.value.stakes, null);
  const cash = checkScheduleInput({ startsAt: "2026-12-12T09:00:00Z", kind: "cash", stakes: " 5c/10c " }, now);
  assert.equal(cash.value.stakes, "5c/10c");
  assert.match(checkScheduleInput({ startsAt: "nope" }, now).error, /date/);
  assert.match(checkScheduleInput({ startsAt: "2026-12-01T09:00:00Z" }, now).error, /passed/);
  assert.match(checkScheduleInput({ startsAt: "2026-12-12T09:00:00Z", seats: 1 }, now).error, /Seats/);
  assert.match(checkScheduleInput({ startsAt: "2026-12-12T09:00:00Z", buyIn: "lots" }, now).error, /buy-in/);
  assert.equal(checkScheduleInput({ startsAt: "2026-12-12T09:00:00Z", repeat: "daily" }, now).value.repeat, "none");
});

test("a repeating game moves to its next date once it has passed", () => {
  // Started 24h ago, past the 12h grace: next week.
  assert.equal(nextOccurrence(new Date("2026-12-10T09:00:00Z"), "weekly", now).toISOString(), "2026-12-17T09:00:00.000Z");
  // Missed several fortnights: jumps to the next one ahead.
  assert.equal(nextOccurrence(new Date("2026-10-01T09:00:00Z"), "fortnightly", now).toISOString(), "2026-12-24T09:00:00.000Z");
  assert.equal(nextOccurrence(new Date("2026-12-11T01:00:00Z"), "weekly", now), null);
  assert.equal(nextOccurrence(new Date("2026-12-01T09:00:00Z"), "none", now), null);
});

test("RSVPs: first come first served, with a waiting list past the seats", () => {
  const at = (m) => new Date(`2026-12-11T09:${String(m).padStart(2, "0")}:00Z`);
  const sorted = sortRsvps([
    { name: "Cy", status: "in", updatedAt: at(3) },
    { name: "Ann", status: "in", updatedAt: at(1) },
    { name: "Bo", status: "in", updatedAt: at(2) },
    { name: "Di", status: "maybe", updatedAt: at(4) },
    { name: "Ed", status: "out", updatedAt: at(5) },
  ], 2);
  assert.deepEqual(sorted, { going: ["Ann", "Bo"], waiting: ["Cy"], maybe: ["Di"], out: ["Ed"] });
  assert.deepEqual(sortRsvps([], null).going, []);
});
