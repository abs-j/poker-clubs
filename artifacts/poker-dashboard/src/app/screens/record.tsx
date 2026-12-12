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
import { BookOpen, CalendarPlus, Check, ChevronRight, CircleDollarSign, Coins, FileText, Gem, ListChecks, MoreHorizontal, NotebookPen, Plus, Repeat2, SlidersHorizontal, Trophy, UserPlus, Users, X } from "lucide-react";
import { accountApi, type BalanceChoice, type LiveSessionRequest } from "@/lib/account-api";
import { clubToday } from "@/lib/club-format";
import { matchName } from "@/lib/regulars";
import { CLOCK_PRESETS, STACK_PRESETS, createClock, fmtChips, formatBlindLevel, type BlindLevel, type ClockPresetId } from "@/lib/tourney-clock";
import { useClub } from "../data";
import { dayLabel, errorText, firstName, money, nameKey, plural, round2, samePerson } from "../format";
import { useNav } from "../nav";
import { AmountField, Avatar, Card, ErrorLine, FaceStack, FooterBar, MenuRow, MoneyInput, NameSearch, PickGrid, PrizeSplitPicker, SEARCH_FROM, SPLIT_PRESETS, SectionTitle, Seg, Sheet, Spinner, StakesField, SubHeader, TabHeader, shortName, useBusy, useConfirm, useToast, type PrizeShares } from "../ui";
import { BlindLevelsSheet, loadTourney, saveTourney, type LocalTourney } from "./tourney";
import { ChipCountSheet } from "./chips";

