// What notifications say and when they are due. Pure: no database, so it is unit-tested directly.

/** Every switch defaults to on. Push: results, money, leaderboard. Email: money owed and reminders, the weekly summary. */
export type NotifyPrefs = { results: boolean; money: boolean; leaderboard: boolean; emailMoney: boolean; emailWeekly: boolean };
export const PREF_KEYS = ["results", "money", "leaderboard", "emailMoney", "emailWeekly"] as const;

export function readPrefs(raw: unknown): NotifyPrefs {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const prefs = {} as NotifyPrefs;
  for (const key of PREF_KEYS) prefs[key] = source[key] !== false;
  return prefs;
}

/** Only known keys with true/false values are kept; anything else is an error. */
export function cleanPrefsChange(input: unknown): Partial<NotifyPrefs> | { error: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { error: "Send the notification settings to change." };
  const change: Partial<NotifyPrefs> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!(PREF_KEYS as readonly string[]).includes(key)) return { error: `Unknown notification setting: ${key}.` };
    if (typeof value !== "boolean") return { error: "Notification settings are on or off." };
    change[key as keyof NotifyPrefs] = value;
  }
  return change;
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;
}

export function moneyText(cents: number, currency = "AUD"): string {
  const whole = cents % 100 === 0;
  return new Intl.NumberFormat("en-AU", { style: "currency", currency, minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 }).format(Math.abs(cents) / 100);
}

/** "Fri 4 Dec" for a YYYY-MM-DD club date. */
export function shortDate(date: string): string {
  return new Date(`${date.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(",", "");
}

/** "December" for a YYYY-MM month. */
export function monthName(month: string): string {
  return new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-AU", { month: "long", timeZone: "UTC" });
}

export type GameForStandings = { id: string; date: string; players: Array<{ key: string; name: string; netCents: number }> };

/**
 * A month's money standings, best first, ranked like the Standings screen: net, then games played, then name.
 * Returns each player's key with their 1-based rank.
 */
export function monthRanks(games: GameForStandings[], month: string, skipGameId?: string): Map<string, number> {
  const rows = new Map<string, { name: string; net: number; games: number }>();
  for (const game of games) {
    if (game.id === skipGameId || game.date.slice(0, 7) !== month) continue;
    for (const player of game.players) {
      const row = rows.get(player.key) ?? { name: player.name, net: 0, games: 0 };
      row.net += player.netCents;
      row.games += 1;
      rows.set(player.key, row);
    }
  }
  const ordered = [...rows.entries()].sort(([, a], [, b]) => b.net - a.net || b.games - a.games || a.name.localeCompare(b.name));
  return new Map(ordered.map(([key], index) => [key, index + 1]));
}

/** Who moved, and who moved past whom, when one game is added to the month. */
export function rankMoves(before: Map<string, number>, after: Map<string, number>): Map<string, { from: number | null; to: number }> {
  const moves = new Map<string, { from: number | null; to: number }>();
  for (const [key, to] of after) {
    const from = before.get(key) ?? null;
    if (from !== to) moves.set(key, { from, to });
  }
  return moves;
}

/** The players now ahead of `key` who were behind (or unranked) before. */
export function passedBy(key: string, before: Map<string, number>, after: Map<string, number>, names: Map<string, string>): string[] {
  const mineBefore = before.get(key);
  const mineAfter = after.get(key);
  if (mineBefore === undefined || mineAfter === undefined || mineAfter <= mineBefore) return [];
  const passers: string[] = [];
  for (const [other, rank] of after) {
    if (other === key || rank >= mineAfter) continue;
    const was = before.get(other);
    if (was === undefined || was > mineBefore) passers.push(names.get(other) ?? other);
  }
  return passers;
}

const listNames = (names: string[]) => (names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

export type MoneyLine = { kind: "owe"; cents: number; bank: string } | { kind: "owed"; cents: number; bank: string } | { kind: "bank"; collect: number; payOut: number };

/** The one push a player gets for a game they played. Null when every part they would get is switched off. */
export function gamePush(input: {
  club: string;
  date: string;
  month: string;
  currency: string;
  netCents: number;
  move: { from: number | null; to: number } | null;
  money: MoneyLine | null;
  prefs: NotifyPrefs;
}): { title: string; body: string } | null {
  const { prefs, currency } = input;
  const parts: string[] = [];
  let first = "";
  if (prefs.results) {
    first = input.netCents > 0 ? `You won ${moneyText(input.netCents, currency)}` : input.netCents < 0 ? `You lost ${moneyText(input.netCents, currency)}` : "You broke even";
  }
  if (prefs.leaderboard && input.move) {
    const where = `${ordinal(input.move.to)} in ${monthName(input.month)}`;
    const verb = input.move.from === null ? `in at ${where}` : input.move.to < input.move.from ? `up to ${where}` : `down to ${where}`;
    first = first ? `${first}, ${verb}` : `You're ${verb.replace(/^in at /, "")}`;
  }
  if (first) parts.push(`${first}.`);
  if (prefs.money && input.money) {
    const m = input.money;
    if (m.kind === "owe") parts.push(`You owe ${firstName(m.bank)} ${moneyText(m.cents, currency)}.`);
    else if (m.kind === "owed") parts.push(`${firstName(m.bank)} owes you ${moneyText(m.cents, currency)}.`);
    else if (m.collect || m.payOut) {
      const bits = [m.collect ? `collect ${moneyText(m.collect, currency)}` : "", m.payOut ? `pay out ${moneyText(m.payOut, currency)}` : ""].filter(Boolean);
      parts.push(`You're the bank: ${bits.join(", ")}.`);
    }
  }
  if (parts.length === 0) return null;
  return { title: `${input.club} · ${shortDate(input.date)}`, body: parts.join(" ") };
}

