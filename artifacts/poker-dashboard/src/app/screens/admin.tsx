// Members, invites, club settings, import/export and the jackpot. The import, merge, AI key,
// settle-history and jackpot tools are the existing tested components, set inside the new screens.
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy, Plus, Search, Share2 } from "lucide-react";
import { accountApi, inviteLink, type InviteRow, type MemberRow } from "@/lib/account-api";
import { pointsExamples } from "@/lib/points";
import { looksLikeJunk, suggestDuplicates, type PersonRow } from "@/lib/admin-people";
import { useClubSettings, type PresetChoice } from "@/components/club-settings-context";
import { MergeNames } from "@/components/merge-names";
import { SettleHistory } from "@/components/settle-history";
import { AiReaderSettings } from "@/components/ai-reader-settings";
import { SmartImport } from "@/components/smart-import";
import { ClubDataPanel } from "@/components/club-data-panel";
import { JackpotPanel, JACKPOT_KEY } from "@/components/jackpot-panel";
import { ME_KEY, useClub } from "../data";
import { money, plural, samePerson } from "../format";
import { Avatar, Card, ErrorLine, SectionTitle, Seg, Sheet, SkeletonList, SubHeader, useBusy, useConfirm, useToast } from "../ui";

const ROLE_LABEL = { owner: "Owner", admin: "Admin", member: "Member" } as const;
const MEMBERS_KEY = ["club-members"];
const OVERVIEW_KEY = ["admin-overview"];

