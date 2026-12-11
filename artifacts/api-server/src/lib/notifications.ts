// Push (web push) and email notifications: after a game, when money is owed or paid, reminders,
// leaderboard moves and the Monday summary. Every send is best effort: a failure is logged, never thrown
// back into the request that caused it. Each notification is logged once (notification_log), so retries
// and repeated syncs never send it twice.
import webpush from "web-push";
import { and, eq } from "drizzle-orm";
import { clubs, db, memberships, normalizeNameKey, notificationLog, players, pushSubscriptions, users } from "@workspace/db";
import { getClubSettings } from "./club-settings";
import { loadNights } from "./club-sessions";
import { loadTournamentEvents } from "./club-tournaments";
import { emailMode, sendEmail } from "./email";
import { owedMessage, weeklyDigestMessage } from "./email-templates";
import { logger } from "./logger";
import { loadTrackedNights, type TrackedNight } from "./night-settlement";
import {
  digestLines,
  digestWeek,
  firstName,
  gamePush,
  localParts,
  moneyText,
  monthRanks,
  passedBy,
  passedPush,
  rankMoves,
  readPrefs,
  shortDate,
  type GameForStandings,
  type MoneyLine,
  type NotifyPrefs,
} from "./notify-content";
import { mineUnsettled } from "./settle-up";

export type PushMessage = { title: string; body: string; url: string; tag?: string };

// ---- Web push ----

let vapid: { publicKey: string; privateKey: string } | null | undefined;

/** The public key browsers subscribe with, or null when push isn't set up (production without VAPID keys). */
export function pushPublicKey(): string | null {
  if (vapid === undefined) {
    const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
    const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
    if (publicKey && privateKey) vapid = { publicKey, privateKey };
    else if (process.env.NODE_ENV !== "production") {
      // Development: throwaway keys, so push works locally. Subscriptions stop working when the server restarts.
      vapid = webpush.generateVAPIDKeys();
      logger.info("Web push: no VAPID keys set, using throwaway keys for this run.");
    } else vapid = null;
    if (vapid) {
      const appUrl = process.env.APP_URL?.trim() ?? "";
      const subject = process.env.VAPID_SUBJECT?.trim() || (appUrl.startsWith("https://") ? appUrl : "mailto:push@example.com");
      webpush.setVapidDetails(subject, vapid.publicKey, vapid.privateKey);
    }
  }
  return vapid?.publicKey ?? null;
}

/** Pushes "sent" to test endpoints (https://push.invalid/...) outside production, newest last. */
export const devPushOutbox: Array<PushMessage & { userId: string; at: string }> = [];
const TEST_ENDPOINT = "https://push.invalid/";

export async function pushTo(userId: string, message: PushMessage): Promise<number> {
  if (!pushPublicKey()) return 0;
  const subscriptions = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
  let delivered = 0;
  for (const subscription of subscriptions) {
    if (subscription.endpoint.startsWith(TEST_ENDPOINT) && process.env.NODE_ENV !== "production") {
      devPushOutbox.push({ ...message, userId, at: new Date().toISOString() });
      if (devPushOutbox.length > 100) devPushOutbox.shift();
      delivered += 1;
      continue;
    }
    try {
      await webpush.sendNotification(
        { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
        JSON.stringify(message),
        { TTL: 24 * 60 * 60, urgency: "normal", topic: message.tag?.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32) || undefined },
      );
      delivered += 1;
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        // The browser unsubscribed or the subscription expired.
        await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, subscription.id));
      } else {
        logger.warn({ err: error, status }, "Web push failed");
      }
    }
  }
  return delivered;
}

/** True the first time this (person, kind, key) is seen; false if it was already sent. */
async function firstTime(userId: string, kind: string, key: string): Promise<boolean> {
  const rows = await db.insert(notificationLog).values({ userId, kind, key }).onConflictDoNothing().returning({ id: notificationLog.id });
  return rows.length > 0;
}

async function forget(userId: string, kind: string, key: string): Promise<void> {
  await db.delete(notificationLog).where(and(eq(notificationLog.userId, userId), eq(notificationLog.kind, kind), eq(notificationLog.key, key)));
}

