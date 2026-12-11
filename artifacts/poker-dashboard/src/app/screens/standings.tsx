// Standings: who is up this month (money or points) and all time, with your own spot and
// what you owe or are owed on top. Tapping anyone opens their profile.
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowUpRight, BarChart3, BookOpen, ChevronRight } from "lucide-react";
import { accountApi } from "@/lib/account-api";
import { buildPointsLeaderboard, type PointsRow } from "@/lib/points";
import { SETTLE_KEY, standingsFor, useClub, type Standing } from "../data";
import { dayLabel, firstName, money, monthChip, monthTitle, nameKey, netTone, ordinal, placeColor, plural, samePerson } from "../format";
import { useNav } from "../nav";
import { Avatar, Card, ChipRow, Empty, SectionTitle, Seg, TabHeader } from "../ui";
import { LiveBanner } from "./record";
import { ClubBuzz } from "@/components/club-buzz";
import { NextGameCard } from "./schedule";

type Mode = "money" | "points";

export function StandingsScreen() {
  const club = useClub();
  const nav = useNav();
  const [period, setPeriod] = useState<string>(() => club.months[0] ?? "ALL");
  const [mode, setMode] = useState<Mode>("money");
  const thisYear = new Date().getFullYear();

  const periodGames = useMemo(() => (period === "ALL" ? club.games : club.games.filter((g) => g.month === period)), [club.games, period]);
  const money$ = useMemo<Standing[]>(() => (period === "ALL" ? club.allTime : standingsFor(periodGames)), [period, club.allTime, periodGames]);
  const points = useMemo<PointsRow[]>(
    () => (period === "ALL" ? [] : buildPointsLeaderboard(club.cashSessions, club.tournaments, { season: period, rules: club.settings.points.rules })),
    [period, club.cashSessions, club.tournaments, club.settings.points.rules],
  );
  const showPoints = mode === "points" && period !== "ALL";

  const rows = showPoints
    ? points.map((row) => ({ name: row.name, value: `${Math.round(row.points)}`, unit: "pts", tone: "text-violet", sub: `${plural(row.nights, "game")}${row.wins ? ` · ${plural(row.wins, "win")}` : ""}` }))
    : money$.map((row) => ({ name: row.name, value: money(row.net, true), unit: "", tone: netTone(row.net), sub: `${plural(row.games, "game")}${row.wins ? ` · ${plural(row.wins, "win")}` : ""}` }));

  const myIndex = rows.findIndex((row) => samePerson(row.name, club.me));
  const options = [...club.months.slice(0, 12).map((m) => ({ id: m, label: monthChip(m, thisYear) })), { id: "ALL", label: "All time" }];

  return (
    <div className="tab-safe screen-enter">
      <TabHeader
        title="Standings"
        club={club.title}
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
            {showPoints && points.length === 0 ? (
              <Empty title="No points yet" body="Points start once a game this month has enough players." />
            ) : (
              <Card className="overflow-hidden py-1" testId="list-standings">
                {rows.map((row, index) => {
                  const me = samePerson(row.name, club.me);
                  return (
                    <button
                      type="button"
                      key={nameKey(row.name)}
                      data-testid={`standing-${index + 1}`}
                      onClick={() => nav.push({ name: "profile", player: row.name })}
                      className={`row-item ${me ? "bg-lime/[0.06]" : ""}`}
                    >
                      <span className="disp num w-6 text-center text-[15px] font-bold" style={{ color: placeColor(index + 1) }}>{index + 1}</span>
                      <Avatar name={row.name} size={38} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-semibold">{row.name}{me && <span className="ml-1.5 text-xs font-bold text-lime">YOU</span>}</span>
                        <span className="block text-xs text-muted-foreground">{row.sub}</span>
                      </span>
                      <span className={`disp num text-base font-bold ${row.tone}`}>{row.value}{row.unit && <span className="ml-0.5 text-[11px]">{row.unit}</span>}</span>
                    </button>
                  );
                })}
              </Card>
            )}
            <button type="button" onClick={() => nav.push({ name: "insights" })} data-testid="link-insights" className="card mt-4 flex w-full items-center gap-3 p-4 text-left">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet/15 text-violet"><BarChart3 className="h-5 w-5" /></span>
              <span className="flex-1">
                <span className="block text-[15px] font-bold">Insights</span>
                <span className="block text-xs text-muted-foreground">Records, streaks, trends and head to head</span>
              </span>
              <ChevronRight className="h-5 w-5 text-[#5C6270]" />
            </button>
            <button type="button" onClick={() => nav.push({ name: "rules" })} data-testid="link-rules" className="mt-4 flex w-full items-center justify-center gap-2 py-3 text-sm font-semibold text-muted-foreground">
              <BookOpen className="h-4 w-4" />How points work and club rules
            </button>
          </>
        )}
      </div>
    </div>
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
          </span>
          <span className="disp num text-lg font-bold" style={{ color: block.color }}>{money(block.cents / 100)}</span>
          <ChevronRight className="h-4 w-4 text-[#5C6270]" />
        </button>
      ))}
    </div>
  );
}

