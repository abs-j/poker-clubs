// Club insights worked out from the games list: records, streaks, monthly trends and head-to-head.
// Pure functions over a minimal game shape, so they can be unit tested.

export type InsightPlayer = { name: string; net: number; buyIn: number; place: number | null };
export type InsightGame = { key: string; kind: "cash" | "tournament"; date: string; month: string; pot: number; players: InsightPlayer[] };

const key = (name: string) => name.trim().replace(/\s+/g, " ").toLocaleLowerCase();
const round2 = (value: number) => Math.round(value * 100) / 100;

export type Leader = { id: string; label: string; name: string; value: number; unit: "money" | "count" | "percent"; detail: string; date?: string };

/** The winner of a game: first place in a tournament, the biggest net in a cash game (only if up). */
export function gameWinner(game: InsightGame): string | null {
  if (game.kind === "tournament") return game.players.find((p) => p.place === 1)?.name ?? null;
  const best = [...game.players].sort((a, b) => b.net - a.net)[0];
  return best && best.net > 0 ? best.name : null;
}

type Row = { name: string; games: number; net: number; wins: number; up: number; best: number; bestDate: string; worst: number; worstDate: string; hot: number; bestHot: number; tourneyWins: number };

function perPlayer(games: InsightGame[]): Row[] {
  const rows = new Map<string, Row>();
  const ordered = [...games].sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
  for (const game of ordered) {
    const winner = gameWinner(game);
    for (const player of game.players) {
      const row = rows.get(key(player.name)) ?? { name: player.name, games: 0, net: 0, wins: 0, up: 0, best: 0, bestDate: "", worst: 0, worstDate: "", hot: 0, bestHot: 0, tourneyWins: 0 };
      row.games += 1;
      row.net = round2(row.net + player.net);
      if (winner && key(winner) === key(player.name)) {
        row.wins += 1;
        if (game.kind === "tournament") row.tourneyWins += 1;
      }
      if (player.net > 0) row.up += 1;
      if (player.net > row.best) { row.best = player.net; row.bestDate = game.date; }
      if (player.net < row.worst) { row.worst = player.net; row.worstDate = game.date; }
      row.hot = player.net > 0 ? row.hot + 1 : 0;
      row.bestHot = Math.max(row.bestHot, row.hot);
      rows.set(key(player.name), row);
    }
  }
  return [...rows.values()];
}

export function clubTotals(games: InsightGame[]) {
  const pots = games.map((g) => g.pot);
  const players = new Set(games.flatMap((g) => g.players.map((p) => key(p.name))));
  return {
    games: games.length,
    cash: games.filter((g) => g.kind === "cash").length,
    tournaments: games.filter((g) => g.kind === "tournament").length,
    onTheTable: round2(pots.reduce((sum, pot) => sum + pot, 0)),
    averagePot: games.length ? round2(pots.reduce((sum, pot) => sum + pot, 0) / games.length) : 0,
    biggestPot: pots.length ? Math.max(...pots) : 0,
    players: players.size,
    averageTable: games.length ? round2(games.reduce((sum, g) => sum + g.players.length, 0) / games.length) : 0,
  };
}

