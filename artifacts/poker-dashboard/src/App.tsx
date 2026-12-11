import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Route, Router as WouterRouter, Switch } from "wouter";
import { LockKeyhole, WifiOff } from "lucide-react";
import { ErrorBoundary } from "@/components/error-boundary";
import { ClubSettingsProvider } from "@/components/club-settings-context";
import { useMemberAvatars } from "@/lib/avatars";
import { accountApi } from "@/lib/account-api";
import { IS_DEMO } from "@/lib/demo-flag";
import { browserSessionDeps, checkMemberSession, type MemberAuthSession } from "@/lib/member-session";
import { useMemberUsageTracking } from "@/hooks/use-member-usage";
import { JoinPage, ResetPasswordPage, WelcomeFlow } from "./views/welcome";
import { AccountDeletionPage, PrivacyPage, TermsPage } from "./views/legal";
import { ClubDataProvider, useClub } from "./app/data";
import { NavProvider, useNav, type Route as Screen } from "./app/nav";
import { AvatarSource, Column, ConfirmHost, SkeletonList, TabBar, ToastHost } from "./app/ui";
import { StandingsScreen } from "./app/screens/standings";
import { ProfileScreen } from "./app/screens/profile";
import { GameScreen, GamesScreen } from "./app/screens/games";
import { LiveScreen, LogScreen, RecordScreen, SetupScreen } from "./app/screens/record";
import { TourneyResultScreen, TourneyScreen } from "./app/screens/tourney";
import { NotesScreen } from "./app/screens/notes";
import { InsightsScreen } from "./app/screens/insights";
import { ChipsScreen } from "./app/screens/chips";
import { ScheduleScreen } from "./app/screens/schedule";
import { AccountScreen, ClubsScreen, RulesScreen, YouScreen } from "./app/screens/you";
import { TourneyStandingsScreen, TrendsScreen } from "./app/screens/trends";
import { useNewBadgeToast } from "./app/insights";
import { DataScreen, InviteScreen, JackpotScreen, MembersScreen, SettingsScreen } from "./app/screens/admin";

const PlatformUsagePage = lazy(() => import("./views/platform-usage").then((m) => ({ default: m.PlatformUsagePage })));

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 5 * 60 * 1000, refetchOnWindowFocus: false } },
});

type UsageSection = Parameters<typeof useMemberUsageTracking>[0];
function usageSection(screen: Screen): UsageSection {
  switch (screen.name) {
    case "standings":
      return "overview";
    case "games":
    case "game":
      return "sessions";
    case "profile":
    case "insights":
    case "trends":
    case "tourneyStandings":
      return "players";
    case "record":
    case "setup":
    case "live":
    case "log":
    case "notes":
    case "tourney":
    case "tourneyResult":
    case "chips":
    case "schedule":
      return "live";
    case "you":
    case "account":
    case "clubs":
      return "account";
    default:
      return "guidelines";
  }
}

function ScreenFor({ screen }: { screen: Screen }) {
  switch (screen.name) {
    case "standings":
      return <StandingsScreen />;
    case "games":
      return <GamesScreen />;
    case "record":
      return <RecordScreen />;
    case "profile":
      return <ProfileScreen key={screen.player} player={screen.player} />;
    case "game":
      return <GameScreen key={screen.id} id={screen.id} />;
    case "setup":
      return <SetupScreen kind={screen.kind} />;
    case "live":
      return <LiveScreen />;
    case "log":
      return <LogScreen />;
    case "tourney":
      return <TourneyScreen />;
    case "tourneyResult":
      return <TourneyResultScreen tournamentId={screen.tournamentId} />;
    case "notes":
      return <NotesScreen nightId={screen.nightId} />;
    case "you":
      return <YouScreen />;
    case "rules":
      return <RulesScreen />;
    case "clubs":
      return <ClubsScreen />;
    case "account":
      return <AccountScreen />;
    case "members":
      return <MembersScreen />;
    case "invite":
      return <InviteScreen />;
    case "settings":
      return <SettingsScreen />;
    case "data":
      return <DataScreen />;
    case "jackpot":
      return <JackpotScreen />;
    case "insights":
      return <InsightsScreen />;
    case "chips":
      return <ChipsScreen />;
    case "schedule":
      return <ScheduleScreen id={screen.id} />;
    case "trends":
      return <TrendsScreen />;
    case "tourneyStandings":
      return <TourneyStandingsScreen />;
  }
}

function Shell() {
  const nav = useNav();
  const club = useClub();
  useMemberUsageTracking(usageSection(nav.route));
  useNewBadgeToast();
  return (
    <Column>
      <main key={`${nav.depth}-${nav.route.name}`} className="tab-safe">
        <ScreenFor screen={nav.route} />
      </main>
      <TabBar live={club.live.open} />
    </Column>
  );
}

