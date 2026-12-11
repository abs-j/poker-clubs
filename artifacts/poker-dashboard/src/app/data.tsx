// Everything the screens read about the club, loaded once and shared. Cash nights and
// tournaments are joined into one list of games, newest first.
import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getGetPokerLiveActivityQueryKey, useGetPokerDashboard, useGetPokerLiveActivity } from "@workspace/api-client-react";
import { accountApi, type ClubRole, type MeResponse } from "@/lib/account-api";
import { buildCombinedLeaderboard, buildTournamentSessions } from "@/lib/earnings-analytics";
import { buildBadges, type Badge } from "@/lib/achievements";
import { buildCareers, type Career } from "@/lib/career";
import type { ChartSession } from "@/lib/club-charts";
import { buildPointsLeaderboard, type PointsRow } from "@/lib/points";
import type { DashboardPlayer, DashboardSession, ProfitPoint, TournamentEvent, TournamentSnapshot } from "@/lib/earnings-analytics";
import { useClubSettings, type ClubSettings } from "@/components/club-settings-context";
import { nameKey, round2 } from "./format";
import { byRecentPlay } from "@/lib/regulars";

export type GamePlayer = {
  name: string;
  net: number;
  buyIn: number;
  cashOut: number;
  place: number | null;
  knockouts: number;
  entries: number;
  topUp: boolean;
};

export type Game = {
  /** "c<sessionNumber>" for a cash night, "t<id>" for a tournament. */
  key: string;
  kind: "cash" | "tournament";
  date: string;
  month: string;
  title: string;
  sessionNumber: number | null;
  /** The recorded night's database id (cash), once game tools have loaded. */
  nightId: number | null;
  /** The tournament's database id. */
  tournamentId: number | null;
  pot: number;
  players: GamePlayer[];
  event: TournamentEvent | null;
};

export type Standing = { name: string; net: number; games: number; buyIns: number; wins: number };

type ClubData = {
  title: string;
  me: string;
  role: ClubRole;
  isAdmin: boolean;
  account: MeResponse | null;
  settings: ClubSettings;
  games: Game[];
  months: string[];
  allTime: Standing[];
  history: ProfitPoint[];
  cashSessions: DashboardSession[];
  tournaments: TournamentEvent[];
  roster: string[];
  /** The roster for pickers: who has played most lately first (see byRecentPlay). */
  rosterByPlay: string[];
  live: { open: boolean; startedBy: string | null; players: number; buyIns: number };
  /** Cash nights and tournaments in date order, in the shape the chart and badge builders take. */
  chartSessions: ChartSession[];
  careers: Map<string, Career>;
  /** Everyone's badges, worked out once from the whole record. */
  badges: Map<string, Badge[]>;
  /** Monthly club points for a month ("2026-11"), cached. */
  pointsFor: (month: string) => PointsRow[];
  platformAdmin: boolean;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
};

const Context = createContext<ClubData | null>(null);
export function useClub(): ClubData {
  const value = useContext(Context);
  if (!value) throw new Error("useClub outside ClubDataProvider");
  return value;
}

export const ME_KEY = ["clubs-me"];
export const TOOLS_KEY = ["game-tools"];
export const SETTLE_KEY = ["settle-up"];

const tournamentNumber = (id: string) => {
  const match = /(\d+)$/.exec(id);
  return id.startsWith("club-") && match ? Number(match[1]) : null;
};

function cashGame(session: DashboardSession, nightIds: Map<number, number>): Game {
  return {
    key: `c${session.sessionNumber}`,
    kind: "cash",
    date: session.date,
    month: session.month || session.date.slice(0, 7),
    title: "Cash game",
    sessionNumber: session.sessionNumber,
    nightId: nightIds.get(session.sessionNumber) ?? null,
    tournamentId: null,
    pot: session.totalBuyIn,
    players: session.players
      .map((row) => ({ name: row.player, net: row.net, buyIn: row.buyIn, cashOut: row.cashOut, place: null, knockouts: 0, entries: 1, topUp: false }))
      .sort((a, b) => b.net - a.net),
    event: null,
  };
}

