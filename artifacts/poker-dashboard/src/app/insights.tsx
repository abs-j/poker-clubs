// The richer read-outs that sit on Standings and profiles: badges and trophies, club buzz,
// season highlights, your last game, head-to-head and the club points breakdown.
import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpRight, ChevronRight, Info, Lock, Minus } from "lucide-react";
import {
  BADGE_META,
  badgesFor,
  buildBuzz,
  buildFormDots,
  buildSeason,
  buildSharedGames,
  buildTrophyShelf,
  newlyEarned,
  type Badge,
  type BuzzPoints,
} from "@/lib/achievements";
import { careerFor } from "@/lib/career";
import { buildMyNight, buildRegularOpponents } from "@/lib/club-charts";
import { buildPointsLeaderboard, previousSeason, scoreNights, seasonLabel, seasonOf, type PointsRow } from "@/lib/points";
import { clubToday } from "@/lib/club-format";
import { useClub, type Game } from "./data";
import { dayLabel, firstName, money, nameKey, netColor, netTone, ordinal, plural, samePerson } from "./format";
import { useNav } from "./nav";
import { Avatar, Card, SectionTitle, Sheet, useToast } from "./ui";

export const BADGE_EMOJI: Record<Badge["id"], string> = {
  heater: "🔥",
  "giant-killer": "🗡️",
  comeback: "↩︎",
  "iron-player": "🛡️",
  "big-night": "💥",
  "first-win": "⭐",
  veteran: "🎖️",
  "perfect-month": "🌙",
  "tournament-win": "🏆",
};
/** Badges most members have, left off crowded rows. */
const COMMON: Array<Badge["id"]> = ["first-win", "veteran"];

/** A player's badges as emoji, for list rows. Common ones are left out to keep rows quiet. */
export function BadgeIcons({ name }: { name: string }) {
  const club = useClub();
  const shown = badgesFor(club.badges, name).filter((b) => !COMMON.includes(b.id));
  if (!shown.length) return null;
  return (
    <span className="ml-1.5 inline-flex gap-0.5 align-middle text-[13px]" aria-label={shown.map((b) => b.label).join(", ")}>
      {shown.slice(0, 3).map((b) => <span key={b.id} aria-hidden="true">{BADGE_EMOJI[b.id]}</span>)}
    </span>
  );
}

/** Every badge, earned or locked, on a profile. Tapping one says why or how to earn it. */
export function TrophyShelf({ player }: { player: string }) {
  const club = useClub();
  const [open, setOpen] = useState<string | null>(null);
  const shelf = useMemo(
    () => buildTrophyShelf(club.chartSessions, player, club.badges, careerFor(club.careers, player)?.games),
    [club.chartSessions, club.badges, club.careers, player],
  );
  const earned = shelf.filter((t) => t.earned).length;
  const picked = shelf.find((t) => t.id === open);
  return (
    <>
      <SectionTitle right={<span className="text-xs text-muted-foreground">{earned} of {shelf.length}</span>}>Trophies</SectionTitle>
      <Card className="grid grid-cols-3 gap-2 p-3" testId="trophy-shelf">
        {shelf.map((t) => (
          <button
            key={t.id}
            type="button"
            data-testid={`trophy-${t.id}`}
            onClick={() => setOpen(t.id)}
            className={`flex flex-col items-center gap-1 rounded-2xl px-1 py-3 text-center ${t.earned ? "bg-gold/10" : "bg-white/[0.03]"}`}
          >
            <span className={`text-2xl ${t.earned ? "" : "opacity-25 grayscale"}`} aria-hidden="true">{BADGE_EMOJI[t.id]}</span>
            <span className={`text-[11px] font-semibold leading-tight ${t.earned ? "" : "text-muted-foreground"}`}>{t.label}</span>
            {t.progress && <span className="num text-[10px] text-muted-foreground">{t.progress.current}/{t.progress.target}</span>}
          </button>
        ))}
      </Card>
      <Sheet open={!!picked} onClose={() => setOpen(null)} title={picked ? `${BADGE_EMOJI[picked.id]} ${picked.label}` : ""} testId="sheet-trophy">
        {picked && (
          <div className="mt-3 text-[15px] leading-7">
            {picked.earned ? <p>{picked.reason}</p> : <p className="flex items-start gap-2 text-muted-foreground"><Lock className="mt-1.5 h-4 w-4 flex-none" />{picked.blurb}</p>}
            {picked.earned && <p className="mt-2 text-sm text-muted-foreground">{picked.blurb}</p>}
          </div>
        )}
      </Sheet>
    </>
  );
}

