// Import past games from anything: a spreadsheet of any shape, notes, a group-chat log, JSON or a
// photo of a results sheet, with plain-English instructions. The server reads it (without AI when
// it's a standard sheet), everything read is shown here to check, games can be dropped, and only
// then is it saved. One undo takes the whole import back out.
import { useMemo, useRef, useState, type ChangeEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Camera, ChevronDown, FileUp, Link2, Sparkles, Undo2, X } from "lucide-react";
import { accountApi, type SmartImportPreview, type SmartImportSource, type SmartNight } from "@/lib/account-api";
import { imageForAi } from "@/lib/avatars";
import { dateLabel, errorText, money, netTone, plural } from "@/app/format";
import { ErrorLine, Seg, useToast } from "@/app/ui";

type Mode = "paste" | "photo" | "sheet";

const HINTS = [
  "Amounts are net profit, not buy-ins",
  "Only import 2025 onwards",
  "Dates are month/day",
  "Skip the House and Tips rows",
];

const METHOD: Record<SmartImportPreview["method"], { label: string; tone: string }> = {
  standard: { label: "Standard sheet, read exactly (no AI)", tone: "text-lime" },
  columns: { label: "AI worked out the columns; every amount comes from your file", tone: "text-violet" },
  read: { label: "AI read it. Check the amounts below", tone: "text-gold" },
};