export function MembersScreen() {
  const club = useClub();
  const client = useQueryClient();
  const confirm = useConfirm();
  const toast = useToast();
  const { busy, error, run } = useBusy();
  const query = useQuery({ queryKey: MEMBERS_KEY, queryFn: () => accountApi.members() });
  const [picked, setPicked] = useState<MemberRow | null>(null);
  const [newName, setNewName] = useState("");
  const [mergeOpen, setMergeOpen] = useState(false);
  const [find, setFind] = useState("");
  const isOwner = club.role === "owner";
  const members = query.data?.members ?? [];
  const overview = useQuery({ queryKey: OVERVIEW_KEY, queryFn: () => accountApi.adminOverview(), enabled: club.isAdmin, retry: false });
  // Games per name come from the standings the app already has.
  const people = useMemo<PersonRow[]>(
    () => members.map((m) => ({ playerId: m.playerId, name: m.name, role: m.role, played: club.allTime.find((row) => samePerson(row.name, m.name))?.games ?? 0 })),
    [members, club.allTime],
  );
  const playedBy = new Map(people.map((person) => [person.playerId, person]));
  const dupes = club.isAdmin ? suggestDuplicates(people).length : 0;
  const needle = find.trim().toLowerCase();
  const matches = (m: MemberRow) => !needle || m.name.toLowerCase().includes(needle);
  const withAccount = members.filter((m) => m.role && matches(m));
  const noAccount = members.filter((m) => !m.role && matches(m));
  const reload = async () => {
    await client.invalidateQueries({ queryKey: MEMBERS_KEY });
    await client.invalidateQueries({ queryKey: OVERVIEW_KEY });
  };
  const act = (work: () => Promise<unknown>, done?: string) =>
    run(async () => {
      await work();
      await reload();
      setPicked(null);
      if (done) toast(done);
    });

  const row = (member: MemberRow) => {
    const self = samePerson(member.name, club.me);
    const person = playedBy.get(member.playerId);
    const canClaim = !member.role && !club.account?.clubs.find((c) => c.slug === club.account?.active)?.playerName;
    return (
      <button
        key={member.playerId}
        type="button"
        className="row-item"
        data-testid={`member-${member.playerId}`}
        onClick={() => setPicked(member)}
      >
        <Avatar name={member.name} size={40} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold">{member.name}{self && <span className="ml-2 text-xs font-normal text-muted-foreground">you</span>}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {member.role ? ROLE_LABEL[member.role] : "No account yet"}
            {club.isAdmin && member.email ? ` · ${member.email}` : ""}
            {club.isAdmin && person ? ` · ${person.played === 0 ? "no games" : plural(person.played, "game")}` : ""}
          </span>
        </span>
        {club.isAdmin && person && looksLikeJunk(person) && <span className="text-xs font-bold text-gold">CHECK NAME</span>}
        {member.role === "owner" && <span className="text-xs font-bold text-gold">OWNER</span>}
        {member.role === "admin" && <span className="text-xs font-bold text-violet">ADMIN</span>}
        {canClaim && <span className="text-xs font-semibold text-lime">That's me?</span>}
      </button>
    );
  };

  const p = picked;
  const pSelf = p ? samePerson(p.name, club.me) : false;
  return (
    <div className="screen-enter pb-12">
      <SubHeader title="Members" />
      <div className="px-4">
        {members.length > 8 && (
          <div className="relative mt-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input type="search" className="field pl-10" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search names" aria-label="Search members" data-testid="input-members-search" />
          </div>
        )}
        {query.isLoading ? (
          <SkeletonList rows={6} />
        ) : (
          <>
            <SectionTitle>{plural(withAccount.length, "member")}</SectionTitle>
            <Card className="overflow-hidden py-1" testId="list-members">{withAccount.map(row)}</Card>
            {noAccount.length > 0 && (
              <>
                <SectionTitle>Players without an account</SectionTitle>
                <p className="-mt-1 mb-2 text-xs text-muted-foreground">Their results are here. When they join with an invite they can pick their name.</p>
                <Card className="overflow-hidden py-1" testId="list-players">{noAccount.map(row)}</Card>
              </>
            )}
          </>
        )}
        {club.isAdmin && (
          <>
            <SectionTitle>Add a player</SectionTitle>
            <Card className="p-4">
              <div className="flex gap-2">
                <input className="field flex-1" data-testid="input-add-player" value={newName} maxLength={60} onChange={(e) => setNewName(e.target.value)} placeholder="Name" aria-label="New player's name" />
                <button type="button" className="btn btn-s w-auto px-4" disabled={busy || newName.trim().length < 1} onClick={() => void act(async () => { await accountApi.addPlayer(newName.trim()); setNewName(""); }, "Player added")}>
                  <Plus className="h-4 w-4" />Add
                </button>
              </div>
              <button type="button" className="mt-3 text-left text-sm font-semibold text-lime" onClick={() => setMergeOpen(true)} data-testid="button-open-merge">Merge two names for the same person{dupes > 0 ? ` (${dupes} possible ${dupes === 1 ? "duplicate" : "duplicates"})` : ""}</button>
            </Card>
            {(overview.data?.activity.length ?? 0) > 0 && (
              <>
                <SectionTitle>Recent admin activity</SectionTitle>
                <Card className="overflow-hidden py-1" testId="list-admin-activity">
                  {overview.data!.activity.slice(0, 8).map((entry) => (
                    <div key={entry.id} className="border-b border-white/5 px-4 py-2.5 last:border-b-0">
                      <p className="text-[13px]">{entry.detail}</p>
                      <p className="text-[11px] text-muted-foreground">{new Date(entry.at).toLocaleString()}</p>
                    </div>
                  ))}
                </Card>
              </>
            )}
          </>
        )}
        <ErrorLine text={error} />
      </div>

      <Sheet open={!!p} onClose={() => setPicked(null)} title={p?.name ?? ""} line={p ? (p.role ? ROLE_LABEL[p.role] : "No account yet") : ""} testId="sheet-member">
        {p && (
          <div className="mt-4 grid gap-2">
            {!p.role && !club.account?.clubs.find((c) => c.slug === club.account?.active)?.playerName && (
              <button type="button" className="btn btn-p" data-testid={`button-claim-${p.playerId}`} onClick={() => confirm({
                title: `Is ${p.name} you?`,
                line: "Your results and profile will use that name.",
                action: "That's me",
                danger: false,
                run: async () => {
                  await accountApi.claimPlayer(p.playerId);
                  await client.invalidateQueries({ queryKey: ME_KEY });
                  window.location.reload();
                },
              })}>That's me</button>
            )}
            {club.isAdmin && isOwner && p.role && p.role !== "owner" && !pSelf && (
              <button type="button" className="btn btn-s" disabled={busy} onClick={() => void act(() => accountApi.setRole(p.playerId, p.role === "admin" ? "member" : "admin"), "Role changed")}>
                {p.role === "admin" ? "Make member" : "Make admin"}
              </button>
            )}
            {isOwner && p.role && p.role !== "owner" && p.claimed && !pSelf && (
              <button type="button" className="btn btn-s" data-testid={`button-make-owner-${p.playerId}`} onClick={() => confirm({
                title: `Make ${p.name} the owner?`,
                line: "You'll become an admin.",
                action: "Make owner",
                danger: false,
                run: async () => {
                  await accountApi.setRole(p.playerId, "owner");
                  window.location.reload();
                },
              })}>Make owner</button>
            )}
            {club.isAdmin && p.role && p.role !== "owner" && !pSelf && (isOwner || p.role === "member") && (
              <button type="button" className="btn btn-d" onClick={() => confirm({
                title: `Remove ${p.name} from the club?`,
                line: "Their results stay.",
                action: "Remove",
                danger: true,
                run: async () => {
                  await accountApi.removeMember(p.playerId);
                  await reload();
                  setPicked(null);
                },
              })}>Remove from club</button>
            )}
            <p className="mt-1 text-center text-xs text-muted-foreground">{p.joinedAt ? `Joined ${new Date(p.joinedAt).toLocaleDateString()}` : ""}</p>
          </div>
        )}
      </Sheet>

      <Sheet open={mergeOpen} onClose={() => setMergeOpen(false)} title="Merge names" line="Move one name's results onto another. This can't be undone." testId="sheet-merge">
        <div className="mt-3">
          <MergeNames people={people} mine={club.me} onMerged={() => { void club.refresh(); setMergeOpen(false); toast("Names merged"); }} />
        </div>
      </Sheet>
    </div>
  );
}

function InviteCard({ invite, clubName }: { invite: InviteRow; clubName: string }) {
  const [copied, setCopied] = useState(false);
  const link = inviteLink(invite.code);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      window.prompt("Copy this invite link", link);
    }
  };
  const share = async () => {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: clubName, text: `Join ${clubName}`, url: link });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    await copy();
  };
  return (
    <div data-testid={`invite-${invite.code}`}>
      <div className="mx-auto w-fit rounded-2xl bg-white p-3"><QRCodeSVG value={link} size={176} /></div>
      <p className="num mt-3 break-all text-center text-xs text-muted-foreground">{link}</p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" className="btn btn-s" onClick={() => void copy()} data-testid="button-copy-invite">{copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}{copied ? "Copied" : "Copy"}</button>
        <button type="button" className="btn btn-p" onClick={() => void share()} data-testid="button-share-invite"><Share2 className="h-4 w-4" />Share</button>
      </div>
      <p className="mt-2 text-center text-[11px] text-muted-foreground">
        {invite.uses} joined{invite.maxUses ? ` of ${invite.maxUses}` : ""}
        {invite.expiresAt ? ` · expires ${new Date(invite.expiresAt).toLocaleDateString()}` : ""}
      </p>
    </div>
  );
}