// ---- Who to tell ----

type Account = { userId: string; name: string; email: string; prefs: NotifyPrefs };

/** Club members with an account, by the name key they play under. */
async function clubAccounts(clubId: number): Promise<Map<string, Account>> {
  const rows = await db
    .select({ userId: users.id, email: users.email, prefs: users.notifyPrefs, name: players.displayName, nameKey: players.nameKey })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .innerJoin(players, eq(players.id, memberships.playerId))
    .where(eq(memberships.clubId, clubId));
  return new Map(rows.map((row) => [row.nameKey, { userId: row.userId, name: row.name, email: row.email, prefs: readPrefs(row.prefs) }]));
}

async function payDetails(clubId: number, name: string): Promise<{ payId: string | null; payNote: string | null }> {
  const [row] = await db
    .select({ payId: users.payId, payNote: users.payNote })
    .from(players)
    .innerJoin(users, eq(users.id, players.userId))
    .where(and(eq(players.clubId, clubId), eq(players.nameKey, normalizeNameKey(name))))
    .limit(1);
  return { payId: row?.payId ?? null, payNote: row?.payNote ?? null };
}

/** Opens the app on that game (switching to the club first if needed). Relative: the service worker resolves it. */
const gameLink = (clubId: number, nightId: number) => `/dashboard?club=${clubId}&night=${nightId}`;

function emailBase(): string | null {
  const base = (process.env.APP_URL ?? "").trim().replace(/\/+$/, "");
  if (base) return base;
  return process.env.NODE_ENV === "production" ? null : "http://localhost:5173";
}

/** Games older than this don't notify anyone (backfilling history shouldn't buzz the whole club). */
const FRESH_DAYS = 21;

function isFresh(date: string, timeZone: string, now = new Date()): boolean {
  const today = localParts(now, timeZone).date;
  return Date.parse(`${today}T12:00:00Z`) - Date.parse(`${date.slice(0, 10)}T12:00:00Z`) <= FRESH_DAYS * 86_400_000;
}

/** Every cash game and tournament, with each player's net in cents, for ranking a month. */
async function standingsGames(clubId: number): Promise<GameForStandings[]> {
  const [nights, events] = await Promise.all([loadNights(clubId), loadTournamentEvents(clubId)]);
  return [
    ...nights.map((night) => ({
      id: `n${night.id}`,
      date: night.date,
      players: night.players.map((p) => ({ key: normalizeNameKey(p.name), name: p.name, netCents: Math.round((p.cashOut - p.buyIn) * 100) })),
    })),
    ...events.map((event) => ({
      id: `t${event.id}`,
      date: event.date,
      players: event.results.map((r) => ({ key: normalizeNameKey(r.player), name: r.player, netCents: Math.round(r.netProfit * 100) })),
    })),
  ];
}

/** What a player owes or is owed on a night, or the bank's totals. Null without a bank. */
function moneyFor(night: TrackedNight, key: string): MoneyLine | null {
  if (!night.bank) return null;
  const bankKey = normalizeNameKey(night.bank);
  if (key === bankKey) {
    const others = night.lines.filter((line) => normalizeNameKey(line.name) !== bankKey);
    return {
      kind: "bank",
      collect: others.filter((l) => l.netCents < 0).reduce((sum, l) => sum - l.netCents, 0),
      payOut: others.filter((l) => l.netCents > 0).reduce((sum, l) => sum + l.netCents, 0),
    };
  }
  const line = night.lines.find((l) => normalizeNameKey(l.name) === key);
  if (!line || line.netCents === 0 || line.settled) return null;
  return line.netCents < 0 ? { kind: "owe", cents: -line.netCents, bank: night.bank } : { kind: "owed", cents: line.netCents, bank: night.bank };
}