function tournamentGame(event: TournamentEvent): Game {
  return {
    key: `t${event.id}`,
    kind: "tournament",
    date: event.date,
    month: event.date.slice(0, 7),
    title: event.title || "Tournament",
    sessionNumber: null,
    nightId: null,
    tournamentId: tournamentNumber(event.id),
    pot: event.totalCollected,
    players: event.results
      .map((row) => ({
        name: row.player,
        net: row.netProfit,
        buyIn: row.invested,
        cashOut: row.totalReturn,
        place: row.finishPlace,
        knockouts: row.knockouts,
        entries: row.entries,
        topUp: row.topUp,
      }))
      .sort((a, b) => (a.place ?? 999) - (b.place ?? 999) || b.net - a.net),
    event,
  };
}

/** Totals per player over a set of games. */
export function standingsFor(games: Game[]): Standing[] {
  const map = new Map<string, Standing>();
  for (const game of games) {
    const top = game.kind === "cash" ? game.players[0]?.name : game.players.find((p) => p.place === 1)?.name;
    for (const player of game.players) {
      const key = nameKey(player.name);
      const row = map.get(key) ?? { name: player.name, net: 0, games: 0, buyIns: 0, wins: 0 };
      row.net = round2(row.net + player.net);
      row.games += 1;
      row.buyIns = round2(row.buyIns + player.buyIn);
      if (top && nameKey(top) === key && player.net > 0) row.wins += 1;
      map.set(key, row);
    }
  }
  return [...map.values()].sort((a, b) => b.net - a.net || b.games - a.games || a.name.localeCompare(b.name));
}

