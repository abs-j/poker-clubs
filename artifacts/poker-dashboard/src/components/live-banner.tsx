import { ArrowRight } from "lucide-react";
import { formatCurrency } from "@/views/shared";
import { ChipSpade } from "@/components/brand-mark";

type LiveBannerProps = {
  startedBy: string | null;
  buyIns: number;
  playerCount: number;
  onOpen: () => void;
};

/** Shown on Home while a game is open, so members can jump straight into the ledger. */
export function LiveBanner({ startedBy, buyIns, playerCount, onOpen }: LiveBannerProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="banner-live-game"
      className="live-banner felt-surface group relative mb-4 flex w-full items-center gap-3 overflow-hidden rounded-2xl px-4 py-3.5 text-left"
    >
      <ChipSpade className="suit-watermark -right-4 -top-6 h-28 w-28" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-chart-1/20 px-2 py-0.5 text-[11px] font-bold uppercase tracking-[0.12em] text-[hsl(148_60%_70%)]">
            <span className="relative flex h-2 w-2" aria-hidden="true">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[hsl(148_60%_60%)] opacity-60 motion-reduce:animate-none" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[hsl(148_60%_60%)]" />
            </span>
            Live
          </span>
          <span className="text-sm font-semibold">A game is in progress</span>
        </span>
        <span className="mt-1 block text-xs leading-5 text-[hsl(42_30%_92%/0.75)]">
          {startedBy ? `Started by ${startedBy} · ` : ""}
          {playerCount > 0 ? `${playerCount} ${playerCount === 1 ? "player" : "players"} · ` : "No buy-ins yet"}
          {playerCount > 0 && <strong className="font-mono font-semibold text-[hsl(42_80%_72%)]">{formatCurrency(buyIns)} in the pot</strong>}
        </span>
      </span>
      <span className="relative inline-flex h-10 shrink-0 items-center gap-1 rounded-full bg-[hsl(var(--brass))] px-3.5 text-xs font-bold text-[hsl(160_40%_7%)]">
        Open
        <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </span>
    </button>
  );
}
