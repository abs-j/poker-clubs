// You: your spot, then the club and account menus. Admin-only rows only appear for admins.
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Activity, Bell, BookOpen, ChevronRight, Database, Gem, KeyRound, LogOut, Settings, Shield, Smartphone, Repeat, UserPlus, Users, Wallet } from "lucide-react";
import { PaymentDetailsSheet } from "../pay";
import { NotificationsSheet } from "../notifications";
import { useInstallPrompt } from "@/hooks/use-install-prompt";
import { installSteps } from "@/lib/install-platform";
import { accountApi, extractInviteCode } from "@/lib/account-api";
import { pointsExamples } from "@/lib/points";
import { ME_KEY, useClub } from "../data";
import { errorText, money, netTone, ordinal, plural, samePerson } from "../format";
import { useNav } from "../nav";
import { Avatar, Card, ErrorLine, MenuRow, SectionTitle, Sheet, SubHeader, useBusy, useConfirm, useToast } from "../ui";

const ROLE = { owner: "Owner", admin: "Admin", member: "Member" } as const;

export function YouScreen() {
  const club = useClub();
  const nav = useNav();
  const { canInstall, install, helpOpen, setHelpOpen, platform } = useInstallPrompt();
  const [payOpen, setPayOpen] = useState(false);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const rank = club.allTime.findIndex((row) => samePerson(row.name, club.me));
  const net = rank >= 0 ? club.allTime[rank].net : 0;
  const clubs = club.account?.clubs ?? [];
  const steps = installSteps(platform);

  return (
    <div className="screen-enter pb-12">
      <SubHeader title="You" />
      <div className="px-4">
        <button type="button" onClick={() => nav.push({ name: "profile", player: club.me })} className="card flex w-full items-center gap-4 p-4 text-left" data-testid="card-you">
          <Avatar name={club.me} size={56} ring="#C8F560" />
          <span className="min-w-0 flex-1">
            <span data-testid="text-you-name" className="disp block truncate text-xl font-bold">{club.me}</span>
            <span className="block text-sm text-muted-foreground">
              {rank >= 0 ? `${ordinal(rank + 1)} · ` : ""}<span className={netTone(net)}>{money(net, true)}</span> · {ROLE[club.role]}
            </span>
          </span>
          <ChevronRight className="h-5 w-5 text-[#5C6270]" />
        </button>

        <SectionTitle>{club.title}</SectionTitle>
        <Card className="overflow-hidden py-1">
          <MenuRow icon={BookOpen} label="Club rules and points" onClick={() => nav.push({ name: "rules" })} testId="menu-rules" />
          <MenuRow icon={UserPlus} label="Invite people" hint="Link or QR" tint="rgba(200,245,96,0.12)" color="#C8F560" onClick={() => nav.push({ name: "invite" })} testId="menu-invite" />
          <MenuRow icon={Users} label="Members" tint="rgba(140,194,255,0.14)" color="#8CC2FF" onClick={() => nav.push({ name: "members" })} testId="menu-members" />
          <MenuRow icon={Gem} label="Bad beat jackpot" tint="rgba(255,197,96,0.14)" color="#FFC560" onClick={() => nav.push({ name: "jackpot" })} testId="menu-jackpot" />
          {club.isAdmin && <MenuRow icon={Settings} label="Club settings" hint="Admin" tint="rgba(155,140,255,0.14)" color="#9B8CFF" onClick={() => nav.push({ name: "settings" })} testId="menu-settings" />}
          {club.isAdmin && <MenuRow icon={Database} label="Import and export" hint="CSV, Sheets" tint="rgba(255,197,96,0.14)" color="#FFC560" onClick={() => nav.push({ name: "data" })} testId="menu-data" />}
          <MenuRow icon={Repeat} label={clubs.length > 1 ? "Switch club" : "Clubs"} hint={plural(clubs.length, "club")} onClick={() => nav.push({ name: "clubs" })} testId="menu-clubs" />
        </Card>

        <SectionTitle>App and account</SectionTitle>
        <Card className="overflow-hidden py-1">
          {canInstall && <MenuRow icon={Smartphone} label="Install the app" hint="Home screen" onClick={() => void install()} testId="menu-install" />}
          {club.platformAdmin && <MenuRow icon={Activity} label="Site usage" hint="Platform" onClick={() => window.location.assign("/admin")} testId="menu-platform" />}
          <MenuRow icon={Bell} label="Notifications" hint="Push, email" tint="rgba(140,194,255,0.14)" color="#8CC2FF" onClick={() => setNotifyOpen(true)} testId="menu-notifications" />
          <MenuRow icon={Wallet} label="How people pay you" hint="PayID, Beem" tint="rgba(200,245,96,0.12)" color="#C8F560" onClick={() => setPayOpen(true)} testId="menu-pay" />
          <MenuRow icon={KeyRound} label="Account and password" hint={club.account?.user && !club.account.user.emailVerified ? "Confirm email" : ""} onClick={() => nav.push({ name: "account" })} testId="menu-account" />
          <MenuRow icon={Shield} label="Terms and Privacy" onClick={() => window.location.assign("/terms")} />
          <MenuRow icon={LogOut} label="Sign out" tint="rgba(255,138,101,0.12)" color="#FF8A65" danger onClick={() => void club.signOut()} testId="menu-sign-out" />
        </Card>
      </div>
      <PaymentDetailsSheet open={payOpen} onClose={() => setPayOpen(false)} />
      <NotificationsSheet open={notifyOpen} onClose={() => setNotifyOpen(false)} />
      <Sheet open={helpOpen} onClose={() => setHelpOpen(false)} title={steps.title} testId="sheet-install">
        <ol className="mt-4 grid gap-3">
          {steps.steps.map((step, index) => (
            <li key={step} className="flex gap-3 text-[15px]"><span className="disp flex h-7 w-7 flex-none items-center justify-center rounded-full bg-lime/15 text-sm font-bold text-lime">{index + 1}</span><span className="pt-0.5">{step}</span></li>
          ))}
        </ol>
        <button type="button" className="btn btn-s mt-5" onClick={() => setHelpOpen(false)}>Got it</button>
      </Sheet>
    </div>
  );
}

