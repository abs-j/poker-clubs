import assert from "node:assert/strict";
import test from "node:test";
import { applyPlan, checkNightsForCommit, checkPlan, checkReadAnswer, chunkText, looksTabular, readNightsToCsv, smartImport } from "./ai-import.ts";
import { parseDelimited, parseHistory } from "./import-parse.ts";
import { parseJsonAnswer, takeAiCall } from "./ai-client.ts";

const config = { apiKey: "k", model: "a/b", source: "club" };
const answering = (...answers) => {
  const calls = [];
  const fetcher = async (_url, init) => {
    calls.push(JSON.parse(init.body));
    const next = answers[Math.min(calls.length - 1, answers.length - 1)];
    return new Response(JSON.stringify({ choices: [{ message: { content: typeof next === "string" ? next : JSON.stringify(next) } }] }), { status: 200 });
  };
  return { fetcher, calls };
};

test("a standard sheet is read without AI, even with no key", async () => {
  const result = await smartImport({ text: "Date,Player,Buy-in,Cash-out\n13/03/2026,Ann,20,35\n,Bo,20,5" }, null);
  assert.equal(result.method, "standard");
  assert.equal(result.aiCalls, 0);
  assert.deepEqual(result.nights, [{ date: "2026-03-13", players: [{ name: "Ann", buyIn: 20, cashOut: 35 }, { name: "Bo", buyIn: 20, cashOut: 5 }] }]);
});

test("without a key, anything non-standard explains what's needed", async () => {
  const result = await smartImport({ text: "ann won 20 last friday" }, null);
  assert.match(result.error, /AI key/);
});

test("an odd spreadsheet is read from a column plan: one AI call, amounts never retyped", async () => {
  const text = ["Week,When,Who,Profit,Comment", "1,2026-03-13,Ann,+15,good", ",,Bo,-15,", "2,2026-03-20,Ann,-5,", ",,Cy,5,", ",,TOTAL,0,"].join("\n");
  const { fetcher, calls } = answering({ layout: "rows", headerRow: 0, date: 1, player: 2, buyIn: -1, cashOut: -1, net: 3, dateOrder: "dmy", skipNames: ["TOTAL"], rename: { cy: "Cyrus" }, summary: "One row per player, profit in column 3." });
  const result = await smartImport({ text, roster: ["Cyrus"] }, config, fetcher);
  assert.equal(result.error, undefined);
  assert.equal(result.method, "columns");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].response_format.type, "json_object");
  assert.match(calls[0].messages[1].content, /Cyrus/);
  assert.deepEqual(result.nights, [
    { date: "2026-03-13", players: [{ name: "Ann", buyIn: 0, cashOut: 15 }, { name: "Bo", buyIn: 15, cashOut: 0 }] },
    { date: "2026-03-20", players: [{ name: "Ann", buyIn: 5, cashOut: 0 }, { name: "Cyrus", buyIn: 0, cashOut: 5 }] },
  ]);
  assert.ok(result.warnings.some((w) => /Cy → Cyrus/.test(w)));
});

test("wide sheets: players down the side with a column per game, and games down the side", () => {
  const byNight = parseDelimited("Player,13/03/2026,20/03/2026\nAnn,10,-4\nBo,-10,\nCy,,4");
  const plan = checkPlan({ layout: "players-by-night", headerRow: 0, player: 0, dateOrder: "dmy" }, byNight, "dmy");
  const nights = parseHistory(applyPlan(byNight, plan).csv).nights;
  assert.deepEqual(nights.map((n) => [n.date, n.players.map((p) => p.name)]), [["2026-03-13", ["Ann", "Bo"]], ["2026-03-20", ["Ann", "Cy"]]]);

  const byPlayer = parseDelimited("Date,Ann,Bo\n3/13/2026,12,-12");
  const plan2 = checkPlan({ layout: "nights-by-player", headerRow: 0, date: 0, dateOrder: "mdy" }, byPlayer, "dmy");
  assert.deepEqual(parseHistory(applyPlan(byPlayer, plan2).csv, { dateOrder: "mdy" }).nights, [{ date: "2026-03-13", players: [{ name: "Ann", buyIn: 0, cashOut: 12 }, { name: "Bo", buyIn: 12, cashOut: 0 }] }]);
});