function Loading() {
  return (
    <Column>
      <div data-testid="state-dashboard-loading" className="px-4 pt-[max(1.25rem,env(safe-area-inset-top))]">
        <div className="skeleton h-4 w-28 rounded-md" />
        <div className="skeleton mt-2 h-8 w-44 rounded-lg" />
        <div className="skeleton mt-5 h-44 rounded-3xl" />
        <div className="mt-4"><SkeletonList rows={5} /></div>
      </div>
    </Column>
  );
}

function Failed({ retry, status, onSignIn }: { retry: () => void; status: number | null; onSignIn: () => void }) {
  const expired = status === 401;
  return (
    <main className="flex min-h-[100dvh] items-center justify-center px-6 text-center">
      <div data-testid={expired ? "state-session-expired" : "state-dashboard-error"} className="max-w-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-white/[0.06]">
          {expired ? <LockKeyhole className="h-5 w-5" /> : <WifiOff className="h-5 w-5" />}
        </div>
        <h1 className="disp mt-4 text-xl font-bold">{expired ? "Signed out" : "Can't load the club"}</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{expired ? "Sign in again to carry on." : "Nothing has changed. Check your connection and try again."}</p>
        <button type="button" onClick={expired ? onSignIn : retry} data-testid="button-retry-dashboard" className="btn btn-p mt-5">{expired ? "Sign in" : "Try again"}</button>
      </div>
    </main>
  );
}

function ClubApp({ session, onSignOut }: { session: MemberAuthSession; onSignOut: () => Promise<void> }) {
  const avatars = useMemberAvatars();
  return (
    <AvatarSource value={avatars}>
      <ToastHost>
        <ConfirmHost>
          <ClubSettingsProvider fallback={<Loading />}>
            <ClubDataProvider
              memberName={session.memberName ?? "Member"}
              platformAdmin={session.platformAdmin === true}
              signOut={onSignOut}
              loading={<Loading />}
              failed={(retry, status) => <Failed retry={retry} status={status} onSignIn={() => void onSignOut()} />}
            >
              <NavProvider>
                <Shell />
              </NavProvider>
            </ClubDataProvider>
          </ClubSettingsProvider>
        </ConfirmHost>
      </ToastHost>
    </AvatarSource>
  );
}

function Home() {
  const [session, setSession] = useState<MemberAuthSession | null>(null);
  const [checking, setChecking] = useState(true);
  const [unreachable, setUnreachable] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setChecking(true);
    setUnreachable(false);
    void checkMemberSession(browserSessionDeps(() => cancelled)).then((result) => {
      if (cancelled) return;
      if (result === "unreachable") setUnreachable(true);
      else setSession(result);
      setChecking(false);
    });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // Coming back online tries again on its own.
  useEffect(() => {
    if (!unreachable) return;
    const retry = () => setAttempt((value) => value + 1);
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [unreachable]);

  const signOut = useCallback(async () => {
    await accountApi.signOut();
    queryClient.clear();
    setSession(null);
  }, []);

  if (checking) return <AuthLoading />;
  if (unreachable) {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center px-6 text-center">
        <div data-testid="state-auth-unreachable" className="max-w-sm">
          <h1 className="disp text-xl font-bold">Can&apos;t reach the club</h1>
          <p className="mt-2 text-sm text-muted-foreground">You&apos;re still signed in. Check your connection and try again.</p>
          <button type="button" onClick={() => setAttempt((value) => value + 1)} className="btn btn-p mt-5">Try again</button>
        </div>
      </main>
    );
  }
  if (!session) return <WelcomeFlow onAuthenticated={setSession} />;
  return <ClubApp session={session} onSignOut={signOut} />;
}

function AuthLoading() {
  return (
    <div data-testid="state-auth-loading" className="flex min-h-[100dvh] items-center justify-center">
      <div className="live-dot h-3 w-3 rounded-full bg-lime" aria-label="Loading" />
    </div>
  );
}

function NotFound() {
  return (
    <main className="flex min-h-[100dvh] items-center justify-center px-6 text-center">
      <div>
        <h1 className="disp text-2xl font-bold">Page not found</h1>
        <a href={IS_DEMO ? "/demo/" : "/"} className="btn btn-s mt-5 inline-flex w-auto px-6">Go to your club</a>
      </div>
    </main>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ErrorBoundary>
        <WouterRouter base={IS_DEMO ? "/demo" : ""}>
          <Switch>
            <Route path="/admin">
              <Suspense fallback={<AuthLoading />}><PlatformUsagePage /></Suspense>
            </Route>
            <Route path="/dashboard" component={Home} />
            <Route path="/terms" component={TermsPage} />
            <Route path="/privacy" component={PrivacyPage} />
            <Route path="/delete-account" component={AccountDeletionPage} />
            <Route path="/reset-password" component={ResetPasswordPage} />
            <Route path="/join/:code">{(params) => <JoinPage code={params.code} />}</Route>
            <Route path="/" component={Home} />
            <Route component={NotFound} />
          </Switch>
        </WouterRouter>
      </ErrorBoundary>
    </QueryClientProvider>
  );
}

export default App;
