// Standings: who is up this month (money or points) and all time, with your own spot and
// what you owe or are owed on top. Tapping anyone opens their profile.
import { useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowUpRight, BarChart3, BookOpen, ChevronRight, LineChart as TrendIcon, Trophy } from "lucide-react";
import { accountApi } from "@/lib/account-api";
import { buildPointsLeaderboard, type PointsRow } from "@/lib/points";
import { totalWaiting } from "@/lib/settle-waiting";
import { REGULAR_MIN_GAMES, REGULAR_MIN_RECENT, regularPlayers } from "@/lib/regulars";
import { SETTLE_KEY, standingsFor, useClub, type Standing } from "../data";
import { dayLabel, firstName, money, monthChip, monthTitle, nameKey, netTone, ordinal, placeColor, plural, samePerson } from "../format";
import { useNav } from "../nav";
import { Avatar, Card, ChipRow, Empty, LogoMark, SectionTitle, Seg } from "../ui";
import { LiveBanner } from "./record";
import { RowBar } from "../charts";
import { BadgeIcons, LastGameCard, PointsSheet, SeasonHighlights } from "../insights";
import { ClubBuzz } from "@/components/club-buzz";
import { NextGameCard } from "./schedule";

type Mode = "money" | "points";
type Sort = "net" | "games" | "wins" | "avg" | "roi";

/** Long clubs show the top of the list and a button for the rest. */
const LIST_FROM = 10;

const SORTS: Array<{ id: Sort; label: string }> = [
  { id: "net", label: "Net" },
  { id: "games", label: "Games" },
  { id: "wins", label: "Wins" },
  { id: "avg", label: "Average" },
  { id: "roi", label: "Return" },
];

function sortValue(row: Standing, sort: Sort): number {
  if (sort === "games") return row.games;
  if (sort === "wins") return row.wins;
  if (sort === "avg") return row.games ? row.net / row.games : 0;
  if (sort === "roi") return row.buyIns ? row.net / row.buyIns : 0;
  return row.net;
}

function sortLabel(row: Standing, sort: Sort): string {
  if (sort === "games") return String(row.games);
  if (sort === "wins") return String(row.wins);
  if (sort === "avg") return money(sortValue(row, sort), true);
  if (sort === "roi") return `${sortValue(row, sort) >= 0 ? "+" : ""}${Math.round(sortValue(row, sort) * 100)}%`;
  return money(row.net, true);
}

