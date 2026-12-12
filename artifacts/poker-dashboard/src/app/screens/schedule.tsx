// Scheduled games: the next game card with RSVPs on Standings, and the admin screen to put games on
// the calendar (one-off, weekly or fortnightly) and share the invite to a group chat.
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, MapPin, Pencil, Repeat2, Share2, Trash2, Users } from "lucide-react";
import { accountApi, type RsvpStatus, type ScheduledGame, type ScheduleInput } from "@/lib/account-api";
import { clubTimeZone } from "@/lib/club-format";
import { useClub } from "../data";
import { cleanMoneyInput, firstName, money } from "../format";
import { useNav } from "../nav";
import { Avatar, Card, Empty, ErrorLine, FaceStack, FooterBar, SectionTitle, Seg, Sheet, StakesField, SubHeader, useBusy, useConfirm, useToast } from "../ui";

export const SCHEDULE_KEY = ["schedule"];

function when(iso: string, style: "long" | "short" = "long"): string {
  const date = new Date(iso);
  const options: Intl.DateTimeFormatOptions =
    style === "long"
      ? { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }
      : { weekday: "short", hour: "numeric", minute: "2-digit" };
  try {
    return date.toLocaleString(undefined, { ...options, timeZone: clubTimeZone() || undefined });
  } catch {
    return date.toLocaleString(undefined, options);
  }
}

/** "Tonight", "Tomorrow", "In 3 days", "Started 2h ago". */
export function countdown(iso: string, now = Date.now()): string {
  const ms = new Date(iso).getTime() - now;
  const hours = ms / 3_600_000;
  if (hours < 0) return hours > -6 ? "On now" : "Earlier today";
  if (hours < 1) return `In ${Math.max(1, Math.round(ms / 60_000))} min`;
  if (hours < 12) return `In ${Math.round(hours)}h`;
  const days = Math.round(hours / 24);
  return days <= 1 ? "Tomorrow" : `In ${days} days`;
}

function inviteText(club: string, game: ScheduledGame): string {
  const bits = [
    `♠️ ${club}: ${game.title || (game.kind === "tournament" ? "Tournament" : "Cash game")}`,
    `🗓 ${when(game.startsAt)}`,
    game.location ? `📍 ${game.location}` : null,
    game.kind === "cash" && game.stakes ? `🎲 Stakes: ${game.stakes}` : null,
    game.buyIn ? `💵 ${money(game.buyIn)} buy-in` : null,
    game.seats ? `🪑 ${game.seats} seats, ${game.rsvps.going.length} taken` : game.rsvps.going.length ? `✅ ${game.rsvps.going.length} in so far` : null,
    game.note,
    `RSVP: ${window.location.origin}`,
  ];
  return bits.filter(Boolean).join("\n");
}

async function shareText(text: string, toast: (t: string) => void) {
  try {
    if (navigator.share) await navigator.share({ text });
    else {
      await navigator.clipboard.writeText(text);
      toast("Copied. Paste it in your group chat");
    }
  } catch (problem) {
    if ((problem as { name?: string })?.name !== "AbortError") toast("Couldn't share from this browser");
  }
}

