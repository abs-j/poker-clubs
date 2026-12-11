// Insights: the club's records and leaders, month-by-month trends and any two players head to head.
import { useMemo, useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { clubTotals, headToHead, leaders, monthlyTrend, type Leader } from "@/lib/insights";
import { useClub } from "../data";
import { dateLabel, firstName, money, monthChip, nameKey, netTone, plural, samePerson, shortMoney } from "../format";
import { useNav } from "../nav";
import { Avatar, Card, ChipRow, Empty, SectionTitle, Seg, Sheet, SubHeader } from "../ui";

const ICON: Record<string, string> = {
  "most-games": "📅",
  "most-wins": "🏅",
  "biggest-win": "🚀",
  "biggest-loss": "🌧️",
  "hottest-streak": "🔥",
  "best-average": "📈",
  "win-rate": "🎯",
  "tournament-wins": "🏆",
};

export function InsightsScreen() {
  const club = useClub();
  const nav = useNav();
  const years = useMemo(() => [...new Set(club.games.map((g) => g.date.slice(0, 4)))].sort().reverse(), [club.games]);
  const [period, setPeriod] = useState("ALL");
  const [kind, setKind] = useState<"all" | "cash" | "tournament">("all");
  const games = useMemo(
    () => club.games.filter((g) => (period === "ALL" || g.date.startsWith(period)) && (kind === "all" || g.kind === kind)),
    [club.games, period, kind],
  );
  const totals = useMemo(() => clubTotals(games), [games]);
  const board = useMemo(() => leaders(games), [games]);
  const months = useMemo(() => monthlyTrend(games).slice(-12), [games]);
  const hasTournaments = club.games.some((g) => g.kind === "tournament");

  return (
    <div className="screen-enter pb-12">
      <SubHeader title="Insights" />
      <div className="px-4">
        <ChipRow value={period} onChange={setPeriod} label="Period" testPrefix="insights-period" options={[{ id: "ALL", label: "All time" }, ...years.map((y) => ({ id: y, label: y }))]} />
        {hasTournaments && (
          <div className="mt-3">
            <Seg value={kind} onChange={setKind} label="Games" options={[{ id: "all", label: "All" }, { id: "cash", label: "Cash" }, { id: "tournament", label: "Tournaments" }]} />
          </div>
        )}
        {games.length === 0 ? (
          <div className="mt-4"><Empty title="Nothing here yet" body="Insights fill in as games are recorded." /></div>
        ) : (
          <>
            <div className="mt-4 grid grid-cols-2 gap-2" data-testid="insights-totals">
              {[
                { label: "Games", value: String(totals.games), sub: totals.tournaments ? `${totals.cash} cash · ${totals.tournaments} tourn.` : "" },
                { label: "On the table", value: shortMoney(totals.onTheTable), sub: `avg ${money(totals.averagePot)} a game` },
                { label: "Players", value: String(totals.players), sub: `${totals.averageTable} a table on average` },
                { label: "Biggest pot", value: shortMoney(totals.biggestPot), sub: "" },
              ].map((tile) => (
                <Card key={tile.label} className="p-3.5">
                  <p className="lbl">{tile.label}</p>
                  <p className="disp num mt-1 text-2xl font-bold">{tile.value}</p>
                  {tile.sub && <p className="text-[11px] text-muted-foreground">{tile.sub}</p>}
                </Card>
              ))}
            </div>

            <SectionTitle>Leaders</SectionTitle>
            <Card className="overflow-hidden py-1" testId="insights-leaders">
              {board.map((leader) => <LeaderRow key={leader.id} leader={leader} onOpen={() => nav.push({ name: "profile", player: leader.name })} />)}
            </Card>

            {months.length > 1 && (
              <>
                <SectionTitle right={<span className="text-xs text-muted-foreground">money on the table</span>}>By month</SectionTitle>
                <Card className="p-4" testId="insights-months">
                  <MonthBars months={months} />
                </Card>
              </>
            )}

            <HeadToHeadCard games={games} />
          </>
        )}
      </div>
    </div>
  );
}

function LeaderRow({ leader, onOpen }: { leader: Leader; onOpen: () => void }) {
  const value = leader.unit === "money" ? money(leader.value, true) : leader.unit === "percent" ? `${leader.value}%` : String(leader.value);
  const tone = leader.unit === "money" ? netTone(leader.value) : "";
  return (
    <button type="button" className="row-item" onClick={onOpen} data-testid={`leader-${leader.id}`}>
      <span className="w-7 text-center text-xl" aria-hidden="true">{ICON[leader.id] ?? "⭐"}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-semibold text-muted-foreground">{leader.label}</span>
        <span className="flex items-center gap-1.5"><Avatar name={leader.name} size={20} /><span className="truncate text-[15px] font-semibold">{leader.name}</span></span>
        {(leader.detail || leader.date) && <span className="block text-[11px] text-muted-foreground">{leader.detail || (leader.date ? dateLabel(leader.date) : "")}</span>}
      </span>
      <span className={`disp num text-lg font-bold ${tone}`}>{value}</span>
    </button>
  );
}

function MonthBars({ months }: { months: ReturnType<typeof monthlyTrend> }) {
  const max = Math.max(1, ...months.map((m) => m.pot));
  const thisYear = new Date().getFullYear();
  const [picked, setPicked] = useState(months.length - 1);
  const current = months[Math.min(picked, months.length - 1)];
  return (
    <>
      <div className="flex h-32 items-end gap-1.5">
        {months.map((m, index) => (
          <button
            type="button"
            key={m.month}
            aria-label={`${m.month}: ${money(m.pot)}`}
            onClick={() => setPicked(index)}
            className="flex h-full flex-1 flex-col items-center justify-end gap-1"
          >
            <span className="w-full rounded-t-md" style={{ height: `${Math.max(4, (m.pot / max) * 100)}%`, background: index === picked ? "#C8F560" : "rgba(200,245,96,0.3)" }} />
            <span className={`text-[10px] ${index === picked ? "font-bold text-foreground" : "text-muted-foreground"}`}>{monthChip(m.month, thisYear).slice(0, 3)}</span>
          </button>
        ))}
      </div>
      {current && (
        <p className="mt-3 text-sm">
          <span className="font-semibold">{plural(current.games, "game")}</span>
          <span className="text-muted-foreground"> · {money(current.pot)} · {plural(current.players, "player")}</span>
          {current.topName && <span className="text-muted-foreground"> · top: <span className="font-semibold text-foreground">{firstName(current.topName)}</span> <span className="text-lime">{money(current.topNet, true)}</span></span>}
        </p>
      )}
    </>
  );
}

function HeadToHeadCard({ games }: { games: ReturnType<typeof useClub>["games"] }) {
  const club = useClub();
  const names = useMemo(() => {
    const count = new Map<string, { name: string; games: number }>();
    for (const g of games) for (const p of g.players) {
      const row = count.get(nameKey(p.name)) ?? { name: p.name, games: 0 };
      row.games += 1;
      count.set(nameKey(p.name), row);
    }
    return [...count.values()].sort((a, b) => b.games - a.games).map((r) => r.name);
  }, [games]);
  const meIn = names.find((n) => samePerson(n, club.me));
  // Default: you against whoever you've shared the most games with.
  const rival = useMemo(() => {
    const base = meIn ?? names[0];
    let best = names.find((n) => !samePerson(n, base)) ?? "";
    let most = -1;
    for (const other of names) {
      if (samePerson(other, base)) continue;
      const shared = headToHead(games, base ?? "", other).shared;
      if (shared > most) { most = shared; best = other; }
    }
    return best;
  }, [games, names, meIn]);
  const [a, setA] = useState<string | null>(null);
  const [b, setB] = useState<string | null>(null);
  const [picking, setPicking] = useState<"a" | "b" | null>(null);
  const left = a ?? meIn ?? names[0] ?? "";
  const right = b ?? rival;
  const h = useMemo(() => headToHead(games, left, right), [games, left, right]);
  if (names.length < 2) return null;
  const total = Math.max(1, h.a.ahead + h.b.ahead + h.ties);

  return (
    <>
      <SectionTitle>Head to head</SectionTitle>
      <Card className="p-4" testId="insights-h2h">
        <div className="flex items-center justify-between gap-2">
          {(["a", "b"] as const).map((side, index) => {
            const name = side === "a" ? left : right;
            return (
              <div key={side} className={`flex flex-1 ${index ? "justify-end" : ""}`}>
                <button type="button" onClick={() => setPicking(side)} className="flex flex-col items-center gap-1" data-testid={`h2h-pick-${side}`}>
                  <Avatar name={name} size={52} ring={index ? "#9B8CFF" : "#C8F560"} />
                  <span className="max-w-[110px] truncate text-sm font-semibold">{firstName(name)}</span>
                  <span className="text-[11px] text-muted-foreground">tap to change</span>
                </button>
              </div>
            );
          })}
        </div>
        {h.shared === 0 ? (
          <p className="mt-4 text-center text-sm text-muted-foreground">These two haven't played the same game yet.</p>
        ) : (
          <>
            <p className="mt-4 text-center text-xs text-muted-foreground">{plural(h.shared, "game")} together</p>
            <div className="mt-2 flex h-3 overflow-hidden rounded-full bg-white/5">
              <span style={{ width: `${(h.a.ahead / total) * 100}%`, background: "#C8F560" }} />
              <span style={{ width: `${(h.ties / total) * 100}%`, background: "#3A3E4A" }} />
              <span style={{ width: `${(h.b.ahead / total) * 100}%`, background: "#9B8CFF" }} />
            </div>
            <div className="mt-3 grid grid-cols-3 text-center text-sm">
              <span><span className="disp num block text-xl font-bold">{h.a.ahead}</span><span className="text-[11px] text-muted-foreground">finished ahead</span></span>
              <span className="flex items-center justify-center text-muted-foreground"><ArrowLeftRight className="h-4 w-4" /></span>
              <span><span className="disp num block text-xl font-bold">{h.b.ahead}</span><span className="text-[11px] text-muted-foreground">finished ahead</span></span>
              <span className={`disp num mt-2 font-bold ${netTone(h.a.net)}`}>{money(h.a.net, true)}</span>
              <span className="mt-2 text-[11px] text-muted-foreground">in those games</span>
              <span className={`disp num mt-2 font-bold ${netTone(h.b.net)}`}>{money(h.b.net, true)}</span>
              <span className="mt-1">{plural(h.a.wins, "win")}</span>
              <span />
              <span className="mt-1">{plural(h.b.wins, "win")}</span>
            </div>
            <div className="mt-3 grid gap-1 border-t border-white/5 pt-3">
              {h.last.map((row) => (
                <div key={row.key} className="flex items-center text-xs">
                  <span className={`num w-16 font-semibold ${netTone(row.aNet)}`}>{money(row.aNet, true)}</span>
                  <span className="flex-1 text-center text-muted-foreground">{dateLabel(row.date)}</span>
                  <span className={`num w-16 text-right font-semibold ${netTone(row.bNet)}`}>{money(row.bNet, true)}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </Card>
      <Sheet open={picking !== null} onClose={() => setPicking(null)} title="Choose a player">
        <div className="mt-4 grid grid-cols-4 gap-2">
          {names.map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => { if (picking === "a") setA(name); else setB(name); setPicking(null); }}
              className="flex flex-col items-center gap-1.5 rounded-2xl bg-[#1B1E27] p-2.5"
            >
              <Avatar name={name} size={40} />
              <span className="max-w-full truncate text-xs font-semibold">{firstName(name)}</span>
            </button>
          ))}
        </div>
      </Sheet>
    </>
  );
}
