// Club Buzz on Standings: swipeable headlines about the latest results. The facts come from the
// club's results; with the club's AI key they are written up in the chosen voice.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw, Sparkles } from "lucide-react";
import { accountApi, type BuzzTone } from "@/lib/account-api";
import { useClub } from "@/app/data";
import { useNav } from "@/app/nav";
import { Avatar, Sheet } from "@/app/ui";

const TONES: Array<{ id: BuzzTone; label: string; line: string }> = [
  { id: "banter", label: "Banter", line: "Group-chat teasing, never mean" },
  { id: "friendly", label: "Friendly", line: "Warm club-newsletter voice" },
  { id: "hype", label: "Hype", line: "Sports-commentator energy" },
];
const TONE_KEY = "pc-buzz-tone";

export function ClubBuzz() {
  const club = useClub();
  const nav = useNav();
  const client = useQueryClient();
  const [tone, setTone] = useState<BuzzTone>(() => (TONES.find((t) => t.id === localStorage.getItem(TONE_KEY))?.id ?? "banter"));
  const [pick, setPick] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const key = ["buzz", tone, club.games.length];
  const buzz = useQuery({ queryKey: key, queryFn: () => accountApi.buzz(tone), staleTime: 5 * 60_000, enabled: club.games.length > 0, retry: false });
  const items = buzz.data?.items ?? [];
  if (club.games.length === 0 || (!buzz.isLoading && items.length === 0)) return null;

  const choose = (next: BuzzTone) => {
    localStorage.setItem(TONE_KEY, next);
    setTone(next);
    setPick(false);
  };
  const rewrite = async () => {
    setRefreshing(true);
    try {
      client.setQueryData(key, await accountApi.buzz(tone, true));
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <section className="mt-4" data-testid="card-club-buzz">
      <div className="flex items-center justify-between px-1">
        <span className="lbl flex items-center gap-1.5">Club buzz{buzz.data?.ai && <Sparkles className="h-3.5 w-3.5 text-violet" aria-label="Written by AI" />}</span>
        <span className="flex items-center gap-3">
          <button type="button" className="text-xs font-semibold text-muted-foreground" onClick={() => setPick(true)} data-testid="button-buzz-tone">{TONES.find((t) => t.id === tone)?.label}</button>
          {club.isAdmin && buzz.data?.ai && (
            <button type="button" aria-label="Write it again" disabled={refreshing} onClick={() => void rewrite()} className="text-muted-foreground"><RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} /></button>
          )}
        </span>
      </div>
      <div className="scroll-x -mx-4 mt-2 flex snap-x scroll-px-4 gap-2.5 px-4 pb-1">
        {buzz.isLoading
          ? [0, 1].map((n) => <div key={n} className="card h-[118px] w-[78%] flex-none animate-pulse" />)
          : items.map((item, index) => (
              <button
                type="button"
                key={`${item.kind}-${index}`}
                data-testid={`buzz-${index}`}
                onClick={() => item.players[0] && nav.push({ name: "profile", player: item.players[0] })}
                className="card relative w-[78%] max-w-[340px] flex-none snap-start overflow-hidden p-4 text-left"
              >
                <span className="pointer-events-none absolute -right-3 -top-3 text-[64px] opacity-10" aria-hidden="true">{item.emoji}</span>
                <span className="flex items-center gap-2">
                  <span className="text-xl" aria-hidden="true">{item.emoji}</span>
                  {item.players.slice(0, 2).map((name) => <Avatar key={name} name={name} size={24} />)}
                </span>
                <span className="mt-2 block text-[15px] font-bold leading-snug">{item.headline}</span>
                <span className="mt-1 block text-[13px] leading-5 text-muted-foreground">{item.body}</span>
              </button>
            ))}
      </div>
      <Sheet open={pick} onClose={() => setPick(false)} title="Buzz voice" line={buzz.data?.ai ? "How the AI writes the club's headlines." : "Takes effect once the club's AI key is set up."}>
        <div className="mt-4 grid gap-2">
          {TONES.map((t) => (
            <button key={t.id} type="button" aria-pressed={tone === t.id} onClick={() => choose(t.id)} className={`card flex items-center justify-between p-4 text-left ${tone === t.id ? "border-lime/60" : ""}`}>
              <span><span className="block font-semibold">{t.label}</span><span className="block text-xs text-muted-foreground">{t.line}</span></span>
              {tone === t.id && <span className="text-xs font-bold text-lime">ON</span>}
            </button>
          ))}
        </div>
      </Sheet>
    </section>
  );
}
