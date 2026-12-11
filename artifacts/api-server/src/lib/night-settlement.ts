import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { clubSessions, db, liveSessions, nightEditLog, nightSettlements, normalizeNameKey, players, sessionResults, settleClaims, users } from "@workspace/db";
import { canSettle, hostOf, LedgerPermissionError, samePerson, type LedgerActor } from "./ledger-permissions";
import { syncClosedLiveSessions } from "./club-sessions";
import { canRemindAgain, mineUnsettled, nightState, settleLines, type NightSettlementState, type PaymentDetails, type SettleLine, type SettledMark } from "./settle-up";

export type TrackedNight = {
  nightId: number;
  date: string;
  hostName: string;
  bank: string | null;
  /** Amounts were changed after someone was ticked settled. */
  flagged: boolean;
  lines: SettleLine[];
};

export type NightLogEntry = { kind: string; summary: string; at: string; by: string };

export type NightSettlement = {
  nightId: number;
  date: string;
  hostName: string;
  bankName: string | null;
  /** Whether the viewer may tick players off: the host, the bank or an admin. */
  canSettle: boolean;
  /** How to pay the bank, when the bank has an account with details saved. */
  bankPay: PaymentDetails | null;
  /** Per player, for whoever settles: how to pay them and whether a reminder can reach them. Empty for everyone else. */
  people: Array<{ name: string; pay: PaymentDetails | null; canRemind: boolean }>;
  state: NightSettlementState;
  /** Amounts were changed after someone was ticked settled, so the ticks may be stale. */
  flagged: boolean;
  lines: SettleLine[];
  /** Newest first: edits, bank changes and every tick or untick, with who and when. */
  log: NightLogEntry[];
};

/**
 * Every recorded night is tracked: live-closed, hand-entered and imported. The bank is the night's own, or
 * the one chosen on the live ledger. A player's net is cash-out minus buy-in plus any adjustment.
 */
export async function loadTrackedNights(clubId: number, onlyNightId?: number): Promise<TrackedNight[]> {
  await syncClosedLiveSessions(clubId);
  const nights = await db
    .select({
      id: clubSessions.id,
      date: clubSessions.sessionDate,
      hostName: liveSessions.hostName,
      startedBy: liveSessions.startedBy,
      liveBank: liveSessions.bankName,
      bank: clubSessions.bankName,
    })
    .from(clubSessions)
    .leftJoin(liveSessions, and(eq(liveSessions.sessionKey, clubSessions.liveSessionKey), eq(liveSessions.clubId, clubSessions.clubId)))
    .where(
      and(
        eq(clubSessions.clubId, clubId),
        onlyNightId === undefined ? undefined : eq(clubSessions.id, onlyNightId),
      ),
    )
    .orderBy(asc(clubSessions.sessionDate), asc(clubSessions.id));
  if (nights.length === 0) return [];

  const ids = nights.map((night) => night.id);
  const [results, marks, flags, claimRows] = await Promise.all([
    db
      .select({
        sessionId: sessionResults.sessionId,
        playerId: sessionResults.playerId,
        name: players.displayName,
        buyIn: sessionResults.buyInCents,
        cashOut: sessionResults.cashOutCents,
        adjustment: sessionResults.adjustmentCents,
      })
      .from(sessionResults)
      .innerJoin(players, and(eq(players.id, sessionResults.playerId), eq(players.clubId, clubId)))
      .where(inArray(sessionResults.sessionId, ids)),
    db
      .select({
        sessionId: nightSettlements.clubSessionId,
        playerId: nightSettlements.playerId,
        settledAt: nightSettlements.settledAt,
        settledBy: nightSettlements.settledBy,
      })
      .from(nightSettlements)
      .where(and(eq(nightSettlements.clubId, clubId), inArray(nightSettlements.clubSessionId, ids))),
    db
      .select({ sessionId: nightEditLog.clubSessionId })
      .from(nightEditLog)
      .where(and(eq(nightEditLog.clubId, clubId), eq(nightEditLog.kind, "amounts_after_settled"), inArray(nightEditLog.clubSessionId, ids))),
    db
      .select({ sessionId: settleClaims.clubSessionId, playerId: settleClaims.playerId })
      .from(settleClaims)
      .where(and(eq(settleClaims.clubId, clubId), inArray(settleClaims.clubSessionId, ids))),
  ]);
  const flagged = new Set(flags.map((row) => row.sessionId));

  return nights.map((night) => {
    const marked = new Map<number, SettledMark>();
    for (const mark of marks) {
      if (mark.sessionId === night.id) marked.set(mark.playerId, { settledAt: mark.settledAt, settledBy: mark.settledBy });
    }
    const rows = results
      .filter((row) => row.sessionId === night.id)
      .map((row) => ({ playerId: row.playerId, name: row.name, netCents: row.cashOut - row.buyIn + row.adjustment }));
    return {
      nightId: night.id,
      date: night.date,
      hostName: night.startedBy ? hostOf({ hostName: night.hostName, startedBy: night.startedBy }) : "",
      bank: night.bank ?? night.liveBank ?? null,
      flagged: flagged.has(night.id),
      lines: settleLines(rows, marked, new Set(claimRows.filter((claim) => claim.sessionId === night.id).map((claim) => claim.playerId))),
    };
  });
}