export function InviteScreen() {
  const club = useClub();
  const client = useQueryClient();
  const confirm = useConfirm();
  const { busy, error, run } = useBusy();
  const [kind, setKind] = useState<"member" | "admin">("member");
  const key = ["club-invites", club.isAdmin];
  const query = useQuery({ queryKey: key, queryFn: () => (club.isAdmin ? accountApi.invites() : accountApi.shareableInvites()) });
  const usable = (query.data?.invites ?? []).filter((i) => i.usable && i.role === kind);
  const current = usable[0];
  const reload = () => client.invalidateQueries({ queryKey: key });
  const create = () => run(async () => {
    await accountApi.createInvite({ role: kind });
    await reload();
  });
  return (
    <div className="screen-enter pb-12">
      <SubHeader title="Invite people" />
      <div className="px-4">
        {club.role === "owner" && (
          <div className="mb-3"><Seg label="Invite as" value={kind} onChange={setKind} options={[{ id: "member", label: "Member" }, { id: "admin", label: "Admin" }]} /></div>
        )}
        <Card className="p-5" testId="invite-qr">
          {query.isLoading ? <SkeletonList rows={2} /> : current ? (
            <InviteCard invite={current} clubName={club.title} />
          ) : (
            <div className="py-4 text-center">
              <p className="text-[15px] font-semibold">No {kind} link yet</p>
              {club.isAdmin ? (
                <button type="button" className="btn btn-p mt-4" disabled={busy} onClick={() => void create()} data-testid="button-new-invite">Make an invite link</button>
              ) : (
                <p className="mt-1 text-sm text-muted-foreground">Ask an admin to make one.</p>
              )}
            </div>
          )}
        </Card>
        <p className="mt-3 text-center text-xs leading-5 text-muted-foreground">
          {kind === "admin" ? "Anyone who joins with this link can record and edit games." : "People who join pick their name, or claim one already in the results."}
        </p>
        {club.isAdmin && current && (
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button type="button" className="btn btn-s" disabled={busy} onClick={() => void create()}>New link</button>
            <button type="button" className="btn btn-d" disabled={busy} data-testid="button-revoke-invite" onClick={() => confirm({
              title: "Turn off this link?",
              line: "Nobody new can join with it. People already in stay.",
              action: "Turn off",
              danger: true,
              run: async () => {
                for (const invite of usable) await accountApi.revokeInvite(invite.id);
                await reload();
              },
            })}>Turn off link</button>
          </div>
        )}
        <ErrorLine text={error} />
      </div>
    </div>
  );
}