/** Wins and losses over the last five games, newest on the right. */
export function FormDots({ player }: { player: string }) {
  const club = useClub();
  const dots = useMemo(() => buildFormDots(club.chartSessions, player), [club.chartSessions, player]);
  if (!dots.length) return null;
  return (
    <span className="flex items-center gap-1" aria-label="Recent form" data-testid="form-dots">
      {dots.map((dot) => (
        <span key={`${dot.date}-${dot.sessionNumber}`} title={money(dot.net, true)} className="h-2.5 w-2.5 rounded-full" style={{ background: dot.result === "win" ? "#C8F560" : dot.result === "loss" ? "#FF8A65" : "#5C6270" }} />
      ))}
    </span>
  );
}

/** Tells you once when you earn a new badge. The first visit only records what you already have. */
export function useNewBadgeToast() {
  const club = useClub();
  const toast = useToast();
  const mine = useMemo(() => badgesFor(club.badges, club.me), [club.badges, club.me]);
  useEffect(() => {
    if (!club.me) return;
    const key = `poker-clubs:badges-seen:${nameKey(club.me)}`;
    let seen: string[] | null = null;
    try {
      const raw = window.localStorage.getItem(key);
      seen = raw ? (JSON.parse(raw) as string[]) : null;
    } catch {
      seen = null;
    }
    const fresh = seen ? newlyEarned(mine, seen) : [];
    try {
      window.localStorage.setItem(key, JSON.stringify([...new Set([...(seen ?? []), ...mine.map((b) => b.id)])]));
    } catch {
      // Private mode: the toast may show again next visit.
    }
    if (fresh.length) toast(`${BADGE_EMOJI[fresh[0].id]} New badge: ${fresh[0].label}${fresh.length > 1 ? ` and ${fresh.length - 1} more` : ""}`);
  }, [mine, club.me, toast]);
}

/** The game a cash session or tournament session in chart form belongs to. */
function gameFor(games: Game[], date: string, sessionNumber: number, tournament: boolean): Game | undefined {
  return tournament ? games.find((g) => g.kind === "tournament" && g.date === date) : games.find((g) => g.sessionNumber === sessionNumber);
}

/** Your latest game: result, where you finished at the table, and how the standings moved. */
export function LastGameCard() {
  const club = useClub();
  const nav = useNav();
  const mine = useMemo(() => buildMyNight(club.chartSessions, club.me), [club.chartSessions, club.me]);
  if (!mine) return null;
  const { last, standing, streak } = mine;
  const game = gameFor(club.games, last.date, last.sessionNumber, last.isTournament);
  const Move = standing.movement === null || standing.movement === 0 ? Minus : standing.movement > 0 ? ArrowUp : ArrowDown;
  return (
    <button type="button" data-testid="card-last-game" onClick={() => game && nav.push({ name: "game", id: game.key })} className="card mt-3 block w-full p-4 text-left">
      <span className="flex items-center justify-between">
        <span className="lbl">Your last game · {dayLabel(last.date)}</span>
        <ChevronRight className="h-4 w-4 text-[#5C6270]" />
      </span>
      <span className="mt-1 flex items-end justify-between gap-3">
        <span>
          <span data-testid="text-last-net" className={`disp num block text-[32px] font-bold leading-tight ${netTone(last.net)}`}>{money(last.net, true)}</span>
          <span className="block text-sm text-muted-foreground">
            {ordinal(last.tableRank)} of {last.playerCount} at the table{last.isTournament ? " · tournament" : ""}
          </span>
        </span>
        <span className="text-right">
          <span className="flex items-center justify-end gap-1 text-sm font-semibold">
            <Move className="h-4 w-4" style={{ color: standing.movement ? (standing.movement > 0 ? "#C8F560" : "#FF8A65") : "#8E93A0" }} />
            {ordinal(standing.rank)} all time
          </span>
          {Math.abs(streak) >= 2 && <span className="block text-xs text-muted-foreground">{streak > 0 ? `🔥 ${streak} wins in a row` : `${-streak} losses in a row`}</span>}
        </span>
      </span>
    </button>
  );
}