async function emailOwed(clubId: number, club: { name: string; currency: string }, night: TrackedNight, account: Account, cents: number): Promise<void> {
  const base = emailBase();
  if (!night.bank || !base || emailMode() === "off" || !account.prefs.emailMoney) return;
  if (!(await firstTime(account.userId, "owed_email", String(night.nightId)))) return;
  const pay = await payDetails(clubId, night.bank);
  try {
    await sendEmail(
      owedMessage({
        to: account.email,
        name: account.name,
        amount: moneyText(cents, club.currency),
        date: shortDate(night.date),
        club: club.name,
        bank: night.bank,
        payId: pay.payId,
        payNote: pay.payNote,
        url: `${base}${gameLink(clubId, night.nightId)}`,
      }),
    );
  } catch (error) {
    await forget(account.userId, "owed_email", String(night.nightId));
    throw error;
  }
}

// ---- Events ----

/** A game was just recorded (closed at the table or entered by hand). Imports don't call this. */
export async function notifyNightRecorded(clubId: number, nightId: number, now = new Date()): Promise<void> {
  const club = await getClubSettings(clubId);
  const [night] = await loadTrackedNights(clubId, nightId);
  if (!night || !isFresh(night.date, club.timezone, now)) return;
  const [accounts, games] = await Promise.all([clubAccounts(clubId), standingsGames(clubId)]);
  if (accounts.size === 0) return;

  const month = night.date.slice(0, 7);
  const before = monthRanks(games, month, `n${nightId}`);
  const after = monthRanks(games, month);
  const moves = rankMoves(before, after);
  const names = new Map(games.flatMap((g) => g.players.map((p) => [p.key, p.name] as const)));
  const played = new Set(night.lines.map((line) => normalizeNameKey(line.name)));
  const link = gameLink(clubId, nightId);

  for (const line of night.lines) {
    const key = normalizeNameKey(line.name);
    const account = accounts.get(key);
    if (!account) continue;
    const money = moneyFor(night, key);
    const message = gamePush({ club: club.name, date: night.date, month, currency: club.currency, netCents: line.netCents, move: moves.get(key) ?? null, money, prefs: account.prefs });
    if (message && (await firstTime(account.userId, "game", String(nightId)))) {
      if (account.prefs.money && money && money.kind !== "bank") await firstTime(account.userId, "owed_push", String(nightId));
      await pushTo(account.userId, { ...message, url: link, tag: `night-${nightId}` });
    }
    if (money?.kind === "owe") await emailOwed(clubId, club, night, account, money.cents);
  }

  for (const [key, account] of accounts) {
    if (played.has(key) || !account.prefs.leaderboard) continue;
    const passers = passedBy(key, before, after, names);
    const rank = after.get(key);
    if (passers.length === 0 || rank === undefined) continue;
    if (await firstTime(account.userId, "passed", String(nightId))) {
      await pushTo(account.userId, { ...passedPush({ club: club.name, month, passers, rank }), url: link, tag: `night-${nightId}` });
    }
  }
}

/** The bank was chosen after the game was recorded: tell people what they owe or are owed, once. */
export async function notifyBankChosen(clubId: number, nightId: number, now = new Date()): Promise<void> {
  const club = await getClubSettings(clubId);
  const [night] = await loadTrackedNights(clubId, nightId);
  if (!night?.bank || !isFresh(night.date, club.timezone, now)) return;
  const accounts = await clubAccounts(clubId);
  for (const line of night.lines) {
    const key = normalizeNameKey(line.name);
    const account = accounts.get(key);
    const money = moneyFor(night, key);
    if (!account || !money || money.kind === "bank") continue;
    if (account.prefs.money && (await firstTime(account.userId, "owed_push", String(nightId)))) {
      const body = money.kind === "owe" ? `You owe ${firstName(money.bank)} ${moneyText(money.cents, club.currency)}.` : `${firstName(money.bank)} owes you ${moneyText(money.cents, club.currency)}.`;
      await pushTo(account.userId, { title: `${club.name} · ${shortDate(night.date)}`, body, url: gameLink(clubId, nightId), tag: `night-${nightId}` });
    }
    if (money.kind === "owe") await emailOwed(clubId, club, night, account, money.cents);
  }
}