test("buy-in cells with several buy-ins are added up", () => {
  const rows = parseDelimited("d,p,in,out\n13/03/2026,Ann,20+20,55\n,Bo,20,5");
  const plan = checkPlan({ layout: "rows", headerRow: 0, date: 0, player: 1, buyIn: 2, cashOut: 3, net: -1 }, rows, "dmy");
  assert.equal(parseHistory(applyPlan(rows, plan).csv).nights[0].players[0].buyIn, 40);
});

test("a plan that points at missing columns is refused", () => {
  const rows = parseDelimited("a,b,c\n1,2,3");
  assert.match(checkPlan({ layout: "rows", headerRow: 0, date: 0, player: -1, net: 2 }, rows, "dmy").error, /player/);
  assert.match(checkPlan({ layout: "rows", headerRow: 0, date: -1, player: 1, net: 2 }, rows, "dmy").error, /dates/);
  assert.match(checkPlan({ layout: "rows", headerRow: 0, date: 0, player: 1, net: 9 }, rows, "dmy").error, /amounts/);
  assert.match(checkPlan({ layout: "pie" }, rows, "dmy").error, /layout/);
});

test("free-form notes are transcribed, checked, and a date filter from the instructions is honoured by the model", async () => {
  const { fetcher, calls } = answering("```json\n" + JSON.stringify({
    nights: [
      { date: "2026-03-13", players: [{ name: "Ann", buyIn: 20, cashOut: 48 }, { name: "Bo", net: -28 }, { name: "", net: 4 }] },
      { date: "13 March", players: [{ name: "Cy", net: 2 }] },
    ],
    summary: "Two nights in a group chat.",
  }) + "\n```");
  const result = await smartImport({ text: "fri: ann in 20 out 48, bo down 28", instructions: "it's all from 2026" }, config, fetcher);
  assert.equal(result.method, "read");
  assert.match(calls[0].messages[1].content, /all from 2026/);
  assert.deepEqual(result.nights, [{ date: "2026-03-13", players: [{ name: "Ann", buyIn: 20, cashOut: 48 }, { name: "Bo", buyIn: 28, cashOut: 0 }] }]);
  assert.ok(result.warnings.some((w) => /no clear date/.test(w)));
});

test("a night split across two chunks is joined back up", () => {
  assert.equal(chunkText("a\nb\nc", 2).length, 3);
  const csv = readNightsToCsv([{ date: "2026-03-13", players: [{ name: "Ann", buyIn: 10, cashOut: 0 }, { name: "Ann", buyIn: 10, cashOut: 30 }] }]);
  assert.deepEqual(parseHistory(csv).nights[0].players, [{ name: "Ann", buyIn: 20, cashOut: 30 }]);
});

test("transcriptions and commits keep only well-formed data", () => {
  assert.equal(checkReadAnswer({ nights: "x" }).nights.length, 0);
  assert.deepEqual(checkNightsForCommit([{ date: "2026-03-13", players: [{ name: "Ann", buyIn: 1, cashOut: 2 }] }]), { nights: [{ date: "2026-03-13", players: [{ name: "Ann", buyIn: 1, cashOut: 2 }] }] });
  assert.match(checkNightsForCommit([{ date: "2026-02-31", players: [] }]).error, /malformed/);
  assert.match(checkNightsForCommit([{ date: "2026-03-13", players: [{ name: "Ann", buyIn: -1, cashOut: 2 }] }]).error, /Ann/);
  assert.match(checkNightsForCommit([]).error, /nothing/);
});

test("helpers: table detection, JSON in prose, and the shared daily allowance", () => {
  assert.equal(looksTabular("a,b,c\n1,2,3\n4,5,6"), true);
  assert.equal(looksTabular("ann +20\nbo -20"), false);
  assert.deepEqual(parseJsonAnswer('Sure! {"a": 1} done'), { a: 1 });
  assert.equal(parseJsonAnswer("no json"), null);
  const now = new Date("2026-12-11T10:00:00Z");
  assert.equal(takeAiCall(999, 2, 3, now), true);
  assert.equal(takeAiCall(999, 2, 3, now), false);
  assert.equal(takeAiCall(999, 1, 3, now), true);
  assert.equal(takeAiCall(999, 1, 3, new Date("2026-12-12T10:00:00Z")), true);
});