const CURRENCIES = ["AUD", "NZD", "USD", "CAD", "GBP", "EUR", "SGD", "HKD", "INR", "JPY", "CNY", "MYR", "ZAR"];
function timezoneOptions(current: string): string[] {
  let all: string[] = [];
  try {
    all = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  } catch {
    all = [];
  }
  return all.includes(current) ? all : [current, ...all];
}

export function SettingsScreen() {
  const club = useClub();
  const { settings, presets, save } = useClubSettings();
  const confirm = useConfirm();
  const { busy, error, run } = useBusy();
  const [name, setName] = useState(settings.name);
  const [currency, setCurrency] = useState(settings.currency);
  const [timezone, setTimezone] = useState(settings.timezone);
  const [guidelines, setGuidelines] = useState(settings.guidelines ?? "");
  const [preset, setPreset] = useState<PresetChoice>(settings.points.preset);
  const [confirmName, setConfirmName] = useState("");
  const zones = useMemo(() => timezoneOptions(settings.timezone), [settings.timezone]);
  const currencies = CURRENCIES.includes(settings.currency) ? CURRENCIES : [settings.currency, ...CURRENCIES];
  const rules = presets.find((item) => item.id === preset)?.rules ?? settings.points.rules;
  const examples = useMemo(() => pointsExamples(rules).slice(0, 3), [rules]);
  const presetOptions = [
    ...presets.map((item) => ({ id: item.id as PresetChoice, label: item.label })),
    ...(settings.points.preset === "custom" ? [{ id: "custom" as PresetChoice, label: "Custom" }] : []),
  ];

  const submit = () => run(async () => {
    await save({ name, currency, timezone, guidelines, ...(preset === "custom" ? {} : { points: { preset } }) });
    // Names, money and times are used all over the site, so start fresh with the new settings.
    window.location.reload();
  });

  return (
    <div className="screen-enter pb-12">
      <SubHeader title="Club settings" />
      <div className="px-4">
        <Card className="p-4">
          <label className="flabel mt-0" htmlFor="set-name">Club name</label>
          <input id="set-name" data-testid="input-club-name" className="field" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="flabel" htmlFor="set-currency">Money</label>
              <select id="set-currency" className="field" value={currency} onChange={(e) => setCurrency(e.target.value)}>{currencies.map((c) => <option key={c}>{c}</option>)}</select>
            </div>
            <div>
              <label className="flabel" htmlFor="set-tz">Time zone</label>
              <select id="set-tz" className="field" value={timezone} onChange={(e) => setTimezone(e.target.value)}>{zones.map((z) => <option key={z}>{z}</option>)}</select>
            </div>
          </div>
          <label className="flabel" htmlFor="set-rules">House rules</label>
          <textarea id="set-rules" data-testid="input-guidelines" className="field min-h-[140px] py-3 leading-6" value={guidelines} maxLength={4000} onChange={(e) => setGuidelines(e.target.value)} placeholder="Blinds, buy-in limits, who brings the chips..." />
        </Card>

        <SectionTitle>Club points</SectionTitle>
        <Card className="p-4">
          {presetOptions.length > 0 && <Seg label="Points style" value={preset} onChange={setPreset} options={presetOptions} />}
          <p className="mt-3 text-sm leading-6 text-muted-foreground">{presets.find((p) => p.id === preset)?.description ?? "Your club's own numbers."}</p>
          <div className="mt-2 grid gap-1">
            {examples.map((e) => (
              <div key={e.label} className="flex items-center justify-between border-t border-white/5 py-2 text-sm"><span>{e.label}</span><span className="disp num font-bold text-violet">{e.points} pts</span></div>
            ))}
          </div>
        </Card>

        <ErrorLine text={error} />
        <button type="button" className="btn btn-p mt-4" disabled={busy || name.trim().length < 2} onClick={() => void submit()} data-testid="button-save-settings">Save settings</button>

        <SectionTitle>Reading notes with AI</SectionTitle>
        <Card className="p-4"><AiReaderSettings /></Card>

        {club.role === "owner" && (
          <>
            <SectionTitle>Delete the club</SectionTitle>
            <Card className="p-4">
              <p className="text-sm leading-6 text-muted-foreground">Every game, player and invite in {club.title} is deleted for good. Download your results first (Import and export).</p>
              <label className="flabel" htmlFor="del-club">Type the club's name to confirm</label>
              <input id="del-club" className="field" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} placeholder={club.title} />
              <button type="button" className="btn btn-d mt-3" data-testid="button-delete-club" disabled={confirmName.trim() !== settings.name.trim()} onClick={() => confirm({
                title: `Delete ${club.title} for good?`,
                line: "This can't be undone.",
                action: "Delete club",
                danger: true,
                run: async () => {
                  await accountApi.deleteClub(confirmName.trim());
                  window.location.assign("/dashboard");
                },
              })}>Delete club</button>
            </Card>
          </>
        )}
      </div>
    </div>
  );
}

