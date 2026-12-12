// A cash night from notes: paste what was written down (or read a photo), check the rows, settle
// any gap, save. The same screen edits a night that is already saved.
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera, Check, Plus, Wand2 } from "lucide-react";
import { accountApi, type RecordBalanceChoice } from "@/lib/account-api";
import { clubToday } from "@/lib/club-format";
import { parseNightNotes } from "@/lib/night-notes";
import { firstGameFlags, type PersonRow } from "@/lib/admin-people";
import { useClub } from "../data";
import { errorText, firstName, money, netTone, round2, samePerson } from "../format";
import { useNav } from "../nav";
import { Avatar, Card, ErrorLine, FooterBar, MoneyInput, SectionTitle, Sheet, Spinner, StakesField, SubHeader, useBusy, useToast } from "../ui";

type Row = { name: string; buyIn: string; cashOut: string; adjustment: string; adjustmentNote: string };
const num = (value: string) => {
  const n = Number(String(value).replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
};
const fmt = (cents: number) => String(round2(cents / 100));

export function NotesScreen({ nightId }: { nightId?: number }) {
  const club = useClub();
  const nav = useNav();
  const toast = useToast();
  const client = useQueryClient();
  const { busy, error, setError, run } = useBusy();
  const editing = nightId !== undefined;
  const existing = useQuery({ queryKey: ["night-edit", nightId], queryFn: () => accountApi.nightEdit(nightId as number), enabled: editing });
  const ai = useQuery({ queryKey: ["ai-status"], queryFn: () => accountApi.aiStatus(), enabled: club.isAdmin && !editing, retry: false });
  const [date, setDate] = useState(() => clubToday());
  const [stakes, setStakes] = useState("");
  const [text, setText] = useState("");
  const [rows, setRows] = useState<Row[] | null>(editing ? null : []);
  const [note, setNote] = useState("");
  const [jackpot, setJackpot] = useState("");
  const [edit, setEdit] = useState<number | null>(null);
  const [mode, setMode] = useState<RecordBalanceChoice["mode"] | null>(null);
  const [taker, setTaker] = useState("");
  const [reading, setReading] = useState(false);
  const photo = useRef<HTMLInputElement>(null);
  const [dismissed, setDismissed] = useState<string[]>([]);

  useEffect(() => {
    const night = existing.data;
    if (!night || rows) return;
    setDate(night.date);
    setStakes(night.stakes ?? "");
    setNote(night.notes ?? "");
    setJackpot(night.jackpotCents ? fmt(night.jackpotCents) : "");
    setRows(night.players.map((p) => ({ name: p.name, buyIn: fmt(p.buyInCents), cashOut: fmt(p.cashOutCents), adjustment: p.adjustmentCents ? fmt(p.adjustmentCents) : "", adjustmentNote: p.adjustmentNote ?? "" })));
  }, [existing.data, rows]);

  const read = (source: string) => {
    const parsed = parseNightNotes(source, club.roster);
    setRows(parsed.rows.map((r) => ({ ...r, adjustment: "", adjustmentNote: "" })));
    if (!parsed.rows.length) setError("Couldn't read any players. Write one per line, like: Maya 20 / 75");
    else setError(parsed.skipped.length ? `Skipped ${parsed.skipped.length} line(s) without amounts.` : "");
  };

  const readPhoto = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    setError("");
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.onerror = () => reject(new Error("Couldn't open that picture."));
        reader.readAsDataURL(file);
      });
      const result = await accountApi.parseNotesAi({ image: { data, mediaType: file.type || "image/jpeg" } });
      setText(result.text);
      read(result.text);
    } catch (problem) {
      setError(errorText(problem));
    } finally {
      setReading(false);
    }
  };

  const list = rows ?? [];
  // A name about to get its first game that looks like someone with history is probably a misspelling.
  const people = useMemo<PersonRow[]>(() => club.allTime.map((row, index) => ({ playerId: index, name: row.name, role: null, played: row.games })), [club.allTime]);
  const flags = useMemo(
    () => (editing ? [] : firstGameFlags(list.map((r) => r.name), people).filter((flag) => !dismissed.includes(flag.name.toLowerCase()))),
    [editing, list, people, dismissed],
  );
  const swapName = (from: string, to: string) =>
    setRows((current) => (current ?? []).map((r) => (r.name.trim().toLowerCase() === from.toLowerCase() ? { ...r, name: to } : r)));
  const totals = useMemo(() => {
    const inn = round2(list.reduce((sum, r) => sum + num(r.buyIn), 0));
    const out = round2(list.reduce((sum, r) => sum + num(r.cashOut) + num(r.adjustment), 0));
    return { inn, out, gap: round2(inn - out - num(jackpot)) };
  }, [list, jackpot]);
  const balanced = Math.abs(totals.gap) < 0.005;

  // While editing, a gap is closed in the night itself: into the jackpot, or off one player.
  const fixForEdit = () => {
    if (totals.gap > 0) setJackpot(String(round2(num(jackpot) + totals.gap)));
    else if (taker) {
      const index = list.findIndex((r) => r.name === taker);
      if (index >= 0) updateRow(index, { adjustment: String(round2(num(list[index].adjustment) + totals.gap)), adjustmentNote: "Balances the night" });
    }
  };

  const updateRow = (index: number, patch: Partial<Row>) => setRows(list.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  const save = () =>
    run(async () => {
      if (list.length < 2) throw new Error("Add at least two players.");
      const players = list.map((r) => ({ name: r.name, buyIn: r.buyIn || "0", cashOut: r.cashOut || "0", adjustment: r.adjustment || undefined, adjustmentNote: r.adjustmentNote || undefined }));
      if (editing) {
        if (!balanced) throw new Error("The night has to balance before it saves. Use one of the fixes above.");
        await accountApi.updateNight(nightId as number, { date, players, jackpot: jackpot || "0", notes: note, stakes: stakes.trim() || null });
        await Promise.all([club.refresh(), client.invalidateQueries({ queryKey: ["night-notes"] })]);
        toast("Game updated");
        nav.back();
        return;
      }
      let resolution: RecordBalanceChoice | null = null;
      if (!balanced) {
        if (!mode) throw new Error("Choose what to do with the difference first.");
        if (mode === "player" && !taker) throw new Error("Pick who it comes off.");
        resolution = mode === "player" ? { mode, name: taker } : ({ mode } as RecordBalanceChoice);
      }
      await accountApi.recordNight({ date, notes: note, stakes: stakes.trim() || null, players, jackpot: jackpot || undefined, resolution });
      await Promise.all([club.refresh(), client.invalidateQueries({ queryKey: ["night-notes"] })]);
      toast("Game saved");
      nav.goTab("games");
    });

  if (editing && existing.isLoading) return <><SubHeader title="Edit game" /><Spinner /></>;
  if (editing && existing.data && !existing.data.canEdit) {
    return <><SubHeader title="Edit game" /><div className="px-4"><Card className="p-5 text-sm text-muted-foreground">Only the night's bank, its host or an admin can change it.</Card></div></>;
  }

  const over = totals.gap > 0;
  const options: Array<{ id: RecordBalanceChoice["mode"]; label: string }> = over
    ? [{ id: "jackpot", label: `Put ${money(totals.gap)} in the jackpot` }, { id: "none", label: "Save with the gap" }]
    : [{ id: "player", label: "Take it off one player" }, { id: "split", label: "Share it across cash-outs" }, { id: "none", label: "Save with the gap" }];

  return (
    <div className="screen-enter">
      <SubHeader title={editing ? "Edit game" : "From notes"} />
      <div className="px-4">
        {!editing && (
          <Card className="p-4">
            <label className="lbl" htmlFor="notes-text">Paste your notes</label>
            <textarea
              id="notes-text"
              data-testid="input-notes"
              className="field num mt-2 min-h-[130px] text-[15px] leading-6"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={"One player per line:\nMaya 20 / 75\nSam 20+20 / 12\nNina in 20 out 41"}
            />
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button type="button" className="btn btn-s btn-sm w-full" data-testid="button-read-notes" disabled={!text.trim()} onClick={() => read(text)}><Wand2 className="h-4 w-4" />Read notes</button>
              <button type="button" className="btn btn-s btn-sm w-full" disabled={reading || !ai.data?.enabled} onClick={() => photo.current?.click()} title={ai.data?.enabled ? "" : "Add an AI key in club settings to read photos"}>
                <Camera className="h-4 w-4" />{reading ? "Reading…" : "Read a photo"}
              </button>
            </div>
            {ai.data && !ai.data.enabled && <p className="mt-2 text-xs text-muted-foreground">Photos need an AI key. An admin can add one in Club settings.</p>}
            <input ref={photo} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void readPhoto(e.target.files?.[0])} />
          </Card>
        )}

        <Card className="mt-3 px-4 py-1">
          <div className="flex min-h-[56px] items-center justify-between">
            <label className="lbl" htmlFor="night-date">Date</label>
            <input id="night-date" type="date" className="field w-[170px] py-2" value={date} max={clubToday()} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="border-t border-white/5 py-3">
            <StakesField value={stakes} onChange={setStakes} testId="input-night-stakes" chipPrefix="night-stakes" />
          </div>
        </Card>

        {flags.length > 0 && (
          <Card className="mt-3 border-gold/30 p-4" testId="card-name-flags">
            <p className="text-sm font-bold">Check these names</p>
            <div className="mt-2 grid gap-3">
              {flags.map((flag) => (
                <div key={flag.name} className="text-xs leading-5 text-muted-foreground" data-testid={`flag-name-${flag.name.toLowerCase()}`}>
                  <p><b className="text-foreground">{flag.name}</b> {flag.isNew ? "is new here" : "has no games yet"} and looks like {flag.matches.map((m) => `${m.name} (${m.played} ${m.played === 1 ? "game" : "games"})`).join(" or ")}. A misspelling becomes a separate person.</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {flag.matches.map((m) => <button key={m.playerId} type="button" className="chip" onClick={() => swapName(flag.name, m.name)}>Use {firstName(m.name)}</button>)}
                    <button type="button" className="chip" onClick={() => setDismissed((v) => [...v, flag.name.toLowerCase()])}>Different person</button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}

        {list.length > 0 && (
          <>
            <SectionTitle right={<span className={`text-xs font-bold ${balanced ? "text-lime" : "text-coral"}`}>{balanced ? "Balanced" : `Off by ${money(Math.abs(totals.gap))}`}</span>}>{list.length} players</SectionTitle>
            <Card className="overflow-hidden py-1" testId="list-note-rows">
              {list.map((r, index) => {
                const net = round2(num(r.cashOut) + num(r.adjustment) - num(r.buyIn));
                const isNew = !club.roster.some((name) => samePerson(name, r.name));
                return (
                  <button type="button" key={`${r.name}-${index}`} className="row-item" onClick={() => setEdit(index)}>
                    <Avatar name={r.name} size={34} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold">{r.name}{isNew && <span className="ml-1.5 rounded bg-gold/15 px-1.5 text-[10px] font-bold text-gold">NEW</span>}</span>
                      <span className="num block text-xs text-muted-foreground">in {money(num(r.buyIn))} · out {money(num(r.cashOut))}{num(r.adjustment) ? ` · adj ${money(num(r.adjustment), true)}` : ""}</span>
                    </span>
                    <span className={`disp num font-bold ${netTone(net)}`}>{money(net, true)}</span>
                  </button>
                );
              })}
            </Card>
          </>
        )}
        <button type="button" onClick={() => { setRows([...list, { name: "", buyIn: "", cashOut: "", adjustment: "", adjustmentNote: "" }]); setEdit(list.length); }} className="mt-2.5 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[18px] border-[1.5px] border-dashed border-gold/40 text-sm font-bold text-gold"><Plus className="h-4 w-4" />Add a row</button>

        {list.length >= 2 && !balanced && (
          <Card className="mt-3 border-coral/30 p-4" testId="card-gap">
            <p className="text-sm">{over ? <><b>{money(totals.gap)}</b> more came in than went out.</> : <><b>{money(-totals.gap)}</b> more went out than came in.</>}</p>
            {editing ? (
              <>
                {!over && (
                  <div className="mt-3 flex flex-wrap gap-1.5">{list.filter((r) => num(r.cashOut) > 0).map((r) => <button key={r.name} type="button" className="chip" aria-pressed={taker === r.name} onClick={() => setTaker(r.name)}>{firstName(r.name)}</button>)}</div>
                )}
                <button type="button" className="btn btn-s btn-sm mt-3 w-full" disabled={!over && !taker} onClick={fixForEdit}>{over ? `Put ${money(totals.gap)} in the jackpot` : taker ? `Take ${money(-totals.gap)} off ${firstName(taker)}` : "Pick who it comes off"}</button>
              </>
            ) : (
              <>
                <div className="mt-3 grid gap-2" role="radiogroup" aria-label="What to do with the difference">
                  {options.map((o) => (
                    <button key={o.id} type="button" role="radio" aria-checked={mode === o.id} data-testid={`notes-gap-${o.id}`} onClick={() => setMode(o.id)} className="flex items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm font-semibold" style={{ borderColor: mode === o.id ? "#C8F560" : "rgba(255,255,255,0.08)" }}>
                      <span className={`flex h-5 w-5 items-center justify-center rounded-full border-2 ${mode === o.id ? "border-lime bg-lime text-background" : "border-[#3A3E4A]"}`}>{mode === o.id && <Check className="h-3 w-3" strokeWidth={3} />}</span>{o.label}
                    </button>
                  ))}
                </div>
                {mode === "player" && <div className="mt-3 flex flex-wrap gap-1.5">{list.filter((r) => num(r.cashOut) > 0).map((r) => <button key={r.name} type="button" className="chip" aria-pressed={taker === r.name} onClick={() => setTaker(r.name)}>{firstName(r.name)}</button>)}</div>}
              </>
            )}
          </Card>
        )}

        <SectionTitle>Note (optional)</SectionTitle>
        <textarea className="field min-h-[80px]" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="A big hand, who paid cash, house rules" />
        {editing && <div className="mt-2"><MoneyInput id="night-jackpot" label="Into the jackpot from this night" value={jackpot} onChange={setJackpot} /></div>}
        <ErrorLine text={error} />
      </div>
      <FooterBar>
        <button type="button" className="btn btn-p" data-testid="button-save-night" disabled={busy || list.length < 2} onClick={() => void save()}>{busy ? "Saving…" : editing ? "Save changes" : list.length < 2 ? "Add at least 2 players" : `Save game (${list.length} players)`}</button>
      </FooterBar>

      {edit !== null && list[edit] && (
        <RowSheet
          row={list[edit]}
          onClose={() => { if (!list[edit].name.trim()) setRows(list.filter((_, i) => i !== edit)); setEdit(null); }}
          onSave={(next) => { updateRow(edit, next); setEdit(null); }}
          onRemove={() => { setRows(list.filter((_, i) => i !== edit)); setEdit(null); }}
          roster={club.roster}
        />
      )}
    </div>
  );
}

function RowSheet({ row, onClose, onSave, onRemove, roster }: { row: Row; onClose: () => void; onSave: (row: Row) => void; onRemove: () => void; roster: string[] }) {
  const [draft, setDraft] = useState(row);
  const [error, setError] = useState("");
  const matches = draft.name.trim().length >= 2 ? roster.filter((n) => n.toLowerCase().includes(draft.name.trim().toLowerCase()) && !samePerson(n, draft.name)).slice(0, 4) : [];
  return (
    <Sheet open onClose={onClose} title={row.name ? "Edit row" : "Add a row"} testId="sheet-note-row">
      <label className="flabel" htmlFor="row-name">Name</label>
      <input id="row-name" className="field" value={draft.name} maxLength={40} onChange={(e) => setDraft({ ...draft, name: e.target.value })} autoComplete="off" />
      {matches.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{matches.map((m) => <button key={m} type="button" className="chip" onClick={() => setDraft({ ...draft, name: m })}>{m}</button>)}</div>}
      <div className="grid grid-cols-2 gap-2">
        <div><MoneyInput id="row-in" label="Buy-in" value={draft.buyIn} onChange={(v) => setDraft({ ...draft, buyIn: v })} /></div>
        <div><MoneyInput id="row-out" label="Cash-out" value={draft.cashOut} onChange={(v) => setDraft({ ...draft, cashOut: v })} /></div>
      </div>
      <ErrorLine text={error} />
      <div className="mt-5 grid gap-2.5">
        <button type="button" className="btn btn-p" onClick={() => { if (!draft.name.trim()) { setError("Enter a name"); return; } onSave({ ...draft, name: draft.name.trim().replace(/\s+/g, " ") }); }}>Save row</button>
        {row.name && <button type="button" className="btn btn-d" onClick={onRemove}>Remove row</button>}
      </div>
    </Sheet>
  );
}
