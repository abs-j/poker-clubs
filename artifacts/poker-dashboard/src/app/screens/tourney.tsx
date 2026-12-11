// Tournaments. While one runs, the host's phone keeps it (busts, knockouts, re-entries and
// top-ups); at the end the results screen shows places, prizes and nets, and saves it to the club.
// The same results screen enters a finished tournament by hand or edits a saved one.
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Crown, MoreHorizontal, Plus, RotateCcw, Trash2, UserPlus } from "lucide-react";
import { accountApi } from "@/lib/account-api";
import { clubToday } from "@/lib/club-format";
import { useClub } from "../data";
import { dayLabel, errorText, firstName, money, netTone, ordinal, placeColor, plural, round2, samePerson } from "../format";
import { useNav } from "../nav";
import { Avatar, Card, ErrorLine, FooterBar, MoneyInput, NameSearch, PickGrid, SEARCH_FROM, SectionTitle, Seg, Sheet, Spinner, SubHeader, useBusy, useConfirm, useToast } from "../ui";
import { matchName } from "@/lib/regulars";
import { AddNameSheet } from "./record";

// ------------------------------------------------------------------ local state

export type LocalTourney = {
  date: string;
  title: string;
  buyIn: number;
  bounty: number;
  topUp: number;
  shares: { first: number; second: number; third: number };
  startedAt: string;
  players: Array<{ name: string; entries: number; knockouts: number; out: boolean; topUp: boolean; koBy: string | null }>;
  /** Names in the order they went out. */
  busts: string[];
};

const storeKey = (slug: string) => `poker-clubs:tournament:${slug || "club"}`;
export function loadTourney(slug: string): LocalTourney | null {
  try {
    const raw = window.localStorage.getItem(storeKey(slug));
    return raw ? (JSON.parse(raw) as LocalTourney) : null;
  } catch {
    return null;
  }
}
export function saveTourney(slug: string, value: LocalTourney | null) {
  try {
    if (value) window.localStorage.setItem(storeKey(slug), JSON.stringify(value));
    else window.localStorage.removeItem(storeKey(slug));
  } catch {
    // Private mode: the tournament lives for this visit only.
  }
}

// ------------------------------------------------------------------ the maths (same as the server's)

type Row = { name: string; entries: number; knockouts: number; topUp: boolean; freeEntry: boolean; payout: string; unplaced: boolean };
type Rules = { buyIn: number; bounty: number; topUp: number; shares: { first: number; second: number; third: number } };

export function workOut(rows: Row[], rules: Rules) {
  const invested = rows.map((r) => round2(Math.max(0, r.entries - (r.freeEntry ? 1 : 0)) * rules.buyIn + (r.topUp ? rules.topUp : 0)));
  const total = round2(invested.reduce((a, b) => a + b, 0));
  const bountyPool = round2(rows.reduce((sum, r) => sum + r.knockouts, 0) * rules.bounty);
  const pool = round2(Math.max(0, total - bountyPool));
  const placed = rows.map((r, index) => (r.unplaced ? null : rows.slice(0, index + 1).filter((x) => !x.unplaced).length));
  const anyPayout = rows.some((r) => r.payout.trim() !== "");
  const auto = new Map<number, number>();
  if (!anyPayout) {
    const weights = ([[1, rules.shares.first], [2, rules.shares.second], [3, rules.shares.third]] as Array<[number, number]>).filter(([place, w]) => w > 0 && placed.includes(place));
    const sum = weights.reduce((a, [, w]) => a + w, 0);
    let paid = 0;
    for (const [place, w] of weights) {
      const share = round2((pool * w) / sum);
      auto.set(place, share);
      paid += share;
    }
    if (weights.length) auto.set(weights[0][0], round2((auto.get(weights[0][0]) ?? 0) + pool - paid));
  }
  const results = rows.map((r, index) => {
    const prize = r.payout.trim() !== "" ? round2(Number(r.payout) || 0) : placed[index] ? auto.get(placed[index] as number) ?? 0 : 0;
    const bounties = round2(r.knockouts * rules.bounty);
    return { place: placed[index], prize, bounties, invested: invested[index], net: round2(prize + bounties - invested[index]) };
  });
  const paidOut = round2(results.reduce((sum, r) => sum + r.prize + r.bounties, 0));
  return { total, pool, bountyPool, results, paidOut, balanced: Math.abs(paidOut - total) < 0.01 };
}