export function DataScreen() {
  const ai = useQuery({ queryKey: ["ai-status"], queryFn: () => accountApi.aiStatus(), retry: false });
  return (
    <div className="screen-enter pb-12">
      <SubHeader title="Import and export" />
      <div className="px-4">
        <Card className="p-4"><SmartImport aiOn={ai.data?.enabled ?? false} /></Card>
        <SectionTitle>Export and other imports</SectionTitle>
        <Card className="p-4"><ClubDataPanel embedded /></Card>
        <SectionTitle>Old debts</SectionTitle>
        <Card className="p-4"><SettleHistory /></Card>
      </div>
    </div>
  );
}

export function JackpotScreen() {
  const club = useClub();
  const query = useQuery({ queryKey: JACKPOT_KEY, queryFn: () => accountApi.jackpot() });
  const total = query.data?.total ?? 0;
  return (
    <div className="screen-enter pb-12">
      <SubHeader title="Bad beat jackpot" />
      <div className="px-4">
        <Card className="relative overflow-hidden p-5 text-center">
          <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(circle at 50% 0%, rgba(255,197,96,0.22), transparent 65%)" }} />
          <p className="lbl relative text-gold">In the pot</p>
          <p data-testid="text-jackpot-total" className="disp num relative mt-1 text-5xl font-bold">{money(total)}</p>
          <p className="relative mt-1 text-sm text-muted-foreground">{query.data ? `From ${plural(query.data.nights, "night")}` : ""}</p>
        </Card>
        <div className="mt-4">
          <JackpotPanel players={club.roster} canPay={club.isAdmin} admin={club.isAdmin} showWhenEmpty />
        </div>
      </div>
    </div>
  );
}
