import assert from "node:assert/strict";
import test from "node:test";
import { buzzFacts, buzzFingerprint, clubBuzz, writeBuzzWithAi } from "./club-buzz.ts";

const game = (n, date, results) => ({ key: `c${n}`, date, kind: "cash", title: "cash game", players: Object.entries(results).map(([name, net]) => ({ name, net, place: null })) });
const games = [
  game(1, "2026-12-01", { Ann: 30, Bo: -10, Cy: -20 }),
  game(2, "2026-12-03", { Ann: 10, Bo: 5, Cy: -15 }),
  game(3, "2026-12-05", { Ann: -40, Bo: 60, Cy: -20 }),
];

test("a new leader, the latest winner and a cold run are found, most interesting first", () => {
  const facts = buzzFacts(games);
  const kinds = facts.map((f) => f.kind);
  assert.ok(kinds.includes("month-leader"));
  assert.ok(kinds.includes("all-time-leader"));
  assert.ok(kinds.includes("latest"));
  assert.equal(facts[0].kind, "all-time-leader");
  assert.match(facts.find((f) => f.kind === "all-time-leader").headline, /Bo/);
  assert.match(facts.find((f) => f.kind === "latest").body, /\$60/);
  assert.ok(facts.length <= 6);
});

test("hot streaks, records and milestones", () => {
  const run = [];
  for (let n = 1; n <= 9; n += 1) run.push(game(n, `2026-11-${String(n).padStart(2, "0")}`, { Ann: 10, Bo: -10 }));
  run.push(game(10, "2026-11-20", { Ann: 500, Bo: -500 }));
  const kinds = buzzFacts(run).map((f) => f.kind);
  assert.ok(kinds.includes("hot-streak"));
  assert.ok(kinds.includes("record"));
  assert.ok(kinds.includes("milestone"));
  assert.deepEqual(buzzFacts([]), []);
});

test("the fingerprint changes when a result changes", () => {
  const edited = structuredClone(games);
  edited[2].players[0].net = -39;
  assert.notEqual(buzzFingerprint(games), buzzFingerprint(edited));
  assert.equal(buzzFingerprint(games), buzzFingerprint(structuredClone(games)));
});

test("the AI only rewords; a rewrite that drops a name keeps the plain fact", async () => {
  const facts = buzzFacts(games).slice(0, 2);
  const fetcher = async () =>
    new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ items: [{ emoji: "🎯", headline: "Bo storms to the top!", body: "Bo is the new boss." }, { emoji: "x", headline: "Someone did something", body: "" }] }) } }] }), { status: 200 });
  const items = await writeBuzzWithAi(facts, { apiKey: "k", model: "a/b", source: "club" }, "hype", "Club", fetcher);
  assert.equal(items[0].headline, "Bo storms to the top!");
  assert.deepEqual(items[1], facts[1]);
});

test("buzz is cached per result set, and works without a key", async () => {
  const dashboard = {
    sessions: games.map((g, i) => ({ sessionNumber: i + 1, date: g.date, players: g.players.map((p) => ({ player: p.name, net: p.net })) })),
    tournaments: [],
  };
  let calls = 0;
  const fetcher = async () => {
    calls += 1;
    return new Response(JSON.stringify({ choices: [{ message: { content: "{}" } }] }), { status: 200 });
  };
  const args = { clubId: 77, clubName: "C", currency: "AUD", dashboard, tone: "banter", config: { apiKey: "k", model: "a/b", source: "club" }, allowAi: () => true, fetcher };
  const first = await clubBuzz(args);
  await clubBuzz(args);
  assert.equal(calls, 1);
  assert.equal(first.ai, true);
  const plain = await clubBuzz({ ...args, config: null });
  assert.equal(plain.ai, false);
  assert.ok(plain.items.length > 0);
});