export function StandingsScreen() {
  const club = useClub();
  const nav = useNav();
  const [period, setPeriod] = useState<string>("ALL");
  const [mode, setMode] = useState<Mode>("money");
  const [sort, setSort] = useState<Sort>("net");
  const [pointsRow, setPointsRow] = useState<PointsRow | null>(null);
  const [showAll, setShowAll] = useState(false);
  const thisYear = new Date().getFullYear();

  const periodGames = useMemo(() => (period === "ALL" ? club.games : club.games.filter((g) => g.month === period)), [club.games, period]);
  const money$ = useMemo<Standing[]>(() => (period === "ALL" ? club.allTime : standingsFor(periodGames)), [period, club.allTime, periodGames]);
  const points = useMemo<PointsRow[]>(
    () => (period === "ALL" ? [] : buildPointsLeaderboard(club.cashSessions, club.tournaments, { season: period, rules: club.settings.points.rules })),
    [period, club.cashSessions, club.tournaments, club.settings.points.rules],
  );
  const showPoints = mode === "points" && period !== "ALL";

  const rows = showPoints
    ? points.map((row) => ({ name: row.name, value: `${Math.round(row.points)}`, unit: "pts", tone: "text-violet", sub: `${plural(row.nights, "game")}${row.wins ? ` · ${plural(row.wins, "win")}` : ""}`, bar: row.points }))
    : money$.map((row) => ({ name: row.name, value: money(row.net, true), unit: "", tone: netTone(row.net), sub: `${plural(row.games, "game")}${row.wins ? ` · ${plural(row.wins, "win")}` : ""}`, bar: row.net }));
  // The list below the podium can be re-sorted; the podium and your spot stay by net (or points).
  const rateSort = sort === "avg" || sort === "roi";
  const regulars = useMemo(() => regularPlayers(club.games), [club.games]);
  const listRows = showPoints || sort === "net"
    ? rows
    : money$
        .filter((row) => !rateSort || regulars.has(nameKey(row.name)))
        .sort((a, b) => sortValue(b, sort) - sortValue(a, sort) || b.net - a.net)
        .map((row) => ({ name: row.name, value: sortLabel(row, sort), unit: "", tone: sort === "avg" || sort === "roi" ? netTone(sortValue(row, sort)) : "", sub: `${plural(row.games, "game")} · ${money(row.net, true)} net`, bar: sortValue(row, sort) }));
  const maxBar = Math.max(1e-9, ...listRows.map((row) => Math.abs(row.bar)));

  const myIndex = rows.findIndex((row) => samePerson(row.name, club.me));
  const options = [{ id: "ALL", label: "All time" }, ...club.months.slice(0, 12).map((m) => ({ id: m, label: monthChip(m, thisYear) }))];

  return (
    <div className="tab-safe screen-enter">
      <ClubHeader
        right={
          <button type="button" onClick={() => nav.push({ name: "you" })} aria-label="You and settings" data-testid="button-open-you" className="rounded-full">
            <Avatar name={club.me} size={42} ring="#C8F560" />
          </button>
        }
      />
      <div className="px-4">
        {club.live.open && <LiveBanner />}
        <NextGameCard />
        <SettleCards />
        <LastGameCard />
        <ClubBuzz />
        {club.games.length === 0 ? (
          <div className="mt-4">
            <Empty
              title="No games yet"
              body={club.isAdmin ? "Record your first game, or bring in past results from a spreadsheet." : "Standings fill in as soon as the first game is recorded."}
              action={<button type="button" className="btn btn-p" onClick={() => nav.goTab("record")}>Record a game</button>}
            />
          </div>
        ) : (
          <>
            <div className="mt-4">
              <ChipRow value={period} options={options} onChange={setPeriod} label="Period" testPrefix="period" />
            </div>
            {period !== "ALL" && (
              <div className="mt-3">
                <Seg value={mode} onChange={setMode} label="Rank by" options={[{ id: "money", label: "Money" }, { id: "points", label: "Club points" }]} />
              </div>
            )}

            {myIndex >= 0 && (
              <Card className="mt-4 flex items-center gap-4 p-4" testId="card-my-spot">
                <div className="disp num w-14 text-center text-[30px] font-bold leading-none" style={{ color: placeColor(myIndex + 1) }}>{ordinal(myIndex + 1)}</div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-muted-foreground">You, {period === "ALL" ? "all time" : monthTitle(period)}</p>
                  <p className={`disp num text-2xl font-bold ${rows[myIndex].tone}`}>{rows[myIndex].value}{rows[myIndex].unit && <span className="ml-1 text-sm">{rows[myIndex].unit}</span>}</p>
                  <p className="text-xs text-muted-foreground">{rows[myIndex].sub} · of {rows.length}</p>
                </div>
                <button type="button" className="btn btn-s btn-sm" onClick={() => nav.push({ name: "profile", player: club.me })}>Your stats</button>
              </Card>
            )}

            {rows.length >= 3 && <Podium rows={rows.slice(0, 3)} onOpen={(name) => nav.push({ name: "profile", player: name })} />}

            <SectionTitle right={<span className="text-xs text-muted-foreground">{period === "ALL" ? `${plural(club.games.length, "game")}` : `${plural(periodGames.length, "game")} in ${monthTitle(period).split(" ")[0]}`}</span>}>
              {showPoints ? "Club points" : period === "ALL" ? "All time" : "This month's money"}
            </SectionTitle>
            {!showPoints && (
              <div className="mb-3">
                <ChipRow value={sort} options={SORTS} onChange={setSort} label="Sort by" testPrefix="sort" />
              </div>
            )}
            {!showPoints && rateSort && (
              <p className="-mt-1 mb-3 px-1 text-xs text-muted-foreground" data-testid="text-regulars-note">
                Regulars only: {REGULAR_MIN_GAMES}+ games, {REGULAR_MIN_RECENT}+ in the last 3 months.
              </p>
            )}
            {!showPoints && rateSort && listRows.length === 0 ? (
              <Empty title="No regulars yet" body={`Average and return rank players with ${REGULAR_MIN_GAMES} or more games who have played ${REGULAR_MIN_RECENT} or more lately.`} />
            ) : showPoints && points.length === 0 ? (
              <Empty title="No points yet" body="Points start once a game this month has enough players." />
            ) : (
              <Card className="overflow-hidden py-1" testId="list-standings">
                {(showAll || listRows.length <= LIST_FROM + 5 ? listRows : listRows.slice(0, LIST_FROM)).map((row, index) => {
                  const me = samePerson(row.name, club.me);
                  return (
                    <button
                      type="button"
                      key={nameKey(row.name)}
                      data-testid={`standing-${index + 1}`}
                      onClick={() => {
                        const pointsFor = showPoints ? points.find((p) => p.name === row.name) : undefined;
                        if (pointsFor) setPointsRow(pointsFor);
                        else nav.push({ name: "profile", player: row.name });
                      }}
                      className={`row-item ${me ? "bg-lime/[0.06]" : ""}`}
                    >
                      <span className="disp num w-6 text-center text-[15px] font-bold" style={{ color: placeColor(index + 1) }}>{index + 1}</span>
                      <Avatar name={row.name} size={38} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1 truncate text-[15px] font-semibold">
                          <span className="truncate">{row.name}</span>
                          {me && <span className="text-xs font-bold text-lime">YOU</span>}
                          <BadgeIcons name={row.name} />
                        </span>
                        <span className="block text-xs text-muted-foreground">{row.sub}</span>
                        <RowBar value={row.bar} max={maxBar} color={showPoints ? "#9B8CFF" : undefined} />
                      </span>
                      <span className={`disp num text-base font-bold ${row.tone}`}>{row.value}{row.unit && <span className="ml-0.5 text-[11px]">{row.unit}</span>}</span>
                    </button>
                  );
                })}
              </Card>
            )}
            {listRows.length > LIST_FROM + 5 && (
              <button type="button" className="btn btn-s btn-sm mt-2.5 w-full" data-testid="button-show-all" onClick={() => setShowAll((x) => !x)}>
                {showAll ? `Show the top ${LIST_FROM}` : `Show all ${listRows.length}`}
              </button>
            )}
            {period !== "ALL" && <SeasonHighlights month={period} />}
            <button type="button" onClick={() => nav.push({ name: "insights" })} data-testid="link-insights" className="card mt-4 flex w-full items-center gap-3 p-4 text-left">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet/15 text-violet"><BarChart3 className="h-5 w-5" /></span>
              <span className="flex-1">
                <span className="block text-[15px] font-bold">Insights</span>
                <span className="block text-xs text-muted-foreground">Records, streaks, trends and head to head</span>
              </span>
              <ChevronRight className="h-5 w-5 text-[#5C6270]" />
            </button>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <button type="button" className="card flex items-center gap-2.5 p-3.5 text-left text-sm font-semibold" onClick={() => nav.push({ name: "trends" })} data-testid="link-trends">
                <TrendIcon className="h-5 w-5 text-lime" />Trends
              </button>
              <button type="button" className="card flex items-center gap-2.5 p-3.5 text-left text-sm font-semibold" onClick={() => nav.push({ name: "tourneyStandings" })} data-testid="link-tourney-standings">
                <Trophy className="h-5 w-5 text-gold" />Tournaments
              </button>
            </div>
            <PointsSheet row={pointsRow} month={period} onClose={() => setPointsRow(null)} />
            <button type="button" onClick={() => nav.push({ name: "rules" })} data-testid="link-rules" className="mt-4 flex w-full items-center justify-center gap-2 py-3 text-sm font-semibold text-muted-foreground">
              <BookOpen className="h-4 w-4" />How points work and club rules
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** The home header: the Poker Clubs mark, the club's name and a few club-wide totals over a lime and violet glow. */
function ClubHeader({ right }: { right: ReactNode }) {
  const club = useClub();
  const played = club.games.reduce((sum, game) => sum + game.pot, 0);
  const stats = club.games.length
    ? [plural(club.games.length, "game"), plural(club.allTime.length, "player"), `${money(played)} played`]
    : [];
  return (
    <header className="relative overflow-hidden px-5 pb-3 pt-[max(1rem,env(safe-area-inset-top))]" data-testid="club-header">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{ background: "radial-gradient(110% 120% at 0% 0%, rgba(200,245,96,0.16), transparent 55%), radial-gradient(90% 110% at 100% 0%, rgba(155,140,255,0.14), transparent 60%)" }}
      />
      <LogoMark size={150} className="pointer-events-none absolute -right-10 -top-8 rotate-[18deg] opacity-[0.06]" />
      <div className="relative flex items-center gap-3">
        <LogoMark size={46} />
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold tracking-[0.2em] text-lime">POKER CLUBS</p>
          <h1 data-testid="text-club-name" className="disp truncate text-[22px] font-bold leading-tight">{club.title}</h1>
        </div>
        {right}
      </div>
      {stats.length > 0 && (
        <p className="relative mt-3 flex flex-wrap gap-x-2 text-xs font-medium text-muted-foreground" data-testid="text-club-totals">
          {stats.map((stat, index) => <span key={stat}>{index > 0 && <span className="mr-2 text-[#3A3E4A]">•</span>}{stat}</span>)}
        </p>
      )}
    </header>
  );
}

function Podium({ rows, onOpen }: { rows: Array<{ name: string; value: string; unit: string; tone: string }>; onOpen: (name: string) => void }) {
  const order = [1, 0, 2];
  return (
    <div className="mt-5 grid grid-cols-3 items-end gap-2" data-testid="podium">
      {order.map((index) => {
        const row = rows[index];
        const first = index === 0;
        return (
          <button type="button" key={row.name} onClick={() => onOpen(row.name)} className="flex flex-col items-center">
            <Avatar name={row.name} size={first ? 68 : 54} ring={placeColor(index + 1)} />
            <span className="mt-2 max-w-full truncate text-[13px] font-semibold">{firstName(row.name)}</span>
            <span className={`disp num text-sm font-bold ${row.tone}`}>{row.value}{row.unit && <span className="text-[10px]"> {row.unit}</span>}</span>
            <span
              className="mt-2 flex w-full items-start justify-center rounded-t-2xl pt-2 disp text-lg font-bold"
              style={{ height: first ? 64 : index === 1 ? 46 : 34, background: `linear-gradient(180deg, ${placeColor(index + 1)}33, transparent)`, color: placeColor(index + 1) }}
            >
              {index + 1}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** "You owe" and "You're owed" from unsettled nights. Hidden when everything is square. */
function SettleCards() {
  const club = useClub();
  const nav = useNav();
  const settle = useQuery({ queryKey: SETTLE_KEY, queryFn: () => accountApi.settleUp(), staleTime: 30_000 });
  const mine = settle.data?.mine;
  if (!mine || (mine.oweCents === 0 && mine.owedCents === 0)) return null;
  const open = (nightId: number) => {
    const game = club.games.find((g) => g.nightId === nightId);
    if (game) nav.push({ name: "game", id: game.key });
  };
  const blocks = [
    mine.oweCents > 0 && { label: "You owe", cents: mine.oweCents, entries: mine.owe, icon: ArrowUpRight, color: "#FF8A65", tint: "rgba(255,138,101,0.12)", to: (bank: string | null) => (bank ? `to ${firstName(bank)}` : "") },
    mine.owedCents > 0 && { label: "You're owed", cents: mine.owedCents, entries: mine.owed, icon: ArrowDownLeft, color: "#C8F560", tint: "rgba(200,245,96,0.12)", to: (bank: string | null) => (bank ? `from ${firstName(bank)}` : "") },
  ].filter(Boolean) as Array<{ label: string; cents: number; entries: typeof mine.owe; icon: typeof ArrowUpRight; color: string; tint: string; to: (bank: string | null) => string }>;
  const waiting = totalWaiting(mine.owed);
  return (
    <div className="mt-3 grid gap-2" data-testid="card-settle-up">
      {blocks.map((block) => (
        <button type="button" key={block.label} onClick={() => open(block.entries[0].nightId)} className="card flex items-center gap-3 p-3.5 text-left">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl" style={{ background: block.tint }}>
            <block.icon className="h-5 w-5" style={{ color: block.color }} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-semibold text-muted-foreground">{block.label}</span>
            <span className="block truncate text-sm font-semibold">
              {block.entries.length === 1 ? `${dayLabel(block.entries[0].date)} ${block.to(block.entries[0].bank)}` : `Across ${block.entries.length} games`}
            </span>
            {block.label === "You're owed" && waiting.length > 0 && (
              <span className="mt-0.5 block truncate text-xs text-muted-foreground" data-testid="text-settle-waiting">
                Waiting on {waiting.slice(0, 3).map((payer) => `${firstName(payer.name)} ${money(payer.cents / 100)}`).join(", ")}
                {waiting.length > 3 ? ` +${waiting.length - 3} more` : ""}
              </span>
            )}
          </span>
          <span className="disp num text-lg font-bold" style={{ color: block.color }}>{money(block.cents / 100)}</span>
          <ChevronRight className="h-4 w-4 text-[#5C6270]" />
        </button>
      ))}
    </div>
  );
}

