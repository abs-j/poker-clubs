// Record: start a live cash game or a tournament, or enter a finished night from notes.
// One host runs a live game; everyone else can watch it update.
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createPokerLiveActivity,
  deletePokerLiveActivity,
  endPokerLiveSession,
  getGetPokerLiveActivityQueryKey,
  startPokerLiveSession,
  updatePokerLiveActivity,
  useGetPokerLiveActivity,
  type LiveActivityEntry,
  type LiveActivitySnapshot,
} from "@workspace/api-client-react";
import { BookOpen, CalendarPlus, ChevronRight, CircleDollarSign, Coins, FileText, Gem, ListChecks, MoreHorizontal, NotebookPen, Plus, Repeat2, Trophy, UserPlus, Users, X } from "lucide-react";
import { accountApi, type BalanceChoice } from "@/lib/account-api";
import { clubToday } from "@/lib/club-format";
import { matchName } from "@/lib/regulars";
import { useClub } from "../data";
import { dayLabel, errorText, firstName, money, nameKey, plural, round2, samePerson } from "../format";
import { useNav } from "../nav";
import { Avatar, Card, ErrorLine, FaceStack, FooterBar, MenuRow, MoneyInput, NameSearch, PickGrid, SEARCH_FROM, SectionTitle, Seg, Sheet, Spinner, SubHeader, TabHeader, shortName, useBusy, useConfirm, useToast } from "../ui";
import { loadTourney, saveTourney, type LocalTourney } from "./tourney";
import { ChipCountSheet } from "./chips";

export const LIVE_ROLE_KEY = ["live-session-role"];
const BUY_INS = [5, 10, 20, 25, 50, 100];

export function useLive() {
  const client = useQueryClient();
  const query = useGetPokerLiveActivity({
    query: {
      queryKey: getGetPokerLiveActivityQueryKey(),
      refetchInterval: (q) => (q.state.data?.sessionStatus === "open" ? 5_000 : 20_000),
    },
  });
  const role = useQuery({ queryKey: LIVE_ROLE_KEY, queryFn: () => accountApi.liveSessionRole(), refetchInterval: 15_000 });
  const set = (snapshot: LiveActivitySnapshot) => client.setQueryData(getGetPokerLiveActivityQueryKey(), snapshot);
  return { snapshot: query.data, loading: query.isLoading, role: role.data, set, refetch: () => Promise.all([query.refetch(), role.refetch()]) };
}

const time = (iso: string) => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).toLowerCase();
};

// ------------------------------------------------------------------ hub

export function LiveBanner() {
  const club = useClub();
  const nav = useNav();
  return (
    <button
      type="button"
      data-testid="banner-live"
      onClick={() => (nav.tab === "record" ? nav.push({ name: "live" }) : nav.goTab("record", { name: "live" }))}
      className="mt-2 flex w-full items-center gap-3 rounded-[22px] border border-lime/30 bg-[linear-gradient(135deg,#1D2612,#151A10)] p-4 text-left"
    >
      <span className="live-dot" />
      <span className="flex-1">
        <span className="block text-[15px] font-bold text-lime">Game on</span>
        <span className="block text-xs text-[#B7C2A0]">
          {plural(club.live.players, "player")} · {money(club.live.buyIns)} in{club.live.startedBy ? ` · ${firstName(club.live.startedBy)} is hosting` : ""}
        </span>
      </span>
      <ChevronRight className="h-5 w-5 text-lime" />
    </button>
  );
}

