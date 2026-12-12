// Pure tournament blind clock helpers, preset structures, and a safe Web Audio chime.

export type BlindLevel = {
  sb: number;
  bb: number;
  ante: number;
  minutes: number;
  isBreak?: boolean;
  label?: string;
};

export type ClockPresetId = "turbo" | "standard" | "deep" | "custom";

export type TourneyClockState = {
  presetId: ClockPresetId;
  levels: BlindLevel[];
  levelIndex: number;
  remainingSeconds: number;
  running: boolean;
  soundOn: boolean;
  lastTickAt: number | null;
};

const STANDARD_LADDER: Array<[number, number, number] | { breakLabel: string; minutes: number }> = [
  [25, 50, 0],
  [50, 100, 0],
  [100, 200, 0],
  [150, 300, 0],
  [200, 400, 50],
  { breakLabel: "Break · color up 25s", minutes: 10 },
  [300, 600, 50],
  [400, 800, 100],
  [600, 1200, 100],
  [800, 1600, 200],
  [1000, 2000, 200],
  [1500, 3000, 300],
  [2000, 4000, 400],
  [3000, 6000, 600],
  [5000, 10000, 1000],
];

const buildLevels = (minutes: number): BlindLevel[] =>
  STANDARD_LADDER.map((item) =>
    Array.isArray(item)
      ? { sb: item[0], bb: item[1], ante: item[2], minutes }
      : { sb: 0, bb: 0, ante: 0, minutes: item.minutes, isBreak: true, label: item.breakLabel },
  );

export const CLOCK_PRESETS: Record<Exclude<ClockPresetId, "custom">, { label: string; minutes: number; levels: BlindLevel[] }> = {
  turbo: { label: "Turbo 10m", minutes: 10, levels: buildLevels(10) },
  standard: { label: "Standard 15m", minutes: 15, levels: buildLevels(15) },
  deep: { label: "Deep 20m", minutes: 20, levels: buildLevels(20) },
};

export const STACK_PRESETS = [
  { label: "Off", value: 0 },
  { label: "5,000", value: 5000 },
  { label: "10,000", value: 10000 },
  { label: "20,000", value: 20000 },
] as const;

export function normalizeLevels(levels: BlindLevel[]): BlindLevel[] {
  const clean = levels
    .map((level) => ({
      sb: Math.max(0, Math.round(Number(level.sb) || 0)),
      bb: Math.max(0, Math.round(Number(level.bb) || 0)),
      ante: Math.max(0, Math.round(Number(level.ante) || 0)),
      minutes: Math.max(1, Math.min(240, Math.round(Number(level.minutes) || 1))),
      ...(level.isBreak ? { isBreak: true, label: (level.label ?? "Break").trim() || "Break" } : {}),
    }))
    .filter((level) => level.isBreak || (level.sb > 0 && level.bb > 0));
  return clean.length > 0 ? clean : CLOCK_PRESETS.standard.levels.map((l) => ({ ...l }));
}

export function createClock(presetId: ClockPresetId, customLevels?: BlindLevel[], soundOn = true): TourneyClockState {
  const source =
    presetId === "custom"
      ? normalizeLevels(customLevels ?? CLOCK_PRESETS.standard.levels)
      : CLOCK_PRESETS[presetId].levels.map((l) => ({ ...l }));
  return {
    presetId,
    levels: source,
    levelIndex: 0,
    remainingSeconds: source[0].minutes * 60,
    running: false,
    soundOn,
    lastTickAt: null,
  };
}