export function RulesScreen() {
  const club = useClub();
  const nav = useNav();
  const rules = club.settings.points.rules;
  const examples = useMemo(() => pointsExamples(rules), [rules]);
  const facts = [
    { l: "For playing a cash game", v: `+${rules.turnUp.cash}` },
    { l: "For playing a tournament", v: `+${rules.turnUp.tournament}` },
    { l: "Winning (plus 1 per player)", v: `+${rules.win.flat}` },
    { l: "Second / third", v: `+${rules.podium.second} / +${rules.podium.third}` },
    { l: "Finishing in profit", v: `+${rules.inProfit}` },
    { l: "Each tournament knockout", v: `+${rules.perKnockout}` },
  ];
  return (
    <div className="screen-enter pb-12">
      <SubHeader title="Rules and points" />
      <div className="px-4">
        <SectionTitle right={club.isAdmin ? <button type="button" className="text-sm font-semibold text-lime" onClick={() => nav.push({ name: "settings" })}>Edit</button> : undefined}>House rules</SectionTitle>
        <Card className="p-4">
          <p data-testid="text-club-rules" className={`whitespace-pre-wrap text-[15px] leading-7 ${club.settings.guidelines ? "" : "text-muted-foreground"}`}>{club.settings.guidelines || "No house rules written yet."}</p>
        </Card>
        <SectionTitle>How club points work</SectionTitle>
        <Card className="p-4">
          <p className="text-sm leading-6 text-muted-foreground">
            Points reset every month. You earn them for turning up and for where you finish. Bigger games are worth more, and games with fewer than {rules.minPlayersToCount} players don't count.
          </p>
          <div className="mt-3 grid gap-1">
            {facts.map((f) => (
              <div key={f.l} className="flex items-center justify-between border-t border-white/5 py-2.5 text-[15px]">
                <span>{f.l}</span><span className="disp num font-bold text-violet">{f.v}</span>
              </div>
            ))}
          </div>
        </Card>
        <SectionTitle>Examples</SectionTitle>
        <Card className="overflow-hidden py-1">
          {examples.map((e) => (
            <div key={e.label} className="row-item"><span className="flex-1 text-sm">{e.label}</span><span className="disp num font-bold text-violet">{e.points} pts</span></div>
          ))}
        </Card>
      </div>
    </div>
  );
}

export function ClubsScreen() {
  const club = useClub();
  const client = useQueryClient();
  const confirm = useConfirm();
  const toast = useToast();
  const { busy, error, run } = useBusy();
  const [newName, setNewName] = useState("");
  const [code, setCode] = useState("");
  const clubs = club.account?.clubs ?? [];
  const active = club.account?.active;
  const switchTo = (slug: string) =>
    run(async () => {
      await accountApi.switchClub(slug);
      client.clear();
      window.location.assign("/dashboard");
    });
  return (
    <div className="screen-enter pb-12">
      <SubHeader title="Clubs" />
      <div className="px-4">
        <Card className="overflow-hidden py-1" testId="list-clubs">
          {clubs.map((c) => (
            <button key={c.slug} type="button" disabled={busy || c.slug === active} onClick={() => void switchTo(c.slug)} className="row-item">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-lime/12 font-bold text-lime">{c.name.slice(0, 1)}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-semibold">{c.name}</span>
                <span className="block text-xs text-muted-foreground">{ROLE[c.role]} · as {c.playerName}</span>
              </span>
              {c.slug === active ? <span className="text-xs font-bold text-lime">CURRENT</span> : <span className="text-sm font-semibold text-lime">Switch</span>}
            </button>
          ))}
        </Card>

        <SectionTitle>Join another club</SectionTitle>
        <Card className="p-4">
          <label className="flabel mt-0" htmlFor="join-code">Invite link or code</label>
          <input id="join-code" className="field" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Paste the link someone sent you" />
          <button type="button" className="btn btn-s mt-3" disabled={!extractInviteCode(code)} onClick={() => window.location.assign(`/join/${extractInviteCode(code)}`)}>Open invite</button>
        </Card>

        <SectionTitle>Start a new club</SectionTitle>
        <Card className="p-4">
          <label className="flabel mt-0" htmlFor="new-club">Club name</label>
          <input id="new-club" data-testid="input-new-club" className="field" value={newName} maxLength={60} onChange={(e) => setNewName(e.target.value)} placeholder="Friday Night Poker" />
          <button
            type="button"
            className="btn btn-p mt-3"
            data-testid="button-create-club"
            disabled={busy || newName.trim().length < 2}
            onClick={() => void run(async () => {
              const created = await accountApi.createClub({ name: newName.trim(), playerName: club.me });
              await accountApi.switchClub(created.club.slug);
              client.clear();
              window.location.assign("/dashboard");
            })}
          >
            Create club
          </button>
        </Card>

        <button
          type="button"
          className="btn btn-d mt-6"
          data-testid="button-leave-club"
          onClick={() => {
            if (club.role === "owner") {
              toast("Hand the club to someone else first (Members, Make owner)");
              return;
            }
            confirm({
              title: `Leave ${club.title}?`,
              line: "Your results stay in the club under your name.",
              action: "Leave club",
              run: async () => {
                await accountApi.leaveClub();
                client.clear();
                window.location.assign("/dashboard");
              },
            });
          }}
        >
          Leave {club.title}
        </button>
        <ErrorLine text={error} />
      </div>
    </div>
  );
}

