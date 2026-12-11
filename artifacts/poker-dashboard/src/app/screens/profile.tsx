// One player: their all-time line, the numbers that matter, points this month and every game.
import { useMemo, useRef, useState } from "react";
import { Camera, ChevronRight, Flame, Percent, Star, Target, TrendingDown, TrendingUp, Trophy, Wallet } from "lucide-react";
import { AVATAR_PRESETS, AvatarArt } from "@/components/avatar-art";
import { shrinkImageToDataUrl, useAvatarMutations } from "@/lib/avatars";
import { pointsFor } from "@/lib/points";
import { careerFor } from "@/lib/career";
import { buildResultsByGame } from "@/lib/club-charts";
import { Columns } from "../charts";
import { BadgeIcons, FormDots, HeadToHead, PointsSheet, RegularOpponents, TrophyShelf } from "../insights";
import { useClub } from "../data";
import { dayLabel, errorText, money, monthTitle, nameKey, netColor, netTone, ordinal, placeColor, plural, round2, samePerson } from "../format";
import { useNav } from "../nav";
import { Avatar, Card, Empty, ErrorLine, SectionTitle, Sheet, SubHeader, useToast } from "../ui";

export function ProfileScreen({ player }: { player: string }) {
  const club = useClub();
  const nav = useNav();
  const [pictureOpen, setPictureOpen] = useState(false);
  const isMe = samePerson(player, club.me);
  const key = nameKey(player);

  const rank = club.allTime.findIndex((row) => nameKey(row.name) === key);
  const total = club.allTime[rank];
  const played = useMemo(
    () =>
      club.games
        .map((game) => ({ game, row: game.players.find((p) => nameKey(p.name) === key) }))
        .filter((item): item is { game: (typeof club.games)[number]; row: NonNullable<(typeof item)["row"]> } => !!item.row),
    [club.games, key],
  );
  const net = total?.net ?? round2(played.reduce((sum, item) => sum + item.row.net, 0));
  const buyIns = total?.buyIns ?? played.reduce((sum, item) => sum + item.row.buyIn, 0);
  const wins = total?.wins ?? 0;
  const best = played.reduce<(typeof played)[number] | null>((top, item) => (!top || item.row.net > top.row.net ? item : top), null);
  const streak = (() => {
    let count = 0;
    for (const item of played) {
      if (item.row.net > 0) count += 1;
      else break;
    }
    return count;
  })();
  const month = club.months[0];
  const points = useMemo(() => (month ? pointsFor(club.pointsFor(month), player) : null), [month, club, player]);
  const [pointsOpen, setPointsOpen] = useState(false);
  const career = careerFor(club.careers, player);
  const byGame = useMemo(() => buildResultsByGame(club.chartSessions, player), [club.chartSessions, player]);

  const stats = [
    { label: "Games", value: String(played.length || total?.games || 0), icon: Target, color: "#8CC2FF" },
    { label: "Wins", value: String(wins), icon: Trophy, color: "#FFC560" },
    { label: "Avg per game", value: money(played.length ? net / played.length : 0, true), icon: TrendingUp, color: netColor(net) },
    { label: "Return", value: `${buyIns > 0 ? Math.round((net / buyIns) * 100) : 0}%`, icon: Percent, color: netColor(net) },
    { label: "Best game", value: best ? money(best.row.net, true) : "–", icon: Star, color: "#C8F560" },
    { label: "Worst game", value: played.length ? money(Math.min(...played.map((i) => i.row.net)), true) : "–", icon: TrendingDown, color: "#FF8A65" },
    { label: "In profit", value: `${played.length ? Math.round((played.filter((i) => i.row.net > 0).length / played.length) * 100) : 0}%`, icon: Wallet, color: "#8CC2FF" },
    { label: streak > 1 ? "Winning streak now" : "Longest win streak", value: String(streak > 1 ? streak : career?.longestWinStreak ?? 0), icon: Flame, color: "#FF8A65" },
  ];

  return (
    <div className="screen-enter pb-10">
      <SubHeader title={isMe ? "Your stats" : player} />
      <div className="px-4">
        <Card className="relative overflow-hidden p-5" testId="card-profile">
          <div className="flex items-center gap-4">
            <button type="button" disabled={!isMe} onClick={() => setPictureOpen(true)} aria-label={isMe ? "Change your picture" : undefined} className="relative rounded-full">
              <Avatar name={player} size={64} ring={rank >= 0 ? placeColor(rank + 1) : undefined} />
              {isMe && <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-lime text-background"><Camera className="h-3.5 w-3.5" /></span>}
            </button>
            <div className="min-w-0 flex-1">
              <h2 data-testid="text-profile-name" className="disp truncate text-2xl font-bold">{player}<BadgeIcons name={player} /></h2>
              <p className="text-sm text-muted-foreground">{rank >= 0 ? `${ordinal(rank + 1)} of ${club.allTime.length} all time` : "No games yet"}</p>
              <div className="mt-1.5"><FormDots player={player} /></div>
            </div>
          </div>
          <p className="lbl mt-5">All-time net</p>
          <p data-testid="text-profile-net" className={`disp num text-[40px] font-bold leading-tight ${netTone(net)}`}>{money(net, true)}</p>
          <Sparkline values={[...played].reverse().map((item) => item.row.net)} />
        </Card>

        <div className="mt-3 grid grid-cols-2 gap-2.5">
          {stats.map((stat) => (
            <Card key={stat.label} className="flex items-center gap-3 rounded-2xl p-3.5">
              <span className="flex h-9 w-9 flex-none items-center justify-center rounded-xl" style={{ background: `${stat.color}22` }}>
                <stat.icon className="h-[18px] w-[18px]" style={{ color: stat.color }} />
              </span>
              <span className="min-w-0">
                <span className="disp num block text-[17px] font-bold">{stat.value}</span>
                <span className="block truncate text-xs text-muted-foreground">{stat.label}</span>
              </span>
            </Card>
          ))}
        </div>

        {month && (
          <button type="button" disabled={!points} onClick={() => setPointsOpen(true)} data-testid="card-profile-points" className="card mt-3 flex w-full items-center gap-3 p-4 text-left">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet/15 text-violet"><Star className="h-5 w-5" /></span>
            <span className="flex-1">
              <span className="block text-xs font-semibold text-muted-foreground">Club points, {monthTitle(month)}</span>
              <span className="block text-sm font-semibold">{points ? `${ordinal(points.rank)} · ${plural(points.nights, "game")} · see how` : "Not scored this month"}</span>
            </span>
            <span className="disp num text-2xl font-bold text-violet">{points ? Math.round(points.points) : 0}</span>
            {points && <ChevronRight className="h-4 w-4 text-[#5C6270]" />}
          </button>
        )}
        {month && <PointsSheet row={pointsOpen ? points : null} month={month} onClose={() => setPointsOpen(false)} />}

        {byGame.length >= 2 && (
          <>
            <SectionTitle>Game by game</SectionTitle>
            <Card className="p-4" testId="card-results-by-game">
              <Columns items={byGame.map((g) => ({ key: `${g.date}-${g.sessionNumber}`, value: g.net, label: `${dayLabel(g.date)} · ${plural(g.playerCount, "player")}` }))} />
            </Card>
          </>
        )}

        <TrophyShelf player={player} />
        {!isMe && <HeadToHead player={player} />}
        <RegularOpponents player={player} />

        <SectionTitle>Games</SectionTitle>
        {played.length === 0 ? (
          <Empty title="No games yet" body="Results show up here after their first game." />
        ) : (
          <Card className="overflow-hidden py-1">
            {played.map(({ game, row }) => (
              <button type="button" key={game.key} className="row-item" onClick={() => nav.push({ name: "game", id: game.key })}>
                <span className="flex-1">
                  <span className="block text-[15px] font-semibold">{game.kind === "tournament" ? game.title : "Cash game"}</span>
                  <span className="block text-xs text-muted-foreground">
                    {dayLabel(game.date)}
                    {row.place ? ` · ${ordinal(row.place)} of ${game.players.length}` : ` · ${plural(game.players.length, "player")}`}
                    {row.knockouts ? ` · ${row.knockouts} KO` : ""}
                  </span>
                </span>
                <span className={`disp num font-bold ${netTone(row.net)}`}>{money(row.net, true)}</span>
              </button>
            ))}
          </Card>
        )}
      </div>
      {isMe && <PictureSheet open={pictureOpen} onClose={() => setPictureOpen(false)} />}
    </div>
  );
}

/** Running total across the player's games, oldest to newest. */
function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const points: number[] = [];
  values.reduce((sum, value) => {
    points.push(sum + value);
    return sum + value;
  }, 0);
  const all = [0, ...points];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = max - min || 1;
  const width = 320;
  const height = 70;
  const x = (index: number) => (index / (all.length - 1)) * width;
  const y = (value: number) => height - 6 - ((value - min) / span) * (height - 12);
  const path = all.map((value, index) => `${index ? "L" : "M"}${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(" ");
  const last = all[all.length - 1];
  const color = netColor(last);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="mt-3 h-[70px] w-full" aria-hidden="true" preserveAspectRatio="none">
      <line x1="0" x2={width} y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,0.08)" strokeDasharray="4 4" />
      <path d={`${path} L${width},${height} L0,${height} Z`} fill={color} opacity="0.08" />
      <path d={path} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function PictureSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { save, remove } = useAvatarMutations();
  const toast = useToast();
  const [error, setError] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const pick = (preset: string) =>
    save.mutate({ kind: "preset", preset }, { onSuccess: () => { toast("Picture updated"); onClose(); }, onError: (e) => setError(errorText(e)) });
  const upload = async (input: File | undefined) => {
    if (!input) return;
    try {
      const imageDataUrl = await shrinkImageToDataUrl(input);
      save.mutate({ kind: "upload", imageDataUrl }, { onSuccess: () => { toast("Photo uploaded"); onClose(); }, onError: (e) => setError(errorText(e)) });
    } catch (problem) {
      setError(errorText(problem));
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title="Your picture" line="Shown next to your name everywhere in the club." testId="sheet-picture">
      <div className="mt-4 grid grid-cols-4 gap-2.5">
        {AVATAR_PRESETS.map((preset) => (
          <button key={preset.id} type="button" onClick={() => pick(preset.id)} aria-label={preset.label} className="aspect-square overflow-hidden rounded-full bg-[#1B1E27]">
            <AvatarArt preset={preset.id} uid={`pick-${preset.id}`} />
          </button>
        ))}
      </div>
      <input ref={file} type="file" accept="image/*" className="hidden" onChange={(event) => void upload(event.target.files?.[0])} />
      <ErrorLine text={error} />
      <div className="mt-5 grid gap-2.5">
        <button type="button" className="btn btn-p" disabled={save.isPending} onClick={() => file.current?.click()}><Camera className="h-5 w-5" />Upload a photo</button>
        <button type="button" className="btn btn-s" disabled={remove.isPending} onClick={() => remove.mutate(undefined, { onSuccess: () => { toast("Back to initials"); onClose(); } })}>Use my initials</button>
      </div>
    </Sheet>
  );
}
