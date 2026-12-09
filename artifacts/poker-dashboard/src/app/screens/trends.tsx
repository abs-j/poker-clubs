// Trends: running totals for chosen players, pot sizes and turnout over time.
// Tournament standings: a tournament-only table, bounty hunters and where the prize money went.
import { useMemo, useState } from "react";
import { buildCumulativeRuns } from "@/lib/club-charts";
import { useClub } from "../data";
import { dayLabel, firstName, money, monthTitle, nameKey, netTone, ordinal, placeColor, plural, samePerson } from "../format";
import { LineChart, Columns, RowBar, SERIES } from "../charts";
import { useNav } from "../nav";
import { Avatar, Card, Empty, SectionTitle, Seg, SubHeader } from "../ui";

export function TrendsScreen() {
  const club = useClub();
  const ranked = club.allTime.map((row) => row.name);
  const [picked, setPicked] = useState<string[]>(() => {
    const top = ranked.slice(0, 4);
    return ranked.some((n) => samePerson(n, club.me)) && !top.some((n) => samePerson(n, club.me)) ? [...top, club.me] : top;
  });
  const runs = useMemo(() => buildCumulativeRuns(club.chartSessions, picked), [club.chartSessions, picked]);
  const labels = runs.games.map((g) => dayLabel(g.date));
  const series = picked.map((name, i) => ({ name, values: runs.series.get(name) ?? [], color: SERIES[i % SERIES.length], strong: samePerson(name, club.me) }));

  const pots = club.chartSessions.map((s) => ({ key: `${s.date}-${s.sessionNumber}`, value: s.totalBuyIn, label: `${dayLabel(s.date)} · ${s.playerCount} players` }));
  const months = useMemo(() => {
    const map = new Map<string, { games: number; pot: number; players: Set<string> }>();
    for (const g of club.games) {
      const row = map.get(g.month) ?? { games: 0, pot: 0, players: new Set<string>() };
      row.games += 1;
      row.pot += g.pot;
      g.players.forEach((p) => row.players.add(nameKey(p.name)));
      map.set(g.month, row);
    }
    return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 12);
  }, [club.games]);
  const maxPot = Math.max(1, ...months.map(([, m]) => m.pot));
  const toggle = (name: string) =>
    setPicked((current) => (current.includes(name) ? current.filter((n) => n !== name) : current.length >= SERIES.length ? current : [...current, name]));

  return (
    <div className="screen-enter pb-12">
      <SubHeader title="Trends" />
      <div className="px-4">
        {club.chartSessions.length < 2 ? (
          <Empty title="Not enough games yet" body="Charts fill in after a couple of games." />
        ) : (
          <>
            <SectionTitle>Running totals</SectionTitle>
            <Card className="p-4" testId="card-running-totals">
              <LineChart series={series} labels={labels} testId="chart-running-totals" />
              <p className="lbl mt-4">Players on the chart</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {ranked.map((name) => (
                  <button key={name} type="button" className="chip" aria-pressed={picked.includes(name)} onClick={() => toggle(name)} data-testid={`pick-${name}`}>
                    {firstName(name)}
                  </button>
                ))}
              </div>
            </Card>

            <SectionTitle right={<span className="text-xs text-muted-foreground">{plural(pots.length, "game")}</span>}>Pot size by game</SectionTitle>
            <Card className="p-4" testId="card-pot-sizes">
              <Columns items={pots} testId="chart-pots" />
            </Card>

            <SectionTitle>Month by month</SectionTitle>
            <Card className="overflow-hidden py-1" testId="list-months">
              {months.map(([month, m]) => (
                <div key={month} className="row-item block">
                  <span className="flex items-center justify-between">
                    <span className="text-[15px] font-semibold">{monthTitle(month)}</span>
                    <span className="disp num font-bold">{money(m.pot)}</span>
                  </span>
                  <span className="block text-xs text-muted-foreground">{plural(m.games, "game")} · {plural(m.players.size, "player")}</span>
                  <RowBar value={m.pot} max={maxPot} color="#9B8CFF" />
                </div>
              ))}
            </Card>
          </>
        )}
      </div>
    </div>
  );
}

type TourneyRow = { name: string; net: number; played: number; wins: number; cashes: number; knockouts: number; bounties: number; prizes: number; best: number | null };
type TourneySort = "net" | "wins" | "knockouts";