export function advanceClock(clock: TourneyClockState, nowMs: number): { clock: TourneyClockState; levelChanged: boolean } {
  const levels = clock.levels.length > 0 ? clock.levels : CLOCK_PRESETS.standard.levels;
  const idx = Math.max(0, Math.min(levels.length - 1, clock.levelIndex));
  if (!clock.running) return { clock: { ...clock, levels, levelIndex: idx }, levelChanged: false };

  const last = clock.lastTickAt ?? nowMs;
  const elapsed = Math.floor((nowMs - last) / 1000);
  if (elapsed < 1) return { clock: { ...clock, levels, levelIndex: idx }, levelChanged: false };

  let levelIndex = idx;
  let remaining = clock.remainingSeconds - elapsed;
  let levelChanged = false;

  while (remaining <= 0 && levelIndex < levels.length - 1) {
    levelIndex += 1;
    remaining += levels[levelIndex].minutes * 60;
    levelChanged = true;
  }

  let running: boolean = clock.running;
  if (remaining <= 0) {
    remaining = 0;
    running = false;
    if (clock.remainingSeconds > 0) levelChanged = true;
  }

  return {
    clock: {
      ...clock,
      levels,
      levelIndex,
      remainingSeconds: remaining,
      running,
      lastTickAt: running ? last + elapsed * 1000 : null,
    },
    levelChanged,
  };
}

export function toggleClockRunning(clock: TourneyClockState, nowMs: number): TourneyClockState {
  const synced = advanceClock(clock, nowMs).clock;
  if (!synced.running) {
    const reset = synced.remainingSeconds <= 0 && synced.levelIndex >= synced.levels.length - 1;
    const levelIndex = reset ? 0 : synced.levelIndex;
    const remainingSeconds = reset ? synced.levels[0].minutes * 60 : synced.remainingSeconds;
    return { ...synced, levelIndex, remainingSeconds, running: true, lastTickAt: nowMs };
  }
  return { ...synced, running: false, lastTickAt: null };
}

export function stepClockLevel(clock: TourneyClockState, delta: -1 | 1, nowMs: number): TourneyClockState {
  const levels = clock.levels.length > 0 ? clock.levels : CLOCK_PRESETS.standard.levels;
  const nextIndex = Math.max(0, Math.min(levels.length - 1, clock.levelIndex + delta));
  return {
    ...clock,
    levels,
    levelIndex: nextIndex,
    remainingSeconds: levels[nextIndex].minutes * 60,
    lastTickAt: clock.running ? nowMs : null,
  };
}

export function nudgeClockSeconds(clock: TourneyClockState, deltaSeconds: number, nowMs: number): TourneyClockState {
  const synced = advanceClock(clock, nowMs).clock;
  const maxSeconds = (synced.levels[synced.levelIndex]?.minutes ?? 60) * 60 + 3600;
  const remainingSeconds = Math.max(0, Math.min(maxSeconds, synced.remainingSeconds + deltaSeconds));
  return {
    ...synced,
    remainingSeconds,
    lastTickAt: synced.running ? nowMs : null,
  };
}

export function formatClockTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export const fmtChips = (value: number): string => Math.max(0, Math.round(value)).toLocaleString("en-US");

export function formatBlindLevel(level: BlindLevel): string {
  if (level.isBreak) return level.label || "Break";
  return level.ante > 0 ? `${fmtChips(level.sb)}/${fmtChips(level.bb)} (${fmtChips(level.ante)})` : `${fmtChips(level.sb)}/${fmtChips(level.bb)}`;
}

export function averageStack(startingStack: number, totalEntries: number, activePlayers: number): number | null {
  if (!(startingStack > 0) || !(totalEntries > 0) || !(activePlayers > 0)) return null;
  return Math.round((startingStack * totalEntries) / activePlayers);
}

/** Gentle two-tone blind-up chime; safe no-op outside browsers or if audio is blocked. */
export function playLevelChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const beep = (startOffset: number, freq: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.001, ctx.currentTime + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.16, ctx.currentTime + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + startOffset + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + startOffset);
      osc.stop(ctx.currentTime + startOffset + 0.26);
    };
    beep(0, 660);
    beep(0.2, 880);
    window.setTimeout(() => void ctx.close().catch(() => {}), 800);
  } catch {
    // Audio playback is best-effort.
  }
}