function liveRows(t: LocalTourney): Row[] {
  const n = t.players.length;
  const place = new Map<string, number>();
  t.busts.forEach((name, k) => place.set(name, n - k));
  const still = t.players.filter((p) => !p.out);
  if (still.length === 1) place.set(still[0].name, 1);
  return t.players
    .map((p) => ({ name: p.name, entries: p.entries, knockouts: p.knockouts, topUp: p.topUp, freeEntry: false, payout: "", unplaced: !place.has(p.name), order: place.get(p.name) ?? 999 }))
    .sort((a, b) => a.order - b.order)
    .map(({ order: _order, ...row }) => row);
}

// ------------------------------------------------------------------ live tournament

export function TourneyScreen() {
  const club = useClub();
  const nav = useNav();
  const confirm = useConfirm();
  const toast = useToast();
  const slug = club.settings.slug;
  const [t, setT] = useState<LocalTourney | null>(() => loadTourney(slug));
  const [busting, setBusting] = useState<string | null>(null);
  const [find, setFind] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const update = (change: (draft: LocalTourney) => void) =>
    setT((current) => {
      if (!current) return current;
      const next = JSON.parse(JSON.stringify(current)) as LocalTourney;
      change(next);
      saveTourney(slug, next);
      return next;
    });

  if (!t) {
    return (
      <div className="screen-enter">
        <SubHeader title="Tournament" />
        <div className="px-4">
          <Card className="p-6 text-center">
            <p className="disp text-lg font-bold">No tournament running on this phone</p>
            <button type="button" className="btn btn-v mt-5" onClick={() => nav.replace({ name: "setup", kind: "tournament" })}>Start one</button>
          </Card>
        </div>
      </div>
    );
  }

  const calc = workOut(liveRows(t), t);
  const still = t.players.filter((p) => !p.out);
  const tops = t.players.filter((p) => p.topUp).length;
  const n = t.players.length;
  const lastBust = t.busts[t.busts.length - 1];
  const outRows = t.busts.map((name, k) => ({ name, place: n - k })).reverse();
  if (still.length === 1) outRows.unshift({ name: still[0].name, place: 1 });

  const bust = (by: string | null) => {
    if (!busting) return;
    update((d) => {
      const x = d.players.find((p) => p.name === busting);
      if (!x) return;
      x.out = true;
      x.koBy = by;
      d.busts.push(busting);
      if (by) {
        const k = d.players.find((p) => p.name === by);
        if (k) k.knockouts += 1;
      }
    });
    setBusting(null);
  };

  return (
    <div className="screen-enter">
      <SubHeader
        title={t.title || "Tournament"}
        right={<button type="button" aria-label="Tournament options" onClick={() => setMenuOpen(true)} className="flex h-11 w-11 items-center justify-center rounded-xl"><MoreHorizontal className="h-6 w-6" /></button>}
      />
      <div className="px-4">
        <Card className="relative overflow-hidden p-5 text-center" testId="card-prize-pool">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(155,140,255,0.18),transparent_70%)]" />
          <p className="relative text-[11px] font-bold tracking-[0.14em] text-violet">PRIZE POOL</p>
          <p data-testid="text-prize-pool" className="disp num relative text-[40px] font-bold leading-tight">{money(calc.pool)}</p>
          <p className="relative text-sm text-muted-foreground">
            {still.length > 1 ? `${still.length} of ${n} still in` : "We have a winner"}
            {t.bounty ? ` · ${money(t.bounty)} bounty` : ""}
            {tops ? ` · ${plural(tops, "top-up")}` : ""}
          </p>
          <div className="relative mt-3 flex justify-center gap-4 text-xs text-muted-foreground">
            <span>1st {t.shares.first}%</span>{t.shares.second > 0 && <span>2nd {t.shares.second}%</span>}{t.shares.third > 0 && <span>3rd {t.shares.third}%</span>}
          </div>
        </Card>

        {still.length > SEARCH_FROM && (
          <div className="mt-3"><NameSearch value={find} onChange={setFind} placeholder={`Find a player (${still.length} still in)`} testId="input-find-tourney" /></div>
        )}
        {still.length > 1 && (
          <div className="mt-3 grid gap-2" data-testid="list-still-in">
            {still.filter((p) => matchName(p.name, find)).map((p) => (
              <div key={p.name} className="card flex items-center gap-3 rounded-[18px] py-2.5 pl-3 pr-2.5">
                <Avatar name={p.name} size={38} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold">{p.name}</span>
                  <span className="block text-xs text-muted-foreground">{[p.entries > 1 ? `${p.entries} entries` : "1 entry", p.topUp ? "topped up" : null, p.knockouts ? `${p.knockouts} KO` : null].filter(Boolean).join(" · ")}</span>
                </span>
                {t.topUp > 0 && !p.topUp && (
                  <button type="button" data-testid={`topup-${p.name}`} onClick={() => { update((d) => { const x = d.players.find((y) => y.name === p.name); if (x) x.topUp = true; }); toast(`${firstName(p.name)} topped up ${money(t.topUp)}`, { label: "Undo", run: () => update((d) => { const x = d.players.find((y) => y.name === p.name); if (x) x.topUp = false; }) }); }} className="h-11 rounded-[13px] bg-violet/12 px-3 text-[13px] font-bold text-violet">
                    +{money(t.topUp)}
                  </button>
                )}
                <button type="button" data-testid={`bust-${p.name}`} onClick={() => setBusting(p.name)} className="h-11 rounded-[13px] bg-coral/12 px-[18px] text-sm font-bold text-coral">Out</button>
              </div>
            ))}
            <button type="button" onClick={() => setAddOpen(true)} className="flex min-h-[48px] items-center justify-center gap-2 rounded-[18px] border-[1.5px] border-dashed border-violet/40 text-sm font-bold text-violet"><UserPlus className="h-4 w-4" />Add a late entry</button>
          </div>
        )}

        {outRows.length > 0 && (
          <>
            <SectionTitle>Finished</SectionTitle>
            <Card className="overflow-hidden py-1">
              {outRows.map((row) => {
                const p = t.players.find((x) => x.name === row.name);
                return (
                  <div key={row.name} className="row-item">
                    <span className="disp num w-9 text-sm font-bold" style={{ color: placeColor(row.place) }}>{ordinal(row.place)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px]">{row.name}</span>
                      <span className="block text-xs text-muted-foreground">{p?.koBy ? `out to ${firstName(p.koBy)}` : row.place === 1 ? "winner" : "out"}{p?.knockouts ? ` · ${p.knockouts} KO` : ""}</span>
                    </span>
                    {row.place !== 1 && still.length > 1 && (
                      <button type="button" className="h-10 rounded-xl bg-[#1E212B] px-2.5 text-[13px] font-semibold" onClick={() => { update((d) => { const x = d.players.find((y) => y.name === row.name); if (x) { x.out = false; x.entries += 1; } d.busts = d.busts.filter((b) => b !== row.name); }); toast(`${firstName(row.name)} re-entered`); }}>Re-enter</button>
                    )}
                    {row.name === lastBust && row.place !== 1 && (
                      <button type="button" aria-label="Undo the last knockout" className="flex h-10 items-center gap-1 px-2 text-[13px] font-semibold text-muted-foreground" onClick={() => update((d) => {
                        const name = d.busts.pop();
                        const x = d.players.find((y) => y.name === name);
                        if (!x) return;
                        x.out = false;
                        if (x.koBy) { const k = d.players.find((y) => y.name === x.koBy); if (k) k.knockouts -= 1; x.koBy = null; }
                      })}><RotateCcw className="h-3.5 w-3.5" />Undo</button>
                    )}
                  </div>
                );
              })}
            </Card>
          </>
        )}
      </div>
      <FooterBar>
        <button type="button" className="btn btn-v" data-testid="button-tourney-results" disabled={still.length > 1} onClick={() => nav.push({ name: "tourneyResult" })}>
          {still.length > 1 ? `${still.length} players left` : "See results and save"}
        </button>
      </FooterBar>

      <Sheet open={!!busting} onClose={() => setBusting(null)} title={busting ? `${firstName(busting)} is out` : ""} avatar={busting ?? undefined} line={t.bounty ? `Who knocked them out? They collect the ${money(t.bounty)} bounty.` : "Who knocked them out? (optional)"} testId="sheet-bust">
        <div className="mt-4"><PickGrid names={still.filter((p) => p.name !== busting).map((p) => p.name)} onPick={(name) => bust(name)} testPrefix="ko" searchPlaceholder="Who knocked them out?" /></div>
        <button type="button" className="btn btn-s mt-4" onClick={() => bust(null)}>{t.bounty ? "Nobody (no bounty paid)" : "Skip"}</button>
      </Sheet>
      <AddNameSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Late entry"
        line={`They buy in for ${money(t.buyIn)}.`}
        suggestions={club.rosterByPlay.filter((name) => !t.players.some((p) => samePerson(p.name, name)))}
        onAdd={(name) => {
          setAddOpen(false);
          if (t.players.some((p) => samePerson(p.name, name))) return;
          update((d) => { d.players.push({ name, entries: 1, knockouts: 0, out: false, topUp: false, koBy: null }); });
          toast(`${firstName(name)} is in`);
        }}
      />
      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title="Tournament" line={`${dayLabel(t.date)} · ${money(t.buyIn)} buy-in`}>
        <p className="mt-3 text-sm text-muted-foreground">It's kept on this phone until you save the results.</p>
        <button type="button" className="btn btn-d mt-4" onClick={() => { setMenuOpen(false); confirm({ title: "Discard this tournament?", line: "Nothing from it is saved.", action: "Discard", run: () => { saveTourney(slug, null); toast("Tournament discarded"); nav.goTab("record"); } }); }}>
          <Trash2 className="h-5 w-5" />Discard tournament
        </button>
      </Sheet>
    </div>
  );
}