export function AccountScreen() {
  const club = useClub();
  const client = useQueryClient();
  const confirm = useConfirm();
  const toast = useToast();
  const pw = useBusy();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirmEmail, setConfirmEmail] = useState("");
  const [delPassword, setDelPassword] = useState("");
  const [error, setError] = useState("");
  const user = club.account?.user;
  if (!user) return <><SubHeader title="Account" /></>;

  return (
    <div className="screen-enter pb-12">
      <SubHeader title="Account" />
      <div className="px-4">
        <Card className="p-4">
          <p className="text-xs font-semibold text-muted-foreground">Signed in as</p>
          <p data-testid="text-account-email" className="text-[15px] font-semibold">{user.email}</p>
          <div className="mt-3 flex items-center justify-between gap-3">
            <span className={`text-sm font-semibold ${user.emailVerified ? "text-lime" : "text-gold"}`}>{user.emailVerified ? "Email confirmed" : "Email not confirmed yet"}</span>
            {!user.emailVerified && (
              <button type="button" className="chip" onClick={() => accountApi.resendVerification(user.email).then(() => toast("Confirmation email sent")).catch((e) => setError(errorText(e)))}>Resend</button>
            )}
          </div>
        </Card>

        {user.hasPassword && (
          <>
            <SectionTitle>Change password</SectionTitle>
            <Card className="p-4">
              <label className="flabel mt-0" htmlFor="pw-current">Current password</label>
              <input id="pw-current" type="password" autoComplete="current-password" className="field" value={current} onChange={(e) => setCurrent(e.target.value)} />
              <label className="flabel" htmlFor="pw-new">New password (8 or more characters)</label>
              <input id="pw-new" type="password" autoComplete="new-password" className="field" value={next} onChange={(e) => setNext(e.target.value)} />
              <ErrorLine text={pw.error} />
              <button
                type="button"
                className="btn btn-s mt-3"
                disabled={pw.busy || !current || next.length < 8}
                onClick={() => void pw.run(async () => {
                  await accountApi.changePassword(current, next);
                  setCurrent("");
                  setNext("");
                  toast("Password changed");
                })}
              >
                Change password
              </button>
            </Card>
          </>
        )}

        <SectionTitle>Delete your account</SectionTitle>
        <Card className="p-4">
          <p className="text-sm leading-6 text-muted-foreground">Your sign-in goes. Your results stay in each club under your name.</p>
          {user.hasPassword ? (
            <>
              <label className="flabel" htmlFor="del-pw">Your password</label>
              <input id="del-pw" type="password" autoComplete="current-password" className="field" value={delPassword} onChange={(e) => setDelPassword(e.target.value)} />
            </>
          ) : (
            <>
              <label className="flabel" htmlFor="del-email">Type your email to confirm</label>
              <input id="del-email" type="email" className="field" value={confirmEmail} onChange={(e) => setConfirmEmail(e.target.value)} />
            </>
          )}
          <ErrorLine text={error} />
          <button
            type="button"
            className="btn btn-d mt-3"
            data-testid="button-delete-account"
            disabled={user.hasPassword ? !delPassword : confirmEmail.trim().toLowerCase() !== user.email.toLowerCase()}
            onClick={() =>
              confirm({
                title: "Delete your account for good?",
                line: "This can't be undone.",
                action: "Delete account",
                run: async () => {
                  await accountApi.deleteAccount(user.hasPassword ? { password: delPassword } : { confirmEmail: confirmEmail.trim() });
                  client.clear();
                  window.location.assign("/");
                },
              })
            }
          >
            Delete account
          </button>
        </Card>
      </div>
    </div>
  );
}

export { ME_KEY };
