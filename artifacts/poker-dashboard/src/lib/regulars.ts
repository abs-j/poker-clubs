// Average and return reward a lucky handful of games, so those rankings only count regulars:
// players with enough games overall who are still turning up.

export const REGULAR_MIN_GAMES = 10;
export const REGULAR_MIN_RECENT = 3;
export const REGULAR_RECENT_DAYS = 90;

const key = (name: string) => name.trim().replace(/\s+/g, " ").toLocaleLowerCase();

/**
 * Name keys (trimmed, lower case) of players with at least REGULAR_MIN_GAMES games and at least
 * REGULAR_MIN_RECENT in the REGULAR_RECENT_DAYS before the club's latest game. Counting back from
 * the latest game, not today, keeps the ranking alive while a club is on a break.
 */
export function regularPlayers(games: ReadonlyArray<{ date: string; players: ReadonlyArray<{ name: string }> }>): Set<string> {
  if (!games.length) return new Set();
  const latest = games.reduce((max, game) => (game.date > max ? game.date : max), games[0].date);
  const cutoff = new Date(Date.parse(`${latest.slice(0, 10)}T00:00:00Z`) - REGULAR_RECENT_DAYS * 86_400_000).toISOString().slice(0, 10);
  const total = new Map<string, number>();
  const recent = new Map<string, number>();
  for (const game of games) {
    const fresh = game.date.slice(0, 10) >= cutoff;
    for (const player of new Set(game.players.map((p) => key(p.name)))) {
      total.set(player, (total.get(player) ?? 0) + 1);
      if (fresh) recent.set(player, (recent.get(player) ?? 0) + 1);
    }
  }
  return new Set([...total].filter(([player, count]) => count >= REGULAR_MIN_GAMES && (recent.get(player) ?? 0) >= REGULAR_MIN_RECENT).map(([player]) => player));
}

/**
 * Names ordered for pickers: whoever has played most in the last REGULAR_RECENT_DAYS before the
 * club's latest game first, then whoever played most recently, then A to Z. In a club of 70 the
 * people likely to be at the table tonight are on the first screen.
 */
export function byRecentPlay(names: ReadonlyArray<string>, games: ReadonlyArray<{ date: string; players: ReadonlyArray<{ name: string }> }>): string[] {
  const latest = games.reduce((max, game) => (game.date > max ? game.date : max), "");
  const cutoff = latest ? new Date(Date.parse(`${latest.slice(0, 10)}T00:00:00Z`) - REGULAR_RECENT_DAYS * 86_400_000).toISOString().slice(0, 10) : "";
  const recent = new Map<string, number>();
  const last = new Map<string, string>();
  for (const game of games) {
    const day = game.date.slice(0, 10);
    for (const player of new Set(game.players.map((p) => key(p.name)))) {
      if (day >= cutoff) recent.set(player, (recent.get(player) ?? 0) + 1);
      if (day > (last.get(player) ?? "")) last.set(player, day);
    }
  }
  return [...names].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    return (recent.get(kb) ?? 0) - (recent.get(ka) ?? 0) || (last.get(kb) ?? "").localeCompare(last.get(ka) ?? "") || a.localeCompare(b);
  });
}

/** Names matching a search: any word of the name starting with what was typed, or the whole name containing it. */
export function matchName(name: string, query: string): boolean {
  const q = key(query);
  if (!q) return true;
  const n = key(name);
  return n.includes(q) || n.split(" ").some((part) => part.startsWith(q));
}
