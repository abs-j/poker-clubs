import assert from "node:assert/strict";
import test from "node:test";
import { regularPlayers } from "./regulars.ts";

const game = (date, ...names) => ({ date, players: names.map((name) => ({ name })) });

test("regulars need enough games overall and a few lately", () => {
  const games = [];
  // Ana: 12 games, 4 in the last three months. Ben: 12 games, all old. Cy: 4 recent games only.
  for (let i = 0; i < 8; i++) games.push(game(`2026-0${1 + (i % 5)}-10`, "Ana", "Ben"));
  for (let i = 0; i < 4; i++) games.push(game(`2026-0${1 + i}-20`, "Ben"));
  for (let i = 0; i < 4; i++) games.push(game(`2026-${["09-15", "10-01", "10-20", "11-30"][i]}`, "ana ", "Cy"));
  assert.deepEqual([...regularPlayers(games)], ["ana"]);
});

test("the recent window counts back from the latest game, not today", () => {
  const games = [];
  for (let i = 0; i < 10; i++) games.push(game(`2020-0${1 + (i % 9)}-05`, "Dee"));
  assert.deepEqual([...regularPlayers(games)], ["dee"]);
  assert.equal(regularPlayers([]).size, 0);
});

test("pickers put tonight's likely players first", async () => {
  const { byRecentPlay, matchName } = await import("./regulars.ts");
  const games = [
    game("2026-01-05", "Old Timer", "Ana"),
    game("2026-11-01", "Ana", "Ben"),
    game("2026-11-08", "Ben"),
    game("2026-11-15", "Ben", "Cy"),
  ];
  assert.deepEqual(byRecentPlay(["Zed", "Old Timer", "Cy", "Ana", "Ben"], games), ["Ben", "Cy", "Ana", "Old Timer", "Zed"]);
  assert.ok(matchName("Maya Brooks", "bro"));
  assert.ok(matchName("Maya Brooks", " maya "));
  assert.ok(!matchName("Maya Brooks", "zz"));
});