/** The month's awards: the leader, most wins, most games and the biggest single result. */
export function SeasonHighlights({ month }: { month: string }) {
  const club = useClub();
  const nav = useNav();
  const season = useMemo(() => buildSeason(club.chartSessions, month), [club.chartSessions, month]);
  const biggest = useMemo(() => {
    let best: { name: string; net: number; game: Game } | null = null;
    for (const game of club.games) {
      if (game.month !== month) continue;
      for (const p of game.players) if (!best || p.net > best.net) best = { name: p.name, net: p.net, game };
    }
    return best;
  }, [club.games, month]);
  if (!season || !season.leader) return null;
  const tiles = [
    { label: "Leader", name: season.leader.name, detail: `${money(season.leader.net, true)}${season.lead ? ` · by ${money(season.lead)}` : ""}`, emoji: "👑" },
    season.mostWins && { label: "Most wins", name: season.mostWins.name, detail: plural(season.mostWins.wins, "win"), emoji: "🏆" },
    season.mostGames && { label: "Most games", name: season.mostGames.name, detail: `${season.mostGames.games} played`, emoji: "🛡️" },
    biggest && biggest.net > 0 && { label: "Biggest win", name: biggest.name, detail: `${money(biggest.net, true)} · ${dayLabel(biggest.game.date)}`, emoji: "💥" },
  ].filter(Boolean) as Array<{ label: string; name: string; detail: string; emoji: string }>;
  return (
    <>
      <SectionTitle right={<span className="text-xs text-muted-foreground">{season.closed ? "Final" : "So far"}</span>}>Highlights, {season.label}</SectionTitle>
      <div className="grid grid-cols-2 gap-2.5" data-testid="card-season">
        {tiles.map((tile) => (
          <button type="button" key={tile.label} onClick={() => nav.push({ name: "profile", player: tile.name })} className="card flex flex-col items-start gap-2 rounded-2xl p-3.5 text-left">
            <span className="flex w-full items-center justify-between">
              <span className="lbl">{tile.label}</span>
              <span aria-hidden="true">{tile.emoji}</span>
            </span>
            <span className="flex items-center gap-2">
              <Avatar name={tile.name} size={28} />
              <span className="truncate text-[15px] font-semibold">{firstName(tile.name)}</span>
            </span>
            <span className="num text-xs text-muted-foreground">{tile.detail}</span>
          </button>
        ))}
      </div>
    </>
  );
}

