import { Router, type IRouter } from "express";
import { devOutbox, emailMode } from "../lib/email";
import { devPushOutbox } from "../lib/notifications";

const router: IRouter = Router();

// Lets a developer (or the smoke test) read the emails the app "sent" while no mail provider is
// configured. It exists only in log mode, which can never be on in production.
if (emailMode() === "log" && process.env.NODE_ENV !== "production") {
  router.get("/dev/emails", (_req, res): void => {
    res.set("Cache-Control", "no-store");
    res.json({ emails: devOutbox });
  });
}

// Pushes sent to test endpoints (https://push.invalid/...), for the tests. Never in production.
if (process.env.NODE_ENV !== "production") {
  router.get("/dev/pushes", (_req, res): void => {
    res.set("Cache-Control", "no-store");
    res.json({ pushes: devPushOutbox });
  });
}

export default router;