// ------------------------------------------------------------------ results: live, by hand, or editing

type Draft = {
  date: string;
  title: string;
  buyIn: string;
  bounty: string;
  topUp: string;
  shares: { first: number; second: number; third: number };
  rows: Row[];
  keep: { venue: string | null; notes: string | null; startingStack: number; winnerKeepsBounty: boolean };
};

const SPLIT_PRESETS = [
  { id: "top3", label: "Top 3", shares: { first: 50, second: 30, third: 20 } },
  { id: "top2", label: "Top 2", shares: { first: 65, second: 35, third: 0 } },
  { id: "winner", label: "Winner", shares: { first: 100, second: 0, third: 0 } },
];

export function TourneyResultScreen({ tournamentId }: { tournamentId?: number }) {
  const club = useClub();
  const nav = useNav();
  const toast = useToast();
  const { busy, error, run } = useBusy();
  const slug = club.settings.slug;
  const local = tournamentId === undefined ? loadTourney(slug) : null;
  const saved = useQuery({ queryKey: ["tournament", tournamentId], queryFn: () => accountApi.getTournament(tournamentId as number), enabled: tournamentId !== undefined });
  const [draft, setDraft] = useState<Draft | null>(() =>
    local
      ? { date: local.date, title: local.title, buyIn: String(local.buyIn), bounty: String(local.bounty), topUp: String(local.topUp), shares: local.shares, rows: liveRows(local), keep: { venue: null, notes: null, startingStack: 0, winnerKeepsBounty: false } }
      : tournamentId === undefined
        ? { date: clubToday(), title: "", buyIn: "20", bounty: "0", topUp: "0", shares: SPLIT_PRESETS[0].shares, rows: [], keep: { venue: null, notes: null, startingStack: 0, winnerKeepsBounty: false } }
        : null,
  );
  const [editRow, setEditRow] = useState<number | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  useEffect(() => {
    const t = saved.data;
    if (!t || draft) return;
    const ordered = t.players.slice().sort((a, b) => (a.finishPlace ?? 999) - (b.finishPlace ?? 999));
    setDraft({
      date: t.date,
      title: t.title,
      buyIn: String(t.buyIn),
      bounty: String(t.bounty),
      topUp: String(t.topUp),
      shares: t.shares,
      rows: ordered.map((p) => ({ name: p.name, entries: p.entries, knockouts: p.knockouts, topUp: p.topUp, freeEntry: p.freeEntry, payout: p.payout === null ? "" : String(p.payout), unplaced: p.finishPlace === null })),
      keep: { venue: t.venue, notes: t.notes, startingStack: t.startingStack, winnerKeepsBounty: t.winnerKeepsBounty },
    });
  }, [saved.data, draft]);

  const rules = useMemo<Rules | null>(() => (draft ? { buyIn: Number(draft.buyIn) || 0, bounty: Number(draft.bounty) || 0, topUp: Number(draft.topUp) || 0, shares: draft.shares } : null), [draft]);
  if (!draft || !rules) return <><SubHeader title="Tournament" />{saved.isError ? <div className="px-4"><ErrorLine text={errorText(saved.error)} /></div> : <Spinner />}</>;
  const calc = workOut(draft.rows, rules);
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  const setRow = (index: number, patch: Partial<Row>) => set({ rows: draft.rows.map((r, i) => (i === index ? { ...r, ...patch } : r)) });
  const move = (index: number, by: number) => {
    const rows = draft.rows.slice();
    const target = index + by;
    if (target < 0 || target >= rows.length) return;
    [rows[index], rows[target]] = [rows[target], rows[index]];
    rows[index] = { ...rows[index], unplaced: false };
    rows[target] = { ...rows[target], unplaced: false };
    set({ rows });
  };
  const preset = SPLIT_PRESETS.find((p) => p.shares.first === draft.shares.first && p.shares.second === draft.shares.second && p.shares.third === draft.shares.third)?.id ?? "custom";
  const editing = tournamentId !== undefined;

  const save = () =>
    run(async () => {
      if (draft.rows.length < 2) throw new Error("Add at least two players.");
      const body = {
        date: draft.date,
        title: draft.title.trim(),
        venue: draft.keep.venue,
        notes: draft.keep.notes,
        buyIn: rules.buyIn,
        topUp: rules.topUp,
        bounty: rules.bounty,
        startingStack: draft.keep.startingStack,
        winnerKeepsBounty: draft.keep.winnerKeepsBounty,
        shares: draft.shares,
        players: draft.rows.map((r, index) => ({
          name: r.name,
          finishPlace: calc.results[index].place,
          entries: r.entries,
          topUp: r.topUp,
          freeEntry: r.freeEntry,
          knockouts: r.knockouts,
          payout: r.payout.trim() === "" ? null : Number(r.payout),
        })),
      };
      if (editing) await accountApi.updateTournament(tournamentId as number, body);
      else await accountApi.recordTournament(body as never);
      if (local) saveTourney(slug, null);
      await club.refresh();
      toast(editing ? "Tournament updated" : "Tournament saved");
      if (editing) nav.back();
      else nav.goTab("games");
    });

  const row = editRow !== null ? draft.rows[editRow] : null;

  return (
    <div className="screen-enter">
      <SubHeader title={editing ? "Edit tournament" : local ? "Results" : "Finished tournament"} />
      <div className="px-4">
        <Card className={`flex items-center gap-3 p-4 ${calc.balanced ? "" : "border-coral/40"}`} testId="card-tourney-check">
          <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${calc.balanced ? "bg-violet/15 text-violet" : "bg-coral/15 text-coral"}`}><Crown className="h-5 w-5" /></span>
          <span className="flex-1">
            <span className="block text-[15px] font-bold">{calc.balanced ? "Prizes add up" : `Paying ${money(calc.paidOut)} of ${money(calc.total)}`}</span>
            <span className="block text-xs text-muted-foreground">Collected {money(calc.total)} · prizes {money(calc.pool)}{calc.bountyPool ? ` · bounties ${money(calc.bountyPool)}` : ""}</span>
          </span>
        </Card>

        <Card className="mt-3 px-4 pb-4 pt-1">
          <label className="flabel" htmlFor="tr-title">Name</label>
          <input id="tr-title" className="field" value={draft.title} maxLength={80} onChange={(e) => set({ title: e.target.value })} placeholder="Tournament" />
          <div className="grid grid-cols-2 gap-2">
            <div><label className="flabel" htmlFor="tr-date">Date</label><input id="tr-date" type="date" className="field" value={draft.date} onChange={(e) => set({ date: e.target.value })} /></div>
            <div><MoneyInput id="tr-buyin" label="Buy-in" value={draft.buyIn} onChange={(v) => set({ buyIn: v })} /></div>
            <div><MoneyInput id="tr-bounty" label="Bounty per KO" value={draft.bounty} onChange={(v) => set({ bounty: v })} /></div>
            <div><MoneyInput id="tr-topup" label="Top-up" value={draft.topUp} onChange={(v) => set({ topUp: v })} testId="input-topup" /></div>
          </div>
          <p className="flabel">Prizes go to</p>
          <Seg value={preset} onChange={(id) => { const p = SPLIT_PRESETS.find((x) => x.id === id); if (p) set({ shares: p.shares }); }} label="Prize split" options={[...SPLIT_PRESETS.map((p) => ({ id: p.id, label: p.label })), ...(preset === "custom" ? [{ id: "custom", label: `${draft.shares.first}/${draft.shares.second}/${draft.shares.third}` }] : [])]} />
        </Card>

        <SectionTitle right={<span className="text-xs text-muted-foreground">Tap a player to change them</span>}>Places</SectionTitle>
        <Card className="overflow-hidden py-1" testId="list-tourney-results">
          {draft.rows.length === 0 && <p className="p-4 text-sm text-muted-foreground">Add players in the order they finished, winner first.</p>}
          {draft.rows.map((r, index) => {
            const res = calc.results[index];
            return (
              <button type="button" key={r.name} className="row-item" onClick={() => setEditRow(index)} data-testid={`result-${r.name}`}>
                <span className="disp num w-9 text-sm font-bold" style={{ color: placeColor(res.place) }}>{res.place ? ordinal(res.place) : "–"}</span>
                <Avatar name={r.name} size={34} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold">{r.name}</span>
                  <span className="block text-xs text-muted-foreground">{[res.prize ? `prize ${money(res.prize)}` : null, r.knockouts ? `${r.knockouts} KO` : null, r.entries > 1 ? `${r.entries} entries` : null, r.topUp ? "top-up" : null, r.freeEntry ? "free entry" : null].filter(Boolean).join(" · ") || `in ${money(res.invested)}`}</span>
                </span>
                <span className={`disp num font-bold ${netTone(res.net)}`}>{money(res.net, true)}</span>
              </button>
            );
          })}
        </Card>
        <button type="button" onClick={() => setAddOpen(true)} className="mt-2.5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[18px] border-[1.5px] border-dashed border-violet/40 text-sm font-bold text-violet"><Plus className="h-4 w-4" />Add a player</button>
        <ErrorLine text={error} />
      </div>
      <FooterBar>
        <button type="button" className="btn btn-v" data-testid="button-save-tourney" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : editing ? "Save changes" : "Save tournament"}</button>
      </FooterBar>

      {row && editRow !== null && (
        <Sheet open onClose={() => setEditRow(null)} title={row.name} avatar={row.name} line={calc.results[editRow].place ? `${ordinal(calc.results[editRow].place as number)} place` : "No place recorded"} testId="sheet-result-row">
          {[
            { label: "Entries", value: row.entries, min: 1, key: "entries" as const },
            { label: "Knockouts", value: row.knockouts, min: 0, key: "knockouts" as const },
          ].map((field) => (
            <div key={field.key} className="mt-4 flex items-center justify-between">
              <span className="text-[15px] font-semibold">{field.label}</span>
              <span className="flex items-center gap-2">
                <button type="button" aria-label={`Fewer ${field.label.toLowerCase()}`} className="h-11 w-11 rounded-xl bg-[#1E212B] text-xl font-semibold" onClick={() => setRow(editRow, { [field.key]: Math.max(field.min, field.value - 1) })}>−</button>
                <span className="disp num w-8 text-center text-xl font-bold">{field.value}</span>
                <button type="button" aria-label={`More ${field.label.toLowerCase()}`} className="h-11 w-11 rounded-xl bg-[#1E212B] text-xl font-semibold" onClick={() => setRow(editRow, { [field.key]: field.value + 1 })}>+</button>
              </span>
            </div>
          ))}
          {rules.topUp > 0 && (
            <button type="button" role="switch" aria-checked={row.topUp} data-testid="toggle-row-topup" onClick={() => setRow(editRow, { topUp: !row.topUp })} className="mt-4 flex w-full items-center justify-between">
              <span className="text-[15px] font-semibold">Took the {money(rules.topUp)} top-up</span>
              <span className={`flex h-7 w-12 items-center rounded-full p-1 transition-colors ${row.topUp ? "bg-violet" : "bg-[#2A2E38]"}`}><span className={`h-5 w-5 rounded-full bg-white transition-transform ${row.topUp ? "translate-x-5" : ""}`} /></span>
            </button>
          )}
          <MoneyInput id="row-payout" label="Prize (leave blank to use the split)" value={row.payout} onChange={(v) => setRow(editRow, { payout: v })} />
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button type="button" className="btn btn-s btn-sm w-full" disabled={editRow === 0} onClick={() => { move(editRow, -1); setEditRow(editRow - 1); }}><ArrowUp className="h-4 w-4" />Up a place</button>
            <button type="button" className="btn btn-s btn-sm w-full" disabled={editRow === draft.rows.length - 1} onClick={() => { move(editRow, 1); setEditRow(editRow + 1); }}><ArrowDown className="h-4 w-4" />Down a place</button>
          </div>
          <button type="button" className="btn btn-d mt-2.5" onClick={() => { set({ rows: draft.rows.filter((_, i) => i !== editRow) }); setEditRow(null); }}>Remove {firstName(row.name)}</button>
          <button type="button" className="btn btn-p mt-2.5" onClick={() => setEditRow(null)}>Done</button>
        </Sheet>
      )}
      <AddNameSheet
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add a player"
        line="Added in the next place down."
        suggestions={club.rosterByPlay.filter((name) => !draft.rows.some((r) => samePerson(r.name, name)))}
        onAdd={(name) => {
          setAddOpen(false);
          if (draft.rows.some((r) => samePerson(r.name, name))) return;
          set({ rows: [...draft.rows, { name, entries: 1, knockouts: 0, topUp: false, freeEntry: false, payout: "", unplaced: false }] });
        }}
      />
    </div>
  );
}
