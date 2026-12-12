import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_CHIPS, chipTotal, clubTotals, headToHead, leaders, monthlyTrend, resultsText, settleTransfers, startingStack } from "./insights.ts";

const g = (n, date, results, kind = "cash", places = {}) => ({
  key: `${kind[0]}${n}`,
  kind,
  date,
  month: date.slice(0, 7),
  pot: Object.values(results).reduce((s, v) => s + Math.abs(v), 0),
  players: Object.entries(results).map(([name, net]) => ({ name, net, buyIn: 20, place: places[name] ?? null })),
});
const games = [
  g(1, "2026-10-01", { Ann: 30, Bo: -10, Cy: -20 }),
  g(2, "2026-10-08", { Ann: 10, Bo: 5, Cy: -15 }),
  g(3, "2026-11-01", { Ann: -40, Bo: 60, Cy: -20 }),
  g(4, "2026-11-08", { Ann: 25, Bo: -5, Cy: -20 }, "tournament", { Ann: 1, Bo: 2, Cy: 3 }),
];

test("category leaders", () => {
  const byId = Object.fromEntries(leaders(games, 3).map((l) => [l.id, l]));
  assert.equal(byId["most-wins"].name, "Ann");
  assert.equal(byId["most-wins"].value, 3);
  assert.equal(byId["biggest-win"].name, "Bo");
  assert.equal(byId["biggest-win"].value, 60);
  assert.equal(byId["biggest-loss"].name, "Ann");
  assert.equal(byId["hottest-streak"].name, "Ann");
  assert.equal(byId["hottest-streak"].value, 2);
  assert.equal(byId["tournament-wins"].name, "Ann");
  assert.equal(byId["win-rate"].value, 75);
  assert.deepEqual(leaders([]), []);
});

test("totals and months", () => {
  const totals = clubTotals(games);
  assert.equal(totals.games, 4);
  assert.equal(totals.tournaments, 1);
  assert.equal(totals.players, 3);
  const months = monthlyTrend(games);
  assert.deepEqual(months.map((m) => [m.month, m.games, m.topName]), [["2026-10", 2, "Ann"], ["2026-11", 2, "Bo"]]);
});

test("head to head over shared games, tournaments by place", () => {
  const h = headToHead(games, "Ann", "Bo");
  assert.equal(h.shared, 4);
  assert.equal(h.a.ahead, 3);
  assert.equal(h.b.ahead, 1);
  assert.equal(h.a.net, 25);
  assert.equal(h.b.net, 50);
  assert.equal(h.last[0].date, "2026-11-08");
  assert.equal(headToHead(games, "Ann", "Nobody").shared, 0);
});

test("fewest payments to settle a night", () => {
  const t = settleTransfers([{ name: "A", net: 50 }, { name: "B", net: -30 }, { name: "C", net: -20.5 }, { name: "D", net: 0.5 }]);
  assert.deepEqual(t, [{ from: "B", to: "A", amount: 30 }, { from: "C", to: "A", amount: 20 }, { from: "C", to: "D", amount: 0.5 }]);
});

test("results text for a group chat", () => {
  const text = resultsText({ club: "Club", title: "Cash game", date: "Fri 13 Mar", pot: "$60", players: [{ name: "A", net: 20 }, { name: "B", net: -20 }], money: (v, s) => `${s && v > 0 ? "+" : ""}${v}`, transfers: [{ from: "B", to: "A", amount: 20 }], link: "https://x" });
  assert.match(text, /🥇 A \+20/);
  assert.match(text, /B → A: 20/);
  assert.match(text, /https:\/\/x$/);
});

test("chips: counting and a starting stack", () => {
  assert.equal(chipTotal(DEFAULT_CHIPS, { white: 4, red: 3, green: 2, black: 1 }), 39);
  const stack = startingStack(DEFAULT_CHIPS, 20);
  assert.equal(chipTotal(DEFAULT_CHIPS, stack), 20);
  assert.ok(stack.white > 0 && stack.red > 0);
  assert.equal(startingStack([{ id: "x", color: "", label: "", value: 3 }], 10), null);
});

test("micro-stakes chips (5c/10c) count and build a starting stack cleanly", () => {
  const micro = [
    { id: "white", color: "#F4F3EF", label: "White", value: 0.05 },
    { id: "red", color: "#E5484D", label: "Red", value: 0.1 },
    { id: "green", color: "#30A46C", label: "Green", value: 0.25 },
    { id: "black", color: "#2B2E36", label: "Black", value: 1 },
  ];
  assert.equal(chipTotal(micro, { white: 10, red: 5, green: 4, black: 3 }), 5);
  const stack = startingStack(micro, 5);
  assert.equal(chipTotal(micro, stack), 5);
});