/** The category leaders HG-style: most games, biggest win and loss, hottest streak, best average, most wins. */
export function leaders(games: InsightGame[], minGamesForAverage = 5): Leader[] {
  const rows = perPlayer(games);
  if (rows.length === 0) return [];
  const top = <T,>(list: T[], score: (item: T) => number) => [...list].sort((a, b) => score(b) - score(a))[0];
  const out: Leader[] = [];
  const most = top(rows, (r) => r.games);
  out.push({ id: "most-games", label: "Most games", name: most.name, value: most.games, unit: "count", detail: `${most.games} games` });
  const wins = top(rows, (r) => r.wins);
  if (wins.wins > 0) out.push({ id: "most-wins", label: "Most wins", name: wins.name, value: wins.wins, unit: "count", detail: `${wins.wins} of ${wins.games} games` });
  const best = top(rows, (r) => r.best);
  if (best.best > 0) out.push({ id: "biggest-win", label: "Biggest single win", name: best.name, value: best.best, unit: "money", detail: "", date: best.bestDate });
  const worst = top(rows, (r) => -r.worst);
  if (worst.worst < 0) out.push({ id: "biggest-loss", label: "Toughest night", name: worst.name, value: worst.worst, unit: "money", detail: "", date: worst.worstDate });
  const hot = top(rows, (r) => r.bestHot);
  if (hot.bestHot >= 2) out.push({ id: "hottest-streak", label: "Hottest streak", name: hot.name, value: hot.bestHot, unit: "count", detail: `${hot.bestHot} winning games in a row` });
  const regulars = rows.filter((r) => r.games >= minGamesForAverage);
  if (regulars.length) {
    const avg = top(regulars, (r) => r.net / r.games);
    if (avg.net > 0) out.push({ id: "best-average", label: "Best average", name: avg.name, value: round2(avg.net / avg.games), unit: "money", detail: `per game over ${avg.games}` });
    const rate = top(regulars, (r) => r.up / r.games);
    out.push({ id: "win-rate", label: "Most often up", name: rate.name, value: Math.round((rate.up / rate.games) * 100), unit: "percent", detail: `up in ${rate.up} of ${rate.games}` });
  }
  const tourney = top(rows, (r) => r.tourneyWins);
  if (tourney.tourneyWins > 0) out.push({ id: "tournament-wins", label: "Tournament titles", name: tourney.name, value: tourney.tourneyWins, unit: "count", detail: `${tourney.tourneyWins} first places` });
  return out;
}

export type MonthTrend = { month: string; games: number; pot: number; players: number; topName: string | null; topNet: number };

/** Oldest first, for a left-to-right chart. */
export function monthlyTrend(games: InsightGame[]): MonthTrend[] {
  const months = new Map<string, InsightGame[]>();
  for (const game of games) months.set(game.month, [...(months.get(game.month) ?? []), game]);
  return [...months.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, list]) => {
      const nets = new Map<string, { name: string; net: number }>();
      for (const game of list) for (const p of game.players) {
        const row = nets.get(key(p.name)) ?? { name: p.name, net: 0 };
        row.net = round2(row.net + p.net);
        nets.set(key(p.name), row);
      }
      const best = [...nets.values()].sort((a, b) => b.net - a.net)[0];
      return {
        month,
        games: list.length,
        pot: round2(list.reduce((sum, g) => sum + g.pot, 0)),
        players: nets.size,
        topName: best && best.net > 0 ? best.name : null,
        topNet: best?.net ?? 0,
      };
    });
}

export type HeadToHead = {
  shared: number;
  a: { name: string; net: number; ahead: number; wins: number };
  b: { name: string; net: number; ahead: number; wins: number };
  ties: number;
  last: Array<{ key: string; date: string; aNet: number; bNet: number }>;
};

/** Two players over the games they both played: money in those games and who finished ahead. */
export function headToHead(games: InsightGame[], aName: string, bName: string): HeadToHead {
  const result: HeadToHead = { shared: 0, a: { name: aName, net: 0, ahead: 0, wins: 0 }, b: { name: bName, net: 0, ahead: 0, wins: 0 }, ties: 0, last: [] };
  const ordered = [...games].sort((x, y) => y.date.localeCompare(x.date) || y.key.localeCompare(x.key));
  for (const game of ordered) {
    const a = game.players.find((p) => key(p.name) === key(aName));
    const b = game.players.find((p) => key(p.name) === key(bName));
    if (!a || !b) continue;
    result.shared += 1;
    result.a.net = round2(result.a.net + a.net);
    result.b.net = round2(result.b.net + b.net);
    // A tournament is decided by place where both were placed; otherwise by money.
    const aScore = game.kind === "tournament" && a.place && b.place ? -a.place : a.net;
    const bScore = game.kind === "tournament" && a.place && b.place ? -b.place : b.net;
    if (aScore > bScore) result.a.ahead += 1;
    else if (bScore > aScore) result.b.ahead += 1;
    else result.ties += 1;
    const winner = gameWinner(game);
    if (winner && key(winner) === key(aName)) result.a.wins += 1;
    if (winner && key(winner) === key(bName)) result.b.wins += 1;
    if (result.last.length < 6) result.last.push({ key: game.key, date: game.date, aNet: a.net, bNet: b.net });
  }
  return result;
}

