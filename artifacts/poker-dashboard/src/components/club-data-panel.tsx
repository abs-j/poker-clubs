import { useState, type ChangeEvent } from "react";
import { FileUp } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AccountError,
  accountApi,
  type TournamentImportPreview,
} from "@/lib/account-api";
import { plural } from "@/lib/utils";
import { formatCurrency } from "@/views/shared";

const button =
  "inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-border bg-background px-3 text-xs font-semibold hover:bg-secondary disabled:opacity-60";
const primary =
  "inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground disabled:opacity-60";


function describe(error: unknown): string {
  return error instanceof AccountError ? error.message : "Something went wrong. Try again.";
}

/** One-time history import. Recorded nights are edited and deleted from the Games tab. */
export function ClubDataPanel({ embedded = false }: { embedded?: boolean }) {
  const queryClient = useQueryClient();
  // Home, Games and the leaderboards read the same data, so an import or an undo reloads all of it.
  const reload = () => void queryClient.invalidateQueries();
  return (
    <div className={embedded ? "" : "soft-shadow mt-4 rounded-2xl border border-border bg-card p-5 sm:p-6"} data-testid="panel-club-data">
      {!embedded && <p className="section-label text-primary">Results</p>}
      <h2 className={`${embedded ? "" : "mt-1 "}text-lg font-semibold tracking-tight`}>Club history</h2>
      <p className="mt-0.5 text-xs text-muted-foreground">
        Download everything, or bring in past tournaments from the Tournament Log and Results sheets. Past cash games of any format go in through Import past games above.
      </p>
      <p className="mt-3 text-xs text-muted-foreground">
        Your results are yours.{" "}
        <a href="/api/clubs/current/export.csv" download className="font-semibold text-primary underline" data-testid="link-export-csv">
          Download cash nights
        </a>{" "}
        (players, jackpot in and payouts out; it can be imported back). Tournaments download as the{" "}
        <a href="/api/clubs/current/tournaments/export/log.csv" download className="font-semibold text-primary underline" data-testid="link-export-tournament-log">
          log
        </a>{" "}
        and{" "}
        <a href="/api/clubs/current/tournaments/export/results.csv" download className="font-semibold text-primary underline" data-testid="link-export-tournament-results">
          results
        </a>{" "}
        sheets, which import back in the form below.
      </p>
      <ImportTournaments onDone={reload} />
    </div>
  );
}

/** Past tournaments from the "Tournament Log" and "Tournament Results" tabs, saved as CSV files or pasted. */
function ImportTournaments({ onDone }: { onDone: () => void }) {
  const [log, setLog] = useState({ text: "", name: "" });
  const [results, setResults] = useState({ text: "", name: "" });
  const [preview, setPreview] = useState<TournamentImportPreview | null>(null);
  const [done, setDone] = useState<{ imported: number; duplicates: number } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const ready = log.text.trim().length > 0 && results.text.trim().length > 0;
  const tabs = { logText: log.text, resultsText: results.text };
  const reset = () => {
    setPreview(null);
    setDone(null);
    setError("");
  };

  // Both tabs can be chosen together and in any order: the Results tab is the one with a Player column.
  const choose = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    if (files.length === 0) return;
    if (files.some((file) => file.size > 1_500_000)) {
      setError("That file is too large. Split it into smaller files.");
      return;
    }
    void Promise.all(files.map(async (file) => ({ name: file.name, text: await file.text() }))).then((read) => {
      reset();
      for (const file of read) {
        const header = file.text.split(/\r?\n/).find((line) => /tournament id/i.test(line)) ?? "";
        if (/(^|,)\s*"?player"?\s*(,|$)/i.test(header)) setResults(file);
        else if (header) setLog(file);
        else setError(`${file.name} doesn't look like a tournament log or tournament results export.`);
      }
    });
  };

  const check = async () => {
    setBusy(true);
    reset();
    try {
      setPreview(await accountApi.previewTournamentImport(tabs));
    } catch (caught) {
      setError(describe(caught));
    } finally {
      setBusy(false);
    }
  };

  const run = async () => {
    setBusy(true);
    setError("");
    try {
      setDone(await accountApi.importTournaments(tabs));
      setPreview(null);
      onDone();
    } catch (caught) {
      setError(describe(caught));
    } finally {
      setBusy(false);
    }
  };

  const fresh = preview?.preview.filter((row) => !row.alreadyRecorded).length ?? 0;
  return (
    <section className="mt-6" data-testid="section-import-tournaments">
      <p className="text-sm font-semibold">Import past tournaments</p>
      <p className="text-xs text-muted-foreground">
        Coming from a spreadsheet? Export your tournament log and tournament results sheets as CSV (File, Download, Comma-separated values) and choose both.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <label className={`${button} cursor-pointer`}>
          <FileUp className="h-4 w-4" />
          Choose both CSV files
          <input type="file" multiple accept=".csv,text/csv,text/plain" onChange={choose} className="sr-only" data-testid="input-tournament-files" />
        </label>
        <button type="button" disabled={busy || !ready} onClick={() => void check()} className={primary} data-testid="button-tournament-check">
          Check
        </button>
      </div>
      <p className="mt-2 text-xs text-muted-foreground" data-testid="status-tournament-files">
        {log.name ? `Log: ${log.name}` : "Log: not chosen yet"} · {results.name ? `Results: ${results.name}` : "Results: not chosen yet"}
      </p>
      {error ? (
        <p role="alert" className="mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive" data-testid="status-tournament-error">
          {error}
        </p>
      ) : null}
      {preview ? (
        <div className="mt-3 rounded-xl border border-border p-3 text-sm" data-testid="box-tournament-preview">
          <ul className="space-y-1 text-xs">
            {preview.preview.map((row) => (
              <li key={`${row.date}-${row.title}`}>
                <span className="font-semibold">{row.date}</span> {row.title}: {plural(row.players, "player")}, {formatCurrency(row.totalCollected)} collected
                {row.winner ? `, won by ${row.winner} (${formatCurrency(row.winnerPrize)})` : ""}
                {row.alreadyRecorded ? " (already recorded, will be skipped)" : ""}
              </li>
            ))}
          </ul>
          {preview.warnings.length > 0 ? (
            <ul className="mt-2 list-disc space-y-0.5 pl-4 text-xs text-muted-foreground" data-testid="list-tournament-warnings">
              {preview.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          ) : null}
          <button type="button" disabled={busy || fresh === 0} onClick={() => void run()} className={`${primary} mt-3`} data-testid="button-tournament-run">
            {fresh === 0 ? "Nothing new to import" : `Import ${fresh} tournament${fresh === 1 ? "" : "s"}`}
          </button>
        </div>
      ) : null}
      {done ? (
        <p className="mt-3 rounded-xl border border-border bg-secondary/40 p-3 text-xs" data-testid="box-tournament-done">
          Imported {done.imported} tournament{done.imported === 1 ? "" : "s"}
          {done.duplicates > 0 ? `; ${done.duplicates} already recorded ${done.duplicates === 1 ? "was" : "were"} skipped` : ""}. Reload to see them on the dashboard.
        </p>
      ) : null}
    </section>
  );
}