function RsvpButtons({ game, onChange, busy }: { game: ScheduledGame; onChange: (status: RsvpStatus) => void; busy: boolean }) {
  const full = game.seats !== null && game.rsvps.going.length >= game.seats && game.myStatus !== "in";
  const options: Array<{ id: RsvpStatus; label: string }> = [
    { id: "in", label: full ? "Join waitlist" : "I'm in" },
    { id: "maybe", label: "Maybe" },
    { id: "out", label: "Can't" },
  ];
  return (
    <div className="mt-3 grid grid-cols-3 gap-1.5" role="group" aria-label="Your answer">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          disabled={busy}
          aria-pressed={game.myStatus === option.id}
          data-testid={`rsvp-${option.id}`}
          onClick={() => onChange(option.id)}
          className={`chip h-10 justify-center text-sm ${option.id === "in" && game.myStatus === "in" ? "on" : ""}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Standings: the next scheduled game with a one-tap RSVP. Hidden when nothing is scheduled. */
export function NextGameCard() {
  const club = useClub();
  const nav = useNav();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const query = useQuery({ queryKey: SCHEDULE_KEY, queryFn: () => accountApi.schedule(), staleTime: 60_000, retry: false });
  const game = query.data?.games[0];
  if (!game) {
    return null;
  }
  const answer = async (status: RsvpStatus) => {
    setBusy(true);
    try {
      client.setQueryData(SCHEDULE_KEY, await accountApi.rsvp(game.id, status));
    } finally {
      setBusy(false);
    }
  };
  const waitingSpot = game.rsvps.waiting.findIndex((n) => n.toLowerCase() === club.me.toLowerCase());

  return (
    <Card className="mt-3 p-4" testId="card-next-game">
      <button type="button" className="flex w-full items-start gap-3 text-left" onClick={() => setOpen(true)}>
        <span className="flex h-11 w-11 flex-none items-center justify-center rounded-2xl bg-lime/10 text-lime"><CalendarClock className="h-5 w-5" /></span>
        <span className="min-w-0 flex-1">
          <span className="lbl text-lime">{countdown(game.startsAt)}</span>
          <span className="block truncate text-base font-bold">{game.title || (game.kind === "tournament" ? "Tournament" : "Cash game")}</span>
          <span className="block truncate text-xs text-muted-foreground">{when(game.startsAt)}{game.location ? ` · ${game.location}` : ""}{game.kind === "cash" && game.stakes ? ` · ${game.stakes}` : ""}{game.buyIn ? ` · ${money(game.buyIn)}` : ""}</span>
        </span>
        <span className="flex flex-col items-end gap-1">
          {game.rsvps.going.length > 0 && <FaceStack names={game.rsvps.going} size={22} max={4} />}
          <span className="text-[11px] text-muted-foreground">{game.seats ? `${game.rsvps.going.length}/${game.seats}` : `${game.rsvps.going.length} in`}</span>
        </span>
      </button>
      <RsvpButtons game={game} onChange={(s) => void answer(s)} busy={busy} />
      {waitingSpot >= 0 && <p className="mt-2 text-xs font-semibold text-gold">Full. You're number {waitingSpot + 1} on the waitlist.</p>}
      <GameSheet game={open ? game : null} onClose={() => setOpen(false)} onManage={club.isAdmin ? () => { setOpen(false); nav.push({ name: "schedule", id: game.id }); } : undefined} />
    </Card>
  );
}

function GameSheet({ game, onClose, onManage }: { game: ScheduledGame | null; onClose: () => void; onManage?: () => void }) {
  const club = useClub();
  const toast = useToast();
  if (!game) return null;
  const groups: Array<[string, string[], string]> = [
    ["Going", game.rsvps.going, "text-lime"],
    ["Waitlist", game.rsvps.waiting, "text-gold"],
    ["Maybe", game.rsvps.maybe, "text-muted-foreground"],
    ["Can't make it", game.rsvps.out, "text-coral"],
  ];
  return (
    <Sheet open onClose={onClose} title={game.title || (game.kind === "tournament" ? "Tournament" : "Cash game")} line={`${when(game.startsAt)}${game.location ? ` · ${game.location}` : ""}${game.kind === "cash" && game.stakes ? ` · ${game.stakes}` : ""}`} testId="sheet-next-game">
      {game.note && <p className="mt-3 whitespace-pre-wrap text-sm text-muted-foreground">{game.note}</p>}
      <div className="mt-4 grid gap-3">
        {groups.filter(([, names]) => names.length > 0).map(([label, names, tone]) => (
          <div key={label}>
            <p className={`lbl ${tone}`}>{label} · {names.length}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {names.map((name) => (
                <span key={name} className="flex items-center gap-1.5 rounded-full bg-[#1B1E27] py-1 pl-1 pr-3 text-sm"><Avatar name={name} size={24} />{firstName(name)}</span>
              ))}
            </div>
          </div>
        ))}
        {groups.every(([, names]) => names.length === 0) && <p className="text-sm text-muted-foreground">No answers yet.</p>}
      </div>
      <div className="mt-5 grid gap-2">
        <button type="button" className="btn btn-s" onClick={() => void shareText(inviteText(club.title, game), toast)} data-testid="button-share-invite"><Share2 className="h-5 w-5" />Share to the group chat</button>
        {onManage && <button type="button" className="btn btn-s" onClick={onManage}><Pencil className="h-5 w-5" />Change or remove</button>}
      </div>
    </Sheet>
  );
}

// ------------------------------------------------------------------ admin screen

const toLocalInput = (iso: string) => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Next Friday at 7pm, local time: a sensible first suggestion. */
function suggestedStart(): string {
  const d = new Date();
  d.setDate(d.getDate() + ((5 - d.getDay() + 7) % 7 || 7));
  d.setHours(19, 0, 0, 0);
  return toLocalInput(d.toISOString());
}

export function ScheduleScreen({ id }: { id?: number }) {
  const club = useClub();
  const nav = useNav();
  const client = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const query = useQuery({ queryKey: SCHEDULE_KEY, queryFn: () => accountApi.schedule() });
  const games = query.data?.games ?? [];
  const editing = useMemo(() => (id !== undefined ? games.find((g) => g.id === id) ?? null : null), [games, id]);
  const [form, setForm] = useState<ScheduleInput | null>(null);
  const current: ScheduleInput = form ?? (editing
    ? { startsAt: toLocalInput(editing.startsAt), kind: editing.kind, title: editing.title ?? "", location: editing.location ?? "", buyIn: editing.buyIn ? String(editing.buyIn) : "", stakes: editing.stakes ?? "", note: editing.note ?? "", repeat: editing.repeat, seats: editing.seats ? String(editing.seats) : "" }
    : { startsAt: suggestedStart(), kind: "cash", title: "", location: "", buyIn: "10", stakes: "", note: "", repeat: "none", seats: "" });
  const set = (patch: Partial<ScheduleInput>) => setForm({ ...current, ...patch });
  const { busy, error, run } = useBusy();

  const save = () =>
    run(async () => {
      const input = { ...current, startsAt: new Date(current.startsAt).toISOString() };
      if (editing) await accountApi.updateScheduledGame(editing.id, input);
      else await accountApi.scheduleGame(input);
      await client.invalidateQueries({ queryKey: SCHEDULE_KEY });
      toast(editing ? "Game updated" : "Game scheduled. Share it so people can RSVP");
      setForm(null);
      if (editing) nav.back();
    });

  if (!club.isAdmin) {
    return (<div><SubHeader title="Schedule" /><div className="px-4"><Empty title="Admins only" body="Ask a club admin to put games on the calendar." /></div></div>);
  }

  return (
    <div className="screen-enter pb-32">
      <SubHeader title={editing ? "Change game" : "Schedule a game"} />
      <div className="px-4">
        <Card className="px-4 py-3">
          <Seg value={current.kind} onChange={(kind) => set({ kind, stakes: kind === "cash" ? current.stakes : "" })} label="Type" options={[{ id: "cash", label: "Cash game" }, { id: "tournament", label: "Tournament" }]} />
          <label className="flabel" htmlFor="s-when">When</label>
          <input id="s-when" type="datetime-local" className="field" value={current.startsAt} onChange={(e) => set({ startsAt: e.target.value })} data-testid="input-schedule-when" />
          <label className="flabel" htmlFor="s-title">Name (optional)</label>
          <input id="s-title" className="field" maxLength={80} value={current.title} onChange={(e) => set({ title: e.target.value })} placeholder="Friday night game" />
          <label className="flabel" htmlFor="s-where">Where (optional)</label>
          <input id="s-where" className="field" maxLength={120} value={current.location} onChange={(e) => set({ location: e.target.value })} placeholder="Sam's place" />
          <div className="grid grid-cols-2 gap-3">
            <div><label className="flabel" htmlFor="s-buyin">Buy-in</label><input id="s-buyin" className="field" inputMode="decimal" value={current.buyIn} onChange={(e) => set({ buyIn: cleanMoneyInput(e.target.value) })} /></div>
            <div><label className="flabel" htmlFor="s-seats">Seats (optional)</label><input id="s-seats" className="field" inputMode="numeric" value={current.seats} onChange={(e) => set({ seats: e.target.value.replace(/\D/g, "") })} placeholder="No limit" /></div>
          </div>
          {current.kind === "cash" && (
            <div className="mt-3">
              <StakesField value={current.stakes ?? ""} onChange={(stakes) => set({ stakes })} testId="input-schedule-stakes" chipPrefix="schedule-stakes" />
            </div>
          )}
          <p className="flabel">Repeats</p>
          <Seg value={current.repeat} onChange={(repeat) => set({ repeat })} label="Repeats" options={[{ id: "none", label: "Once" }, { id: "weekly", label: "Weekly" }, { id: "fortnightly", label: "Fortnightly" }]} />
          <label className="flabel" htmlFor="s-note">Note (optional)</label>
          <textarea id="s-note" className="field" rows={2} maxLength={500} value={current.note} onChange={(e) => set({ note: e.target.value })} placeholder="BYO drinks. Doors at 6:30." />
          <ErrorLine text={error} />
        </Card>
        {editing && (
          <button type="button" className="btn btn-d mt-3" onClick={() => confirm({ title: "Remove this game?", line: "It comes off the calendar with everyone's answers.", action: "Remove", run: async () => { await accountApi.unscheduleGame(editing.id); await client.invalidateQueries({ queryKey: SCHEDULE_KEY }); toast("Removed"); nav.back(); } })}>
            <Trash2 className="h-5 w-5" />Remove from the calendar
          </button>
        )}

        {!editing && games.length > 0 && (
          <>
            <SectionTitle>On the calendar</SectionTitle>
            <Card className="overflow-hidden py-1">
              {games.map((game) => (
                <button key={game.id} type="button" className="row-item" onClick={() => nav.push({ name: "schedule", id: game.id })}>
                  <CalendarClock className="h-5 w-5 text-lime" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold">{game.title || (game.kind === "tournament" ? "Tournament" : "Cash game")}</span>
                    <span className="flex items-center gap-2 text-xs text-muted-foreground">
                      {when(game.startsAt)}
                      {game.repeat !== "none" && <span className="flex items-center gap-0.5"><Repeat2 className="h-3 w-3" />{game.repeat}</span>}
                      {game.location && <span className="flex items-center gap-0.5"><MapPin className="h-3 w-3" />{game.location}</span>}
                    </span>
                  </span>
                  <span className="flex items-center gap-1 text-xs text-muted-foreground"><Users className="h-3.5 w-3.5" />{game.rsvps.going.length} in</span>
                </button>
              ))}
            </Card>
          </>
        )}
      </div>
      <FooterBar>
        <button type="button" className="btn btn-p" disabled={busy || !current.startsAt} onClick={() => void save()} data-testid="button-schedule-save">
          {busy ? "Saving…" : editing ? "Save changes" : "Put it on the calendar"}
        </button>
      </FooterBar>
    </div>
  );
}