/** Someone tapped "I've paid": tell the bank. */
export async function notifyPaidClaim(clubId: number, nightId: number, payerName: string): Promise<void> {
  const club = await getClubSettings(clubId);
  const [night] = await loadTrackedNights(clubId, nightId);
  const line = night?.lines.find((l) => normalizeNameKey(l.name) === normalizeNameKey(payerName));
  if (!night?.bank || !line || line.netCents >= 0) return;
  const bank = (await clubAccounts(clubId)).get(normalizeNameKey(night.bank));
  if (!bank?.prefs.money) return;
  if (!(await firstTime(bank.userId, "claim", `${nightId}:${normalizeNameKey(payerName)}`))) return;
  await pushTo(bank.userId, {
    title: `${club.name} · ${shortDate(night.date)}`,
    body: `${firstName(line.name)} says they've paid you ${moneyText(-line.netCents, club.currency)}. Tap to confirm.`,
    url: gameLink(clubId, nightId),
    tag: `claim-${nightId}`,
  });
}

/** Lines were ticked settled: tell each person (not the one who ticked). */
export async function notifySettled(clubId: number, nightId: number, names: string[], byName: string): Promise<void> {
  if (names.length === 0) return;
  const club = await getClubSettings(clubId);
  const [night] = await loadTrackedNights(clubId, nightId);
  if (!night) return;
  const accounts = await clubAccounts(clubId);
  const byKey = normalizeNameKey(byName);
  for (const name of names) {
    const key = normalizeNameKey(name);
    const line = night.lines.find((l) => normalizeNameKey(l.name) === key);
    const account = accounts.get(key);
    if (!line || !account || key === byKey || line.netCents === 0 || !account.prefs.money) continue;
    if (!(await firstTime(account.userId, "settled", String(nightId)))) continue;
    const amount = moneyText(line.netCents, club.currency);
    const body = line.netCents < 0 ? `${firstName(byName)} confirmed your ${amount} payment. You're all square.` : `${firstName(byName)} marked your ${amount} payout as paid.`;
    await pushTo(account.userId, { title: `${club.name} · ${shortDate(night.date)}`, body, url: gameLink(clubId, nightId), tag: `night-${nightId}` });
  }
}

/** The push half of a payment reminder (the email is sent by the route). Returns how many devices got it. */
export async function pushReminder(clubId: number, nightId: number, input: { name: string; amount: string; date: string; bank: string | null }): Promise<number> {
  const account = (await clubAccounts(clubId)).get(normalizeNameKey(input.name));
  if (!account?.prefs.money) return 0;
  const club = await getClubSettings(clubId);
  const to = input.bank ? firstName(input.bank) : "the bank";
  return pushTo(account.userId, { title: `${club.name} · Reminder`, body: `You still owe ${to} ${input.amount} from ${input.date}.`, url: gameLink(clubId, nightId), tag: `remind-${nightId}` });
}

/** Whether a reminder's email half should go out: the person hasn't switched money emails off. */
export async function wantsMoneyEmail(clubId: number, name: string): Promise<boolean> {
  const account = (await clubAccounts(clubId)).get(normalizeNameKey(name));
  return account ? account.prefs.emailMoney : true;
}

/** Runs a notification in the background: the request that triggered it never waits for it or fails with it. */
export function inBackground(label: string, work: () => Promise<unknown>): void {
  void Promise.resolve()
    .then(work)
    .catch((error: unknown) => logger.warn({ err: error }, `Notification failed: ${label}`));
}

// ---- The Monday summary ----

