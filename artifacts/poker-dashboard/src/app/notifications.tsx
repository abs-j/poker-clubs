// Notifications: web push on this device, which events to hear about, and emails.
// Also opens the right game when a notification is tapped (/dashboard?club=<id>&night=<id>).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { accountApi, type NotificationSettings, type NotifyPrefs } from "@/lib/account-api";
import { useClub } from "./data";
import { errorText } from "./format";
import { useNav } from "./nav";
import { ErrorLine, Sheet, useToast } from "./ui";

export const NOTIFY_KEY = ["notification-settings"];

export type PushSupport = "ok" | "native-app" | "add-to-home-screen" | "unsupported";

/** Whether this browser can get web push. The iOS app shell can't yet; iPhone Safari only from the home screen. */
export function pushSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported";
  if (document.documentElement.classList.contains("native-app") || /PokerClubsApp/.test(navigator.userAgent)) return "native-app";
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return ios && !standalone ? "add-to-home-screen" : "unsupported";
  return "ok";
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

async function registration(): Promise<ServiceWorkerRegistration> {
  // Production registers the worker on load; development registers it here, only when push is wanted.
  const existing = await navigator.serviceWorker.getRegistration();
  if (!existing) await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
  return navigator.serviceWorker.ready;
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== "ok" || Notification.permission !== "granted") return null;
  const existing = await navigator.serviceWorker.getRegistration();
  return existing ? existing.pushManager.getSubscription() : null;
}

/** Asks for permission, subscribes this device and tells the server. */
async function turnOnPush(publicKey: string): Promise<void> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error(permission === "denied" ? "Notifications are blocked for this site. Allow them in your browser settings, then try again." : "Notifications weren't allowed.");
  const reg = await registration();
  let subscription = await reg.pushManager.getSubscription();
  // A subscription made with another server key (e.g. a restarted dev server) can't be used: start again.
  const key = subscription?.options.applicationServerKey;
  if (subscription && key && btoa(String.fromCharCode(...new Uint8Array(key))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") !== publicKey) {
    await subscription.unsubscribe();
    subscription = null;
  }
  subscription ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  await accountApi.savePushSubscription(subscription.toJSON());
}

async function turnOffPush(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  await accountApi.removePushSubscription(subscription.endpoint).catch(() => undefined);
  await subscription.unsubscribe();
}

function Toggle({ on, label, hint, onChange, disabled, testId }: { on: boolean; label: string; hint?: string; onChange: (next: boolean) => void; disabled?: boolean; testId?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)} className="flex w-full items-center gap-3 py-3 text-left disabled:opacity-40" data-testid={testId}>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold">{label}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
      <span className={`flex h-7 w-12 flex-none items-center rounded-full p-1 transition-colors ${on ? "bg-lime" : "bg-[#2A2E38]"}`}>
        <span className={`h-5 w-5 rounded-full transition-transform ${on ? "translate-x-5 bg-[#0B0D12]" : "bg-white"}`} />
      </span>
    </button>
  );
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="mt-4">
    <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{title}</p>
    <div className="divide-y divide-white/5">{children}</div>
  </div>
);

const PUSH_NOTE: Record<Exclude<PushSupport, "ok">, string> = {
  "native-app": "Push isn't in the iPhone app yet. Email still works, and push works in Safari once Poker Clubs is added to your Home Screen.",
  "add-to-home-screen": "On iPhone, push works once Poker Clubs is on your Home Screen: tap Share, then Add to Home Screen, and open it from there.",
  unsupported: "This browser can't show push notifications.",
};