export function TourneyStandingsScreen() {
  const club = useClub();
  const nav = useNav();
  const [sort, setSort] = useState<TourneySort>("net");
  const rows = useMemo(() => {
    const map = new Map<string, TourneyRow>();
    for (const event of club.tournaments) {
      for (const r of event.results) {
        const key = nameKey(r.player);
        const row = map.get(key) ?? { name: r.player, net: 0, played: 0, wins: 0, cashes: 0, knockouts: 0, bounties: 0, prizes: 0, best: null };
        row.net += r.netProfit;
        row.played += 1;
        if (r.finishPlace === 1) row.wins += 1;
        if (r.mainPrize > 0) row.cashes += 1;
        row.knockouts += r.knockouts;
        row.bounties += r.bountiesWon;
        row.prizes += r.mainPrize;
        if (r.finishPlace && (row.best === null || r.finishPlace < row.best)) row.best = r.finishPlace;
        map.set(key, row);
      }
    }
    return [...map.values()];
  }, [club.tournaments]);
  const sorted = useMemo(() => {
    const by = { net: (r: TourneyRow) => r.net, wins: (r: TourneyRow) => r.wins * 1000 + r.net / 1000, knockouts: (r: TourneyRow) => r.knockouts * 1000 + r.bounties / 1000 }[sort];
    return [...rows].sort((a, b) => by(b) - by(a) || a.name.localeCompare(b.name));
  }, [rows, sort]);
  const hunters = [...rows].filter((r) => r.knockouts > 0).sort((a, b) => b.knockouts - a.knockouts).slice(0, 5);
  const collected = club.tournaments.reduce((sum, t) => sum + t.totalCollected, 0);
  const bountyPool = club.tournaments.reduce((sum, t) => sum + t.bountyPool, 0);
  const biggest = club.tournaments
    .flatMap((t) => t.results.map((r) => ({ name: r.player, amount: r.totalReturn, title: t.title, date: t.date })))
    .sort((a, b) => b.amount - a.amount)[0];
  const maxNet = Math.max(1, ...rows.map((r) => Math.abs(r.net)));

  return (
    <div className="screen-enter pb-12">
      <SubHeader title="Tournaments" />
      <div className="px-4">
        {club.tournaments.length === 0 ? (
          <Empty title="No tournaments yet" body="Tournament standings show here once one is recorded." />
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2" data-testid="summary-tournaments">
              {[
                { l: "Tournaments", v: String(club.tournaments.length) },
                { l: "Prize money", v: money(collected - bountyPool) },
                { l: "Bounties", v: money(bountyPool) },
              ].map((t) => (
                <Card key={t.l} className="rounded-2xl p-3 text-center">
                  <span className="disp num block text-lg font-bold">{t.v}</span>
                  <span className="block text-[11px] text-muted-foreground">{t.l}</span>
                </Card>
              ))}
            </div>
            {biggest && biggest.amount > 0 && (
              <Card className="mt-2.5 flex items-center gap-3 p-3.5">
                <Avatar name={biggest.name} size={36} />
                <span className="min-w-0 flex-1">
                  <span className="lbl block">Biggest payout</span>
                  <span className="block truncate text-sm font-semibold">{biggest.name} · {biggest.title || "Tournament"}, {dayLabel(biggest.date)}</span>
                </span>
                <span className="disp num font-bold text-gold">{money(biggest.amount)}</span>
              </Card>
            )}

            <SectionTitle>Standings</SectionTitle>
            <Seg label="Sort tournaments by" value={sort} onChange={setSort} options={[{ id: "net", label: "Money" }, { id: "wins", label: "Wins" }, { id: "knockouts", label: "Knockouts" }]} />
            <Card className="mt-3 overflow-hidden py-1" testId="card-tournament-leaderboard">
              {sorted.map((r, i) => (
                <button type="button" key={r.name} className="row-item" onClick={() => nav.push({ name: "profile", player: r.name })}>
                  <span className="disp num w-6 text-center font-bold" style={{ color: placeColor(i + 1) }}>{i + 1}</span>
                  <Avatar name={r.name} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold">{r.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {plural(r.played, "played", "played")} · {plural(r.wins, "win")} · {r.cashes} in the money{r.best ? ` · best ${ordinal(r.best)}` : ""}
                    </span>
                    <RowBar value={r.net} max={maxNet} />
                  </span>
                  <span className="text-right">
                    <span className={`disp num block font-bold ${sort === "net" ? netTone(r.net) : ""}`}>
                      {sort === "net" ? money(r.net, true) : sort === "wins" ? r.wins : r.knockouts}
                    </span>
                    {sort !== "net" && <span className="block text-[11px] text-muted-foreground">{sort === "wins" ? "wins" : "KOs"}</span>}
                  </span>
                </button>
              ))}
            </Card>

            {hunters.length > 0 && (
              <>
                <SectionTitle>Bounty hunters</SectionTitle>
                <Card className="overflow-hidden py-1" testId="card-tournament-hunters">
                  {hunters.map((r, i) => (
                    <button type="button" key={r.name} className="row-item" onClick={() => nav.push({ name: "profile", player: r.name })}>
                      <span aria-hidden="true" className="w-6 text-center">{i === 0 ? "🎯" : ""}</span>
                      <Avatar name={r.name} size={34} />
                      <span className="flex-1 truncate text-[15px] font-semibold">{r.name}</span>
                      <span className="text-right">
                        <span className="disp num block font-bold">{r.knockouts} KO</span>
                        {r.bounties > 0 && <span className="block text-[11px] text-muted-foreground">{money(r.bounties)} in bounties</span>}
                      </span>
                    </button>
                  ))}
                </Card>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
