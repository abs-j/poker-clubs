// Games: every night, newest first, grouped by month. A game opens its results, who still has
// to settle up, a note, and edit or delete for those allowed.
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Coins, Crown, MoreHorizontal, NotebookPen, Pencil, RotateCcw, Search, Share2, SlidersHorizontal, Trash2, X } from "lucide-react";
import { resultsText, settleTransfers } from "@/lib/insights";
import { accountApi, type NightSettlement } from "@/lib/account-api";
import { SETTLE_KEY, TOOLS_KEY, useClub, type Game } from "../data";
import { dayLabel, dayNum, dowShort, errorText, firstName, money, monthTitle, nameKey, netColor, netTone, ordinal, placeColor, plural, samePerson } from "../format";
import { useNav } from "../nav";
import { Avatar, Card, Empty, ErrorLine, FaceStack, PickGrid, SectionTitle, Seg, Sheet, Spinner, StakesField, SubHeader, TabHeader, useConfirm, useToast } from "../ui";

type Filter = "all" | "cash" | "tournament";
const NOTES_KEY = ["night-notes"];

export function GamesScreen() {
  const club = useClub();
  const nav = useNav();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const needle = nameKey(query.trim());
  // With a search, show only games someone matching played, and their result on each card.
  const focusIn = (game: Game) => (needle ? game.players.find((p) => nameKey(p.name).includes(needle))?.name : undefined);
  const settle = useQuery({ queryKey: SETTLE_KEY, queryFn: () => accountApi.settleUp(), staleTime: 30_000 });
  const notes = useQuery({ queryKey: NOTES_KEY, queryFn: () => accountApi.nightNotes(), staleTime: 60_000 });
  const unsettled = useMemo(() => new Map((settle.data?.nights ?? []).filter((n) => n.unsettled > 0 && n.state !== "none").map((n) => [n.nightId, n.unsettled])), [settle.data]);

  const shown = club.games.filter((game) => (filter === "all" || game.kind === filter) && (!needle || !!focusIn(game)));
  const groups = useMemo(() => {
    const out: Array<{ month: string; games: Game[] }> = [];
    for (const game of shown) {
      const last = out[out.length - 1];
      if (last?.month === game.month) last.games.push(game);
      else out.push({ month: game.month, games: [game] });
    }
    return out;
  }, [shown]);
  const matched = needle ? shown.flatMap((g) => g.players.filter((p) => nameKey(p.name).includes(needle))) : [];
  const matchedNet = matched.reduce((sum, p) => sum + p.net, 0);

  return (
    <div className="tab-safe screen-enter">
      <TabHeader title="Games" club={club.title} />
      <div className="px-4">
        <Seg value={filter} onChange={setFilter} label="Show" options={[{ id: "all", label: "All" }, { id: "cash", label: "Cash" }, { id: "tournament", label: "Tournaments" }]} />
        <label className="relative mt-3 block">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5C6270]" />
          <input
            className="field !pl-10 !pr-10"
            data-testid="input-player-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find games by player"
            aria-label="Find games by player"
            list="games-players"
          />
          {query && (
            <button type="button" aria-label="Clear search" onClick={() => setQuery("")} className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground">
              <X className="h-4 w-4" />
            </button>
          )}
          <datalist id="games-players">{club.allTime.map((row) => <option key={row.name} value={row.name} />)}</datalist>
        </label>
        {needle && shown.length > 0 && (
          <p className="mt-2 px-1 text-[13px] text-muted-foreground" data-testid="text-search-summary">
            {plural(shown.length, "game")} · <span className={netTone(matchedNet)}>{money(matchedNet, true)}</span> across them
          </p>
        )}
        {needle && shown.length === 0 && (
          <div className="mt-4"><Empty title="No games found" body={`Nobody matching "${query.trim()}" played a game here.`} /></div>
        )}
        {!needle && shown.length === 0 && (
          <div className="mt-4">
            <Empty title="Nothing here yet" body={filter === "tournament" ? "Tournaments you record show up here." : "Every game you record shows up here, newest first."} action={<button type="button" className="btn btn-p" onClick={() => nav.goTab("record")}>Record a game</button>} />
          </div>
        )}
        {groups.map((group) => (
          <section key={group.month}>
            <div className="flex items-baseline justify-between px-1 pb-2.5 pt-6">
              <h2 className="disp text-lg font-bold">{monthTitle(group.month)}</h2>
              <span className="text-[13px] text-muted-foreground">{plural(group.games.length, "game")} · {money(group.games.reduce((sum, g) => sum + g.pot, 0))}</span>
            </div>
            <div className="grid gap-2.5">
              {group.games.map((game) => (
                <GameCard
                  key={game.key}
                  game={game}
                  me={focusIn(game) ?? club.me}
                  self={club.me}
                  unsettled={game.nightId ? unsettled.get(game.nightId) ?? 0 : 0}
                  stakes={game.kind === "cash" && game.sessionNumber !== null ? notes.data?.stakes?.[String(game.sessionNumber)] ?? null : null}
                  onOpen={() => nav.push({ name: "game", id: game.key })}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

function GameCard({ game, me, self, unsettled, stakes, onOpen }: { game: Game; me: string; self: string; unsettled: number; stakes: string | null; onOpen: () => void }) {
  const tournament = game.kind === "tournament";
  const top = game.players[0];
  const mine = game.players.find((p) => samePerson(p.name, me));
  const spread = game.players.reduce((sum, p) => sum + Math.abs(p.net), 0) || 1;
  return (
    <button type="button" onClick={onOpen} data-testid={`game-${game.key}`} className="card w-full p-3.5 text-left">
      <div className="flex items-center gap-3">
        <span className="flex h-[50px] w-[46px] flex-none flex-col items-center justify-center rounded-[14px]" style={{ background: tournament ? "rgba(155,140,255,0.14)" : "rgba(200,245,96,0.1)" }}>
          <span className="text-[10px] font-bold" style={{ color: tournament ? "#9B8CFF" : "#C8F560" }}>{dowShort(game.date)}</span>
          <span className="disp num text-xl font-bold leading-none">{dayNum(game.date)}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-base font-semibold">{tournament ? game.title : "Cash game"}</span>
            {!tournament && stakes && <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[11px] font-semibold text-foreground">{stakes}</span>}
            {unsettled > 0 && <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[11px] font-bold text-gold">{unsettled} to settle</span>}
          </span>
          <span className="mt-1.5 flex items-center">
            <FaceStack names={game.players.map((p) => p.name)} size={22} />
            <span className="ml-3 text-xs text-muted-foreground">{plural(game.players.length, "player")} · {money(game.pot)}</span>
          </span>
        </span>
        <span className="text-right">
          <span className="block text-xs text-muted-foreground">{mine ? (samePerson(mine.name, self) ? "You" : firstName(mine.name)) : tournament ? "Winner" : "Top"}</span>
          <span className={`disp num block text-[15px] font-bold ${netTone((mine ?? top)?.net ?? 0)}`}>{mine ? money(mine.net, true) : top ? firstName(top.name) : "–"}</span>
        </span>
      </div>
      <span className="mt-3 flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
        {game.players.map((p) => <span key={p.name} style={{ flex: Math.max(Math.abs(p.net), spread * 0.02), background: netColor(p.net), opacity: p.net === 0 ? 0.4 : 0.85 }} />)}
      </span>
    </button>
  );
}

// ------------------------------------------------------------------ detail

export function GameScreen({ id }: { id: string }) {
  const club = useClub();
  const nav = useNav();
  const confirm = useConfirm();
  const toast = useToast();
  const client = useQueryClient();
  const [menuOpen, setMenuOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [stakesOpen, setStakesOpen] = useState(false);
  const game = club.games.find((g) => g.key === id);
  const notes = useQuery({ queryKey: NOTES_KEY, queryFn: () => accountApi.nightNotes(), staleTime: 60_000, enabled: game?.kind === "cash" });
  const tools = useQuery({ queryKey: TOOLS_KEY, queryFn: () => accountApi.gameTools(), staleTime: 60_000 });

  if (!game) {
    return (
      <div>
        <SubHeader title="Game" />
        <div className="px-4"><Empty title="This game is gone" body="It may have been deleted or edited into another night." /></div>
      </div>
    );
  }
  const tournament = game.kind === "tournament";
  const note = tournament ? game.event?.notes ?? "" : game.sessionNumber !== null ? notes.data?.notes[String(game.sessionNumber)] ?? "" : "";
  const stakes = !tournament && game.sessionNumber !== null ? notes.data?.stakes?.[String(game.sessionNumber)] ?? "" : "";
  const winner = tournament ? game.players.find((p) => p.place === 1) ?? game.players[0] : game.players[0];
  const maxAbs = Math.max(1, ...game.players.map((p) => Math.abs(p.net)));
  const canEdit = club.isAdmin || (!tournament && !!game.nightId);
  const canDelete = club.isAdmin && (tournament ? game.tournamentId !== null : game.nightId !== null);
  // Only the latest game closed at the table can be reopened, by its host or an admin.
  const canReopen = !tournament && !club.live.open && tools.data?.canReopen === true && tools.data.reopenSessionNumber === game.sessionNumber;

  const remove = () =>
    confirm({
      title: "Delete this game?",
      line: `${tournament ? game.title : "Cash game"} on ${dayLabel(game.date)} comes off the standings for everyone.`,
      action: "Delete game",
      run: async () => {
        if (tournament && game.tournamentId !== null) await accountApi.deleteTournament(game.tournamentId);
        else if (game.nightId !== null) await accountApi.deleteNight(game.nightId);
        await club.refresh();
        toast("Game deleted");
        nav.back();
      },
    });

  return (
    <div className="screen-enter pb-12">
      <SubHeader
        title={dayLabel(game.date)}
        right={(canEdit || canDelete || canReopen || club.isAdmin) && (
          <button type="button" aria-label="Game options" data-testid="button-game-menu" onClick={() => setMenuOpen(true)} className="flex h-11 w-11 items-center justify-center rounded-xl">
            <MoreHorizontal className="h-6 w-6" />
          </button>
        )}
      />
      <div className="px-4">
        <Card className="p-5" testId="card-game-head">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="lbl" style={{ color: tournament ? "#9B8CFF" : "#C8F560" }}>{tournament ? "Tournament" : "Cash game"}</p>
              <h2 data-testid="text-game-title" className="disp mt-1 truncate text-[26px] font-bold">{tournament ? game.title : dayLabel(game.date)}</h2>
              <p className="text-sm text-muted-foreground">
                {plural(game.players.length, "player")}
                {!tournament && stakes ? <> · <span data-testid="text-game-stakes" className="font-semibold text-foreground">{stakes}</span></> : null}
                {tournament && game.event ? ` · ${money(game.event.buyIn)} buy-in${game.event.bounty ? ` · ${money(game.event.bounty)} bounty` : ""}${game.event.topUp ? ` · ${money(game.event.topUp)} top-up` : ""}` : ""}
              </p>
            </div>
            <div className="text-right">
              <p className="disp num text-[26px] font-bold">{money(game.pot)}</p>
              <p className="text-xs text-muted-foreground">{tournament ? "prize pool" : "on the table"}</p>
            </div>
          </div>
          {winner && winner.net > 0 && (
            <div className="mt-4 flex items-center gap-3 rounded-2xl bg-gold/10 p-3">
              <Avatar name={winner.name} size={44} ring="#FFC560" />
              <span className="flex-1">
                <span className="flex items-center gap-1 text-xs font-bold tracking-wide text-gold"><Crown className="h-3.5 w-3.5" />{tournament ? "WINNER" : "BIGGEST WIN"}</span>
                <span className="block text-[17px] font-bold">{winner.name}</span>
              </span>
              <span className="disp num text-lg font-bold text-lime">{money(winner.net, true)}</span>
            </div>
          )}
        </Card>

        <ShareResults game={game} stakes={stakes || null} />

        <SectionTitle>Results</SectionTitle>
        <Card className="overflow-hidden py-1" testId="list-results">
          {game.players.map((p, index) => (
            <button type="button" key={p.name} className="row-item" onClick={() => nav.push({ name: "profile", player: p.name })}>
              <span className="disp num w-7 text-center text-sm font-bold" style={{ color: placeColor(tournament ? p.place : index + 1) }}>{tournament ? (p.place ? ordinal(p.place) : "–") : index + 1}</span>
              <Avatar name={p.name} size={34} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold">{p.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {tournament
                    ? [p.entries > 1 ? `${p.entries} entries` : null, p.topUp ? "top-up" : null, p.knockouts ? `${p.knockouts} KO` : null, p.cashOut ? `won ${money(p.cashOut)}` : null].filter(Boolean).join(" · ") || `in ${money(p.buyIn)}`
                    : `in ${money(p.buyIn)} · out ${money(p.cashOut)}`}
                </span>
              </span>
              <span className="relative hidden h-4 w-16 sm:block" aria-hidden="true">
                <span className="absolute inset-y-0 left-1/2 w-px bg-white/10" />
                <span className="absolute top-0.5 h-3 rounded" style={{ background: netColor(p.net), width: `${(Math.abs(p.net) / maxAbs) * 50}%`, left: p.net >= 0 ? "50%" : `${50 - (Math.abs(p.net) / maxAbs) * 50}%` }} />
              </span>
              <span className={`disp num w-20 text-right font-bold ${netTone(p.net)}`}>{money(p.net, true)}</span>
            </button>
          ))}
        </Card>

        {!tournament && game.nightId !== null && <SettlePanel nightId={game.nightId} />}

        <SectionTitle right={club.isAdmin && !tournament && game.nightId !== null ? <button type="button" className="text-sm font-semibold text-lime" onClick={() => setNoteOpen(true)} data-testid="button-edit-note">{note ? "Edit" : "Add"}</button> : undefined}>Note</SectionTitle>
        <Card className="p-4">
          <p data-testid="text-game-note" className={`whitespace-pre-wrap text-sm leading-6 ${note ? "" : "text-muted-foreground"}`}>{note || "No note for this game."}</p>
        </Card>
      </div>

      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title="This game" line={`${tournament ? game.title : "Cash game"} · ${dayLabel(game.date)}`}>
        <div className="mt-4 grid gap-2.5">
          {canEdit && (
            <button type="button" className="btn btn-s" data-testid="button-edit-game" onClick={() => { setMenuOpen(false); nav.push(tournament ? { name: "tourneyResult", tournamentId: game.tournamentId ?? undefined } : { name: "notes", nightId: game.nightId ?? undefined }); }}>
              <Pencil className="h-5 w-5" />Edit results
            </button>
          )}
          {canReopen && (
            <button
              type="button"
              className="btn btn-s"
              data-testid="button-reopen-game"
              onClick={() => {
                setMenuOpen(false);
                confirm({
                  title: "Reopen this game?",
                  line: "It comes off the standings and goes back to the live table, so you can carry on or fix it. Finish it again to save it.",
                  action: "Reopen",
                  danger: false,
                  run: async () => {
                    await accountApi.reopenLiveSession();
                    await club.refresh();
                    nav.goTab("record", { name: "live" });
                  },
                });
              }}
            >
              <RotateCcw className="h-5 w-5" />Reopen at the table
            </button>
          )}
          {canEdit && !tournament && game.nightId !== null && (
            <button type="button" className="btn btn-s" data-testid="button-edit-game-stakes" onClick={() => { setMenuOpen(false); setStakesOpen(true); }}><SlidersHorizontal className="h-5 w-5" />{stakes ? `Stakes (${stakes})` : "Set stakes"}</button>
          )}
          {club.isAdmin && !tournament && game.nightId !== null && (
            <button type="button" className="btn btn-s" onClick={() => { setMenuOpen(false); setNoteOpen(true); }}><NotebookPen className="h-5 w-5" />{note ? "Edit the note" : "Add a note"}</button>
          )}
          {canDelete && (
            <button type="button" className="btn btn-d" data-testid="button-delete-game" onClick={() => { setMenuOpen(false); remove(); }}><Trash2 className="h-5 w-5" />Delete game</button>
          )}
        </div>
      </Sheet>
      {game.nightId !== null && (
        <>
          <NoteSheet
            open={noteOpen}
            initial={note}
            onClose={() => setNoteOpen(false)}
            onSave={async (text) => {
              await accountApi.setNightNote(game.nightId as number, text);
              await client.invalidateQueries({ queryKey: NOTES_KEY });
              toast("Note saved");
            }}
          />
          <GameStakesSheet
            open={stakesOpen}
            initial={stakes}
            onClose={() => setStakesOpen(false)}
            onSave={async (next) => {
              await accountApi.setNightStakes(game.nightId as number, next);
              await client.invalidateQueries({ queryKey: NOTES_KEY });
              toast(next ? `Stakes set to ${next}` : "Stakes cleared");
            }}
          />
        </>
      )}
    </div>
  );
}

/** Results and who pays whom as one message for the group chat (or copied when sharing isn't available). */
function ShareResults({ game, stakes }: { game: Game; stakes: string | null }) {
  const club = useClub();
  const toast = useToast();
  const settlement = useQuery({ queryKey: ["settlement", game.nightId], queryFn: () => accountApi.nightSettlement(game.nightId as number), enabled: game.nightId !== null });
  const share = async () => {
    const data = settlement.data;
    let transfers = game.kind === "cash" ? settleTransfers(game.players) : [];
    if (data?.bankName) {
      transfers = data.lines
        .filter((line) => line.netCents !== 0 && !line.settled && !samePerson(line.name, data.bankName))
        .map((line) => (line.netCents < 0 ? { from: line.name, to: data.bankName as string, amount: -line.netCents / 100 } : { from: data.bankName as string, to: line.name, amount: line.netCents / 100 }));
    }
    const text = resultsText({
      club: club.title,
      title: game.kind === "tournament" ? game.title : stakes ? `Cash game (${stakes})` : "Cash game",
      date: dayLabel(game.date),
      pot: `${money(game.pot)} ${game.kind === "tournament" ? "prize pool" : "on the table"}`,
      players: game.players.map((p) => ({ name: p.name, net: p.net, place: game.kind === "tournament" ? p.place : null })),
      money,
      transfers,
      bank: data?.bankName ?? null,
      link: window.location.origin,
    });
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        toast("Results copied. Paste them in your group chat");
      }
    } catch (problem) {
      if ((problem as { name?: string })?.name !== "AbortError") {
        await navigator.clipboard?.writeText(text).then(() => toast("Results copied")).catch(() => toast("Couldn't share from this browser"));
      }
    }
  };
  return (
    <button type="button" className="btn btn-s mt-3" onClick={() => void share()} data-testid="button-share-results">
      <Share2 className="h-5 w-5" />Share results
    </button>
  );
}

function NoteSheet({ open, initial, onClose, onSave }: { open: boolean; initial: string; onClose: () => void; onSave: (text: string) => Promise<void> }) {
  const [text, setText] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open={open} onClose={onClose} title="Note for this game" line="Everyone in the club can read it." testId="sheet-note">
      <textarea data-testid="input-note" className="field mt-4 min-h-[120px]" maxLength={2000} value={text} onChange={(event) => setText(event.target.value)} placeholder="A big hand, who paid cash, house rules" />
      <ErrorLine text={error} />
      <button
        type="button"
        className="btn btn-p mt-4"
        disabled={busy}
        data-testid="button-save-note"
        onClick={async () => {
          setBusy(true);
          try {
            await onSave(text.trim());
            onClose();
          } catch (problem) {
            setError(errorText(problem));
          } finally {
            setBusy(false);
          }
        }}
      >
        Save note
      </button>
    </Sheet>
  );
}

function GameStakesSheet({ open, initial, onClose, onSave }: { open: boolean; initial: string; onClose: () => void; onSave: (stakes: string | null) => Promise<void> }) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open={open} onClose={onClose} title="Stakes / blinds" line="Shown on the game card and results." testId="sheet-game-stakes">
      <div className="mt-3">
        <StakesField value={value} onChange={setValue} testId="input-game-stakes" chipPrefix="game-stakes" />
      </div>
      <ErrorLine text={error} />
      <button
        type="button"
        className="btn btn-p mt-4"
        disabled={busy}
        data-testid="button-save-game-stakes"
        onClick={async () => {
          setBusy(true);
          try {
            await onSave(value.trim() || null);
            onClose();
          } catch (problem) {
            setError(errorText(problem));
          } finally {
            setBusy(false);
          }
        }}
      >
        Save stakes
      </button>
    </Sheet>
  );
}

/** Who pays whom for a cash night. The bank holds the cash; with no bank, people settle directly. */
function SettlePanel({ nightId }: { nightId: number }) {
  const client = useQueryClient();
  const toast = useToast();
  const key = ["settlement", nightId];
  const query = useQuery({ queryKey: key, queryFn: () => accountApi.nightSettlement(nightId) });
  const [bankOpen, setBankOpen] = useState(false);
  const [error, setError] = useState("");
  const data = query.data;
  const apply = (next: NightSettlement) => {
    client.setQueryData(key, next);
    void client.invalidateQueries({ queryKey: SETTLE_KEY });
  };
  if (query.isLoading) return <Spinner />;
  if (!data) return null;
  const lines = data.lines.filter((line) => line.netCents !== 0 && !samePerson(line.name, data.bankName));
  if (!lines.length && !data.canSettle) return null;
  const done = lines.filter((line) => line.settled).length;
  const toggle = (name: string, settled: boolean) =>
    accountApi.setSettled(nightId, { name, settled }).then(apply).catch((problem) => setError(errorText(problem)));

  return (
    <>
      <SectionTitle right={<span className={`text-xs font-semibold ${done === lines.length ? "text-lime" : "text-gold"}`}>{lines.length ? `${done} of ${lines.length} settled` : ""}</span>}>Settle up</SectionTitle>
      <Card className="p-4" testId="card-settle">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gold/15 text-gold"><Coins className="h-[18px] w-[18px]" /></span>
          <span className="flex-1 text-sm">
            {data.bankName ? <><span className="font-semibold">{data.bankName}</span> <span className="text-muted-foreground">held the cash</span></> : <span className="text-muted-foreground">No bank set. Players settle with each other.</span>}
          </span>
          {data.canSettle && <button type="button" className="text-sm font-semibold text-lime" data-testid="button-choose-bank" onClick={() => setBankOpen(true)}>{data.bankName ? "Change" : "Set bank"}</button>}
        </div>
        {data.flagged && <p className="mt-3 rounded-xl bg-gold/10 px-3 py-2 text-xs font-semibold text-gold">Amounts changed after some ticks. Check them again.</p>}
        {lines.length > 0 && (
          <div className="mt-3 grid gap-1">
            {lines.map((line) => {
              const pays = line.netCents < 0;
              const text = data.bankName
                ? pays ? `${firstName(line.name)} pays ${firstName(data.bankName)}` : `${firstName(data.bankName)} pays ${firstName(line.name)}`
                : pays ? `${firstName(line.name)} owes` : `${firstName(line.name)} is owed`;
              return (
                <button
                  type="button"
                  key={line.playerId}
                  disabled={!data.canSettle}
                  aria-pressed={line.settled}
                  data-testid={`settle-${line.name}`}
                  onClick={() => void toggle(line.name, !line.settled)}
                  className="flex min-h-[48px] items-center gap-3 rounded-xl px-1 text-left"
                >
                  <span className={`flex h-6 w-6 items-center justify-center rounded-full border-2 ${line.settled ? "border-lime bg-lime text-background" : "border-[#3A3E4A]"}`}>{line.settled && <Check className="h-3.5 w-3.5" strokeWidth={3} />}</span>
                  <span className={`flex-1 text-[15px] ${line.settled ? "text-muted-foreground line-through" : "font-semibold"}`}>{text}</span>
                  <span className={`disp num font-bold ${line.settled ? "text-muted-foreground" : ""}`}>{money(Math.abs(line.netCents) / 100)}</span>
                </button>
              );
            })}
          </div>
        )}
        {data.canSettle && lines.length > 1 && done < lines.length && (
          <button type="button" className="btn btn-s btn-sm mt-3 w-full" onClick={() => accountApi.setSettled(nightId, { all: true, settled: true }).then((next) => { apply(next); toast("Everyone marked as paid"); }).catch((problem) => setError(errorText(problem)))}>
            Mark everyone paid
          </button>
        )}
        <ErrorLine text={error} />
      </Card>
      <Sheet open={bankOpen} onClose={() => setBankOpen(false)} title="Who held the cash?" line="Everyone settles with the bank." testId="sheet-bank">
        <div className="mt-4">
          <PickGrid
            names={data.lines.map((line) => line.name)}
            selected={(name) => samePerson(name, data.bankName)}
            onPick={(name) => accountApi.setNightBank(nightId, name).then((next) => { apply(next); setBankOpen(false); }).catch((problem) => setError(errorText(problem)))}
          />
        </div>
        {data.bankName && (
          <button type="button" className="btn btn-s mt-4" onClick={() => accountApi.setNightBank(nightId, null).then((next) => { apply(next); setBankOpen(false); }).catch((problem) => setError(errorText(problem)))}>No bank</button>
        )}
      </Sheet>
    </>
  );
}