/** For someone who didn't play but was overtaken in the month. */
export function passedPush(input: { club: string; month: string; passers: string[]; rank: number }): { title: string; body: string } {
  const who = listNames(input.passers.map(firstName));
  return { title: input.club, body: `${who} passed you. You're now ${ordinal(input.rank)} in ${monthName(input.month)}.` };
}

// ---- The weekly summary ----

/** The calendar date (YYYY-MM-DD), weekday (0 = Sunday) and hour of an instant in a time zone. */
export function localParts(now: Date, timeZone: string): { date: string; weekday: number; hour: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23", weekday: "short" })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  );
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
  return { date: `${parts.year}-${parts.month}-${parts.day}`, weekday, hour: Number(parts.hour) };
}

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The summary goes out from 9am on Monday in the club's time zone (any time that Monday), covering Monday to Sunday just gone. */
export const DIGEST_HOUR = 9;

export function digestWeek(now: Date, timeZone: string): { from: string; to: string } | null {
  const local = localParts(now, timeZone);
  if (local.weekday !== 1 || local.hour < DIGEST_HOUR) return null;
  return { from: addDays(local.date, -7), to: addDays(local.date, -1) };
}

export type DigestGame = { date: string; netCents: number };
export type DigestOwing = { kind: "owe" | "owed"; cents: number; date: string; bank: string | null };

/** The weekly email's lines. Null when there is nothing worth sending (no games last week and nothing owed). */
export function digestLines(input: {
  games: DigestGame[];
  monthRank: { rank: number; of: number; netCents: number; month: string } | null;
  owing: DigestOwing[];
  currency: string;
}): { subjectBit: string; lines: string[] } | null {
  const { games, owing, currency } = input;
  if (games.length === 0 && owing.length === 0) return null;
  const lines: string[] = [];
  let subjectBit = "";
  if (games.length) {
    const net = games.reduce((sum, game) => sum + game.netCents, 0);
    const result = net > 0 ? `up ${moneyText(net, currency)}` : net < 0 ? `down ${moneyText(net, currency)}` : "even";
    subjectBit = `${games.length === 1 ? "1 game" : `${games.length} games`}, ${result}`;
    lines.push(`Last week you played ${games.length === 1 ? "1 game" : `${games.length} games`} and finished ${result}.`);
    for (const game of games) {
      const each = game.netCents > 0 ? `+${moneyText(game.netCents, currency)}` : game.netCents < 0 ? `-${moneyText(game.netCents, currency)}` : moneyText(0, currency);
      lines.push(`${shortDate(game.date)}: ${each}`);
    }
  }
  if (input.monthRank) {
    const r = input.monthRank;
    const net = r.netCents > 0 ? `+${moneyText(r.netCents, currency)}` : r.netCents < 0 ? `-${moneyText(r.netCents, currency)}` : moneyText(0, currency);
    lines.push(`${monthName(r.month)} so far: ${ordinal(r.rank)} of ${r.of}, ${net}.`);
  }
  const owe = owing.filter((o) => o.kind === "owe");
  const owed = owing.filter((o) => o.kind === "owed");
  for (const o of owe) lines.push(`Still to pay: ${moneyText(o.cents, currency)} to ${o.bank ? firstName(o.bank) : "the bank"} (${shortDate(o.date)}).`);
  for (const o of owed) lines.push(`Still owed to you: ${moneyText(o.cents, currency)} from ${o.bank ? firstName(o.bank) : "the bank"} (${shortDate(o.date)}).`);
  if (!subjectBit) subjectBit = owe.length ? `you still owe ${moneyText(owe.reduce((s, o) => s + o.cents, 0), currency)}` : "money still owed to you";
  return { subjectBit, lines };
}
