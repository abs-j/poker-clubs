import assert from "node:assert/strict";
import test from "node:test";
import { canRemindAgain, cleanPaymentDetails, mineUnsettled, nightState, REMIND_GAP_MS, settleLines } from "./settle-up.ts";
import { canSettle } from "./ledger-permissions.ts";

const results = [
  { playerId: 1, name: "Ann", netCents: 2500 },
  { playerId: 2, name: "Ben", netCents: -1500 },
  { playerId: 3, name: "Cat", netCents: -1000 },
  { playerId: 4, name: "Dan", netCents: 0 },
];
const mark = { settledAt: new Date("2026-10-31T10:00:00Z"), settledBy: "Ann" };

test("lines are listed biggest winner first, and a player who broke even is settled", () => {
  const lines = settleLines(results, new Map());
  assert.deepEqual(lines.map((line) => line.name), ["Ann", "Dan", "Cat", "Ben"]);
  assert.equal(lines.find((line) => line.name === "Dan").settled, true);
  assert.equal(lines.find((line) => line.name === "Ben").settled, false);
});

test("a ticked player records who ticked and when", () => {
  const lines = settleLines(results, new Map([[2, mark]]));
  const ben = lines.find((line) => line.name === "Ben");
  assert.equal(ben.settled, true);
  assert.equal(ben.settledBy, "Ann");
  assert.equal(ben.settledAt, "2026-10-31T10:00:00.000Z");
});

test("the night is open, partial, then settled as players are ticked", () => {
  assert.equal(nightState(settleLines(results, new Map())), "open");
  assert.equal(nightState(settleLines(results, new Map([[2, mark]]))), "partial");
  assert.equal(nightState(settleLines(results, new Map([[1, mark], [2, mark], [3, mark]]))), "settled");
});

test("a night where everyone broke even has nothing to settle", () => {
  const even = settleLines([{ playerId: 1, name: "Ann", netCents: 0 }, { playerId: 2, name: "Ben", netCents: 0 }], new Map());
  assert.equal(nightState(even), "none");
  assert.equal(nightState([]), "none");
});

test("what a person owes and is owed counts only their unsettled nights, newest first", () => {
  const nights = [
    { nightId: 1, date: "2026-10-01", bank: "Ann", lines: settleLines(results, new Map()) },
    { nightId: 2, date: "2026-10-08", bank: null, lines: settleLines(results, new Map([[2, mark]])) },
    { nightId: 3, date: "2026-10-15", bank: "Cat", lines: settleLines([{ playerId: 2, name: "ben", netCents: 700 }], new Map()) },
  ];
  const ben = mineUnsettled(nights, " BEN ");
  assert.deepEqual(ben.owe.map((entry) => entry.nightId), [1]);
  assert.deepEqual(ben.owed.map((entry) => entry.nightId), [3]);
  assert.equal(ben.oweCents, 1500);
  assert.equal(ben.owedCents, 700);
  assert.equal(ben.owe[0].bank, "Ann");

  const ann = mineUnsettled(nights, "Ann");
  assert.equal(ann.owedCents, 5000);
  assert.equal(ann.oweCents, 0);
  assert.deepEqual(mineUnsettled(nights, "Dan"), { owe: [], owed: [], oweCents: 0, owedCents: 0 });
  assert.deepEqual(mineUnsettled(nights, ""), { owe: [], owed: [], oweCents: 0, owedCents: 0 });
});

test("the host, the bank and an admin can tick; nobody else can", () => {
  assert.equal(canSettle({ name: "Bo", isAdmin: false }, "Bo", null), true);
  assert.equal(canSettle({ name: " ann ", isAdmin: false }, "Bo", "Ann"), true);
  assert.equal(canSettle({ name: "Ada", isAdmin: true }, "Bo", null), true);
  assert.equal(canSettle({ name: "Cy", isAdmin: false }, "Bo", "Ann"), false);
  assert.equal(canSettle({ name: "Cy", isAdmin: false }, "Bo", null), false);
  assert.equal(canSettle({ name: "", isAdmin: false }, "Bo", ""), false);
});

test("a claim shows only on an unsettled line that owes", () => {
  const results = [{ playerId: 1, name: "Win", netCents: 500 }, { playerId: 2, name: "Lose", netCents: -500 }, { playerId: 3, name: "Done", netCents: -200 }];
  const lines = settleLines(results, new Map([[3, { settledAt: new Date(), settledBy: "Bank" }]]), new Set([1, 2, 3]));
  assert.deepEqual(lines.map((line) => [line.name, line.claimed]), [["Win", false], ["Done", false], ["Lose", true]]);
  const mine = mineUnsettled([{ nightId: 9, date: "2026-04-01", bank: "Win", lines }], "lose");
  assert.equal(mine.owe[0].claimed, true);
});

test("payment details are trimmed, emptied to null and length checked", () => {
  assert.deepEqual(cleanPaymentDetails({ payId: "  0400   111 222 ", payNote: "" }), { payId: "0400 111 222", payNote: null });
  assert.deepEqual(cleanPaymentDetails({}), { payId: null, payNote: null });
  assert.ok("error" in cleanPaymentDetails({ payId: "x".repeat(81) }));
  assert.ok("error" in cleanPaymentDetails({ payNote: "x".repeat(121) }));
  assert.ok("error" in cleanPaymentDetails({ payId: 42 }));
});

test("reminders are spaced at least REMIND_GAP_MS apart", () => {
  const now = new Date("2026-04-02T12:00:00Z");
  assert.equal(canRemindAgain(null, now), true);
  assert.equal(canRemindAgain(new Date(now.getTime() - REMIND_GAP_MS + 1000), now), false);
  assert.equal(canRemindAgain(new Date(now.getTime() - REMIND_GAP_MS), now), true);
});