export function ClubDataProvider({ memberName, platformAdmin, signOut, children, loading, failed }: { memberName: string; platformAdmin: boolean; signOut: () => Promise<void>; children: ReactNode; loading: ReactNode; failed: (retry: () => void, status: number | null) => ReactNode }) {
  const client = useQueryClient();
  const { settings } = useClubSettings();
  const dashboard = useGetPokerDashboard();
  const me = useQuery({ queryKey: ME_KEY, queryFn: () => accountApi.me(), staleTime: 60_000 });
  const tools = useQuery({ queryKey: TOOLS_KEY, queryFn: () => accountApi.gameTools(), staleTime: 60_000 });
  const liveQuery = useGetPokerLiveActivity({ query: { queryKey: getGetPokerLiveActivityQueryKey(), refetchInterval: 20_000, staleTime: 10_000 } });

  const data = dashboard.data;
  const nightIds = useMemo(() => new Map((tools.data?.nights ?? []).map((night) => [night.sessionNumber, night.id])), [tools.data]);
  const cashSessions = useMemo(() => ((data?.sessions ?? []) as DashboardSession[]).filter((s) => s.eventType !== "tournament"), [data?.sessions]);
  const tournaments = useMemo(() => (data?.tournaments ?? []) as TournamentEvent[], [data?.tournaments]);

  const games = useMemo(() => {
    const list = [...cashSessions.map((s) => cashGame(s, nightIds)), ...tournaments.map(tournamentGame)];
    return list.sort((a, b) => b.date.localeCompare(a.date) || (b.sessionNumber ?? 0) - (a.sessionNumber ?? 0));
  }, [cashSessions, tournaments, nightIds]);

  const months = useMemo(() => [...new Set(games.map((game) => game.month))].sort().reverse(), [games]);

  const allTime = useMemo(() => {
    const snapshot = data?.tournamentSnapshot as TournamentSnapshot | undefined;
    const leaders = (data?.leaderboard ?? []) as DashboardPlayer[];
    const combined = snapshot ? buildCombinedLeaderboard(leaders, snapshot) : leaders;
    const fromGames = new Map(standingsFor(games).map((row) => [nameKey(row.name), row]));
    // The server's totals are the source of truth for money; wins come from the games list.
    const rows: Standing[] = combined.map((player) => {
      const counted = fromGames.get(nameKey(player.name));
      return { name: player.name, net: round2(player.profitTotal), games: player.gamesPlayed, buyIns: round2(player.buyInTotal), wins: counted?.wins ?? 0 };
    });
    for (const row of fromGames.values()) if (!rows.some((r) => nameKey(r.name) === nameKey(row.name))) rows.push(row);
    return rows.sort((a, b) => b.net - a.net || b.games - a.games || a.name.localeCompare(b.name));
  }, [data?.leaderboard, data?.tournamentSnapshot, games]);

  const snapshot = data?.tournamentSnapshot as TournamentSnapshot | undefined;
  const chartSessions = useMemo<ChartSession[]>(() => {
    const all = [...cashSessions, ...buildTournamentSessions(tournaments, snapshot, cashSessions)];
    return all.sort((a, b) => a.date.localeCompare(b.date) || a.sessionNumber - b.sessionNumber) as ChartSession[];
  }, [cashSessions, tournaments, snapshot]);
  const careers = useMemo(() => {
    const leaders = (data?.leaderboard ?? []) as DashboardPlayer[];
    const players = snapshot ? buildCombinedLeaderboard(leaders, snapshot) : leaders;
    return buildCareers(players, (data?.playerProfitHistory ?? []) as ProfitPoint[]);
  }, [data?.leaderboard, data?.playerProfitHistory, snapshot]);
  const badges = useMemo(() => buildBadges(chartSessions, careers), [chartSessions, careers]);
  const pointsFor = useMemo(() => {
    const cache = new Map<string, PointsRow[]>();
    const rules = settings.points.rules;
    return (month: string) => {
      const hit = cache.get(month);
      if (hit) return hit;
      const rows = buildPointsLeaderboard(cashSessions, tournaments, { season: month, rules });
      cache.set(month, rows);
      return rows;
    };
  }, [cashSessions, tournaments, settings.points.rules]);

  const account = me.data ?? null;
  const active = account?.clubs.find((club) => club.slug === account.active);
  const role: ClubRole = active?.role ?? "member";
  const meName = active?.playerName || memberName;
  const roster = useMemo(() => {
    const names = new Map<string, string>();
    for (const row of allTime) names.set(nameKey(row.name), row.name);
    if (meName) names.set(nameKey(meName), meName);
    return [...names.values()].sort((a, b) => a.localeCompare(b));
  }, [allTime, meName]);
  const rosterByPlay = useMemo(() => byRecentPlay(roster, games), [roster, games]);

  const refresh = useCallback(async () => {
    await client.invalidateQueries();
  }, [client]);

  const live = liveQuery.data;
  const value = useMemo<ClubData>(() => ({
    title: settings.name || data?.title || "Poker club",
    me: meName,
    role,
    isAdmin: role !== "member",
    account,
    settings,
    games,
    months,
    allTime,
    history: (data?.playerProfitHistory ?? []) as ProfitPoint[],
    cashSessions,
    tournaments,
    roster,
    rosterByPlay,
    live: {
      open: live?.sessionStatus === "open",
      startedBy: live?.startedBy ?? null,
      players: live?.playerSummaries.length ?? 0,
      buyIns: live?.totals.buyIns ?? 0,
    },
    chartSessions,
    careers,
    badges,
    pointsFor,
    platformAdmin,
    signOut,
    refresh,
  }), [settings, data, meName, role, account, games, months, allTime, cashSessions, tournaments, roster, rosterByPlay, live, chartSessions, careers, badges, pointsFor, platformAdmin, signOut, refresh]);

  if (dashboard.isLoading) return <>{loading}</>;
  if (dashboard.isError || !data) {
    const status = (dashboard.error as { status?: number } | null)?.status ?? null;
    return <>{failed(() => void dashboard.refetch(), status)}</>;
  }
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