export function RecordScreen() {
  const club = useClub();
  const nav = useNav();
  const tourney = loadTourney(club.settings.slug);
  const jackpot = useQuery({ queryKey: ["jackpot"], queryFn: () => accountApi.jackpot(), staleTime: 60_000 });

  const choices = [
    {
      id: "cash",
      title: "Live cash game",
      body: "Seat players, then tap buy-ins and cash-outs as they happen.",
      icon: Coins,
      tint: "rgba(200,245,96,0.12)",
      color: "#C8F560",
      go: () => (club.live.open ? nav.push({ name: "live" }) : nav.push({ name: "setup", kind: "cash" })),
      show: true,
    },
    {
      id: "tournament",
      title: "Tournament",
      body: "Knock players out as they bust. Bounties, top-ups and prizes are worked out for you.",
      icon: Trophy,
      tint: "rgba(155,140,255,0.14)",
      color: "#9B8CFF",
      go: () => (tourney ? nav.push({ name: "tourney" }) : nav.push({ name: "setup", kind: "tournament" })),
      show: true,
    },
    {
      id: "notes",
      title: "From notes or a photo",
      body: "Paste what you wrote down after the night. Check it, then save.",
      icon: NotebookPen,
      tint: "rgba(255,197,96,0.14)",
      color: "#FFC560",
      go: () => nav.push({ name: "notes" }),
      show: club.isAdmin,
    },
    {
      id: "history",
      title: "Past games, any format",
      body: "Bring in old results from a spreadsheet, notes, a group chat or a photo. AI reads it, you check it.",
      icon: FileText,
      tint: "rgba(155,140,255,0.14)",
      color: "#9B8CFF",
      go: () => nav.push({ name: "data" }),
      show: club.isAdmin,
    },
    {
      id: "finished",
      title: "A finished tournament",
      body: "Enter places, knockouts and top-ups after the fact.",
      icon: ListChecks,
      tint: "rgba(140,194,255,0.14)",
      color: "#8CC2FF",
      go: () => nav.push({ name: "tourneyResult" }),
      show: club.isAdmin,
    },
  ].filter((choice) => choice.show);

  return (
    <div className="tab-safe screen-enter">
      <TabHeader title="Record" club={club.title} />
      <div className="px-4">
        {club.live.open && <LiveBanner />}
        {tourney && (
          <button type="button" onClick={() => nav.push({ name: "tourney" })} data-testid="banner-tourney" className="mt-2 flex w-full items-center gap-3 rounded-[22px] border border-violet/30 bg-violet/10 p-4 text-left">
            <Trophy className="h-5 w-5 text-violet" />
            <span className="flex-1">
              <span className="block text-[15px] font-bold text-violet">{tourney.title || "Tournament"} in progress</span>
              <span className="block text-xs text-muted-foreground">{tourney.players.filter((p) => !p.out).length} of {tourney.players.length} still in · on this phone</span>
            </span>
            <ChevronRight className="h-5 w-5 text-violet" />
          </button>
        )}
        <p className="mt-4 px-1 text-sm text-muted-foreground">What are you recording?</p>
        <div className="mt-3 grid gap-2.5">
          {choices.map((choice) => (
            <button key={choice.id} type="button" data-testid={`record-${choice.id}`} onClick={choice.go} className="card flex items-center gap-4 p-4 text-left">
              <span className="flex h-12 w-12 flex-none items-center justify-center rounded-2xl" style={{ background: choice.tint }}>
                <choice.icon className="h-6 w-6" style={{ color: choice.color }} />
              </span>
              <span className="flex-1">
                <span className="block text-base font-bold">{choice.title}</span>
                <span className="mt-0.5 block text-[13px] leading-5 text-muted-foreground">{choice.body}</span>
              </span>
              <ChevronRight className="h-5 w-5 text-[#5C6270]" />
            </button>
          ))}
        </div>
        <SectionTitle>Club</SectionTitle>
        <Card className="overflow-hidden py-1">
          {club.isAdmin && <MenuRow icon={CalendarPlus} label="Schedule the next game" hint="RSVPs" tint="rgba(200,245,96,0.12)" color="#C8F560" onClick={() => nav.push({ name: "schedule" })} testId="link-schedule" />}
          <MenuRow icon={CircleDollarSign} label="Chip counter" hint="Stacks and values" tint="rgba(140,194,255,0.14)" color="#8CC2FF" onClick={() => nav.push({ name: "chips" })} testId="link-chips" />
          <MenuRow icon={Gem} label="Bad beat jackpot" hint={jackpot.data ? money(jackpot.data.total) : ""} tint="rgba(255,197,96,0.14)" color="#FFC560" onClick={() => nav.push({ name: "jackpot" })} testId="link-jackpot" />
          <MenuRow icon={BookOpen} label="Club rules and points" onClick={() => nav.push({ name: "rules" })} />
        </Card>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ setup

const SPLITS = [
  { id: "top3", label: "Top 3", shares: { first: 50, second: 30, third: 20 } },
  { id: "top2", label: "Top 2", shares: { first: 65, second: 35, third: 0 } },
  { id: "winner", label: "Winner", shares: { first: 100, second: 0, third: 0 } },
] as const;

export function SetupScreen({ kind }: { kind: "cash" | "tournament" }) {
  const club = useClub();
  const nav = useNav();
  const live = useLive();
  const toast = useToast();
  const { busy, error, run } = useBusy();
  const [date, setDate] = useState(() => clubToday());
  const [buyIn, setBuyIn] = useState(10);
  const [customBuyIn, setCustomBuyIn] = useState("");
  const [title, setTitle] = useState("");
  const [bounty, setBounty] = useState(0);
  const [topUp, setTopUp] = useState(0);
  const [split, setSplit] = useState<(typeof SPLITS)[number]["id"]>("top3");
  const [picked, setPicked] = useState<string[]>(() => (club.me ? [club.me] : []));
  const [extra, setExtra] = useState<string[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const roster = useMemo(() => [...extra.filter((x) => !club.roster.some((r) => samePerson(r, x))), ...club.rosterByPlay], [club.roster, club.rosterByPlay, extra]);
  const amount = customBuyIn ? Number(customBuyIn) : buyIn;
  const tournament = kind === "tournament";

  // Run it back: the same players (and stakes) as the last game of this kind.
  const lastSetupKey = `pc-last-setup-${club.settings.slug}-${kind}`;
  const lastGame = club.games.find((g) => g.kind === kind);
  const runItBack = () => {
    if (!lastGame) return;
    setPicked(lastGame.players.map((p) => p.name));
    let saved: { buyIn?: number; bounty?: number; topUp?: number; title?: string } = {};
    try { saved = JSON.parse(localStorage.getItem(lastSetupKey) ?? "{}"); } catch { saved = {}; }
    const fromGame = tournament ? lastGame.event?.buyIn : Math.min(...lastGame.players.map((p) => p.buyIn).filter((v) => v > 0));
    const stake = saved.buyIn ?? (Number.isFinite(fromGame) ? fromGame : undefined);
    if (stake && stake > 0) {
      if (BUY_INS.includes(stake)) { setBuyIn(stake); setCustomBuyIn(""); } else setCustomBuyIn(String(stake));
    }
    if (tournament) {
      setBounty(saved.bounty ?? lastGame.event?.bounty ?? 0);
      setTopUp(saved.topUp ?? lastGame.event?.topUp ?? 0);
      setTitle(saved.title ?? lastGame.event?.title ?? "");
    }
    toast(`Same ${lastGame.players.length} players as ${dayLabel(lastGame.date)}`);
  };

  const toggle = (name: string) => setPicked((current) => (current.some((x) => samePerson(x, name)) ? current.filter((x) => !samePerson(x, name)) : [...current, name]));

  const start = () =>
    run(async () => {
      if (!(amount > 0)) throw new Error("Choose a buy-in.");
      if (picked.length < 2) throw new Error("Pick at least two players.");
      localStorage.setItem(lastSetupKey, JSON.stringify({ buyIn: round2(amount), bounty, topUp, title: title.trim() }));
      if (tournament) {
        const shares = SPLITS.find((s) => s.id === split)?.shares ?? SPLITS[0].shares;
        if (bounty > amount) throw new Error("The bounty can't be more than the buy-in.");
        const next: LocalTourney = {
          date,
          title: title.trim(),
          buyIn: round2(amount),
          bounty,
          topUp,
          shares: { ...shares },
          startedAt: new Date().toISOString(),
          players: picked.map((name) => ({ name, entries: 1, knockouts: 0, out: false, topUp: false, koBy: null })),
          busts: [],
        };
        saveTourney(club.settings.slug, next);
        toast("Shuffle up and deal");
        nav.replace({ name: "tourney" });
        return;
      }
      if (club.live.open || live.snapshot?.sessionStatus === "open") throw new Error("A game is already running. Open it from the Record tab.");
      let snapshot = await startPokerLiveSession({ headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date }) });
      for (const name of picked) snapshot = await createPokerLiveActivity({ action: "buy_in", amount: round2(amount), attributedPlayer: name });
      live.set(snapshot);
      await club.refresh();
      toast("Game on. Good luck!");
      nav.replace({ name: "live" });
    });

  return (
    <div className="screen-enter">
      <SubHeader title={tournament ? "New tournament" : "New cash game"} />
      <div className="px-4">
        <Card className="px-4 py-2">
          {tournament && (
            <div className="border-b border-white/5 py-3">
              <label className="flabel mt-0" htmlFor="t-title">Name (optional)</label>
              <input id="t-title" className="field" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="Friday Freezeout" />
            </div>
          )}
          <div className="flex min-h-[60px] items-center justify-between gap-3 py-2">
            <span className="lbl">Buy-in</span>
            <span className="disp num text-2xl font-bold">{money(amount || 0)}</span>
          </div>
          <div className="scroll-x -mx-4 flex gap-2 px-4 pb-3">
            {BUY_INS.map((value) => (
              <button key={value} type="button" className="chip" aria-pressed={!customBuyIn && buyIn === value} onClick={() => { setBuyIn(value); setCustomBuyIn(""); }}>{money(value)}</button>
            ))}
            <input aria-label="Custom buy-in" data-testid="input-custom-buyin" inputMode="decimal" className="field h-9 w-28 flex-none rounded-full border-dashed px-3 py-0 text-sm" placeholder="Custom $" value={customBuyIn} onChange={(e) => setCustomBuyIn(e.target.value.replace(/[^0-9.]/g, ""))} />
          </div>
          <div className="flex min-h-[56px] items-center justify-between border-t border-white/5">
            <label className="lbl" htmlFor="g-date">Date</label>
            <input id="g-date" data-testid="input-game-date" type="date" value={date} max={clubToday()} onChange={(e) => setDate(e.target.value)} className="field w-[170px] py-2" />
          </div>
          {tournament && (
            <div className="border-t border-white/5 py-3">
              <p className="lbl mb-2">Bounty per knockout</p>
              <div className="flex gap-1.5">{[0, 5, 10].map((v) => <button key={v} type="button" className="chip flex-1" aria-pressed={bounty === v} onClick={() => setBounty(v)}>{v ? money(v) : "None"}</button>)}</div>
              <p className="lbl mb-2 mt-4">Top-up (one per player, adds to the pool)</p>
              <div className="flex gap-1.5">{[0, 10, 20].map((v) => <button key={v} type="button" data-testid={`topup-${v}`} className="chip flex-1" aria-pressed={topUp === v} onClick={() => setTopUp(v)}>{v ? money(v) : "None"}</button>)}</div>
              <p className="lbl mb-2 mt-4">Prizes go to</p>
              <Seg value={split} onChange={setSplit} label="Prize split" options={SPLITS.map((s) => ({ id: s.id, label: s.label }))} />
            </div>
          )}
        </Card>

        {lastGame && (
          <button type="button" onClick={runItBack} data-testid="button-run-it-back" className="card mt-3 flex w-full items-center gap-3 p-3.5 text-left">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-lime/10 text-lime"><Repeat2 className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold">Run it back</span>
              <span className="block truncate text-xs text-muted-foreground">Same {lastGame.players.length} players and stakes as {dayLabel(lastGame.date)}</span>
            </span>
            <FaceStack names={lastGame.players.map((p) => p.name)} size={22} max={4} />
          </button>
        )}
        <div className="flex items-baseline justify-between px-1 pb-2.5 pt-6">
          <span className="lbl">Who's playing</span>
          <span className="text-[13px] font-semibold text-lime">{picked.length} seated</span>
        </div>
        {roster.length > SEARCH_FROM && picked.length > 0 && (
          <div className="scroll-x -mx-4 mb-3 flex gap-1.5 px-4" data-testid="strip-seated">
            {picked.map((name) => (
              <button key={nameKey(name)} type="button" onClick={() => toggle(name)} aria-label={`Remove ${name}`} className="flex flex-none items-center gap-1.5 rounded-full bg-lime/12 py-1 pl-1 pr-2.5 text-xs font-semibold text-lime">
                <Avatar name={name} size={22} />{shortName(name, roster)}<X className="h-3.5 w-3.5" />
              </button>
            ))}
          </div>
        )}
        <div data-testid="grid-seat">
          <PickGrid
            names={roster}
            onPick={toggle}
            selected={(name) => picked.some((x) => samePerson(x, name))}
            testPrefix="seat"
            searchPlaceholder={`Find a player (${roster.length} in the club)`}
            emptyLine={(query) => (
              <button
                type="button"
                className="btn btn-s"
                onClick={() => {
                  const name = query.replace(/\s+/g, " ");
                  setExtra((x) => [...x, name]);
                  setPicked((x) => [...x, name]);
                }}
              >
                <UserPlus className="h-5 w-5" />Add "{query}" as someone new
              </button>
            )}
            extra={
              <button type="button" onClick={() => setAddOpen(true)} data-testid="button-add-new-player" className="flex min-h-[86px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-lime/40 text-lime">
                <UserPlus className="h-6 w-6" />
                <span className="text-xs font-semibold">New</span>
              </button>
            }
          />
        </div>
        <ErrorLine text={error} />
      </div>
      <FooterBar>
        <button type="button" className={`btn ${tournament ? "btn-v" : "btn-p"}`} data-testid="button-start-game" disabled={busy || picked.length < 2} onClick={() => void start()}>
          {picked.length < 2 ? "Pick at least 2 players" : busy ? "Dealing in…" : `Deal in ${picked.length} players`}
        </button>
      </FooterBar>
      <AddNameSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Someone new"
        onAdd={(name) => {
          if (!roster.some((r) => samePerson(r, name))) setExtra((x) => [...x, name]);
          setPicked((x) => (x.some((p) => samePerson(p, name)) ? x : [...x, name]));
          setAddOpen(false);
        }}
      />
    </div>
  );
}

/**
 * Adding someone: one box that searches the club as you type (whoever played lately first) and
 * adds a new name when nobody matches. Built for clubs of 70: three letters and a tap.
 */
export function AddNameSheet({ open, onClose, onAdd, title, suggestions = [], line }: { open: boolean; onClose: () => void; onAdd: (name: string) => void; title: string; suggestions?: string[]; line?: string }) {
  const [name, setName] = useState("");
  const typed = name.trim().replace(/\s+/g, " ");
  const matches = typed ? suggestions.filter((s) => matchName(s, typed)).slice(0, 24) : suggestions.slice(0, 12);
  const exact = typed ? suggestions.find((s) => samePerson(s, typed)) : undefined;
  const add = (value: string) => {
    const clean = value.trim().replace(/\s+/g, " ");
    if (!clean) return;
    onAdd(clean);
    setName("");
  };
  return (
    <Sheet open={open} onClose={onClose} title={title} line={line} testId="sheet-add-player">
      <form onSubmit={(event) => { event.preventDefault(); add(exact ?? typed); }}>
        <label className="flabel mt-4" htmlFor="new-name">{suggestions.length ? "Search the club, or type a new name" : "Name"}</label>
        <input id="new-name" data-testid="input-new-player" className="field" value={name} maxLength={40} autoComplete="off" autoFocus={suggestions.length > 0} onChange={(e) => setName(e.target.value)} placeholder={suggestions.length ? "Start typing a name" : "First and last name"} />
        {suggestions.length > 0 && (
          <>
            <p className="lbl mb-2.5 mt-4">{typed ? (matches.length ? "In the club" : "Nobody in the club by that name") : "Played lately"}</p>
            {matches.length > 0 && (
              <div className="grid max-h-[42vh] grid-cols-4 gap-2 overflow-y-auto">
                {matches.map((s) => (
                  <button key={s} type="button" data-testid={`suggest-${s}`} onClick={() => add(s)} className="flex flex-col items-center gap-1.5 rounded-2xl bg-[#1B1E27] px-0.5 py-2.5">
                    <Avatar name={s} size={40} />
                    <span className="max-w-full truncate px-1 text-xs font-semibold">{shortName(s, suggestions)}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        <button type="submit" className={`btn mt-4 ${exact || !suggestions.length ? "btn-p" : "btn-s"}`} data-testid="button-add-player" disabled={!typed}>
          {exact ? `Add ${exact}` : typed ? (suggestions.length ? `Add "${typed}" as someone new` : `Add ${firstName(typed)}`) : suggestions.length ? "Tap a face, or type a new name" : "Add player"}
        </button>
      </form>
    </Sheet>
  );
}

// ------------------------------------------------------------------ live cash game

type Seat = { name: string; buyIns: number; cashOuts: number; entries: LiveActivityEntry[] };

function seatsOf(snapshot: LiveActivitySnapshot | undefined): Seat[] {
  if (!snapshot) return [];
  const entries = snapshot.entries.slice().sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  return snapshot.playerSummaries
    .map((row) => ({ name: row.playerName, buyIns: row.buyIns, cashOuts: row.cashOuts, entries: entries.filter((e) => samePerson(e.memberName, row.playerName)) }))
    .filter((seat) => seat.buyIns > 0 || seat.cashOuts > 0)
    .sort((a, b) => (a.cashOuts > 0 ? 1 : 0) - (b.cashOuts > 0 ? 1 : 0) || a.name.localeCompare(b.name));
}

export function LiveScreen() {
  const club = useClub();
  const nav = useNav();
  const live = useLive();
  const toast = useToast();
  const confirm = useConfirm();
  const { busy, error, setError, run } = useBusy();
  const [player, setPlayer] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [bankOpen, setBankOpen] = useState(false);
  const [finishOpen, setFinishOpen] = useState(false);
  const [find, setFind] = useState("");
  const snapshot = live.snapshot;
  const seats = useMemo(() => seatsOf(snapshot), [snapshot]);
  const canManage = live.role?.canManage === true;
  const host = live.role?.hostName ?? snapshot?.startedBy ?? null;
  const open = snapshot?.sessionStatus === "open";
  const buyIn = useMemo(() => {
    const first = snapshot?.entries.find((e) => e.action === "buy_in");
    return first?.amount ?? 10;
  }, [snapshot]);

  if (live.loading) return <><SubHeader title="Live game" /><Spinner /></>;
  if (!open) {
    return (
      <div className="screen-enter">
        <SubHeader title="Live game" />
        <div className="px-4">
          <Card className="p-6 text-center">
            <p className="disp text-lg font-bold">No game running</p>
            <p className="mt-1 text-sm text-muted-foreground">Start one from the Record tab.</p>
            <button type="button" className="btn btn-p mt-5" onClick={() => nav.replace({ name: "setup", kind: "cash" })}>Start a cash game</button>
          </Card>
        </div>
      </div>
    );
  }

  const totals = snapshot.totals;
  const gap = round2(totals.buyIns - totals.cashOuts);
  const log = (who: string, action: "buy_in" | "cash_out", amount: number) =>
    run(async () => {
      const known = new Set(snapshot.entries.map((e) => e.eventId));
      const next = await createPokerLiveActivity({ action, amount: round2(amount), attributedPlayer: who });
      live.set(next);
      const added = next.entries.find((e) => !known.has(e.eventId));
      toast(`${firstName(who)} ${action === "buy_in" ? "bought in" : "cashed out"} ${money(amount)}`, added ? {
        label: "Undo",
        run: () => void deletePokerLiveActivity(added.eventId, { comment: "Undone straight after logging (added in error)." }).then(live.set).catch((e) => setError(errorText(e))),
      } : undefined);
    });

  const seatPos = (index: number, count: number) => {
    const angle = (index / Math.max(count, 1)) * Math.PI * 2 - Math.PI / 2;
    return { left: `${50 + Math.cos(angle) * 44}%`, top: `${50 + Math.sin(angle) * 40}%` };
  };

  return (
    <div className="screen-enter">
      <SubHeader
        title="Live game"
        right={
          <button type="button" aria-label="Game options" data-testid="button-live-menu" onClick={() => setMenuOpen(true)} className="flex h-11 w-11 items-center justify-center rounded-xl">
            <MoreHorizontal className="h-6 w-6" />
          </button>
        }
      />
      <div className="px-4">
        <div className="relative mx-auto mt-1 aspect-[1.45] w-full" data-testid="live-table">
          <div className="absolute inset-[12%] rounded-[50%] border-[6px] border-[#2A2F1E] bg-[radial-gradient(ellipse_at_center,#25331A_0%,#172012_70%)] shadow-[inset_0_0_40px_rgba(0,0,0,0.6)]" />
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="text-[11px] font-bold tracking-[0.14em] text-[#B7C2A0]">ON THE TABLE</span>
            <span data-testid="text-live-total" className="disp num text-[34px] font-bold leading-tight">{money(totals.buyIns - totals.cashOuts > 0 ? totals.buyIns - totals.cashOuts : 0)}</span>
            <span className="text-xs text-[#B7C2A0]">{money(totals.buyIns)} in · {dayLabel(snapshot.sessionDate)}</span>
            {seats.length > 10 && <span className="mt-1 text-xs font-semibold text-[#B7C2A0]">{seats.filter((x) => x.cashOuts === 0).length} playing · {seats.filter((x) => x.cashOuts > 0).length} out</span>}
          </div>
          {seats.length <= 10 && seats.map((seat, index) => (
            <button key={seat.name} type="button" onClick={() => canManage && setPlayer(seat.name)} className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center" style={seatPos(index, seats.length)}>
              <Avatar name={seat.name} size={38} dim={seat.cashOuts > 0} ring={seat.cashOuts > 0 ? undefined : "#C8F560"} />
              <span className="mt-1 rounded-full bg-black/50 px-1.5 text-[10px] font-semibold">{firstName(seat.name)}</span>
            </button>
          ))}
        </div>

        {!canManage && (
          <p className="mt-2 rounded-2xl bg-white/[0.04] px-4 py-3 text-center text-sm text-muted-foreground">{host ? `${host} is hosting.` : "Someone else is hosting."} You're watching live.</p>
        )}

        {canManage && (
          <p className="mt-3 px-1 text-[13px] leading-5 text-muted-foreground" data-testid="text-live-hint">
            <span className="font-semibold text-foreground">+{money(buyIn)}</span> adds a rebuy. <span className="font-semibold text-foreground">Custom</span> is for any other buy-in, or to cash someone out.
          </p>
        )}
        {seats.length > SEARCH_FROM && (
          <div className="mt-3"><NameSearch value={find} onChange={setFind} placeholder={`Find a player (${seats.length} at the table)`} testId="input-find-live" /></div>
        )}
        <div className="mt-3 grid gap-2" data-testid="list-live-players">
          {seats.filter((seat) => matchName(seat.name, find)).map((seat) => (
            <div key={seat.name} className="card flex items-center gap-3 rounded-[18px] py-2.5 pl-3 pr-2.5">
              <button type="button" disabled={!canManage} onClick={() => setPlayer(seat.name)} className="flex min-w-0 flex-1 items-center gap-3 text-left" data-testid={`live-player-${seat.name}`}>
                <Avatar name={seat.name} size={38} dim={seat.cashOuts > 0} />
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-semibold">{seat.name}</span>
                  <span className="num block text-xs text-muted-foreground">
                    in {money(seat.buyIns)}{seat.cashOuts > 0 ? ` · out ${money(seat.cashOuts)}` : seat.entries.filter((e) => e.action === "buy_in").length > 1 ? ` · ${seat.entries.filter((e) => e.action === "buy_in").length} buy-ins` : ""}
                  </span>
                </span>
              </button>
              {seat.cashOuts > 0 ? (
                <span className={`disp num px-2 font-bold ${seat.cashOuts - seat.buyIns >= 0 ? "text-lime" : "text-coral"}`}>{money(seat.cashOuts - seat.buyIns, true)}</span>
              ) : canManage ? (
                <span className="flex flex-none gap-1.5">
                  <button type="button" disabled={busy} onClick={() => void log(seat.name, "buy_in", buyIn)} data-testid={`rebuy-${seat.name}`} aria-label={`Rebuy ${money(buyIn)} for ${seat.name}`} className="h-11 rounded-[13px] bg-lime/12 px-3.5 text-sm font-bold text-lime">+{money(buyIn)}</button>
                  <button type="button" disabled={busy} onClick={() => setPlayer(seat.name)} data-testid={`custom-${seat.name}`} aria-label={`Custom amount or cash out for ${seat.name}`} className="h-11 rounded-[13px] bg-[#1E212B] px-3 text-sm font-bold">Custom</button>
                </span>
              ) : null}
            </div>
          ))}
          {canManage && (
            <button type="button" onClick={() => setAddOpen(true)} data-testid="button-live-add" className="flex min-h-[50px] items-center justify-center gap-2 rounded-[18px] border-[1.5px] border-dashed border-lime/40 text-sm font-bold text-lime">
              <Plus className="h-4 w-4" />Add a player
            </button>
          )}
        </div>
        <ErrorLine text={error} />
      </div>

      <FooterBar>
        <div className="mb-3 grid grid-cols-3 gap-2 text-center">
          {[{ l: "In", v: money(totals.buyIns) }, { l: "Out", v: money(totals.cashOuts) }, { l: gap >= 0 ? "Still on table" : "Over by", v: money(Math.abs(gap)) }].map((s) => (
            <div key={s.l} className="rounded-xl bg-white/[0.04] py-1.5">
              <div className="disp num text-base font-bold">{s.v}</div>
              <div className="text-[11px] text-muted-foreground">{s.l}</div>
            </div>
          ))}
        </div>
        {canManage ? (
          <button type="button" className="btn btn-p" data-testid="button-finish-game" disabled={busy} onClick={() => setFinishOpen(true)}>Finish game</button>
        ) : (
          <button type="button" className="btn btn-s" onClick={() => nav.push({ name: "log" })}>See every entry</button>
        )}
      </FooterBar>

      {player && <PlayerSheet name={player} seat={seats.find((s) => s.name === player) ?? null} defaultBuyIn={buyIn} onClose={() => setPlayer(null)} />}
      <AddNameSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add a player"
        line={`They buy in for ${money(buyIn)}.`}
        suggestions={club.rosterByPlay.filter((name) => !seats.some((s) => samePerson(s.name, name)))}
        onAdd={(name) => { setAddOpen(false); void log(name, "buy_in", buyIn); }}
      />
      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title="Game options" line={`${host ? `Hosted by ${host}` : "Live"} · ${dayLabel(snapshot.sessionDate)}`} testId="sheet-live-menu">
        <Card className="mt-4 overflow-hidden py-1">
          <MenuRow icon={FileText} label="Activity log" hint={plural(snapshot.entries.length, "entry", "entries")} onClick={() => { setMenuOpen(false); nav.push({ name: "log" }); }} testId="menu-live-log" />
          {canManage && <MenuRow icon={Coins} label="Who's holding the cash?" hint={live.role?.bankName ? firstName(live.role.bankName) : "No bank"} onClick={() => { setMenuOpen(false); setBankOpen(true); }} />}
          <MenuRow icon={BookOpen} label="Club rules and blinds" onClick={() => { setMenuOpen(false); nav.push({ name: "rules" }); }} />
        </Card>
        {canManage && (
          <button
            type="button"
            className="btn btn-d mt-4"
            data-testid="button-discard-game"
            onClick={() => {
              setMenuOpen(false);
              confirm({
                title: "Discard this game?",
                line: "Every entry is removed and nothing from tonight is saved.",
                action: "Discard game",
                run: async () => {
                  const result = await accountApi.discardLiveSession();
                  live.set(result.snapshot);
                  await club.refresh();
                  toast("Game discarded");
                  nav.goTab("record");
                },
              });
            }}
          >
            Discard this game
          </button>
        )}
      </Sheet>
      <BankSheet open={bankOpen} onClose={() => setBankOpen(false)} names={seats.map((s) => s.name)} current={live.role?.bankName ?? null} onPick={(name) => accountApi.setLiveBank(name).then(() => live.refetch())} />
      <FinishSheet open={finishOpen} onClose={() => setFinishOpen(false)} snapshot={snapshot} seats={seats} />
    </div>
  );
}

function PlayerSheet({ name, seat, defaultBuyIn, onClose }: { name: string; seat: Seat | null; defaultBuyIn: number; onClose: () => void }) {
  const live = useLive();
  const toast = useToast();
  const { busy, error, run } = useBusy();
  const [amount, setAmount] = useState("");
  const [counting, setCounting] = useState(false);
  const value = Number(amount);
  const last = seat?.entries[seat.entries.length - 1];
  const act = (action: "buy_in" | "cash_out") =>
    run(async () => {
      if (!(value > 0)) throw new Error(action === "cash_out" ? "Enter what they cashed out with." : "Enter an amount.");
      live.set(await createPokerLiveActivity({ action, amount: round2(value), attributedPlayer: name }));
      toast(`${firstName(name)} ${action === "buy_in" ? "bought in" : "cashed out"} ${money(value)}`);
      onClose();
    });
  if (counting) return <ChipCountSheet open name={name} onClose={() => setCounting(false)} onUse={(total) => { setAmount(String(total)); setCounting(false); }} />;
  return (
    <Sheet open onClose={onClose} title={name} avatar={name} line={seat ? `In ${money(seat.buyIns)}${seat.cashOuts ? ` · out ${money(seat.cashOuts)}` : " · playing"}` : ""} testId="sheet-player">
      <MoneyInput id="player-amount" label="Any amount" value={amount} onChange={setAmount} big testId="input-amount" autoFocus />
      <p className="mt-1.5 text-xs text-muted-foreground">Type the amount, then choose: cash out with it, or add it as a buy-in.</p>
      <div className="mt-2.5 flex gap-2">
        {[defaultBuyIn, defaultBuyIn * 2, ...(seat ? [round2(seat.buyIns)] : [])].filter((v, i, a) => v > 0 && a.indexOf(v) === i).map((v) => (
          <button key={v} type="button" className="chip flex-1" onClick={() => setAmount(String(v))}>{money(v)}</button>
        ))}
        <button type="button" className="chip flex-1" onClick={() => setCounting(true)} data-testid="button-count-chips">Count chips</button>
      </div>
      <ErrorLine text={error} />
      <div className="mt-4 grid gap-2.5">
        <button type="button" className="btn btn-p" data-testid="button-cash-out" disabled={busy} onClick={() => void act("cash_out")}>Cash out{value > 0 ? ` with ${money(value)}` : ""}</button>
        <button type="button" className="btn btn-s" data-testid="button-add-buyin" disabled={busy} onClick={() => void act("buy_in")}>Add {value > 0 ? money(value) : "a"} buy-in</button>
        {last && (
          <button
            type="button"
            className="btn text-muted-foreground"
            disabled={busy}
            onClick={() => void run(async () => {
              live.set(await deletePokerLiveActivity(last.eventId, { comment: "Undone by the host." }));
              toast(`Removed ${last.action === "buy_in" ? "buy-in" : "cash-out"} of ${money(last.amount)}`);
              onClose();
            })}
          >
            Undo their last entry ({last.action === "buy_in" ? "buy-in" : "cash-out"} {money(last.amount)})
          </button>
        )}
      </div>
    </Sheet>
  );
}

function BankSheet({ open, onClose, names, current, onPick }: { open: boolean; onClose: () => void; names: string[]; current: string | null; onPick: (name: string | null) => Promise<unknown> }) {
  const [error, setError] = useState("");
  const pick = (name: string | null) => onPick(name).then(onClose).catch((e) => setError(errorText(e)));
  return (
    <Sheet open={open} onClose={onClose} title="Who's holding the cash?" line="After the game, everyone settles with the bank." testId="sheet-bank">
      <div className="mt-4"><PickGrid names={names} onPick={(name) => void pick(name)} selected={(name) => samePerson(name, current)} /></div>
      <ErrorLine text={error} />
      <button type="button" className="btn btn-s mt-4" onClick={() => void pick(null)}>No bank</button>
    </Sheet>
  );
}

/** Closing the night. If the books don't balance, the host says what happens to the difference first. */
function FinishSheet({ open, onClose, snapshot, seats }: { open: boolean; onClose: () => void; snapshot: LiveActivitySnapshot; seats: Seat[] }) {
  const club = useClub();
  const nav = useNav();
  const live = useLive();
  const toast = useToast();
  const { busy, error, run } = useBusy();
  const [mode, setMode] = useState<BalanceChoice["mode"] | null>(null);
  const [taker, setTaker] = useState("");
  const gap = round2(snapshot.totals.buyIns - snapshot.totals.cashOuts);
  const notOut = seats.filter((s) => s.cashOuts === 0);
  const over = gap > 0;
  const options: Array<{ id: BalanceChoice["mode"]; label: string; body: string }> = gap === 0 ? [] : over
    ? [
        { id: "jackpot", label: "Put it in the jackpot", body: `${money(gap)} goes into the bad beat jackpot.` },
        { id: "none", label: "Save with the gap", body: "Keep the numbers exactly as entered." },
      ]
    : [
        { id: "player", label: "Take it off one player", body: "The person who was overpaid gives it back." },
        { id: "split", label: "Share it across cash-outs", body: "Everyone who cashed out gives back a little." },
        { id: "none", label: "Save with the gap", body: "Keep the numbers exactly as entered." },
      ];

  const finish = () =>
    run(async () => {
      if (gap !== 0) {
        if (!mode) throw new Error("Choose what to do with the difference first.");
        if (mode === "player" && !taker) throw new Error("Pick who it comes off.");
        await accountApi.setLedgerResolution(mode === "player" ? { mode, name: taker } : ({ mode } as BalanceChoice));
      }
      const result = await endPokerLiveSession();
      live.set(result.snapshot);
      await club.refresh();
      toast(result.outcome === "discarded" ? "Empty game discarded" : "Game saved");
      onClose();
      nav.goTab("games");
    });

  return (
    <Sheet open={open} onClose={onClose} title="Finish the game?" line={`${money(snapshot.totals.buyIns)} in · ${money(snapshot.totals.cashOuts)} out`} testId="sheet-finish">
      {notOut.length > 0 && (
        <p className="mt-3 rounded-xl bg-gold/10 px-3 py-2.5 text-sm text-gold">
          {notOut.length === 1 ? `${firstName(notOut[0].name)} hasn't` : `${notOut.map((s) => firstName(s.name)).join(", ")} haven't`} cashed out. Anyone who busted can stay at zero.
        </p>
      )}
      {gap === 0 ? (
        <p className="mt-4 flex items-center gap-2 text-sm font-semibold text-lime"><Users className="h-4 w-4" />The books balance.</p>
      ) : (
        <>
          <p className="mt-4 text-sm">
            {over ? <><b>{money(gap)}</b> is still on the table: more came in than went out.</> : <><b>{money(-gap)}</b> more was paid out than came in.</>}
          </p>
          <div className="mt-3 grid gap-2" role="radiogroup" aria-label="What to do with the difference">
            {options.map((option) => (
              <button key={option.id} type="button" role="radio" aria-checked={mode === option.id} data-testid={`gap-${option.id}`} onClick={() => setMode(option.id)} className="flex items-start gap-3 rounded-2xl border p-3.5 text-left" style={{ borderColor: mode === option.id ? "#C8F560" : "rgba(255,255,255,0.08)", background: mode === option.id ? "rgba(200,245,96,0.06)" : "transparent" }}>
                <span className={`mt-0.5 h-5 w-5 flex-none rounded-full border-2 ${mode === option.id ? "border-lime bg-lime" : "border-[#3A3E4A]"}`} />
                <span>
                  <span className="block text-[15px] font-semibold">{option.label}</span>
                  <span className="block text-xs text-muted-foreground">{option.body}</span>
                </span>
              </button>
            ))}
          </div>
          {mode === "player" && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {seats.filter((s) => s.cashOuts > 0).map((s) => <button key={s.name} type="button" className="chip" aria-pressed={taker === s.name} onClick={() => setTaker(s.name)}>{firstName(s.name)}</button>)}
            </div>
          )}
        </>
      )}
      <ErrorLine text={error} />
      <div className="mt-5 grid gap-2.5">
        <button type="button" className="btn btn-p" data-testid="button-save-game" disabled={busy} onClick={() => void finish()}>{busy ? "Saving…" : "Save game"}</button>
        <button type="button" className="btn btn-s" onClick={onClose}>Keep playing</button>
      </div>
    </Sheet>
  );
}

// ------------------------------------------------------------------ activity log

export function LogScreen() {
  const live = useLive();
  const confirm = useConfirm();
  const toast = useToast();
  const [editing, setEditing] = useState<LiveActivityEntry | null>(null);
  const canManage = live.role?.canManage === true;
  const entries = (live.snapshot?.entries ?? []).slice().sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
  const REASONS = ["Entered by mistake", "Wrong amount", "Wrong player"];
  return (
    <div className="screen-enter pb-10">
      <SubHeader title="Activity log" />
      <div className="px-4">
        <p className="px-1 text-sm text-muted-foreground">Every entry tonight. Change or remove one if it was a mistake; you'll be asked why, and the reason is kept.</p>
        <Card className="mt-3 overflow-hidden py-1" testId="list-log">
          {entries.length === 0 && <p className="p-4 text-sm text-muted-foreground">Nothing logged yet.</p>}
          {entries.map((entry) => (
            <div key={entry.eventId} className="row-item">
              <span className={`flex h-9 w-9 flex-none items-center justify-center rounded-[10px] ${entry.action === "buy_in" ? "bg-[#1E212B]" : "bg-lime/12 text-lime"}`}>{entry.action === "buy_in" ? "+" : "−"}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{firstName(entry.memberName)} {entry.action === "buy_in" ? "bought in" : "cashed out"} {money(entry.amount)}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {time(entry.occurredAt)} · by {firstName(entry.createdBy)}
                  {entry.auditComments?.length ? ` · changed: ${entry.auditComments[entry.auditComments.length - 1].comment}` : ""}
                </span>
              </span>
              {canManage && (
                <>
                  <button type="button" className="h-10 px-2 text-[13px] font-semibold text-muted-foreground" onClick={() => setEditing(entry)}>Change</button>
                  <button
                    type="button"
                    data-testid={`remove-${entry.eventId}`}
                    className="h-10 px-2 text-[13px] font-semibold text-coral"
                    onClick={() =>
                      confirm({
                        title: "Remove this entry?",
                        line: `${firstName(entry.memberName)} ${entry.action === "buy_in" ? "bought in" : "cashed out"} ${money(entry.amount)} at ${time(entry.occurredAt)}`,
                        action: "Remove entry",
                        reason: { label: "Why? (kept in the log)", quick: REASONS },
                        run: async (reason) => {
                          live.set(await deletePokerLiveActivity(entry.eventId, { comment: reason }));
                          toast("Entry removed");
                        },
                      })
                    }
                  >
                    Remove
                  </button>
                </>
              )}
            </div>
          ))}
        </Card>
      </div>
      {editing && <EditEntrySheet entry={editing} reasons={REASONS} onClose={() => setEditing(null)} />}
    </div>
  );
}

function EditEntrySheet({ entry, reasons, onClose }: { entry: LiveActivityEntry; reasons: string[]; onClose: () => void }) {
  const live = useLive();
  const toast = useToast();
  const { busy, error, run } = useBusy();
  const [amount, setAmount] = useState(String(entry.amount));
  const [action, setAction] = useState<"buy_in" | "cash_out">(entry.action);
  const [reason, setReason] = useState("");
  const save = () =>
    run(async () => {
      const value = Number(amount);
      if (!(value > 0)) throw new Error("Enter an amount above zero.");
      if (!reason.trim()) throw new Error("Say why you're changing it. The reason is kept.");
      live.set(await updatePokerLiveActivity(entry.eventId, { action, amount: round2(value), attributedPlayer: entry.memberName, comment: reason.trim() }));
      toast("Entry changed");
      onClose();
    });
  return (
    <Sheet open onClose={onClose} title="Change this entry" line={`${entry.memberName} · ${time(entry.occurredAt)}`} testId="sheet-edit-entry">
      <div className="mt-4"><Seg value={action} onChange={setAction} label="Kind" options={[{ id: "buy_in", label: "Buy-in" }, { id: "cash_out", label: "Cash-out" }]} /></div>
      <MoneyInput id="edit-amount" label="Amount" value={amount} onChange={setAmount} big />
      <label className="flabel" htmlFor="edit-reason">Why? (kept in the log)</label>
      <input id="edit-reason" data-testid="input-edit-reason" className="field" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: wrong amount" />
      <div className="mt-2.5 flex flex-wrap gap-1.5">{reasons.slice(1).map((r) => <button key={r} type="button" className="chip" aria-pressed={reason === r} onClick={() => setReason(r)}>{r}</button>)}</div>
      <ErrorLine text={error} />
      <button type="button" className="btn btn-p mt-5" disabled={busy} onClick={() => void save()}>Save change</button>
    </Sheet>
  );
}