/** Fewest payments that square a night with no bank: the biggest loser pays the biggest winner first. */
export function settleTransfers(players: Array<{ name: string; net: number }>): Array<{ from: string; to: string; amount: number }> {
  const cents = (value: number) => Math.round(value * 100);
  const owe = players.filter((p) => cents(p.net) < 0).map((p) => ({ name: p.name, left: -cents(p.net) })).sort((a, b) => b.left - a.left);
  const get = players.filter((p) => cents(p.net) > 0).map((p) => ({ name: p.name, left: cents(p.net) })).sort((a, b) => b.left - a.left);
  const out: Array<{ from: string; to: string; amount: number }> = [];
  let i = 0;
  let j = 0;
  while (i < owe.length && j < get.length) {
    const amount = Math.min(owe[i].left, get[j].left);
    if (amount > 0) out.push({ from: owe[i].name, to: get[j].name, amount: amount / 100 });
    owe[i].left -= amount;
    get[j].left -= amount;
    if (owe[i].left === 0) i += 1;
    if (get[j].left === 0) j += 1;
  }
  return out;
}

/** A plain-text results message for a group chat. */
export function resultsText(input: {
  club: string;
  title: string;
  date: string;
  players: Array<{ name: string; net: number; place?: number | null }>;
  pot: string;
  money: (value: number, signed?: boolean) => string;
  transfers?: Array<{ from: string; to: string; amount: number }>;
  bank?: string | null;
  link?: string;
}): string {
  const medal = ["🥇", "🥈", "🥉"];
  const lines = [`♠️ ${input.club}: ${input.title}, ${input.date}`, `${input.players.length} players · ${input.pot}`, ""];
  input.players.forEach((p, index) => {
    const place = p.place ?? index + 1;
    lines.push(`${medal[place - 1] ?? `${place}.`} ${p.name} ${input.money(p.net, true)}`);
  });
  if (input.transfers && input.transfers.length > 0) {
    lines.push("", input.bank ? `Settle up (bank: ${input.bank})` : "Settle up");
    for (const t of input.transfers) lines.push(`• ${t.from} → ${t.to}: ${input.money(t.amount)}`);
  }
  if (input.link) lines.push("", input.link);
  return lines.join("\n");
}

// ---------------------------------------------------------------------------------------------
// Chips

export type Chip = { id: string; color: string; label: string; value: number };

export const DEFAULT_CHIPS: Chip[] = [
  { id: "white", color: "#F4F3EF", label: "White", value: 0.25 },
  { id: "red", color: "#E5484D", label: "Red", value: 1 },
  { id: "green", color: "#30A46C", label: "Green", value: 5 },
  { id: "black", color: "#2B2E36", label: "Black", value: 25 },
];

/** The money a pile of chips is worth. */
export function chipTotal(chips: Chip[], counts: Record<string, number>): number {
  return round2(chips.reduce((sum, chip) => sum + chip.value * Math.max(0, Math.floor(counts[chip.id] ?? 0)), 0));
}

/**
 * A starting stack worth the buy-in, using the chips given (smallest first), leaving a few of each
 * smaller chip for change. Returns counts per chip, or null when it can't be made exactly.
 */
export function startingStack(chips: Chip[], buyIn: number): Record<string, number> | null {
  const sorted = [...chips].filter((c) => c.value > 0).sort((a, b) => a.value - b.value);
  let left = Math.round(buyIn * 100);
  const counts: Record<string, number> = {};
  if (sorted.length === 0 || left <= 0) return null;
  // Aim for roughly 10% of the stack in each smaller denomination, then fill with larger chips.
  for (let index = 0; index < sorted.length - 1; index += 1) {
    const chip = sorted[index];
    const value = Math.round(chip.value * 100);
    const want = Math.max(0, Math.floor((Math.round(buyIn * 100) * (index === 0 ? 0.1 : 0.2)) / value));
    const take = Math.min(want, Math.floor(left / value));
    counts[chip.id] = take;
    left -= take * value;
  }
  for (let index = sorted.length - 1; index >= 0 && left > 0; index -= 1) {
    const value = Math.round(sorted[index].value * 100);
    const take = Math.floor(left / value);
    counts[sorted[index].id] = (counts[sorted[index].id] ?? 0) + take;
    left -= take * value;
  }
  return left === 0 ? counts : null;
}
