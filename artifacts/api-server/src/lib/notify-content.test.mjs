import assert from "node:assert/strict";
import test from "node:test";
import {
  cleanPrefsChange,
  digestLines,
  digestWeek,
  gamePush,
  monthRanks,
  ordinal,
  passedBy,
  passedPush,
  rankMoves,
  readPrefs,
  shortDate,
} from "./notify-content.ts";

const ALL_ON = readPrefs({});

test("every notification is on until switched off, and only known on/off settings are accepted", () => {
  assert.deepEqual(readPrefs(null), { results: true, money: true, leaderboard: true, emailMoney: true, emailWeekly: true });
  assert.equal(readPrefs({ money: false }).money, false);
  assert.deepEqual(cleanPrefsChange({ leaderboard: false }), { leaderboard: false });
  assert.ok("error" in cleanPrefsChange({ spam: true }));
  assert.ok("error" in cleanPrefsChange({ money: "no" }));
  assert.ok("error" in cleanPrefsChange([]));
});

test("ordinals and short dates", () => {
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 101, 111].map(ordinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "101st", "111th"]);
  assert.equal(shortDate("2026-12-04"), "Fri 4 Dec");
});

const game = (id, date, nets) => ({ id, date, players: Object.entries(nets).map(([name, netCents]) => ({ key: name.toLowerCase(), name, netCents })) });
const games = [
  game("n1", "2026-12-01", { Ann: 3000, Ben: -1000, Cat: -2000 }),
  game("n2", "2026-12-04", { Cat: 5000, Ben: -5000 }),
  game("n0", "2026-11-28", { Ben: 9000, Ann: -9000 }),
];

test("a month is ranked by money, then games played, then name, and one game can be left out", () => {
  assert.deepEqual([...monthRanks(games, "2026-12")], [["cat", 1], ["ann", 2], ["ben", 3]]);
  assert.deepEqual([...monthRanks(games, "2026-12", "n2")], [["ann", 1], ["ben", 2], ["cat", 3]]);
  assert.equal(monthRanks(games, "2026-11").get("ben"), 1);
});

test("rank moves and who passed whom when a game is added", () => {
  const before = monthRanks(games, "2026-12", "n2");
  const after = monthRanks(games, "2026-12");
  assert.deepEqual([...rankMoves(before, after)], [["cat", { from: 3, to: 1 }], ["ann", { from: 1, to: 2 }], ["ben", { from: 2, to: 3 }]]);
  const names = new Map([["ann", "Ann Lee"], ["ben", "Ben"], ["cat", "Cat"]]);
  assert.deepEqual(passedBy("ann", before, after, names), ["Cat"]);
  assert.deepEqual(passedBy("cat", before, after, names), []);
  assert.equal(passedPush({ club: "Thursday", month: "2026-12", passers: ["Cat Smith", "Dee Jones"], rank: 3 }).body, "Cat and Dee passed you. You're now 3rd in December.");
});

test("a game push says the result, the rank move and the money in one line", () => {
  const base = { club: "Thursday Club", date: "2026-12-04", month: "2026-12", currency: "AUD", prefs: ALL_ON };
  assert.deepEqual(gamePush({ ...base, netCents: -3500, move: { from: 1, to: 3 }, money: { kind: "owe", cents: 3500, bank: "Pia Payer" } }), {
    title: "Thursday Club · Fri 4 Dec",
    body: "You lost $35, down to 3rd in December. You owe Pia $35.",
  });
  assert.equal(gamePush({ ...base, netCents: 2050, move: { from: null, to: 1 }, money: { kind: "owed", cents: 2050, bank: "Pia" } }).body, "You won $20.50, in at 1st in December. Pia owes you $20.50.");
  assert.equal(gamePush({ ...base, netCents: 0, move: null, money: null }).body, "You broke even.");
  assert.equal(gamePush({ ...base, netCents: 3500, move: null, money: { kind: "bank", collect: 5500, payOut: 2000 } }).body, "You won $35. You're the bank: collect $55, pay out $20.");
});

test("switched-off parts are left out, and nothing is sent when every part is off", () => {
  const base = { club: "C", date: "2026-12-04", month: "2026-12", currency: "AUD", netCents: -3500, move: { from: 1, to: 2 }, money: { kind: "owe", cents: 3500, bank: "Pia" } };
  assert.equal(gamePush({ ...base, prefs: { ...ALL_ON, results: false } }).body, "You're down to 2nd in December. You owe Pia $35.");
  assert.equal(gamePush({ ...base, prefs: { ...ALL_ON, money: false } }).body, "You lost $35, down to 2nd in December.");
  assert.equal(gamePush({ ...base, prefs: { ...ALL_ON, results: false, money: false, leaderboard: false } }), null);
});

test("the weekly summary is due from 9am Monday in the club's time zone and covers the week before", () => {
  // Mon 14 Dec 2026, 9:30am in Melbourne (UTC+11) is Sun 13 Dec 22:30 UTC.
  assert.deepEqual(digestWeek(new Date("2026-12-13T22:30:00Z"), "Australia/Melbourne"), { from: "2026-12-07", to: "2026-12-13" });
  assert.equal(digestWeek(new Date("2026-12-13T21:30:00Z"), "Australia/Melbourne"), null, "8:30am is too early");
  assert.equal(digestWeek(new Date("2026-12-14T22:30:00Z"), "Australia/Melbourne"), null, "Tuesday");
  assert.deepEqual(digestWeek(new Date("2026-12-14T09:00:00Z"), "Europe/London"), { from: "2026-12-07", to: "2026-12-13" });
});

test("the weekly summary lists games, the month and what is still owed, and is skipped when there is nothing", () => {
  assert.equal(digestLines({ games: [], monthRank: { rank: 1, of: 3, netCents: 100, month: "2026-12" }, owing: [], currency: "AUD" }), null);
  const full = digestLines({
    games: [{ date: "2026-12-08", netCents: 2000 }, { date: "2026-12-11", netCents: -500 }],
    monthRank: { rank: 2, of: 7, netCents: 4500, month: "2026-12" },
    owing: [{ kind: "owe", cents: 500, date: "2026-12-11", bank: "Pia Payer" }],
    currency: "AUD",
  });
  assert.equal(full.subjectBit, "2 games, up $15");
  assert.deepEqual(full.lines, [
    "Last week you played 2 games and finished up $15.",
    "Tue 8 Dec: +$20",
    "Fri 11 Dec: -$5",
    "December so far: 2nd of 7, +$45.",
    "Still to pay: $5 to Pia (Fri 11 Dec).",
  ]);
  const owingOnly = digestLines({ games: [], monthRank: null, owing: [{ kind: "owe", cents: 3500, date: "2026-12-04", bank: null }], currency: "AUD" });
  assert.equal(owingOnly.subjectBit, "you still owe $35");
});
