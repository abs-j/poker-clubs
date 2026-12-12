// Scheduled games and RSVPs. Admins put games on the calendar (one-off or repeating); every member
// answers in, maybe or out. A repeating game rolls on to its next date once it has passed, and its
// answers are cleared then.
import { Router, type IRouter } from "express";
import { and, asc, eq, gte, inArray, lt } from "drizzle-orm";
import { db, gameRsvps, normalizeNameKey, scheduledGames } from "@workspace/db";
import { adminClubId, memberClubId, requireAdminSession, requireMemberSession, type AuthSession } from "../lib/auth";
import { recordAdminAction } from "../lib/admin-audit";
import { checkScheduleInput, GRACE_MS, nextOccurrence, RSVP_STATUSES, sortRsvps, type Repeat, type RsvpStatus } from "../lib/schedule-rules";

const router: IRouter = Router();

/** Moves passed repeating games on and clears their answers. Cheap: only passed repeating rows are touched. */
async function rollForward(clubId: number, now = new Date()): Promise<void> {
  const passed = await db
    .select({ id: scheduledGames.id, startsAt: scheduledGames.startsAt, repeat: scheduledGames.repeat })
    .from(scheduledGames)
    .where(and(eq(scheduledGames.clubId, clubId), lt(scheduledGames.startsAt, new Date(now.getTime() - GRACE_MS))));
  for (const game of passed) {
    const next = nextOccurrence(game.startsAt, game.repeat as Repeat, now);
    if (!next) continue;
    await db.transaction(async (tx) => {
      await tx.update(scheduledGames).set({ startsAt: next }).where(eq(scheduledGames.id, game.id));
      await tx.delete(gameRsvps).where(eq(gameRsvps.gameId, game.id));
    });
  }
}

async function upcoming(clubId: number, me: string | null) {
  await rollForward(clubId);
  const games = await db
    .select()
    .from(scheduledGames)
    .where(and(eq(scheduledGames.clubId, clubId), gte(scheduledGames.startsAt, new Date(Date.now() - GRACE_MS))))
    .orderBy(asc(scheduledGames.startsAt))
    .limit(20);
  const answers = games.length
    ? await db.select().from(gameRsvps).where(inArray(gameRsvps.gameId, games.map((g) => g.id)))
    : [];
  const myKey = me ? normalizeNameKey(me) : null;
  return games.map((game) => {
    const mine = answers.filter((a) => a.gameId === game.id);
    return {
      id: game.id,
      startsAt: game.startsAt.toISOString(),
      kind: game.kind,
      title: game.title,
      location: game.location,
      buyIn: game.buyInCents ? game.buyInCents / 100 : null,
      stakes: game.stakes ?? null,
      note: game.note,
      repeat: game.repeat,
      seats: game.seats,
      createdBy: game.createdBy,
      rsvps: sortRsvps(mine.map((a) => ({ name: a.playerName, status: a.status as RsvpStatus, updatedAt: a.updatedAt })), game.seats),
      myStatus: (mine.find((a) => a.nameKey === myKey)?.status as RsvpStatus | undefined) ?? null,
    };
  });
}

router.use("/clubs/current/schedule", (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.get("/clubs/current/schedule", requireMemberSession, async (_req, res): Promise<void> => {
  const session = res.locals.memberSession as AuthSession;
  res.json({ games: await upcoming(memberClubId(res), session.memberName) });
});

router.post("/clubs/current/schedule", requireAdminSession, async (req, res): Promise<void> => {
  const checked = checkScheduleInput(req.body);
  if ("error" in checked) {
    res.status(400).json({ error: checked.error });
    return;
  }
  const clubId = adminClubId(res);
  const existing = await db.select({ id: scheduledGames.id }).from(scheduledGames).where(and(eq(scheduledGames.clubId, clubId), gte(scheduledGames.startsAt, new Date(Date.now() - GRACE_MS))));
  if (existing.length >= 20) {
    res.status(409).json({ error: "That's 20 games on the calendar already. Remove one first." });
    return;
  }
  const by = (res.locals.adminSession as AuthSession | undefined)?.memberName ?? "admin";
  const [row] = await db.insert(scheduledGames).values({ clubId, ...checked.value, createdBy: by }).returning({ id: scheduledGames.id });
  await recordAdminAction("game_scheduled", `Scheduled a game (#${row.id}) for ${checked.value.startsAt.toISOString()}.`, req);
  res.status(201).json({ id: row.id });
});

const gameId = (value: unknown) => {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
};

router.patch("/clubs/current/schedule/:id", requireAdminSession, async (req, res): Promise<void> => {
  const id = gameId(req.params.id);
  const checked = checkScheduleInput(req.body);
  if (id === null || "error" in checked) {
    res.status(400).json({ error: id === null ? "Invalid game." : (checked as { error: string }).error });
    return;
  }
  const updated = await db.update(scheduledGames).set(checked.value).where(and(eq(scheduledGames.id, id), eq(scheduledGames.clubId, adminClubId(res)))).returning({ id: scheduledGames.id });
  if (!updated.length) {
    res.status(404).json({ error: "That game is no longer on the calendar." });
    return;
  }
  await recordAdminAction("game_schedule_changed", `Changed scheduled game #${id}.`, req);
  res.json({ id });
});

router.delete("/clubs/current/schedule/:id", requireAdminSession, async (req, res): Promise<void> => {
  const id = gameId(req.params.id);
  if (id === null) {
    res.status(400).json({ error: "Invalid game." });
    return;
  }
  await db.delete(scheduledGames).where(and(eq(scheduledGames.id, id), eq(scheduledGames.clubId, adminClubId(res))));
  await recordAdminAction("game_unscheduled", `Removed scheduled game #${id}.`, req);
  res.status(204).end();
});

/** The signed-in member answers for themself. */
router.put("/clubs/current/schedule/:id/rsvp", requireMemberSession, async (req, res): Promise<void> => {
  const id = gameId(req.params.id);
  const status = RSVP_STATUSES.find((s) => s === (req.body ?? {}).status);
  const session = res.locals.memberSession as AuthSession;
  if (id === null || !status) {
    res.status(400).json({ error: "Answer in, maybe or out." });
    return;
  }
  if (!session.memberName) {
    res.status(403).json({ error: "Claim your name in the club first." });
    return;
  }
  const clubId = memberClubId(res);
  const [game] = await db.select({ id: scheduledGames.id }).from(scheduledGames).where(and(eq(scheduledGames.id, id), eq(scheduledGames.clubId, clubId))).limit(1);
  if (!game) {
    res.status(404).json({ error: "That game is no longer on the calendar." });
    return;
  }
  const nameKey = normalizeNameKey(session.memberName);
  await db
    .insert(gameRsvps)
    .values({ gameId: id, nameKey, playerName: session.memberName, status })
    .onConflictDoUpdate({ target: [gameRsvps.gameId, gameRsvps.nameKey], set: { status, playerName: session.memberName, updatedAt: new Date() } });
  res.json({ games: await upcoming(clubId, session.memberName) });
});

export default router;