/** The position of each night in the Games list: nights are numbered by date, then by when they were recorded. */
export async function recordedSessionNumbers(clubId: number): Promise<Map<number, number>> {
  const rows = await db
    .select({ id: clubSessions.id })
    .from(clubSessions)
    .where(and(eq(clubSessions.clubId, clubId), sql`EXISTS (SELECT 1 FROM ${sessionResults} WHERE ${sessionResults.sessionId} = ${clubSessions.id})`))
    .orderBy(asc(clubSessions.sessionDate), asc(clubSessions.id));
  return new Map(rows.map((row, index) => [row.id, index + 1]));
}

/** What the viewer owes and is owed, plus how settled each tracked night is (for the Games list). */
export async function loadSettleUp(clubId: number, actor: LedgerActor) {
  const viewerName = actor.name;
  const [tracked, numbers] = await Promise.all([loadTrackedNights(clubId), recordedSessionNumbers(clubId)]);
  const owed = mineUnsettled(tracked.map((night) => ({ nightId: night.nightId, date: night.date, bank: night.bank, lines: night.lines })), viewerName);
  const withNumber = <T extends { nightId: number }>(entries: T[]) => entries.map((entry) => ({ ...entry, sessionNumber: numbers.get(entry.nightId) ?? null }));
  const mine = { ...owed, owe: withNumber(owed.owe), owed: withNumber(owed.owed) };
  const nights = tracked
    .map((night) => {
      const state = nightState(night.lines);
      return {
        nightId: night.nightId,
        sessionNumber: numbers.get(night.nightId) ?? null,
        date: night.date,
        state,
        unsettled: night.lines.filter((line) => !line.settled).length,
        canEdit: canSettle(actor, night.hostName, night.bank),
        flagged: night.flagged,
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.nightId - a.nightId);
  return { mine, nights };
}

async function loadLog(clubId: number, nightId: number): Promise<NightLogEntry[]> {
  const rows = await db
    .select({ kind: nightEditLog.kind, summary: nightEditLog.summary, at: nightEditLog.at, by: nightEditLog.by })
    .from(nightEditLog)
    .where(and(eq(nightEditLog.clubId, clubId), eq(nightEditLog.clubSessionId, nightId)))
    .orderBy(desc(nightEditLog.at), desc(nightEditLog.id))
    .limit(50);
  return rows.map((row) => ({ ...row, at: row.at.toISOString() }));
}

/** Saved payment details and whether each named player has an account email, for one club. */
async function accountsFor(clubId: number, names: string[]): Promise<Map<string, { pay: PaymentDetails | null; email: string | null }>> {
  const keys = [...new Set(names.map((name) => normalizeNameKey(name)).filter(Boolean))];
  if (keys.length === 0) return new Map();
  const rows = await db
    .select({ nameKey: players.nameKey, payId: users.payId, payNote: users.payNote, email: users.email })
    .from(players)
    .innerJoin(users, eq(users.id, players.userId))
    .where(and(eq(players.clubId, clubId), inArray(players.nameKey, keys)));
  return new Map(rows.map((row) => [row.nameKey, { pay: row.payId || row.payNote ? { payId: row.payId, payNote: row.payNote } : null, email: row.email }]));
}

async function present(clubId: number, night: TrackedNight, actor: LedgerActor, log: NightLogEntry[]): Promise<NightSettlement> {
  const settles = canSettle(actor, night.hostName, night.bank);
  const accounts = await accountsFor(clubId, [...night.lines.map((line) => line.name), ...(night.bank ? [night.bank] : [])]);
  const account = (name: string) => accounts.get(normalizeNameKey(name));
  return {
    nightId: night.nightId,
    date: night.date,
    hostName: night.hostName,
    bankName: night.bank,
    canSettle: settles,
    bankPay: night.bank ? account(night.bank)?.pay ?? null : null,
    people: settles
      ? night.lines
          .filter((line) => line.netCents !== 0)
          .map((line) => ({ name: line.name, pay: account(line.name)?.pay ?? null, canRemind: line.netCents < 0 && !line.settled && !!account(line.name)?.email }))
      : [],
    state: nightState(night.lines),
    flagged: night.flagged,
    lines: night.lines,
    log,
  };
}

/** One night's settle list, or null when the night does not exist in this club or is not tracked. */
export async function getNightSettlement(clubId: number, nightId: number, actor: LedgerActor): Promise<NightSettlement | null> {
  const [night] = await loadTrackedNights(clubId, nightId);
  return night ? present(clubId, night, actor, await loadLog(clubId, nightId)) : null;
}

export type SettleChange = { name: string; settled: boolean } | { all: true; settled: boolean };

/** Ticks or unticks one player (or everyone) for a night, and logs it. The host, the bank or an admin only. */
export async function changeSettled(clubId: number, nightId: number, actor: LedgerActor, change: SettleChange): Promise<NightSettlement | null> {
  const [night] = await loadTrackedNights(clubId, nightId);
  if (!night) return null;
  // The person being paid can confirm they got it; everything else is for the host, the bank or an admin.
  const ownPayout = !("all" in change) && change.settled && samePerson(actor.name, change.name)
    && night.lines.some((line) => samePerson(line.name, change.name) && line.netCents > 0);
  if (!ownPayout && !canSettle(actor, night.hostName, night.bank)) {
    throw new LedgerPermissionError("Only the host, the bank or an admin can tick people off.");
  }
  const targets = "all" in change
    ? night.lines.filter((line) => line.netCents !== 0)
    : night.lines.filter((line) => line.netCents !== 0 && normalizeNameKey(line.name) === normalizeNameKey(change.name));
  if (targets.length === 0 && !("all" in change)) throw new Error("That person has nothing to settle on this night.");

  const playerIds = targets.map((line) => line.playerId);
  if (playerIds.length > 0) {
    const names = targets.map((line) => line.name).join(", ").slice(0, 900);
    await db.transaction(async (tx) => {
      if (change.settled) {
        await tx
          .insert(nightSettlements)
          .values(playerIds.map((playerId) => ({ clubId, clubSessionId: nightId, playerId, settledBy: actor.name })))
          .onConflictDoNothing({ target: [nightSettlements.clubSessionId, nightSettlements.playerId] });
      } else {
        await tx
          .delete(nightSettlements)
          .where(and(eq(nightSettlements.clubId, clubId), eq(nightSettlements.clubSessionId, nightId), inArray(nightSettlements.playerId, playerIds)));
      }
      await tx
        .delete(settleClaims)
        .where(and(eq(settleClaims.clubId, clubId), eq(settleClaims.clubSessionId, nightId), inArray(settleClaims.playerId, playerIds)));
      await tx.insert(nightEditLog).values({
        clubId,
        clubSessionId: nightId,
        kind: change.settled ? "settled" : "unsettled",
        summary: `${change.settled ? "Marked settled" : "Marked not settled"}: ${names}.`,
        by: actor.name,
      });
    });
  }
  const [updated] = await loadTrackedNights(clubId, nightId);
  return updated ? present(clubId, updated, actor, await loadLog(clubId, nightId)) : null;
}

export class BankError extends Error {}

/** Sets or clears a night's bank (a player on the club's roster). The host, the current bank or an admin. */
export async function changeNightBank(clubId: number, nightId: number, actor: LedgerActor, name: string | null): Promise<NightSettlement | null> {
  const [night] = await loadTrackedNights(clubId, nightId);
  if (!night) return null;
  if (!canSettle(actor, night.hostName, night.bank)) throw new LedgerPermissionError("Only the host, the bank or an admin can change the bank.");
  let bankName: string | null = null;
  if (name) {
    const [row] = await db
      .select({ name: players.displayName })
      .from(players)
      .where(and(eq(players.clubId, clubId), eq(players.nameKey, normalizeNameKey(name))))
      .limit(1);
    if (!row) throw new BankError("The bank has to be a player in this club.");
    bankName = row.name;
  }
  await db.transaction(async (tx) => {
    await tx.update(clubSessions).set({ bankName }).where(and(eq(clubSessions.clubId, clubId), eq(clubSessions.id, nightId)));
    await tx.insert(nightEditLog).values({ clubId, clubSessionId: nightId, kind: "bank", summary: `Bank changed from ${night.bank ?? "none"} to ${bankName ?? "none"}.`, by: actor.name });
  });
  return getNightSettlement(clubId, nightId, actor);
}

/** What the editor needs to open a night: its figures, bank and whether the viewer may change it. */
export async function loadNightForEdit(clubId: number, nightId: number, actor: LedgerActor) {
  const [night] = await loadTrackedNights(clubId, nightId);
  if (!night) return null;
  const [header] = await db
    .select({ date: clubSessions.sessionDate, source: clubSessions.source, jackpotCents: clubSessions.jackpotCents, notes: clubSessions.notes })
    .from(clubSessions)
    .where(and(eq(clubSessions.clubId, clubId), eq(clubSessions.id, nightId)))
    .limit(1);
  if (!header) return null;
  const rows = await db
    .select({
      name: players.displayName,
      buyIn: sessionResults.buyInCents,
      cashOut: sessionResults.cashOutCents,
      adjustment: sessionResults.adjustmentCents,
      note: sessionResults.adjustmentNote,
    })
    .from(sessionResults)
    .innerJoin(players, eq(players.id, sessionResults.playerId))
    .where(eq(sessionResults.sessionId, nightId))
    .orderBy(asc(sessionResults.id));
  return {
    nightId,
    date: header.date,
    source: header.source,
    jackpotCents: header.jackpotCents,
    notes: header.notes,
    bankName: night.bank,
    canEdit: canSettle(actor, night.hostName, night.bank),
    players: rows.map((row) => ({ name: row.name, buyInCents: row.buyIn, cashOutCents: row.cashOut, adjustmentCents: row.adjustment, adjustmentNote: row.note })),
  };
}

/**
 * Ticks everyone settled on every night dated before `before` (YYYY-MM-DD) that still has people to settle.
 * For clearing history that was never tracked. Admin only; each night gets a log entry saying it was done in bulk.
 */
export async function settleNightsBefore(clubId: number, actor: LedgerActor, before: string): Promise<{ nights: number; players: number }> {
  if (!actor.isAdmin) throw new LedgerPermissionError("Only an admin can settle old nights in bulk.");
  const nights = (await loadTrackedNights(clubId)).filter((night) => night.date < before);
  let touchedNights = 0;
  let touchedPlayers = 0;
  await db.transaction(async (tx) => {
    for (const night of nights) {
      const open = night.lines.filter((line) => line.netCents !== 0 && !line.settled);
      if (open.length === 0) continue;
      await tx
        .insert(nightSettlements)
        .values(open.map((line) => ({ clubId, clubSessionId: night.nightId, playerId: line.playerId, settledBy: `${actor.name} (bulk)` })))
        .onConflictDoNothing({ target: [nightSettlements.clubSessionId, nightSettlements.playerId] });
      await tx.insert(nightEditLog).values({
        clubId,
        clubSessionId: night.nightId,
        kind: "settled",
        summary: `Marked settled in bulk (old nights): ${open.map((line) => line.name).join(", ").slice(0, 900)}.`,
        by: actor.name,
      });
      touchedNights += 1;
      touchedPlayers += open.length;
    }
  });
  return { nights: touchedNights, players: touchedPlayers };
}

export class SettleInputError extends Error {}

/** The viewer says they paid what they owe on a night (or takes it back). The bank confirms by ticking them off. */
export async function claimPaid(clubId: number, nightId: number, actor: LedgerActor, claimed: boolean): Promise<NightSettlement | null> {
  const [night] = await loadTrackedNights(clubId, nightId);
  if (!night) return null;
  const line = night.lines.find((candidate) => samePerson(candidate.name, actor.name));
  if (!line || line.netCents >= 0) throw new SettleInputError("You don't owe anything on this game.");
  if (line.settled) throw new SettleInputError("You're already settled for this game.");
  await db.transaction(async (tx) => {
    if (claimed) {
      await tx.insert(settleClaims).values({ clubId, clubSessionId: nightId, playerId: line.playerId }).onConflictDoNothing({ target: [settleClaims.clubSessionId, settleClaims.playerId] });
    } else {
      await tx.delete(settleClaims).where(and(eq(settleClaims.clubId, clubId), eq(settleClaims.clubSessionId, nightId), eq(settleClaims.playerId, line.playerId)));
    }
    await tx.insert(nightEditLog).values({
      clubId,
      clubSessionId: nightId,
      kind: claimed ? "paid_claimed" : "paid_unclaimed",
      summary: claimed ? `${line.name} says they paid.` : `${line.name} took back "I've paid".`,
      by: actor.name,
    });
  });
  return getNightSettlement(clubId, nightId, actor);
}

/**
 * Who a reminder goes to, for the host, the bank or an admin: a player who still owes on the night and has an
 * account. At most one reminder per person per night in REMIND_GAP_MS. Logged on the night.
 */
export async function prepareReminder(clubId: number, nightId: number, actor: LedgerActor, name: string, now = new Date()) {
  const [night] = await loadTrackedNights(clubId, nightId);
  if (!night) return null;
  if (!canSettle(actor, night.hostName, night.bank)) throw new LedgerPermissionError("Only the host, the bank or an admin can send reminders.");
  const line = night.lines.find((candidate) => samePerson(candidate.name, name));
  if (!line || line.netCents >= 0 || line.settled) throw new SettleInputError("They don't owe anything on this game.");
  const accounts = await accountsFor(clubId, [line.name, ...(night.bank ? [night.bank] : [])]);
  const email = accounts.get(normalizeNameKey(line.name))?.email;
  if (!email) throw new SettleInputError(`${line.name} has no account yet, so there's nowhere to send a reminder.`);
  const summary = `Reminder sent to ${line.name}.`;
  const [last] = await db
    .select({ at: nightEditLog.at })
    .from(nightEditLog)
    .where(and(eq(nightEditLog.clubId, clubId), eq(nightEditLog.clubSessionId, nightId), eq(nightEditLog.kind, "reminded"), eq(nightEditLog.summary, summary)))
    .orderBy(desc(nightEditLog.at))
    .limit(1);
  if (!canRemindAgain(last?.at ?? null, now)) throw new SettleInputError(`${line.name} was reminded in the last day.`);
  return {
    to: email,
    name: line.name,
    cents: -line.netCents,
    date: night.date,
    bank: night.bank,
    bankPay: night.bank ? accounts.get(normalizeNameKey(night.bank))?.pay ?? null : null,
    /** Call after the email went out. */
    log: () => db.insert(nightEditLog).values({ clubId, clubSessionId: nightId, kind: "reminded", summary, by: actor.name }),
  };
}

/** The signed-in person's saved payment details. */
export async function getPaymentDetails(userId: string): Promise<PaymentDetails> {
  const [row] = await db.select({ payId: users.payId, payNote: users.payNote }).from(users).where(eq(users.id, userId)).limit(1);
  return { payId: row?.payId ?? null, payNote: row?.payNote ?? null };
}

export async function setPaymentDetails(userId: string, details: PaymentDetails): Promise<PaymentDetails> {
  await db.update(users).set({ payId: details.payId, payNote: details.payNote, updatedAt: new Date() }).where(eq(users.id, userId));
  return details;
}