export function SmartImport({ aiOn }: { aiOn: boolean }) {
  const client = useQueryClient();
  const toast = useToast();
  const [mode, setMode] = useState<Mode>("paste");
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [sheetUrl, setSheetUrl] = useState("");
  const [image, setImage] = useState<{ data: string; mediaType: string; name: string } | null>(null);
  const [instructions, setInstructions] = useState("");
  const [dateOrder, setDateOrder] = useState<"dmy" | "mdy">("dmy");
  const [preview, setPreview] = useState<SmartImportPreview | null>(null);
  const [dropped, setDropped] = useState<Set<number>>(new Set());
  const [open, setOpen] = useState<number | null>(null);
  const [done, setDone] = useState<{ batchId: string; imported: number; playersAdded: number; duplicates: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const photo = useRef<HTMLInputElement>(null);

  const reset = () => {
    setPreview(null);
    setDropped(new Set());
    setDone(null);
    setError("");
  };

  const ready = mode === "sheet" ? sheetUrl.trim() !== "" : mode === "photo" ? image !== null : text.trim() !== "";
  const source = (): SmartImportSource => ({
    ...(mode === "sheet" ? { sheetUrl: sheetUrl.trim() } : mode === "photo" ? { image: image ? { data: image.data, mediaType: image.mediaType } : undefined, text } : { text }),
    instructions: instructions.trim() || undefined,
    dateOrder,
  });

  const onFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    reset();
    if (file.type.startsWith("image/")) {
      void imageForAi(file).then((next) => { setImage({ ...next, name: file.name }); setMode("photo"); }).catch((problem) => setError(errorText(problem)));
      return;
    }
    if (/\.(xlsx|xls|numbers|ods)$/i.test(file.name)) {
      setError("Save the spreadsheet as CSV first (File, then Download or Export, then CSV), or copy the cells and paste them here.");
      return;
    }
    if (file.size > 1_900_000) {
      setError("That file is too large. Split it into smaller files.");
      return;
    }
    void file.text().then((content) => { setText(content); setFileName(file.name); setMode("paste"); });
  };

  const check = async () => {
    setBusy(true);
    reset();
    try {
      const next = await accountApi.smartImportPreview(source());
      setPreview(next);
      if (next.nights.length === 0) setError("Nothing to import was found.");
    } catch (problem) {
      setError(errorText(problem));
    } finally {
      setBusy(false);
    }
  };

  const kept = useMemo<SmartNight[]>(() => (preview ? preview.nights.filter((_, index) => !dropped.has(index)) : []), [preview, dropped]);
  const keptPlayers = useMemo(() => new Set(kept.flatMap((night) => night.players.map((p) => p.name.toLowerCase()))).size, [kept]);

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const result = await accountApi.smartImport(kept);
      setDone(result);
      setPreview(null);
      await client.invalidateQueries();
      toast(`Imported ${plural(result.imported, "game")}`);
    } catch (problem) {
      setError(errorText(problem));
    } finally {
      setBusy(false);
    }
  };

  const undo = async () => {
    if (!done) return;
    setBusy(true);
    try {
      await accountApi.undoImport(done.batchId);
      setDone(null);
      await client.invalidateQueries();
      toast("Import undone");
    } catch (problem) {
      setError(errorText(problem));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section data-testid="section-smart-import">
      <div className="flex items-center gap-2">
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet/15 text-violet"><Sparkles className="h-[18px] w-[18px]" /></span>
        <div className="min-w-0">
          <h2 className="text-base font-bold">Import past games</h2>
          <p className="text-xs text-muted-foreground">Any format: a spreadsheet, notes, a group chat, or a photo of your results.</p>
        </div>
      </div>
      {!aiOn && (
        <p className="mt-3 rounded-xl bg-gold/10 px-3 py-2 text-xs text-gold" data-testid="text-smart-import-no-ai">
          The club's AI key isn't set up, so only standard sheets (Date, Player, Buy-in, Cash-out) can be read. Add the key in Club settings to import anything else.
        </p>
      )}

      <div className="mt-4">
        <Seg value={mode} onChange={(next) => { setMode(next); reset(); }} label="Source" options={[{ id: "paste", label: "Paste or file" }, { id: "photo", label: "Photo" }, { id: "sheet", label: "Google Sheet" }]} />
      </div>

      {mode === "paste" && (
        <div className="mt-3 grid gap-2">
          <textarea
            value={text}
            onChange={(event) => { setText(event.target.value); setFileName(""); reset(); }}
            rows={7}
            className="field font-mono text-xs"
            placeholder={"Paste anything, for example:\n\nFri 13 Mar: Abhay +45, Sam -20, Mei -25\nor rows copied from a spreadsheet\nor a group chat about last night's game"}
            data-testid="input-smart-text"
          />
          <label className="btn btn-s btn-sm cursor-pointer">
            <FileUp className="h-4 w-4" />{fileName || "Choose a file (CSV, TXT, JSON or a photo)"}
            <input type="file" accept=".csv,.tsv,.txt,.json,.md,.xlsx,.xls,text/*,application/json,image/*" className="sr-only" onChange={onFile} data-testid="input-smart-file" />
          </label>
        </div>
      )}

      {mode === "photo" && (
        <div className="mt-3 grid gap-2">
          {image ? (
            <div className="flex items-center gap-3 rounded-2xl bg-[#1B1E27] p-3">
              <img src={`data:${image.mediaType};base64,${image.data}`} alt="" className="h-14 w-14 rounded-xl object-cover" />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{image.name}</span>
              <button type="button" aria-label="Remove photo" onClick={() => { setImage(null); reset(); }} className="flex h-9 w-9 items-center justify-center rounded-xl"><X className="h-5 w-5" /></button>
            </div>
          ) : (
            <button type="button" className="btn btn-s" disabled={!aiOn} onClick={() => photo.current?.click()} data-testid="button-smart-photo"><Camera className="h-5 w-5" />Take or choose a photo</button>
          )}
          <input ref={photo} type="file" accept="image/*" className="sr-only" onChange={onFile} />
          <p className="text-xs text-muted-foreground">A results sheet, a whiteboard or handwritten notes. Several nights in one photo are fine.</p>
        </div>
      )}

      {mode === "sheet" && (
        <div className="mt-3 grid gap-2">
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 flex-none text-muted-foreground" />
            <input value={sheetUrl} onChange={(event) => { setSheetUrl(event.target.value); reset(); }} className="field" placeholder="https://docs.google.com/spreadsheets/d/…" data-testid="input-smart-sheet" />
          </div>
          <p className="text-xs text-muted-foreground">Share it as &ldquo;Anyone with the link can view&rdquo;. The tab in the link is the one read.</p>
        </div>
      )}

      <label className="flabel" htmlFor="smart-instructions">Anything we should know? (optional)</label>
      <textarea
        id="smart-instructions"
        value={instructions}
        maxLength={600}
        onChange={(event) => { setInstructions(event.target.value); reset(); }}
        rows={2}
        className="field text-sm"
        placeholder="In your own words, e.g. amounts are profit; only 2025; Abs is Abhay"
        data-testid="input-smart-instructions"
      />
      <div className="scroll-x -mx-4 mt-2 flex gap-1.5 px-4">
        {HINTS.map((hint) => (
          <button key={hint} type="button" className="chip flex-none text-xs" disabled={!aiOn} onClick={() => { setInstructions((current) => (current ? `${current}; ${hint.toLowerCase()}` : hint)); reset(); }}>{hint}</button>
        ))}
      </div>

      <div className="mt-3 flex items-center gap-2">
        <label className="flex flex-1 items-center gap-2 text-xs text-muted-foreground">
          Dates
          <select value={dateOrder} onChange={(event) => { setDateOrder(event.target.value as "dmy" | "mdy"); reset(); }} className="field h-10 py-0 text-xs" data-testid="select-smart-date-order">
            <option value="dmy">day / month</option>
            <option value="mdy">month / day</option>
          </select>
        </label>
        <button type="button" className="btn btn-p btn-sm w-auto px-5" disabled={busy || !ready} onClick={() => void check()} data-testid="button-smart-read">
          {busy && !preview ? "Reading…" : "Read it"}
        </button>
      </div>
      <ErrorLine text={error} />

      {preview && preview.nights.length > 0 && (
        <div className="mt-4 rounded-2xl border border-white/10 p-3" data-testid="box-smart-preview">
          <p className={`text-xs font-semibold ${METHOD[preview.method].tone}`}>{METHOD[preview.method].label}</p>
          {preview.summary && <p className="mt-1 text-xs text-muted-foreground">{preview.summary}</p>}
          <p className="disp mt-2 text-lg font-bold">{plural(kept.length, "game")} · {plural(keptPlayers, "player")}</p>
          <p className="text-xs text-muted-foreground">
            {preview.preview.newPlayers.length > 0 ? `${preview.preview.newPlayers.length} new to the club: ${preview.preview.newPlayers.slice(0, 8).join(", ")}${preview.preview.newPlayers.length > 8 ? "…" : ""}. ` : ""}
            {preview.preview.duplicates > 0 ? `${preview.preview.duplicates} already recorded and will be skipped.` : ""}
          </p>
          {preview.warnings.length > 0 && (
            <details className="mt-2 text-xs">
              <summary className="cursor-pointer font-semibold text-gold">{plural(preview.warnings.length, "thing")} to look at</summary>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-muted-foreground">{preview.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </details>
          )}
          <div className="mt-3 grid max-h-[420px] gap-1 overflow-y-auto">
            {preview.nights.map((night, index) => {
              const off = dropped.has(index);
              const best = [...night.players].sort((a, b) => b.cashOut - b.buyIn - (a.cashOut - a.buyIn))[0];
              return (
                <div key={`${night.date}-${index}`} className={`rounded-xl bg-[#1B1E27] ${off ? "opacity-40" : ""}`}>
                  <div className="flex items-center gap-2 px-3 py-2">
                    <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => setOpen(open === index ? null : index)} aria-expanded={open === index}>
                      <ChevronDown className={`h-4 w-4 flex-none transition-transform ${open === index ? "rotate-180" : ""}`} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">{dateLabel(night.date)}</span>
                        <span className="block truncate text-xs text-muted-foreground">{plural(night.players.length, "player")}{best ? ` · top: ${best.name} ${money(best.cashOut - best.buyIn, true)}` : ""}</span>
                      </span>
                    </button>
                    <button type="button" className="text-xs font-semibold text-muted-foreground" onClick={() => setDropped((current) => { const next = new Set(current); if (next.has(index)) next.delete(index); else next.add(index); return next; })} data-testid={`button-smart-drop-${index}`}>
                      {off ? "Keep" : "Leave out"}
                    </button>
                  </div>
                  {open === index && (
                    <div className="grid gap-0.5 px-3 pb-3 text-xs">
                      {night.players.map((p) => (
                        <div key={p.name} className="flex justify-between gap-2">
                          <span className="truncate">{p.name}</span>
                          <span className="num text-muted-foreground">in {money(p.buyIn)} · out {money(p.cashOut)} · <span className={netTone(p.cashOut - p.buyIn)}>{money(p.cashOut - p.buyIn, true)}</span></span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <button type="button" className="btn btn-p mt-3" disabled={busy || kept.length === 0} onClick={() => void save()} data-testid="button-smart-import">
            {busy ? "Importing…" : `Import ${plural(kept.length, "game")}`}
          </button>
        </div>
      )}

      {done && (
        <div className="mt-4 rounded-2xl bg-lime/10 p-3 text-sm" data-testid="box-smart-done">
          <p className="font-semibold">Imported {plural(done.imported, "game")}{done.playersAdded ? ` and ${plural(done.playersAdded, "new player")}` : ""}{done.duplicates ? `. ${done.duplicates} already recorded were skipped` : ""}.</p>
          {done.imported > 0 && <button type="button" className="btn btn-s btn-sm mt-2" disabled={busy} onClick={() => void undo()}><Undo2 className="h-4 w-4" />Undo this import</button>}
        </div>
      )}
    </section>
  );
}