/** What changed lately in plain lines: new leaders, podium moves, streaks, the month's champion. */
export function ClubBuzz() {
  const club = useClub();
  const items = useMemo(() => {
    const current = club.months[0];
    let points: BuzzPoints | null = null;
    if (current) {
      const now = club.pointsFor(current);
      const latestNightDate = now.flatMap((row) => (row.history[0] ? [row.history[0].date] : [])).sort().pop() ?? null;
      const rules = club.settings.points.rules;
      const nights = scoreNights(club.cashSessions, club.tournaments, rules)
        .map((entry) => entry.night)
        .filter((night) => seasonOf(night.date) === current)
        .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
      const latest = nights[nights.length - 1];
      const before = latest
        ? buildPointsLeaderboard(
            club.cashSessions.filter((night) => `cash-${night.sessionNumber}` !== latest.id),
            club.tournaments.filter((event) => `tournament-${event.id}` !== latest.id),
            { season: current, rules },
          )
        : [];
      const lastMonth = previousSeason(seasonOf(clubToday()));
      const lastRows = club.months.includes(lastMonth) ? club.pointsFor(lastMonth) : [];
      const champion = lastRows.length && (lastRows.length === 1 || lastRows[0].points > lastRows[1].points) ? { label: seasonLabel(lastMonth), name: lastRows[0].name } : null;
      points = { seasonLabel: seasonLabel(current), now, before, latestNightDate, champion };
    }
    return buildBuzz(club.chartSessions, 5, points);
  }, [club]);
  if (!items.length) return null;
  // A swipeable strip near the top of Standings, so it's seen before the leaderboard, not after it.
  return (
    <section className="mt-4" aria-label="Club buzz">
      <div className="mb-2 flex items-baseline justify-between px-1">
        <span className="lbl">Club buzz</span>
        {items.length > 1 && <span className="text-[11px] text-muted-foreground">Swipe for more</span>}
      </div>
      <div className="scroll-x -mx-4 flex snap-x snap-mandatory gap-2.5 px-4" data-testid="card-club-buzz">
        {items.map((item) => {
          const Icon = item.tone === "up" ? ArrowUpRight : Info;
          return (
            <div key={item.id} className={`card flex min-h-[76px] flex-none snap-start items-start gap-3 p-3.5 ${items.length > 1 ? "w-[82%]" : "w-full"}`}>
              <span className={`mt-0.5 flex h-8 w-8 flex-none items-center justify-center rounded-lg ${item.tone === "up" ? "bg-lime/12 text-lime" : "bg-violet/15 text-violet"}`}>
                <Icon className="h-4 w-4" />
              </span>
              <p className="text-[14px] leading-[1.35rem]">{item.text}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}

const PART_LABELS: Array<{ key: keyof PointsRow["history"][number]["parts"]; label: string }> = [
  { key: "turnUp", label: "Turning up" },
  { key: "placement", label: "Where you finished" },
  { key: "win", label: "Wins" },
  { key: "podium", label: "Second and third" },
  { key: "inProfit", label: "Finishing in profit" },
  { key: "knockouts", label: "Knockouts" },
];

/** How a player's points for one month add up, part by part and game by game. */
export function PointsBreakdown({ row, month }: { row: PointsRow; month: string }) {
  const club = useClub();
  const nav = useNav();
  const totals = PART_LABELS.map((part) => ({ ...part, value: row.history.reduce((sum, night) => sum + night.parts[part.key], 0) })).filter((p) => p.value > 0);
  return (
    <div data-testid="points-breakdown">
      <p className="mt-1 text-sm text-muted-foreground">
        {ordinal(row.rank)} in {seasonLabel(month)} · {plural(row.nights, "game")}{row.provisional ? " · provisional" : ""}
      </p>
      <div className="mt-3 grid gap-1">
        {totals.map((p) => (
          <div key={p.key} className="flex items-center justify-between border-t border-white/5 py-2 text-[14px]">
            <span>{p.label}</span>
            <span className="disp num font-bold text-violet">+{Math.round(p.value * 10) / 10}</span>
          </div>
        ))}
        <div className="flex items-center justify-between border-t border-white/10 py-2 text-[15px] font-bold">
          <span>Total</span>
          <span className="disp num text-violet">{Math.round(row.points)} pts</span>
        </div>
      </div>
      <p className="lbl mt-4">Game by game</p>
      <div className="mt-1 grid">
        {row.history.map((night) => {
          const game = night.kind === "tournament" ? club.games.find((g) => g.kind === "tournament" && g.date === night.date) : club.games.find((g) => g.sessionNumber === night.sessionNumber);
          return (
            <button type="button" key={night.id} disabled={!game} onClick={() => game && nav.push({ name: "game", id: game.key })} className="flex items-center gap-3 border-t border-white/5 py-2.5 text-left">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{night.kind === "tournament" ? "Tournament" : "Cash game"} · {dayLabel(night.date)}</span>
                <span className="block text-xs text-muted-foreground">{ordinal(night.rank)} of {night.players} · <span className={netTone(night.net)}>{money(night.net, true)}</span>{night.knockouts ? ` · ${night.knockouts} KO` : ""}</span>
              </span>
              <span className="disp num font-bold text-violet">+{Math.round(night.points * 10) / 10}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** A sheet with someone's points breakdown, from the points standings. */
export function PointsSheet({ row, month, onClose }: { row: PointsRow | null; month: string; onClose: () => void }) {
  const nav = useNav();
  return (
    <Sheet open={!!row} onClose={onClose} title={row?.name ?? ""} avatar={row?.name} testId="sheet-points">
      {row && <PointsBreakdown row={row} month={month} />}
      {row && (
        <button type="button" className="btn btn-s mt-4" onClick={() => { onClose(); nav.push({ name: "profile", player: row.name }); }}>
          Open {firstName(row.name)}'s profile
        </button>
      )}
    </Sheet>
  );
}

/** On someone else's profile: what each of you won or lost in the games you both played. */
export function HeadToHead({ player }: { player: string }) {
  const club = useClub();
  const shared = useMemo(() => buildSharedGames(club.chartSessions, club.me, player), [club.chartSessions, club.me, player]);
  if (!shared || shared.games === 0) return null;
  const maxAbs = Math.max(1, ...shared.recent.flatMap((r) => [Math.abs(r.yours), Math.abs(r.theirs)]));
  return (
    <>
      <SectionTitle right={<span className="text-xs text-muted-foreground">{plural(shared.games, "game")} together</span>}>You vs {firstName(player)}</SectionTitle>
      <Card className="p-4" testId="card-head-to-head">
        <div className="grid grid-cols-2 gap-3">
          {[{ who: "You", name: club.me, net: shared.yourNet }, { who: firstName(player), name: player, net: shared.theirNet }].map((side) => (
            <div key={side.who} className="flex items-center gap-2.5">
              <Avatar name={side.name} size={36} />
              <span>
                <span className="block text-xs text-muted-foreground">{side.who}</span>
                <span className={`disp num block text-lg font-bold ${netTone(side.net)}`}>{money(side.net, true)}</span>
              </span>
            </div>
          ))}
        </div>
        <p className="lbl mt-4">Recent games together</p>
        <div className="mt-2 grid gap-1.5">
          {shared.recent.slice().reverse().map((r) => (
            <div key={`${r.date}-${r.sessionNumber}`} className="grid grid-cols-[64px_1fr_1fr] items-center gap-2 text-xs">
              <span className="text-muted-foreground">{dayLabel(r.date).replace(/^\w+ /, "")}</span>
              {[r.yours, r.theirs].map((v, i) => (
                <span key={i} className="flex items-center gap-1.5">
                  <span className="h-1.5 rounded-full" style={{ width: `${Math.max(4, (Math.abs(v) / maxAbs) * 60)}%`, background: netColor(v) }} />
                  <span className="num" style={{ color: netColor(v) }}>{money(v, true)}</span>
                </span>
              ))}
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}

/** Who this player sits with most, and how often they finish ahead of them. */
export function RegularOpponents({ player }: { player: string }) {
  const club = useClub();
  const nav = useNav();
  const rows = useMemo(() => buildRegularOpponents(club.chartSessions, player).slice(0, 6), [club.chartSessions, player]);
  if (!rows.length) return null;
  return (
    <>
      <SectionTitle>Plays most with</SectionTitle>
      <Card className="overflow-hidden py-1" testId="list-opponents">
        {rows.map((o) => (
          <button type="button" key={o.name} className="row-item" onClick={() => nav.push({ name: "profile", player: o.name })}>
            <Avatar name={o.name} size={34} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-semibold">{o.name}{samePerson(o.name, club.me) && <span className="ml-1.5 text-xs font-bold text-lime">YOU</span>}</span>
              <span className="block text-xs text-muted-foreground">{plural(o.sharedGames, "game")} together</span>
            </span>
            <span className="text-right text-xs">
              <span className="block font-semibold text-lime">Ahead {o.finishedAhead}</span>
              <span className="block text-muted-foreground">Behind {o.finishedBehind}</span>
            </span>
          </button>
        ))}
      </Card>
    </>
  );
}

export { BADGE_META };