export const LIVE_ROLE_KEY = ["live-session-role"];
const BUY_INS = [5, 10, 20, 25, 50, 100];
const BOUNTIES = [0, 5, 10];
const TOP_UPS = [0, 10, 20];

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
  const [stakes, setStakes] = useState("");
  const [bank, setBank] = useState<string | null>(null);
  const [bankOpen, setBankOpen] = useState(false);
  const [buyIn, setBuyIn] = useState(10);
  const [customBuyIn, setCustomBuyIn] = useState("");
  const [title, setTitle] = useState("");
  const [bounty, setBounty] = useState(0);
  const [customBounty, setCustomBounty] = useState("");
  const [topUp, setTopUp] = useState(0);
  const [customTopUp, setCustomTopUp] = useState("");
  const [shares, setShares] = useState<PrizeShares>(SPLIT_PRESETS[0].shares);
  const [stackPreset, setStackPreset] = useState<number>(0);
  const [customStack, setCustomStack] = useState("");
  const [clockPreset, setClockPreset] = useState<"off" | ClockPresetId>("off");
  const [customLevels, setCustomLevels] = useState<BlindLevel[]>(() => CLOCK_PRESETS.standard.levels.map((l) => ({ ...l })));
  const [levelsOpen, setLevelsOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>(() => (club.me ? [club.me] : []));
  const [extra, setExtra] = useState<string[]>([]);
  const [addOpen, setAddOpen] = useState(false);
  const roster = useMemo(() => [...extra.filter((x) => !club.roster.some((r) => samePerson(r, x))), ...club.rosterByPlay], [club.roster, club.rosterByPlay, extra]);
  const amount = customBuyIn ? Number(customBuyIn) : buyIn;
  const bountyAmount = customBounty ? Number(customBounty) || 0 : bounty;
  const topUpAmount = customTopUp ? Number(customTopUp) || 0 : topUp;
  const startingStack = customStack ? Math.max(0, Math.round(Number(customStack) || 0)) : stackPreset;
  const tournament = kind === "tournament";

  // Run it back: the same players (and stakes) as the last game of this kind.
  const lastSetupKey = `pc-last-setup-${club.settings.slug}-${kind}`;
  const lastGame = club.games.find((g) => g.kind === kind);
  const runItBack = () => {
    if (!lastGame) return;
    setPicked(lastGame.players.map((p) => p.name));
    let saved: { buyIn?: number; bounty?: number; topUp?: number; title?: string; shares?: PrizeShares; stakes?: string; startingStack?: number; clockPreset?: "off" | ClockPresetId } = {};
    try { saved = JSON.parse(localStorage.getItem(lastSetupKey) ?? "{}"); } catch { saved = {}; }
    const fromGame = tournament ? lastGame.event?.buyIn : Math.min(...lastGame.players.map((p) => p.buyIn).filter((v) => v > 0));
    const stake = saved.buyIn ?? (Number.isFinite(fromGame) ? fromGame : undefined);
    if (stake && stake > 0) {
      if (BUY_INS.includes(stake)) { setBuyIn(stake); setCustomBuyIn(""); } else setCustomBuyIn(String(stake));
    }
    if (tournament) {
      const b = saved.bounty ?? lastGame.event?.bounty ?? 0;
      if (BOUNTIES.includes(b)) { setBounty(b); setCustomBounty(""); } else { setBounty(0); setCustomBounty(String(b)); }
      const tu = saved.topUp ?? lastGame.event?.topUp ?? 0;
      if (TOP_UPS.includes(tu)) { setTopUp(tu); setCustomTopUp(""); } else { setTopUp(0); setCustomTopUp(String(tu)); }
      if (saved.shares) setShares(saved.shares);
      setTitle(saved.title ?? lastGame.event?.title ?? "");
      const savedStack = saved.startingStack ?? lastGame.event?.startingStack ?? 0;
      if (STACK_PRESETS.some((p) => p.value === savedStack)) { setStackPreset(savedStack); setCustomStack(""); }
      else if (savedStack > 0) { setStackPreset(0); setCustomStack(String(savedStack)); }
      if (saved.clockPreset) setClockPreset(saved.clockPreset);
    } else if (saved.stakes) {
      setStakes(saved.stakes);
    }
    toast(`Same ${lastGame.players.length} players as ${dayLabel(lastGame.date)}`);
  };

  const toggle = (name: string) => setPicked((current) => (current.some((x) => samePerson(x, name)) ? current.filter((x) => !samePerson(x, name)) : [...current, name]));

  const start = () =>
    run(async () => {
      if (!(amount > 0)) throw new Error("Choose a buy-in.");
      if (picked.length < 2) throw new Error("Pick at least two players.");
      localStorage.setItem(lastSetupKey, JSON.stringify({
        buyIn: round2(amount),
        bounty: round2(bountyAmount),
        topUp: round2(topUpAmount),
        title: title.trim(),
        shares,
        stakes: stakes.trim() || undefined,
        startingStack,
        clockPreset,
      }));
      if (tournament) {
        if (bountyAmount > amount) throw new Error("The bounty can't be more than the buy-in.");
        const totalShare = shares.first + shares.second + shares.third;
        if (totalShare <= 0 || totalShare > 100) throw new Error("Prize shares must total between 1% and 100%.");
        const next: LocalTourney = {
          date,
          title: title.trim(),
          buyIn: round2(amount),
          bounty: round2(bountyAmount),
          topUp: round2(topUpAmount),
          startingStack,
          shares: { ...shares },
          clock: clockPreset === "off" ? null : createClock(clockPreset, customLevels),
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
      let snapshot = await startPokerLiveSession({
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, stakes: stakes.trim() || null, bank: bank || null }),
      });
      for (const name of picked) snapshot = await createPokerLiveActivity({ action: "buy_in", amount: round2(amount), attributedPlayer: name });
      live.set(snapshot);
      await Promise.all([club.refresh(), live.refetch()]);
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
          <AmountField
            label="Buy-in"
            presets={BUY_INS}
            preset={buyIn}
            custom={customBuyIn}
            onPreset={setBuyIn}
            onCustom={setCustomBuyIn}
            customTestId="input-custom-buyin"
          />
          <div className="flex min-h-[56px] items-center justify-between border-t border-white/5">
            <label className="lbl" htmlFor="g-date">Date</label>
            <input id="g-date" data-testid="input-game-date" type="date" value={date} max={clubToday()} onChange={(e) => setDate(e.target.value)} className="field w-[170px] py-2" />
          </div>
          {!tournament && (
            <>
              <div className="border-t border-white/5 py-3">
                <StakesField value={stakes} onChange={setStakes} testId="input-cash-stakes" chipPrefix="cash-stakes" />
              </div>
              <button type="button" data-testid="button-setup-bank" onClick={() => setBankOpen(true)} className="flex min-h-[56px] w-full items-center justify-between border-t border-white/5 text-left">
                <span className="lbl">Cash bank (optional)</span>
                <span className="flex items-center gap-1.5 text-sm font-semibold">
                  {bank ? <span className="text-lime">{bank}</span> : <span className="text-muted-foreground">None</span>}
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </span>
              </button>
            </>
          )}
          {tournament && (
            <div className="border-t border-white/5 py-3">
              <AmountField
                label="Bounty per knockout"
                presets={BOUNTIES}
                preset={bounty}
                custom={customBounty}
                onPreset={setBounty}
                onCustom={setCustomBounty}
                allowNone
                chipTestPrefix="bounty"
                customTestId="input-custom-bounty"
              />
              <div className="mt-2 border-t border-white/5 pt-2">
                <AmountField
                  label="Top-up (one per player, adds to the pool)"
                  presets={TOP_UPS}
                  preset={topUp}
                  custom={customTopUp}
                  onPreset={setTopUp}
                  onCustom={setCustomTopUp}
                  allowNone
                  chipTestPrefix="topup"
                  customTestId="input-custom-topup"
                />
              </div>
              <p className="lbl mb-2 mt-2">Prizes go to</p>
              <PrizeSplitPicker shares={shares} onChange={setShares} />
              <div className="mt-4 border-t border-white/5 pt-3">
                <div className="flex items-center justify-between py-1">
                  <span className="lbl">Starting chips</span>
                  <span className="disp num text-base font-bold">{startingStack > 0 ? fmtChips(startingStack) : "Off"}</span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {STACK_PRESETS.map((p) => (
                    <button
                      key={p.value}
                      type="button"
                      className="chip"
                      data-testid={`stack-${p.value}`}
                      aria-pressed={!customStack && stackPreset === p.value}
                      onClick={() => { setStackPreset(p.value); setCustomStack(""); }}
                    >
                      {p.label}
                    </button>
                  ))}
                  <input
                    aria-label="Custom starting chips"
                    data-testid="input-custom-stack"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="Custom chips"
                    value={customStack}
                    onChange={(e) => setCustomStack(e.target.value.replace(/\D/g, "").slice(0, 7))}
                    className={`field h-9 w-28 flex-none rounded-full border-dashed px-3 py-0 text-sm ${customStack ? "border-lime/60 bg-lime/[0.08] text-lime" : ""}`}
                  />
                </div>
              </div>
              <div className="mt-4 border-t border-white/5 pt-3">
                <div className="flex items-center justify-between py-1">
                  <span className="lbl">Blind clock</span>
                  <span className="text-sm font-semibold text-muted-foreground">
                    {clockPreset === "off" ? "Off" : clockPreset === "custom" ? `${customLevels.length} custom levels` : CLOCK_PRESETS[clockPreset].label}
                  </span>
                </div>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  <button type="button" className="chip" data-testid="clock-off" aria-pressed={clockPreset === "off"} onClick={() => setClockPreset("off")}>Off</button>
                  {(["turbo", "standard", "deep"] as const).map((id) => (
                    <button key={id} type="button" className="chip" data-testid={`clock-${id}`} aria-pressed={clockPreset === id} onClick={() => setClockPreset(id)}>{CLOCK_PRESETS[id].label}</button>
                  ))}
                  <button type="button" className="chip" data-testid="clock-custom" aria-pressed={clockPreset === "custom"} onClick={() => { setClockPreset("custom"); setLevelsOpen(true); }}>Custom</button>
                </div>
                {clockPreset !== "off" && (
                  <button type="button" data-testid="button-setup-levels" onClick={() => setLevelsOpen(true)} className="mt-2.5 text-xs font-semibold text-violet">
                    Preview & edit levels (starts {formatBlindLevel((clockPreset === "custom" ? customLevels : CLOCK_PRESETS[clockPreset].levels)[0])}) →
                  </button>
                )}
              </div>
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
      <BankSheet open={bankOpen} onClose={() => setBankOpen(false)} names={picked.length ? picked : roster} current={bank} onPick={async (name) => setBank(name)} />
      {tournament && (
        <BlindLevelsSheet
          open={levelsOpen}
          onClose={() => setLevelsOpen(false)}
          levels={clockPreset === "custom" ? customLevels : CLOCK_PRESETS[clockPreset === "off" ? "standard" : clockPreset].levels}
          onSave={(levels) => {
            setCustomLevels(levels);
            setClockPreset("custom");
            setLevelsOpen(false);
          }}
        />
      )}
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

type Seat = { name: string; buyIns: number; cashOuts: number; cashedOut: boolean; entries: LiveActivityEntry[] };

function seatsOf(snapshot: LiveActivitySnapshot | undefined): Seat[] {
  if (!snapshot) return [];
  const entries = snapshot.entries.slice().sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  return snapshot.playerSummaries
    .map((row) => {
      const seatEntries = entries.filter((e) => samePerson(e.memberName, row.playerName));
      const cashedOut = row.cashOuts > 0 || seatEntries.some((e) => e.action === "cash_out");
      return { name: row.playerName, buyIns: row.buyIns, cashOuts: row.cashOuts, cashedOut, entries: seatEntries };
    })
    .filter((seat) => seat.buyIns > 0 || seat.cashOuts > 0 || seat.cashedOut)
    .sort((a, b) => (a.cashedOut ? 1 : 0) - (b.cashedOut ? 1 : 0) || a.name.localeCompare(b.name));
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
  const [stakesOpen, setStakesOpen] = useState(false);
  const [requestAction, setRequestAction] = useState<"buy_in" | "cash_out" | null>(null);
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
            {live.role?.stakes && (
              <span data-testid="badge-live-stakes" className="mb-1 rounded-full bg-lime/15 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-lime">{live.role.stakes}</span>
            )}
            <span className="text-[11px] font-bold tracking-[0.14em] text-[#B7C2A0]">ON THE TABLE</span>
            <span data-testid="text-live-total" className="disp num text-[34px] font-bold leading-tight">{money(totals.buyIns - totals.cashOuts > 0 ? totals.buyIns - totals.cashOuts : 0)}</span>
            <span className="text-xs text-[#B7C2A0]">
              {money(totals.buyIns)} in · {dayLabel(snapshot.sessionDate)}
              {live.role?.bankName ? ` · Bank: ${firstName(live.role.bankName)}` : ""}
            </span>
            {seats.length > 10 && <span className="mt-1 text-xs font-semibold text-[#B7C2A0]">{seats.filter((x) => !x.cashedOut).length} playing · {seats.filter((x) => x.cashedOut).length} out</span>}
          </div>
          {seats.length <= 10 && seats.map((seat, index) => (
            <button key={seat.name} type="button" onClick={() => canManage && setPlayer(seat.name)} className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center" style={seatPos(index, seats.length)}>
              <Avatar name={seat.name} size={38} dim={seat.cashedOut} ring={seat.cashedOut ? undefined : "#C8F560"} />
              <span className="mt-1 rounded-full bg-black/50 px-1.5 text-[10px] font-semibold">{firstName(seat.name)}</span>
            </button>
          ))}
        </div>

        {!canManage && (
          <Card className="mt-2 p-3.5 text-center" testId="card-member-request">
            <p className="text-sm text-muted-foreground">{host ? `${host} is hosting.` : "Someone else is hosting."} You're watching live.</p>
            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <button type="button" className="btn btn-s btn-sm" data-testid="button-request-buyin" onClick={() => setRequestAction("buy_in")}>Request buy-in</button>
              <button type="button" className="btn btn-s btn-sm" data-testid="button-request-cashout" onClick={() => setRequestAction("cash_out")}>Submit cash-out</button>
            </div>
          </Card>
        )}

        {canManage && (live.role?.requests?.length ?? 0) > 0 && (
          <Card className="mt-3 border-gold/40 p-3.5" testId="card-live-requests">
            <p className="lbl text-gold">Player requests ({live.role?.requests.length})</p>
            <div className="mt-2 grid gap-2">
              {live.role?.requests.map((req: LiveSessionRequest) => (
                <div key={req.id} data-testid={`request-${req.id}`} className="flex items-center gap-2 rounded-xl bg-white/[0.04] px-3 py-2">
                  <Avatar name={req.playerName} size={30} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{req.playerName}</p>
                    <p className="text-xs text-muted-foreground">{req.action === "buy_in" ? "Buy-in / rebuy" : "Cash-out"} · <span className="num font-semibold text-foreground">{money(req.amountCents / 100)}</span></p>
                  </div>
                  <button
                    type="button"
                    data-testid={`approve-request-${req.id}`}
                    disabled={busy}
                    onClick={() => void run(async () => {
                      const res = await accountApi.resolveLiveRequest(req.id, "approve");
                      live.set(res.snapshot);
                      await live.refetch();
                      toast(`Approved ${firstName(req.playerName)} ${money(req.amountCents / 100)}`);
                    })}
                    className="flex h-9 items-center gap-1 rounded-xl bg-lime/15 px-3 text-xs font-bold text-lime"
                  >
                    <Check className="h-3.5 w-3.5" />Approve
                  </button>
                  <button
                    type="button"
                    aria-label="Dismiss request"
                    data-testid={`dismiss-request-${req.id}`}
                    disabled={busy}
                    onClick={() => void run(async () => {
                      const res = await accountApi.resolveLiveRequest(req.id, "dismiss");
                      live.set(res.snapshot);
                      await live.refetch();
                    })}
                    className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/[0.06] text-muted-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </Card>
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
                <Avatar name={seat.name} size={38} dim={seat.cashedOut} />
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-semibold">{seat.name}</span>
                  <span className="num block text-xs text-muted-foreground">
                    in {money(seat.buyIns)}{seat.cashedOut ? ` · out ${money(seat.cashOuts)}` : seat.entries.filter((e) => e.action === "buy_in").length > 1 ? ` · ${seat.entries.filter((e) => e.action === "buy_in").length} buy-ins` : ""}
                  </span>
                </span>
              </button>
              {seat.cashedOut ? (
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
          {canManage && <MenuRow icon={SlidersHorizontal} label="Stakes / blinds" hint={live.role?.stakes || "Not set"} onClick={() => { setMenuOpen(false); setStakesOpen(true); }} testId="menu-live-stakes" />}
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
      <StakesSheet open={stakesOpen} onClose={() => setStakesOpen(false)} initial={live.role?.stakes ?? ""} onSave={(next) => accountApi.setLiveStakes(next).then(() => live.refetch())} />
      {requestAction && (
        <RequestActionSheet
          action={requestAction}
          defaultBuyIn={buyIn}
          playerName={club.me || "You"}
          onClose={() => setRequestAction(null)}
          onSubmit={async (amount) => {
            await accountApi.requestLiveAction({ action: requestAction, amount: round2(amount) });
            await live.refetch();
            toast("Sent to host for approval");
          }}
        />
      )}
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
  const hasValue = amount.trim() !== "" && Number.isFinite(value);
  const last = seat?.entries[seat.entries.length - 1];
  const act = (action: "buy_in" | "cash_out") =>
    run(async () => {
      if (action === "cash_out" ? !(hasValue && value >= 0) : !(hasValue && value > 0)) {
        throw new Error(action === "cash_out" ? "Enter what they cashed out with ($0 if busted)." : "Enter an amount.");
      }
      live.set(await createPokerLiveActivity({ action, amount: round2(value), attributedPlayer: name }));
      toast(`${firstName(name)} ${action === "buy_in" ? "bought in" : "cashed out"} ${money(value)}`);
      onClose();
    });
  if (counting) return <ChipCountSheet open name={name} onClose={() => setCounting(false)} onUse={(total) => { setAmount(String(total)); setCounting(false); }} />;
  return (
    <Sheet open onClose={onClose} title={name} avatar={name} line={seat ? `In ${money(seat.buyIns)}${seat.cashedOut ? ` · out ${money(seat.cashOuts)}` : " · playing"}` : ""} testId="sheet-player">
      <MoneyInput id="player-amount" label="Any amount" value={amount} onChange={setAmount} big testId="input-amount" autoFocus />
      <p className="mt-1.5 text-xs text-muted-foreground">Type the amount, then choose: cash out with it, or add it as a buy-in.</p>
      <div className="mt-2.5 flex gap-2">
        {[0, defaultBuyIn, defaultBuyIn * 2, ...(seat ? [round2(seat.buyIns)] : [])].filter((v, i, a) => v >= 0 && a.indexOf(v) === i).map((v) => (
          <button key={v} type="button" className="chip flex-1" onClick={() => setAmount(String(v))}>{money(v)}</button>
        ))}
        <button type="button" className="chip flex-1" onClick={() => setCounting(true)} data-testid="button-count-chips">Count chips</button>
      </div>
      <ErrorLine text={error} />
      <div className="mt-4 grid gap-2.5">
        <button type="button" className="btn btn-p" data-testid="button-cash-out" disabled={busy} onClick={() => void act("cash_out")}>Cash out{hasValue && value >= 0 ? ` with ${money(value)}` : ""}</button>
        <button type="button" className="btn btn-s" data-testid="button-add-buyin" disabled={busy} onClick={() => void act("buy_in")}>Add {hasValue && value > 0 ? money(value) : "a"} buy-in</button>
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

function StakesSheet({ open, onClose, initial, onSave }: { open: boolean; onClose: () => void; initial: string; onSave: (stakes: string | null) => Promise<unknown> }) {
  const [value, setValue] = useState(initial);
  const { busy, error, run } = useBusy();
  return (
    <Sheet open={open} onClose={onClose} title="Stakes / blinds" line="Shown on the table and saved with this game's results." testId="sheet-stakes">
      <div className="mt-3">
        <StakesField value={value} onChange={setValue} testId="input-edit-stakes" chipPrefix="edit-stakes" />
      </div>
      <ErrorLine text={error} />
      <div className="mt-4 grid gap-2.5">
        <button type="button" className="btn btn-p" data-testid="button-save-stakes" disabled={busy} onClick={() => void run(async () => { await onSave(value.trim() || null); onClose(); })}>{busy ? "Saving…" : "Save stakes"}</button>
        {initial && <button type="button" className="btn btn-s" disabled={busy} onClick={() => void run(async () => { await onSave(null); onClose(); })}>Clear stakes</button>}
      </div>
    </Sheet>
  );
}

function RequestActionSheet({ action, defaultBuyIn, playerName, onClose, onSubmit }: { action: "buy_in" | "cash_out"; defaultBuyIn: number; playerName: string; onClose: () => void; onSubmit: (amount: number) => Promise<void> }) {
  const [amount, setAmount] = useState(action === "buy_in" ? String(defaultBuyIn) : "");
  const [counting, setCounting] = useState(false);
  const { busy, error, run } = useBusy();
  const value = Number(amount);
  const hasValue = amount.trim() !== "" && Number.isFinite(value);
  if (counting) return <ChipCountSheet open name={playerName} onClose={() => setCounting(false)} onUse={(total) => { setAmount(String(total)); setCounting(false); }} />;
  return (
    <Sheet open onClose={onClose} title={action === "buy_in" ? "Request buy-in" : "Submit cash-out"} line="The host approves it in one tap." testId="sheet-member-request">
      <MoneyInput id="req-amount" label="Amount" value={amount} onChange={setAmount} big testId="input-request-amount" autoFocus />
      <div className="mt-2.5 flex gap-2">
        {[...(action === "cash_out" ? [0] : []), defaultBuyIn, defaultBuyIn * 2].filter((v, i, a) => v >= 0 && a.indexOf(v) === i).map((v) => (
          <button key={v} type="button" className="chip flex-1" onClick={() => setAmount(String(v))}>{money(v)}</button>
        ))}
        {action === "cash_out" && <button type="button" className="chip flex-1" onClick={() => setCounting(true)} data-testid="button-request-count-chips">Count chips</button>}
      </div>
      <ErrorLine text={error} />
      <button
        type="button"
        className="btn btn-p mt-4"
        data-testid="button-send-request"
        disabled={busy}
        onClick={() => void run(async () => {
          if (action === "cash_out" ? !(hasValue && value >= 0) : !(hasValue && value > 0)) {
            throw new Error(action === "cash_out" ? "Enter $0 or more." : "Enter an amount above zero.");
          }
          await onSubmit(round2(value));
          onClose();
        })}
      >
        {busy ? "Sending…" : action === "buy_in" ? "Send buy-in request" : "Send cash-out"}
      </button>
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
  const notOut = seats.filter((s) => !s.cashedOut);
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
      const hasValue = amount.trim() !== "" && Number.isFinite(value);
      if (action === "cash_out" ? !(hasValue && value >= 0) : !(hasValue && value > 0)) {
        throw new Error(action === "cash_out" ? "Enter $0 or more." : "Enter an amount above zero.");
      }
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