export function NotificationsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const client = useQueryClient();
  const toast = useToast();
  const query = useQuery({ queryKey: NOTIFY_KEY, queryFn: () => accountApi.notifications(), enabled: open });
  const [pushOn, setPushOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const support = pushSupport();

  useEffect(() => {
    if (!open) return;
    setError("");
    void currentSubscription().then((subscription) => setPushOn(!!subscription)).catch(() => setPushOn(false));
  }, [open]);

  const settings = query.data;
  const prefs = settings?.prefs;
  const change = (next: Partial<NotifyPrefs>) => {
    if (!settings) return;
    client.setQueryData<NotificationSettings>(NOTIFY_KEY, { ...settings, prefs: { ...settings.prefs, ...next } });
    accountApi
      .setNotifications(next)
      .then((saved) => client.setQueryData(NOTIFY_KEY, saved))
      .catch((problem) => {
        setError(errorText(problem));
        void client.invalidateQueries({ queryKey: NOTIFY_KEY });
      });
  };
  const flipPush = (next: boolean) => {
    if (!settings?.pushKey) return;
    setBusy(true);
    setError("");
    (next ? turnOnPush(settings.pushKey) : turnOffPush())
      .then(() => {
        setPushOn(next);
        toast(next ? "Push notifications on" : "Push notifications off on this device");
        void client.invalidateQueries({ queryKey: NOTIFY_KEY });
      })
      .catch((problem) => setError(errorText(problem)))
      .finally(() => setBusy(false));
  };
  const test = () => {
    accountApi
      .testPush()
      .then(({ sent }) => toast(sent ? "Test sent" : "No device got it. Turn push off and on again."))
      .catch((problem) => setError(errorText(problem)));
  };

  const pushReady = support === "ok" && !!settings?.pushKey;
  return (
    <Sheet open={open} onClose={onClose} title="Notifications" line="Results, money and the standings. Poker Clubs never shares your details." testId="sheet-notifications">
      {!settings ? (
        <p className="mt-4 text-sm text-muted-foreground">{query.isError ? errorText(query.error) : "Loading…"}</p>
      ) : (
        <>
          <Group title="On this device">
            {pushReady ? (
              <Toggle on={pushOn} label="Push notifications" hint={pushOn ? "On for this browser" : "Get a notification on this device"} onChange={flipPush} disabled={busy} testId="toggle-push" />
            ) : (
              <p className="py-3 text-sm text-muted-foreground" data-testid="push-unavailable">{support === "ok" ? "Push isn't set up on this server yet." : PUSH_NOTE[support]}</p>
            )}
            {pushReady && pushOn && (
              <div className="py-3">
                <button type="button" className="btn btn-s btn-sm" onClick={test} data-testid="button-test-push">Send a test</button>
              </div>
            )}
          </Group>
          <Group title="Push me about">
            <Toggle on={!!prefs?.results} label="Game results" hint="Your result after each game" onChange={(on) => change({ results: on })} testId="toggle-results" />
            <Toggle on={!!prefs?.money} label="Money" hint="What you owe or are owed, payments and reminders" onChange={(on) => change({ money: on })} testId="toggle-money" />
            <Toggle on={!!prefs?.leaderboard} label="Leaderboard moves" hint="When you move up or down, or someone passes you" onChange={(on) => change({ leaderboard: on })} testId="toggle-leaderboard" />
          </Group>
          <Group title="Email">
            {settings.email ? (
              <>
                <Toggle on={!!prefs?.emailMoney} label="Money owed and reminders" hint="When a game leaves you owing the bank" onChange={(on) => change({ emailMoney: on })} testId="toggle-email-money" />
                <Toggle on={!!prefs?.emailWeekly} label="Weekly summary" hint="Mondays, after a week with games or money owed" onChange={(on) => change({ emailWeekly: on })} testId="toggle-email-weekly" />
              </>
            ) : (
              <p className="py-3 text-sm text-muted-foreground">Email isn't set up on this server yet.</p>
            )}
          </Group>
          <ErrorLine text={error} />
        </>
      )}
    </Sheet>
  );
}

/** Opens the game a tapped notification points at, switching club first if it belongs to another one. */
export function useNotificationLink(): void {
  const club = useClub();
  const nav = useNav();
  const handled = useRef(false);
  useEffect(() => {
    if (handled.current) return;
    const params = new URLSearchParams(window.location.search);
    const night = Number(params.get("night"));
    const clubId = Number(params.get("club"));
    if (!params.has("night") && !params.has("club")) return;
    const account = club.account;
    if (!account) return;
    const clean = () => {
      params.delete("night");
      params.delete("club");
      const rest = params.toString();
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`);
    };
    const target = account.clubs.find((c) => c.id === clubId);
    if (target && target.slug !== account.active) {
      handled.current = true;
      void accountApi
        .switchClub(target.slug)
        .then(() => window.location.replace(`${window.location.pathname}${Number.isInteger(night) && night > 0 ? `?night=${night}` : ""}`))
        .catch(clean);
      return;
    }
    if (!(Number.isInteger(night) && night > 0)) {
      handled.current = true;
      clean();
      return;
    }
    const game = club.games.find((g) => g.nightId === night);
    if (!game) return; // Games (and their night ids) may still be loading.
    handled.current = true;
    clean();
    nav.push({ name: "game", id: game.key });
  }, [club.account, club.games, nav]);
}
