import { timingSafeEqual } from "node:crypto";
import { Router, type IRouter } from "express";
import { maybeSendWeeklyDigests, sendWeeklyDigests } from "../lib/notifications";

const router: IRouter = Router();

// Any API traffic checks (at most every 10 minutes) whether a club's Monday summary is due.
router.use((_req, _res, next) => {
  maybeSendWeeklyDigests();
  next();
});

const sameSecret = (given: string, expected: string) => {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

/** For a scheduled job: sends any Monday summaries that are due. Needs the CRON_SECRET header. */
router.post("/internal/weekly-digests", async (req, res): Promise<void> => {
  const secret = process.env.CRON_SECRET?.trim();
  const given = req.get("x-cron-secret") ?? "";
  if (!secret || !sameSecret(given, secret)) {
    res.status(404).json({ error: "Not found." });
    return;
  }
  res.json({ sent: await sendWeeklyDigests() });
});

export default router;
