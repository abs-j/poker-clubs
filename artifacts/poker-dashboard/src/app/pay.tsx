// Paying after a game. Poker Clubs never moves money: it shows how to pay someone (their PayID or account,
// and a note such as "Beem @sam"), lets the payer say "I've paid", and the bank ticks them off.
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Copy } from "lucide-react";
import { accountApi, type PaymentDetails } from "@/lib/account-api";
import { errorText } from "./format";
import { ErrorLine, Sheet, useToast } from "./ui";

export const PAY_KEY = ["payment-details"];

/** Someone's PayID with a copy button, and their note. Nothing when they've saved neither. */
export function PayInfo({ pay, testId }: { pay: PaymentDetails | null; testId?: string }) {
  const toast = useToast();
  if (!pay || (!pay.payId && !pay.payNote)) return null;
  const copy = () =>
    navigator.clipboard?.writeText(pay.payId ?? "").then(() => toast("Copied")).catch(() => toast("Couldn't copy. Press and hold to select it."));
  return (
    <div className="mt-2 rounded-xl bg-white/[0.04] px-3 py-2" data-testid={testId}>
      {pay.payId && (
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 select-text truncate font-mono text-sm">{pay.payId}</span>
          <button type="button" onClick={() => void copy()} className="flex h-9 items-center gap-1.5 rounded-lg bg-[#1E212B] px-3 text-xs font-bold" data-testid={testId ? `${testId}-copy` : undefined}>
            <Copy className="h-3.5 w-3.5" />Copy
          </button>
        </div>
      )}
      {pay.payNote && <p className={`select-text text-xs text-muted-foreground ${pay.payId ? "mt-1" : ""}`}>{pay.payNote}</p>}
    </div>
  );
}

/** Edit how people pay you. Shared with the banks and hosts of your clubs. */
export function PaymentDetailsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const client = useQueryClient();
  const toast = useToast();
  const query = useQuery({ queryKey: PAY_KEY, queryFn: () => accountApi.paymentDetails(), enabled: open });
  const [payId, setPayId] = useState("");
  const [payNote, setPayNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (open && query.data) {
      setPayId(query.data.payId ?? "");
      setPayNote(query.data.payNote ?? "");
    }
  }, [open, query.data]);
  const save = () => {
    setBusy(true);
    setError("");
    accountApi
      .setPaymentDetails({ payId, payNote })
      .then((saved) => {
        client.setQueryData(PAY_KEY, saved);
        void client.invalidateQueries({ queryKey: ["settlement"] });
        toast("Payment details saved");
        onClose();
      })
      .catch((problem) => setError(errorText(problem)))
      .finally(() => setBusy(false));
  };
  return (
    <Sheet open={open} onClose={onClose} title="How people pay you" line="Shown to people settling a game with you. Poker Clubs never moves money." testId="sheet-payment-details">
      <label className="flabel mt-4" htmlFor="pay-id">PayID or account</label>
      <input id="pay-id" className="field" value={payId} maxLength={80} autoComplete="off" onChange={(e) => setPayId(e.target.value)} placeholder="0412 345 678, name@email.com or BSB and account" data-testid="input-pay-id" />
      <label className="flabel mt-3" htmlFor="pay-note">Note (optional)</label>
      <input id="pay-note" className="field" value={payNote} maxLength={120} autoComplete="off" onChange={(e) => setPayNote(e.target.value)} placeholder="Beem @sam, or cash at the next game" data-testid="input-pay-note" />
      <ErrorLine text={error} />
      <button type="button" className="btn btn-p mt-4" disabled={busy} onClick={save} data-testid="button-save-pay">{busy ? "Saving…" : "Save"}</button>
    </Sheet>
  );
}
