import assert from "node:assert/strict";
import test from "node:test";
import {
  CLOCK_PRESETS,
  advanceClock,
  averageStack,
  createClock,
  formatBlindLevel,
  formatClockTime,
  normalizeLevels,
  nudgeClockSeconds,
  stepClockLevel,
  toggleClockRunning,
} from "./tourney-clock.ts";

test("createClock builds preset levels and formats blind display", () => {
  const clock = createClock("turbo");
  assert.equal(clock.levels.length, CLOCK_PRESETS.turbo.levels.length);
  assert.equal(clock.remainingSeconds, 600);
  assert.equal(formatClockTime(600), "10:00");
  assert.equal(formatBlindLevel(clock.levels[0]), "25/50");
  assert.equal(formatBlindLevel(clock.levels[4]), "200/400 (50)");
  assert.match(formatBlindLevel(clock.levels[5]), /Break/);
});

test("advanceClock crosses level boundaries and stops at the final level", () => {
  const base = createClock("custom", [
    { sb: 25, bb: 50, ante: 0, minutes: 1 },
    { sb: 50, bb: 100, ante: 0, minutes: 1 },
  ]);
  const running = toggleClockRunning(base, 1_000);
  assert.equal(running.running, true);

  const mid = advanceClock(running, 75_000);
  assert.equal(mid.levelChanged, true);
  assert.equal(mid.clock.levelIndex, 1);
  assert.equal(mid.clock.remainingSeconds, 46);
  assert.equal(mid.clock.running, true);

  const end = advanceClock(mid.clock, 200_000);
  assert.equal(end.clock.levelIndex, 1);
  assert.equal(end.clock.remainingSeconds, 0);
  assert.equal(end.clock.running, false);

  // Toggling at 00:00 on last level restarts cleanly from level 1.
  const restarted = toggleClockRunning(end.clock, 205_000);
  assert.equal(restarted.levelIndex, 0);
  assert.equal(restarted.remainingSeconds, 60);
  assert.equal(restarted.running, true);
});

test("stepClockLevel, nudgeClockSeconds, normalizeLevels, and averageStack handle bounds", () => {
  const base = createClock("standard");
  const stepped = stepClockLevel(base, 1, 5_000);
  assert.equal(stepped.levelIndex, 1);
  assert.equal(stepped.remainingSeconds, 900);

  const nudged = nudgeClockSeconds(stepped, -60, 5_000);
  assert.equal(nudged.remainingSeconds, 840);

  const backClamped = stepClockLevel(base, -1, 5_000);
  assert.equal(backClamped.levelIndex, 0);

  assert.equal(normalizeLevels([]).length, CLOCK_PRESETS.standard.levels.length);
  assert.equal(averageStack(10_000, 8, 4), 20_000);
  assert.equal(averageStack(0, 8, 4), null);
});