export async function sendWeeklyDigests(now = new Date()): Promise<number> {
  if (emailMode() === "off") return 0;
  const base = emailBase();
  if (!base) return 0;
  const clubRows = await db.select({ id: clubs.id }).from(clubs);
  let sent = 0;
  for (const { id: clubId } of clubRows) {
    const club = await getClubSettings(clubId);
    const week = digestWeek(now, club.timezone);
    if (!week) continue;
    const accounts = [...(await clubAccounts(clubId)).entries()].filter(([, account]) => account.prefs.emailWeekly);
    if (accounts.length === 0) continue;
    const [games, tracked] = await Promise.all([standingsGames(clubId), loadTrackedNights(clubId)]);
    const month = week.to.slice(0, 7);
    const ranks = monthRanks(games, month);
    for (const [key, account] of accounts) {
      const digestKey = `${clubId}:${week.from}`;
      const mine = games
        .filter((game) => game.date >= week.from && game.date <= week.to)
        .flatMap((game) => game.players.filter((p) => p.key === key).map((p) => ({ date: game.date, netCents: p.netCents })))
        .sort((a, b) => a.date.localeCompare(b.date));
      const rank = ranks.get(key);
      const monthNet = games.filter((g) => g.date.slice(0, 7) === month).flatMap((g) => g.players.filter((p) => p.key === key)).reduce((sum, p) => sum + p.netCents, 0);
      const unsettled = mineUnsettled(tracked.map((n) => ({ nightId: n.nightId, date: n.date, bank: n.bank, lines: n.lines })), account.name);
      const notBank = (entry: { bank: string | null }) => !entry.bank || normalizeNameKey(entry.bank) !== key;
      const owing = [
        ...unsettled.owe.filter(notBank).map((e) => ({ kind: "owe" as const, cents: e.cents, date: e.date, bank: e.bank })),
        ...unsettled.owed.filter(notBank).map((e) => ({ kind: "owed" as const, cents: e.cents, date: e.date, bank: e.bank })),
      ];
      const content = digestLines({ games: mine, monthRank: rank ? { rank, of: ranks.size, netCents: monthNet, month } : null, owing, currency: club.currency });
      if (!content || !(await firstTime(account.userId, "weekly", digestKey))) continue;
      try {
        await sendEmail(weeklyDigestMessage({ to: account.email, name: account.name, club: club.name, subjectBit: content.subjectBit, lines: content.lines, url: `${base}/dashboard?club=${clubId}` }));
        sent += 1;
      } catch (error) {
        await forget(account.userId, "weekly", digestKey);
        logger.warn({ err: error }, "Weekly summary email failed");
      }
    }
  }
  return sent;
}

const DIGEST_CHECK_MS = 10 * 60 * 1000;
let lastDigestCheck = 0;

/**
 * The site has no always-on scheduler (it scales to zero), so the Monday summary goes out on the first
 * API traffic after 9am Monday in each club's time zone. A scheduled job can also call the internal route.
 */
export function maybeSendWeeklyDigests(now = Date.now()): void {
  if (now - lastDigestCheck < DIGEST_CHECK_MS || emailMode() === "off") return;
  lastDigestCheck = now;
  inBackground("weekly summary", () => sendWeeklyDigests(new Date(now)));
}

// ---- Subscriptions and settings (for the account routes) ----

export async function saveSubscription(userId: string, input: unknown, userAgent: string | undefined): Promise<boolean> {
  const body = input as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const endpoint = typeof body?.endpoint === "string" ? body.endpoint : "";
  const p256dh = typeof body?.keys?.p256dh === "string" ? body.keys.p256dh : "";
  const auth = typeof body?.keys?.auth === "string" ? body.keys.auth : "";
  const testEndpoint = endpoint.startsWith(TEST_ENDPOINT) && process.env.NODE_ENV !== "production";
  if (!(endpoint.startsWith("https://") || testEndpoint) || endpoint.length > 1000 || !p256dh || !auth || p256dh.length > 200 || auth.length > 100) return false;
  await db
    .insert(pushSubscriptions)
    .values({ userId, endpoint, p256dh, auth, userAgent: userAgent?.slice(0, 300) ?? null })
    .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { userId, p256dh, auth, userAgent: userAgent?.slice(0, 300) ?? null } });
  return true;
}

export async function removeSubscription(userId: string, endpoint: string): Promise<void> {
  await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)));
}

export async function getPrefs(userId: string): Promise<{ prefs: NotifyPrefs; devices: number }> {
  const [[user], devices] = await Promise.all([
    db.select({ prefs: users.notifyPrefs }).from(users).where(eq(users.id, userId)).limit(1),
    db.select({ id: pushSubscriptions.id }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId)),
  ]);
  return { prefs: readPrefs(user?.prefs), devices: devices.length };
}

export async function setPrefs(userId: string, change: Partial<NotifyPrefs>): Promise<NotifyPrefs> {
  const { prefs } = await getPrefs(userId);
  const next = { ...prefs, ...change };
  await db.update(users).set({ notifyPrefs: next, updatedAt: new Date() }).where(eq(users.id, userId));
  return next;
}
