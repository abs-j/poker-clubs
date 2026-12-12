// End-to-end smoke test: the API over HTTP, then the main screens in a real browser.
//
// Checks the API over HTTP, then walks the main screens in a real browser on a phone-sized
// screen. It creates its own accounts and clubs, so it needs an empty or throwaway database.
// It is deliberately structural ("there are podiums", "the tab bar is on screen") rather than exact.
//
// Run from a folder that has `puppeteer-core` installed (CI installs it in a temp folder):
//   SMOKE_BASE_URL=http://localhost:5173 node scripts/smoke/smoke.mjs
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";


const require = createRequire(`${process.cwd()}/`);
const puppeteer = require("puppeteer-core");

const BASE = (process.env.SMOKE_BASE_URL ?? "http://localhost:5173").replace(/\/$/, "");
const CHROME = process.env.CHROME_PATH ?? "/usr/bin/google-chrome";
const OUT = process.env.SMOKE_OUT ?? "smoke-output";
mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const results = [];

async function check(name, fn) {
  try {
    const detail = await fn();
    results.push({ name, ok: true });
    console.log(`  ok   ${name}${detail ? `  (${detail})` : ""}`);
  } catch (error) {
    results.push({ name, ok: false, detail: error.message });
    console.log(`  FAIL ${name}\n       ${error.message}`);
    // In the browser part, keep a picture of the screen the check stopped on.
    await globalThis.onCheckFailed?.(name).catch(() => undefined);
  }
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

// ------------------------------------------------------------------ HTTP

function cookieJar() {
  const jar = new Map();
  return {
    absorb(response) {
      for (const line of response.headers.getSetCookie?.() ?? []) {
        const [pair] = line.split(";");
        const eq = pair.indexOf("=");
        if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
      }
    },
    header: () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; "),
  };
}

async function api(path, { jar, method = "GET", body, headers = {} } = {}) {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { "content-type": "application/json" } : {}),
      ...(jar ? { cookie: jar.header() } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  jar?.absorb(response);
  return response;
}

console.log(`Smoke test against ${BASE}`);
console.log("\nAPI");

await check("health endpoint answers", async () => {
  const response = await api("/api/healthz");
  expect(response.ok, `status ${response.status}`);
});

await check("results and admin tools need a sign-in, and the old sign-in routes are gone", async () => {
  expect((await api("/api/poker/dashboard")).status === 401, "dashboard should need a sign-in");
  expect((await api("/api/admin/visits")).status === 404, "the old usage route should be gone");
  expect((await api("/api/platform/usage")).status === 401, "platform usage should need a sign-in");
  expect((await api("/api/auth/member/login", { method: "POST", body: { code: "x" } })).status === 404, "access-code sign-in should be gone");
  expect((await api("/api/poker/public-summary")).status === 404, "the public snapshot should be gone");
});

// --------------------------------------------------------------- browser

console.log("\nAccounts and clubs");

{
  const stamp = Date.now();
  const owner = cookieJar();
  const guest = cookieJar();
  const origin = { origin: BASE };
  const password = "smoke-test-pass-9";
  let inviteCode;

  await check("anyone can create an account and start a club", async () => {
    const signUp = await api("/api/identity/sign-up/email", {
      jar: owner, method: "POST", headers: origin,
      body: { name: "Smoke Owner", email: `owner-${stamp}@example.com`, password },
    });
    expect(signUp.ok, `sign-up ${signUp.status}`);
    const created = await api("/api/clubs", { jar: owner, method: "POST", body: { name: `Smoke Club ${stamp}`, playerName: "Smoke Owner" } });
    expect(created.status === 201, `create club ${created.status}`);
    const session = await (await api("/api/auth/member/session", { jar: owner })).json();
    expect(session.authenticated && session.club?.role === "owner", "owner session missing");
  });

  await check("a new club starts empty", async () => {
    const response = await api("/api/poker/dashboard", { jar: owner });
    expect(response.ok, `status ${response.status}`);
    const json = await response.json();
    expect(json.leaderboard.length === 0 && json.sessions.length === 0, "new club has someone else's data");
  });

  const rival = cookieJar();
  await check("a second club's ledger is separate from the first club's", async () => {
    expect((await api("/api/identity/sign-up/email", { jar: rival, method: "POST", headers: origin, body: { name: "Rival Owner", email: `rival-${stamp}@example.com`, password } })).ok, "rival sign-up failed");
    expect((await api("/api/clubs", { jar: rival, method: "POST", body: { name: `Rival Club ${stamp}`, playerName: "Rival Owner" } })).status === 201, "rival club not created");
    const started = await api("/api/poker/live-session/start", { jar: owner, method: "POST" });
    expect(started.ok, `start ${started.status}`);
    const entry = await api("/api/poker/live-activity", { jar: owner, method: "POST", body: { action: "buy_in", amount: 10 } });
    expect(entry.ok, `entry ${entry.status}`);
    const mine = await (await api("/api/poker/live-activity", { jar: owner })).json();
    const theirs = await (await api("/api/poker/live-activity", { jar: rival })).json();
    expect(mine.entries.length === 1, `expected 1 entry, got ${mine.entries.length}`);
    expect(!theirs.entries.some((e) => e.eventId === mine.entries[0].eventId), "entry leaked to another club");
  });

  await check("an invite lets a second person join under their own name", async () => {
    const invite = await api("/api/clubs/current/invites", { jar: owner, method: "POST", body: { maxUses: 1 } });
    expect(invite.status === 201, `invite ${invite.status}`);
    inviteCode = (await invite.json()).invite.code;
    const preview = await api(`/api/invites/${inviteCode}`);
    expect(preview.ok, `preview ${preview.status}`);

    const signUp = await api("/api/identity/sign-up/email", {
      jar: guest, method: "POST", headers: origin,
      body: { name: "Smoke Guest", email: `guest-${stamp}@example.com`, password },
    });
    expect(signUp.ok, `guest sign-up ${signUp.status}`);
    const joined = await api(`/api/invites/${inviteCode}/accept`, { jar: guest, method: "POST", body: { name: "Smoke Guest" } });
    expect(joined.ok, `accept ${joined.status}`);
    const members = await (await api("/api/clubs/current/members", { jar: owner })).json();
    expect(members.members.length === 2, `expected 2 members, got ${members.members.length}`);
  });

  await check("a used-up invite stops working", async () => {
    const response = await api(`/api/invites/${inviteCode}`);
    expect(response.status === 404, `expected 404, got ${response.status}`);
  });

  await check("members cannot use admin tools; the owner can", async () => {
    const memberInvite = await api("/api/clubs/current/invites", { jar: guest, method: "POST", body: {} });
    expect(memberInvite.status === 401, `expected 401, got ${memberInvite.status}`);
    const memberList = await api("/api/clubs/current/invites", { jar: guest });
    expect(memberList.status === 401, `the admin invite list should stay admin-only, got ${memberList.status}`);
    const memberUsage = await api("/api/platform/usage", { jar: guest });
    expect(memberUsage.status === 403, `a member should not see usage, got ${memberUsage.status}`);
    const ownerUsage = await api("/api/platform/usage", { jar: owner });
    expect(ownerUsage.status === 403, `a club owner should not see usage, got ${ownerUsage.status}`);
    expect((await api("/api/admin/visits", { jar: owner })).status === 404, "the old usage route should be gone");
  });

  await check("any member can read the invite link, and only an admin can reset it", async () => {
    const readable = await api("/api/clubs/current/invite", { jar: guest });
    expect(readable.ok, `member read ${readable.status}`);
    const shared = await readable.json();
    expect(shared.invites.length > 0 && shared.invites.every((invite) => invite.role === "member" && invite.code), "member invite list was empty");
    const made = await api("/api/clubs/current/invites", { jar: owner, method: "POST", body: { role: "admin" } });
    expect(made.status === 201, `admin invite ${made.status}`);
    const adminInvite = (await made.json()).invite;
    const again = await (await api("/api/clubs/current/invite", { jar: guest })).json();
    expect(!again.invites.some((invite) => invite.code === adminInvite.code), "an admin invite was shown to a member");
    expect((await api(`/api/clubs/current/invites/${again.invites[0].id}`, { jar: guest, method: "DELETE" })).status === 401, "a member reset a member invite");
    expect((await api(`/api/clubs/current/invites/${adminInvite.id}`, { jar: guest, method: "DELETE" })).status === 401, "a member revoked an admin invite");
    expect((await api(`/api/clubs/current/invites/${adminInvite.id}`, { jar: owner, method: "DELETE" })).status === 204, "the owner could not revoke the admin invite");
    const roster = await api("/api/clubs/current/members", { jar: guest });
    expect(roster.ok, `member roster ${roster.status}`);
    const guestRow = (await roster.json()).members.find((member) => member.name === "Smoke Guest");
    expect(guestRow && guestRow.email === undefined, "a member should not see email addresses");
  });

  await check("resetting one club's ledger leaves the other club alone", async () => {
    const backup = await (await api("/api/admin/live-ledger/backup", { jar: owner })).json();
    expect(backup.counts.events === 1, `expected 1 event in the backup, got ${backup.counts.events}`);
    const reset = await api("/api/admin/live-ledger/reset", {
      jar: owner, method: "POST", body: { backupId: backup.backupId, confirmation: "RESET LIVE LEDGER" },
    });
    expect(reset.ok, `reset ${reset.status}`);
    const theirs = await api("/api/poker/live-activity", { jar: rival });
    expect(theirs.ok, "the other club's ledger went missing");
  });

  const history = [
    "Date,Player,Buy-in,Cash-out",
    "03/03/2026,Pat Imported,20,45",
    ",Eli,20,0",
    ",Fay,20,15",
    ",Gus,20,20",
    "10/03/2026,Pat Imported,20,10",
    ",Eli,20,40",
    ",Fay,20,0",
    ",Gus,20,10",
  ].join("\n");
  let batchId;

  await check("an admin can preview and import past results from a spreadsheet", async () => {
    const preview = await api("/api/clubs/current/import/preview", { jar: owner, method: "POST", body: { text: history } });
    expect(preview.ok, `preview ${preview.status}`);
    const shown = await preview.json();
    expect(shown.preview.nights === 2 && shown.preview.players === 4, `unexpected preview ${JSON.stringify(shown.preview)}`);
    const done = await api("/api/clubs/current/import", { jar: owner, method: "POST", body: { text: history } });
    expect(done.status === 201, `import ${done.status}`);
    const result = await done.json();
    batchId = result.batchId;
    expect(result.imported === 2, `imported ${result.imported}`);
  });

  await check("imported history drives the leaderboard, and re-importing adds nothing", async () => {
    const dashboard = await (await api("/api/poker/dashboard", { jar: owner })).json();
    // Pat: +25 on the 3rd, -10 on the 10th.
    const pat = dashboard.leaderboard.find((p) => p.name === "Pat Imported");
    expect(pat && pat.profitTotal === 15 && pat.gamesPlayed === 2, `standing ${JSON.stringify(pat)}`);
    expect(dashboard.months.some((m) => m.month === "2026-03" && m.label === "Mar 2026"), "March 2026 missing from the months");
    const again = await (await api("/api/clubs/current/import", { jar: owner, method: "POST", body: { text: history } })).json();
    expect(again.imported === 0 && again.duplicates === 2, `second import ${JSON.stringify(again)}`);
  });

  await check("a member can claim their name in the imported history", async () => {
    const roster = await (await api("/api/clubs/current/members", { jar: owner })).json();
    const target = roster.members.find((m) => m.name === "Pat Imported");
    expect(target && !target.claimed, "imported name should be unclaimed");
    const claim = await api("/api/clubs/current/claim", { jar: owner, method: "POST", body: { playerId: target.playerId } });
    expect(claim.ok, `claim ${claim.status}`);
    const session = await (await api("/api/auth/member/session", { jar: owner })).json();
    expect(session.memberName === "Pat Imported", `session name ${session.memberName}`);
    const again = await api("/api/clubs/current/claim", { jar: guest, method: "POST", body: { playerId: target.playerId } });
    expect(again.status === 409, `second claim should be refused, got ${again.status}`);
  });

  await check("closing a live night adds it to the leaderboard", async () => {
    await api("/api/poker/live-session/start", { jar: owner, method: "POST" });
    const entries = [
      ["buy_in", 10, undefined], ["cash_out", 14, undefined],
      ["buy_in", 10, "Smoke Guest"], ["cash_out", 6, "Smoke Guest"],
    ];
    for (const [action, amount, attributedPlayer] of entries) {
      const response = await api("/api/poker/live-activity", { jar: owner, method: "POST", body: { action, amount, attributedPlayer } });
      expect(response.ok, `entry ${response.status}`);
    }
    const end = await api("/api/poker/live-session/end", { jar: owner, method: "POST" });
    expect(end.ok, `end ${end.status}`);
    const dashboard = await (await api("/api/poker/dashboard", { jar: owner })).json();
    const guestRow = dashboard.leaderboard.find((p) => p.name === "Smoke Guest");
    expect(guestRow && guestRow.profitTotal === -4, `guest standing ${JSON.stringify(guestRow)}`);
    const nights = await (await api("/api/clubs/current/sessions", { jar: owner })).json();
    const liveNight = nights.sessions.find((n) => n.source === "live");
    expect(liveNight, "no live night recorded");
    expect((await api(`/api/clubs/current/sessions/${liveNight.id}`, { jar: guest, method: "DELETE" })).status === 403, "a member deleted a night");
    expect((await api(`/api/clubs/current/sessions/${liveNight.id}`, { jar: rival, method: "DELETE" })).status === 404, "another club deleted the night");
    const beforeDelete = await (await api("/api/poker/dashboard", { jar: owner })).json();
    const removal = await api(`/api/clubs/current/sessions/${liveNight.id}`, { jar: owner, method: "DELETE" });
    expect(removal.status === 204, `admin delete of a live night ${removal.status} ${await removal.text()}`);
    const afterDelete = await (await api("/api/poker/dashboard", { jar: owner })).json();
    expect(afterDelete.sessions.length === beforeDelete.sessions.length - 1, "deleting the live night left it on the Games list");
    expect(!afterDelete.leaderboard.some((p) => p.name === "Smoke Guest"), "the deleted night's guest stayed on the leaderboard");
    const again = await (await api("/api/poker/dashboard", { jar: owner })).json();
    expect(again.sessions.length === afterDelete.sessions.length, "the deleted live night was recorded again");
    expect((await api(`/api/clubs/current/sessions/${liveNight.id}`, { jar: owner, method: "DELETE" })).status === 404, "deleting the night twice should be 404");
  });

  await check("a ledger that does not balance needs an admin's choice before it closes", async () => {
    const add = (action, amount, attributedPlayer) => api("/api/poker/live-activity", { jar: owner, method: "POST", body: { action, amount, attributedPlayer } });
    const resolve = (jar, body) => api("/api/clubs/current/ledger/resolution", { jar, method: "PUT", body });
    // Over: more went in than came out.
    await api("/api/poker/live-session/start", { jar: owner, method: "POST" });
    await add("buy_in", 10, "Smoke Guest");
    await add("cash_out", 6, "Smoke Guest");
    expect((await api("/api/poker/live-session/end", { jar: owner, method: "POST" })).status === 409, "an unbalanced ledger closed without a choice");
    expect((await resolve(guest, { mode: "jackpot" })).status === 403, "a member who is not the host could choose how to balance");
    expect((await resolve(owner, { mode: "split" })).status === 409, "a shortfall option was accepted for a surplus");
    expect((await resolve(owner, { mode: "jackpot" })).ok, "jackpot choice refused");
    expect((await api("/api/poker/live-session/end", { jar: owner, method: "POST" })).ok, "ledger did not close after the choice");
    const jackpot = await (await api("/api/clubs/current/jackpot", { jar: owner })).json();
    expect(jackpot.total === 4 && jackpot.nights === 1, `jackpot ${JSON.stringify(jackpot)}`);
    // Under: more came out than went in; it comes off one player.
    await api("/api/poker/live-session/start", { jar: owner, method: "POST" });
    await add("buy_in", 10, "Smoke Guest");
    await add("cash_out", 12, "Smoke Guest");
    expect((await resolve(owner, { mode: "jackpot" })).status === 409, "a surplus option was accepted for a shortfall");
    expect((await resolve(owner, { mode: "player", name: "Nobody" })).status === 409, "an unknown player was accepted");
    expect((await resolve(owner, { mode: "player", name: "Smoke Guest" })).ok, "player choice refused");
    expect((await api("/api/poker/live-session/end", { jar: owner, method: "POST" })).ok, "ledger did not close");
    const after = await (await api("/api/clubs/current/jackpot", { jar: owner })).json();
    expect(after.total === 4, "a shortfall changed the jackpot");
  });

  await check("the host or an admin can pay the jackpot out, and the total goes down", async () => {
    const pay = (jar, body) => api("/api/clubs/current/jackpot/payouts", { jar, method: "POST", body });
    expect((await pay(guest, { name: "Smoke Guest", amount: 1 })).status === 403, "a member who is not the host paid the jackpot");
    expect((await pay(rival, { name: "Rival Owner", amount: 1 })).status === 400, "an empty jackpot paid out");
    expect((await pay(owner, { name: "Nobody", amount: 1 })).status === 400, "an unknown player was paid");
    expect((await pay(owner, { name: "Smoke Guest", amount: 5 })).status === 400, "a payout bigger than the pot was accepted");
    const paid = await pay(owner, { name: "smoke guest", amount: "1.50" });
    expect(paid.status === 201, `payout ${paid.status}`);
    const body = await paid.json();
    expect(body.total === 2.5 && body.nights === 1 && body.payouts.length === 1, `after payout ${JSON.stringify(body)}`);
    const row = body.payouts[0];
    expect(row.name === "Smoke Guest" && row.amount === 1.5 && row.by === "Pat Imported", `payout row ${JSON.stringify(row)}`);
    const untouched = await (await api("/api/clubs/current/jackpot", { jar: rival })).json();
    expect(untouched.total === 0 && untouched.payouts.length === 0, "a payout showed up in another club");

    expect((await api("/api/poker/live-session/start", { jar: guest, method: "POST" })).ok, "guest could not start a night");
    const hostPaid = await pay(guest, { name: "Pat Imported", amount: 1 });
    expect(hostPaid.status === 201, `the host's payout ${hostPaid.status}`);
    const afterHost = await hostPaid.json();
    expect(afterHost.total === 1.5 && afterHost.payouts.length === 2, `after the host paid ${JSON.stringify({ total: afterHost.total, payouts: afterHost.payouts.length })}`);
    expect((await api("/api/poker/live-session/end", { jar: guest, method: "POST" })).ok, "could not discard the empty night");
    const still = await (await api("/api/clubs/current/jackpot", { jar: owner })).json();
    expect(still.total === 1.5 && still.payouts.length === 2, "discarding the night changed the jackpot");
  });

  await check("the host manages the night, and reopening it does not record it twice", async () => {
    const nights = async () => (await (await api("/api/poker/dashboard", { jar: owner })).json()).sessions.length;
    const before = await nights();

    expect((await api("/api/poker/live-session/start", { jar: owner, method: "POST" })).ok, "could not start");
    const hosting = await (await api("/api/poker/live-session/role", { jar: owner })).json();
    expect(hosting.status === "open" && hosting.canManage === true && hosting.hostName === "Pat Imported", `role ${JSON.stringify(hosting)}`);
    expect((await api("/api/poker/live-session/end", { jar: guest, method: "POST" })).status === 403, "a member who is not the host closed the night");

    const add = (jar, action, amount, who) => api("/api/poker/live-activity", { jar, method: "POST", body: { action, amount, ...(who ? { attributedPlayer: who } : {}) } });
    // One person records for the table: a member who is not the host is refused, and the host logs for them.
    expect((await add(guest, "buy_in", 10)).status === 403, "a member who is not the host logged an entry");
    expect((await add(owner, "buy_in", 10, "Smoke Guest")).ok, "host buy-in for the guest failed");
    expect((await add(owner, "buy_in", 10)).ok, "owner buy-in failed");
    expect((await add(owner, "buy_in", 0)).status === 400, "zero buy-in was accepted");
    const zeroCashOut = await add(owner, "cash_out", 0, "Smoke Guest");
    expect(zeroCashOut.ok, "host zero cash-out for the guest failed");
    const zeroLedger = await (await api("/api/poker/live-activity", { jar: guest })).json();
    const zeroEntry = zeroLedger.entries.find((entry) => entry.memberName === "Smoke Guest" && entry.action === "cash_out" && entry.amount === 0);
    expect(zeroEntry, "zero cash-out entry missing from ledger");
    expect((await api(`/api/poker/live-activity/${zeroEntry.eventId}`, {
      jar: owner, method: "PATCH", body: { action: "cash_out", amount: 10, attributedPlayer: "Smoke Guest", comment: "Found chips" },
    })).ok, "editing zero cash-out failed");
    const ownerCashOutRes = await add(owner, "cash_out", 10);
    expect(ownerCashOutRes.ok, "owner cash-out failed");

    const ledger = await (await api("/api/poker/live-activity", { jar: guest })).json();
    const theirs = ledger.entries.find((entry) => entry.createdBy === "Pat Imported" && entry.action === "buy_in");
    expect(theirs, "the host's buy-ins were not on the ledger");
    const edit = (jar, eventId) => api(`/api/poker/live-activity/${eventId}`, {
      jar, method: "PATCH", body: { action: "buy_in", amount: 10, comment: "A correction" },
    });
    expect((await edit(guest, theirs.eventId)).status === 403, "a member edited an entry they did not log");

    const handed = await api("/api/poker/live-session/host", { jar: owner, method: "POST", body: { name: "smoke guest" } });
    expect(handed.ok, `hand over ${handed.status}`);
    const guestHost = await (await api("/api/poker/live-session/role", { jar: guest })).json();
    expect(guestHost.canManage === true && guestHost.hostName === "Smoke Guest", `after hand over ${JSON.stringify(guestHost)}`);
    // The night is balanced, so the choice is refused, but only after the host is allowed to make one.
    expect((await api("/api/clubs/current/ledger/resolution", { jar: guest, method: "PUT", body: { mode: "jackpot" } })).status === 409, "the host was blocked from the balance step");
    expect((await api("/api/poker/live-session/host", { jar: guest, method: "POST", body: { name: "Nobody Here" } })).status === 400, "a non-member was accepted as host");
    expect((await api("/api/poker/live-session/host", { jar: guest, method: "POST", body: { name: "Pat Imported" } })).ok, "could not hand the night back");

    expect((await api("/api/poker/live-session/end", { jar: owner, method: "POST" })).ok, "the host could not close");
    expect(await nights() === before + 1, "the closed night was not recorded");
    expect((await api("/api/poker/live-session/reopen", { jar: guest, method: "POST" })).status === 403, "a member who is not the host reopened the night");
    const reopened = await api("/api/poker/live-session/reopen", { jar: owner, method: "POST" });
    expect(reopened.ok, `reopen ${reopened.status}`);
    const openAgain = await (await api("/api/poker/live-activity", { jar: owner })).json();
    expect(openAgain.sessionStatus === "open", `expected the night to be open, got ${openAgain.sessionStatus}`);
    expect(await nights() === before, "reopening left the recorded night in place");
    expect((await api("/api/poker/live-session/end", { jar: owner, method: "POST" })).ok, "could not close the reopened night");
    expect(await nights() === before + 1, "closing again recorded a second copy of the night");
  });

  await check("discarding an open game deletes it and its entries; a reopened game cannot be discarded", async () => {
    const nights = async () => (await (await api("/api/poker/dashboard", { jar: owner })).json()).sessions.length;
    const before = await nights();
    // The night closed above is the latest; reopening it and discarding must not lose it.
    expect((await api("/api/poker/live-session/reopen", { jar: owner, method: "POST" })).ok, "could not reopen");
    const refusedReopened = await api("/api/poker/live-session/discard", { jar: owner, method: "POST" });
    expect(refusedReopened.status === 409, `discarding a reopened game: ${refusedReopened.status}`);
    expect((await api("/api/poker/live-session/end", { jar: owner, method: "POST" })).ok, "could not close it again");
    expect(await nights() === before, "the reopened game was lost");

    expect((await api("/api/poker/live-session/discard", { jar: owner, method: "POST" })).status === 400, "discarding with no open game");
    expect((await api("/api/poker/live-session/start", { jar: owner, method: "POST" })).ok, "could not start");
    const add = await api("/api/poker/live-activity", { jar: owner, method: "POST", body: { action: "buy_in", amount: 20 } });
    expect(add.ok, `buy-in ${add.status}`);
    const eventId = (await add.json()).entries?.[0]?.eventId;
    expect(eventId, "the buy-in is not on the ledger");
    expect((await api("/api/poker/live-session/discard", { jar: guest, method: "POST" })).status === 403, "a member who is not the host discarded the game");
    const discarded = await api("/api/poker/live-session/discard", { jar: owner, method: "POST" });
    expect(discarded.ok, `discard ${discarded.status}`);
    expect((await discarded.json()).outcome === "discarded", "outcome was not discarded");
    const after = await (await api("/api/poker/live-activity", { jar: owner })).json();
    expect(after.sessionStatus !== "open", `the game is still ${after.sessionStatus}`);
    expect(await nights() === before, "the discarded game was recorded");
    const history = await (await api("/api/poker/live-activity/history", { jar: owner })).json();
    expect(!JSON.stringify(history).includes(eventId ?? "no-event-id"), "the discarded game's entries are still in the history");
  });

  await check("a bank holds the cash, and settling up is ticked off by the host, the bank or an admin", async () => {
    const add = (jar, action, amount, who) => api("/api/poker/live-activity", { jar, method: "POST", body: { action, amount, ...(who ? { attributedPlayer: who } : {}) } });
    const settlement = (jar, id) => api(`/api/clubs/current/nights/${id}/settlement`, { jar });
    const tick = (jar, id, body) => api(`/api/clubs/current/nights/${id}/settlement`, { jar, method: "PUT", body });
    const mineFor = async (jar) => (await (await api("/api/clubs/current/settle-up", { jar })).json()).mine;
    // Every recorded night is tracked now, history included, so check one night at a time.
    const oweOn = async (jar, id) => (await mineFor(jar)).owe.find((entry) => entry.nightId === id)?.cents ?? 0;
    const owedOn = async (jar, id) => (await mineFor(jar)).owed.find((entry) => entry.nightId === id)?.cents ?? 0;

    expect((await api("/api/poker/live-session/start", { jar: owner, method: "POST" })).ok, "could not start");
    expect((await api("/api/poker/live-session/stakes", { jar: guest, method: "PUT", body: { stakes: "5c/10c" } })).status === 403, "a member who is not the host set stakes");
    const staked = await api("/api/poker/live-session/stakes", { jar: owner, method: "PUT", body: { stakes: "5c/10c" } });
    expect(staked.ok && (await staked.json()).stakes === "5c/10c", "the host could not set stakes");

    expect((await api("/api/poker/live-session/bank", { jar: guest, method: "PUT", body: { name: "Smoke Guest" } })).status === 403, "a member who is not the host set the bank");
    expect((await api("/api/poker/live-session/bank", { jar: owner, method: "PUT", body: { name: "Nobody Here" } })).status === 400, "a stranger was accepted as the bank");
    const banked = await api("/api/poker/live-session/bank", { jar: owner, method: "PUT", body: { name: "smoke guest" } });
    expect(banked.ok && (await banked.json()).bankName === "Smoke Guest", "the host could not choose the bank");

    expect((await add(owner, "buy_in", 20)).ok, "owner buy-in failed");
    expect((await api("/api/poker/live-session/request", { jar: guest, method: "POST", body: { action: "buy_in", amount: 0 } })).status === 400, "zero buy-in request was accepted");
    const reqBuyIn = await api("/api/poker/live-session/request", { jar: guest, method: "POST", body: { action: "buy_in", amount: 10 } });
    expect(reqBuyIn.status === 201, `member request failed ${reqBuyIn.status}`);
    const reqDismiss = await api("/api/poker/live-session/request", { jar: guest, method: "POST", body: { action: "cash_out", amount: 0 } });
    expect(reqDismiss.status === 201, "second member request failed");
    const roleWithReqs = await (await api("/api/poker/live-session/role", { jar: owner })).json();
    expect(roleWithReqs.requests.length === 2, `expected 2 pending requests, got ${roleWithReqs.requests.length}`);
    const approved = await api(`/api/poker/live-session/requests/${roleWithReqs.requests[0].id}/approve`, { jar: owner, method: "POST" });
    expect(approved.ok, "host could not approve request");
    const dismissed = await api(`/api/poker/live-session/requests/${roleWithReqs.requests[1].id}/dismiss`, { jar: owner, method: "POST" });
    expect(dismissed.ok && (await dismissed.json()).role.requests.length === 0, "host could not dismiss request");
    expect((await add(owner, "cash_out", 12)).ok, "owner cash-out failed");
    expect((await add(owner, "cash_out", 18, "Smoke Guest")).ok, "guest cash-out failed");
    expect((await api("/api/poker/live-session/end", { jar: owner, method: "POST" })).ok, "could not close");

    const role = await (await api("/api/poker/live-session/role", { jar: owner })).json();
    expect(role.status === "ended" && role.bankName === "Smoke Guest" && role.stakes === "5c/10c" && Number.isInteger(role.nightId), `role ${JSON.stringify(role)}`);
    const night = role.nightId;
    const savedNotes = await (await api("/api/clubs/current/night-notes", { jar: owner })).json();
    expect(Object.values(savedNotes.stakes ?? {}).includes("5c/10c"), `night notes did not carry stakes: ${JSON.stringify(savedNotes.stakes)}`);
    expect((await api(`/api/clubs/current/nights/${night}/stakes`, { jar: owner, method: "PUT", body: { stakes: "10c/20c" } })).ok, "host/admin could not update night stakes");

    const before = await (await settlement(guest, night)).json();
    const pat = before.lines.find((line) => line.name === "Pat Imported");
    const gus = before.lines.find((line) => line.name === "Smoke Guest");
    expect(pat?.netCents === -800 && gus?.netCents === 800 && !pat.settled && !gus.settled, `lines ${JSON.stringify(before.lines)}`);
    expect(before.canSettle === true && before.state === "open", "the bank should be able to tick people off");
    let mine = await mineFor(owner);
    expect(mine.owe.some((entry) => entry.nightId === night && entry.cents === 800 && entry.bank === "Smoke Guest"), `owner owes ${JSON.stringify(mine)}`);
    expect((await owedOn(guest, night)) === 800, "the winner should be owed 8.00");

    expect((await settlement(rival, night)).status === 404, "another club read this night's settle-up");
    expect((await tick(rival, night, { name: "Pat Imported", settled: true })).status === 404, "another club ticked this night");
    expect((await tick(owner, night, { name: "Nobody Here", settled: true })).status === 400, "a stranger was ticked");
    expect((await tick(owner, night, { name: "Pat Imported" })).status === 400, "a tick without a state was accepted");

    const ticked = await tick(guest, night, { name: "pat imported", settled: true });
    expect(ticked.ok, `bank tick ${ticked.status}`);
    expect((await ticked.json()).state === "partial", "one tick of two should be partial");
    expect((await oweOn(owner, night)) === 0, "a settled player still owes");
    const summary = await (await api("/api/clubs/current/settle-up", { jar: owner })).json();
    expect(summary.nights.find((entry) => entry.nightId === night)?.state === "partial", "the Games list should show the night as partly settled");

    expect((await tick(owner, night, { all: true, settled: true })).ok, "the host could not mark everyone settled");
    expect((await (await settlement(owner, night)).json()).state === "settled", "the night should be settled");
    expect((await tick(owner, night, { name: "Pat Imported", settled: false })).ok, "the host could not untick");
    expect((await (await settlement(owner, night)).json()).state === "partial", "unticking should reopen the night");

    expect((await api("/api/poker/live-session/bank", { jar: guest, method: "PUT", body: { name: null } })).status === 403, "the bank cleared the bank without being host");
    const cleared = await api("/api/poker/live-session/bank", { jar: owner, method: "PUT", body: { name: null } });
    expect(cleared.ok && (await cleared.json()).bankName === null, "the host could not clear the bank");
    expect((await tick(guest, night, { name: "Pat Imported", settled: true })).status === 403, "someone who is neither host, bank nor admin ticked");

    expect((await api("/api/poker/live-session/reopen", { jar: owner, method: "POST" })).ok, "could not reopen");
    expect((await settlement(owner, night)).status === 404, "a reopened night kept its settle-up");
    expect((await oweOn(owner, night)) === 0, "a reopened night still shows as owed");
    expect((await api("/api/poker/live-session/end", { jar: owner, method: "POST" })).ok, "could not close again");
    const again = await (await api("/api/poker/live-session/role", { jar: owner })).json();
    expect((await oweOn(owner, again.nightId)) === 800, "closing again should ask for settling again");
  });

  await check("a night can be started for a past date and filled from notes by its host", async () => {
    const start = (jar, body) => api("/api/poker/live-session/start", { jar, method: "POST", body });
    const notes = (jar, players) => api("/api/poker/live-session/notes", { jar, method: "POST", body: { players } });
    expect((await start(owner, { date: "2999-01-01" })).status === 400, "a future night was accepted");
    expect((await start(owner, { date: "2026-02-30" })).status === 400, "an impossible date was accepted");
    expect((await start(owner, { date: "yesterday" })).status === 400, "a date that is not a date was accepted");

    const started = await start(owner, { date: "2026-02-14" });
    expect(started.status === 201, `start ${started.status}`);
    const snapshot = await started.json();
    expect(snapshot.sessionStatus === "open" && snapshot.sessionDate.slice(0, 10) === "2026-02-14", `snapshot ${snapshot.sessionStatus} ${snapshot.sessionDate}`);

    const players = [{ name: "Notes Ann", buyIn: "10", cashOut: "20" }, { name: "Notes Bo", buyIn: "20", cashOut: "10" }];
    expect((await notes(guest, players)).status === 403, "a member who is not the host filled the night from notes");
    expect((await notes(owner, [])).status === 400, "an empty notes list was accepted");
    expect((await notes(owner, [{ name: "Notes Ann", buyIn: "-5", cashOut: "0" }])).status === 400, "a negative amount was accepted");
    expect((await api("/api/clubs/current/sessions/notes-image", { jar: guest, method: "POST", body: { data: "x", mediaType: "image/jpeg" } })).status === 403, "a member who is not the host read a notes picture");
    const read = await api("/api/clubs/current/sessions/notes-image", { jar: owner, method: "POST", body: { data: "x", mediaType: "image/jpeg" } });
    expect([400, 503].includes(read.status), `the host was refused the picture reader (${read.status})`);

    const filled = await notes(owner, players);
    expect(filled.status === 201, `notes ${filled.status}`);
    const ledger = await filled.json();
    expect(ledger.entries.length === 4 && ledger.entries.every((entry) => entry.createdBy === "Pat Imported"), "notes entries should be logged by the host");
    expect(Math.abs(ledger.totals.buyIns - 30) < 0.001 && Math.abs(ledger.totals.cashOuts - 30) < 0.001, `totals ${JSON.stringify(ledger.totals)}`);

    expect((await api("/api/poker/live-session/end", { jar: guest, method: "POST" })).status === 403, "a member who is not the host closed the past night");
    expect((await api("/api/poker/live-session/end", { jar: owner, method: "POST" })).ok, "could not close the past night");
    const after = await (await api("/api/poker/live-activity", { jar: owner })).json();
    expect(after.sessionStatus === "ended" && after.sessionDate.slice(0, 10) === "2026-02-14", `after closing: ${after.sessionStatus} ${after.sessionDate}`);
    const dashboard = await (await api("/api/poker/dashboard", { jar: owner })).json();
    expect(dashboard.sessions.some((night) => night.date === "2026-02-14" && night.players.some((p) => p.player === "Notes Ann" && p.net === 10)), "the past night was not recorded under its own date");
    expect((await notes(owner, players)).status === 400, "notes were added with no open night");
  });

  await check("an imported batch can be undone; members cannot import", async () => {
    const refused = await api("/api/clubs/current/import", { jar: guest, method: "POST", body: { text: history } });
    expect(refused.status === 401, `expected 401, got ${refused.status}`);
    const undo = await api(`/api/clubs/current/import/${batchId}`, { jar: owner, method: "DELETE" });
    expect(undo.ok, `undo ${undo.status}`);
    expect((await undo.json()).removed === 2, "undo removed the wrong number of nights");
    const dashboard = await (await api("/api/poker/dashboard", { jar: owner })).json();
    expect(!dashboard.leaderboard.some((p) => p.name === "Eli"), "imported player still on the leaderboard");
  });

  await check("a Google Sheets import only accepts Google Sheets links", async () => {
    const response = await api("/api/clubs/current/import/preview", { jar: owner, method: "POST", body: { sheetUrl: "https://example.com/x" } });
    expect(response.status === 400, `expected 400, got ${response.status}`);
  });

  const me = async (jar) => ((await (await api("/api/clubs/me", { jar })).json()).user ?? null);

  // Email goes to an in-memory "dev inbox" when no mail provider is configured (see /api/dev/emails).
  const inbox = async () => (await (await api("/api/dev/emails")).json()).emails;
  const firstLink = (text, pattern) => text.match(pattern)?.[0];

  await check("signing up sends a confirmation email, and its link confirms the address", async () => {
    const address = `confirm-${stamp}@example.com`;
    const jar = cookieJar();
    const signUp = await api("/api/identity/sign-up/email", { jar, method: "POST", headers: origin, body: { name: "Con Firm", email: address, password } });
    expect(signUp.ok, `sign-up ${signUp.status}`);
    await sleep(400);
    const mail = (await inbox()).filter((m) => m.to === address).at(-1);
    expect(mail && /Confirm your email/.test(mail.subject), "no confirmation email was sent");
    const link = firstLink(mail.text, /https?:\/\/\S+verify-email\S+/);
    expect(link, "no confirmation link in the email");
    const clicked = await fetch(link, { redirect: "manual" });
    expect(clicked.status === 302, `confirm link answered ${clicked.status}`);
    const me = await (await api("/api/clubs/me", { jar })).json();
    expect(me.user?.emailVerified === true, "address was not marked confirmed");
    expect(me.options.email === true, "server should report that email works");
  });

  await check("a forgotten password can be reset once from an emailed link", async () => {
    const address = `reset-${stamp}@example.com`;
    const old = cookieJar();
    await api("/api/identity/sign-up/email", { jar: old, method: "POST", headers: origin, body: { name: "Rea Set", email: address, password } });
    const asked = await api("/api/identity/request-password-reset", { method: "POST", headers: origin, body: { email: address, redirectTo: `${BASE}/reset-password` } });
    expect(asked.ok, `request ${asked.status}`);
    await sleep(400);
    const mail = (await inbox()).filter((m) => m.to === address && /Reset your/.test(m.subject)).at(-1);
    expect(mail, "no reset email was sent");
    const landing = await fetch(firstLink(mail.text, /https?:\/\/\S+reset-password\/\S+/), { redirect: "manual" });
    const token = new URL(landing.headers.get("location"), BASE).searchParams.get("token");
    expect(token, "reset link did not carry a token");
    const weak = await api("/api/identity/reset-password", { method: "POST", headers: origin, body: { token, newPassword: "short" } });
    expect(weak.status === 400, `a weak password should be refused, got ${weak.status}`);
    const changed = await api("/api/identity/reset-password", { method: "POST", headers: origin, body: { token, newPassword: "a-new-password-7" } });
    expect(changed.ok, `reset ${changed.status}`);
    const oldLogin = await api("/api/identity/sign-in/email", { method: "POST", headers: origin, body: { email: address, password } });
    expect(oldLogin.status === 401, `old password should stop working, got ${oldLogin.status}`);
    const newLogin = await api("/api/identity/sign-in/email", { method: "POST", headers: origin, body: { email: address, password: "a-new-password-7" } });
    expect(newLogin.ok, `new password should work, got ${newLogin.status}`);
    const again = await api("/api/identity/reset-password", { method: "POST", headers: origin, body: { token, newPassword: "another-password-8" } });
    expect(again.status === 400, `a reset link should work once, got ${again.status}`);
    expect((await me(old)) === null, "the old session should have been signed out");
  });

  await check("asking to reset an unknown address looks the same and sends nothing", async () => {
    const before = (await inbox()).length;
    const response = await api("/api/identity/request-password-reset", { method: "POST", headers: origin, body: { email: `nobody-${stamp}@example.com`, redirectTo: `${BASE}/reset-password` } });
    expect(response.ok, `status ${response.status}`);
    await sleep(400);
    expect((await inbox()).length === before, "an email was sent for an address with no account");
  });

  await check("a signed-in person can change their password", async () => {
    const address = `pw-${stamp}@example.com`;
    const jar = cookieJar();
    await api("/api/identity/sign-up/email", { jar, method: "POST", headers: origin, body: { name: "Pat Word", email: address, password } });
    const wrong = await api("/api/identity/change-password", { jar, method: "POST", headers: origin, body: { currentPassword: "not-the-password-1", newPassword: "changed-pass-3", revokeOtherSessions: true } });
    expect(wrong.status === 400, `wrong current password should be refused, got ${wrong.status}`);
    const right = await api("/api/identity/change-password", { jar, method: "POST", headers: origin, body: { currentPassword: password, newPassword: "changed-pass-3", revokeOtherSessions: true } });
    expect(right.ok, `change ${right.status}`);
    const old = await api("/api/identity/sign-in/email", { method: "POST", headers: origin, body: { email: address, password } });
    expect(old.status === 401, `old password should stop working, got ${old.status}`);
    const fresh = await api("/api/identity/sign-in/email", { method: "POST", headers: origin, body: { email: address, password: "changed-pass-3" } });
    expect(fresh.ok, `new password should work, got ${fresh.status}`);
  });

  await check("handing a club over, then deleting the old owner's account, keeps the club and its history", async () => {
    const boss = cookieJar(), mate = cookieJar();
    const bossMail = `boss-${stamp}@example.com`;
    await api("/api/identity/sign-up/email", { jar: boss, method: "POST", headers: origin, body: { name: "Big Boss", email: bossMail, password } });
    await api("/api/identity/sign-up/email", { jar: mate, method: "POST", headers: origin, body: { name: "Team Mate", email: `mate-${stamp}@example.com`, password } });
    await api("/api/clubs", { jar: boss, method: "POST", body: { name: `Handover ${stamp}`, playerName: "Boss" } });
    const invite = await (await api("/api/clubs/current/invites", { jar: boss, method: "POST", body: {} })).json();
    expect((await api(`/api/invites/${invite.invite.code}/accept`, { jar: mate, method: "POST", body: { name: "Mate" } })).ok, "mate could not join");
    await api("/api/clubs/current/import", { jar: boss, method: "POST", body: { text: "Date,Player,Buy-in,Cash-out\n2026-03-03,Boss,10,25\n,Mate,10,0" } });

    const blocked = await api("/api/account/delete", { jar: boss, method: "POST", body: { password } });
    expect(blocked.status === 409, `an owner with members should be blocked, got ${blocked.status}`);
    const wrong = await api("/api/account/delete", { jar: boss, method: "POST", body: { password: "wrong-wrong-1" } });
    expect(wrong.status === 400, `a wrong password should be refused, got ${wrong.status}`);

    const roster = await (await api("/api/clubs/current/members", { jar: boss })).json();
    const mateId = roster.members.find((m) => m.name === "Mate").playerId;
    const handed = await api(`/api/clubs/current/members/${mateId}`, { jar: boss, method: "PATCH", body: { role: "owner" } });
    expect(handed.ok, `handover ${handed.status}`);
    const asAdmin = await api("/api/clubs/current", { jar: boss, method: "DELETE", body: { confirmName: `Handover ${stamp}` } });
    expect(asAdmin.status === 403, `a former owner can't delete the club, got ${asAdmin.status}`);

    const gone = await api("/api/account/delete", { jar: boss, method: "POST", body: { password } });
    expect(gone.status === 204, `delete account ${gone.status}`);
    const signIn = await api("/api/identity/sign-in/email", { method: "POST", headers: origin, body: { email: bossMail, password } });
    expect(signIn.status === 401, `a deleted account must not sign in, got ${signIn.status}`);
    const dashboard = await (await api("/api/poker/dashboard", { jar: mate })).json();
    expect(dashboard.leaderboard.some((p) => p.name === "Boss"), "the deleted member's results should stay in the club");
    const members = await (await api("/api/clubs/current/members", { jar: mate })).json();
    expect(members.members.find((m) => m.name === "Boss")?.claimed === false, "the name should be unlinked, not deleted");

    const refused = await api("/api/clubs/current", { jar: mate, method: "DELETE", body: { confirmName: "wrong name" } });
    expect(refused.status === 400, `the exact name must be typed, got ${refused.status}`);
    const deleted = await api("/api/clubs/current", { jar: mate, method: "DELETE", body: { confirmName: `Handover ${stamp}` } });
    expect(deleted.status === 204, `delete club ${deleted.status}`);
    const after = await (await api("/api/clubs/me", { jar: mate })).json();
    expect(after.clubs.length === 0, "the club should be gone for its members");
  });

  await check("a club's results can be exported and imported into another club unchanged", async () => {
    const a = cookieJar(), b = cookieJar(), outsider = cookieJar(), member = cookieJar();
    for (const [jar, name] of [[a, "Exp Orter"], [b, "Imp Orter"], [outsider, "Out Sider"], [member, "Mem Ber"]]) {
      await api("/api/identity/sign-up/email", { jar, method: "POST", headers: origin, body: { name, email: `${name.replace(/ /g, "").toLowerCase()}-${stamp}@example.com`, password } });
    }
    await api("/api/clubs", { jar: a, method: "POST", body: { name: `Export ${stamp}`, playerName: "Exp" } });
    await api("/api/clubs", { jar: b, method: "POST", body: { name: `Import ${stamp}`, playerName: "Imp" } });
    const invite = await api("/api/clubs/current/invites", { jar: a, method: "POST", body: {} });
    expect(invite.status === 201, `invite ${invite.status}`);
    const code = (await invite.json()).invite.code;
    expect((await api(`/api/invites/${code}/accept`, { jar: member, method: "POST", body: { name: "Mem Ber" } })).ok, "member could not join");

    const text = "Date,Player,Buy-in,Cash-out\n2026-03-03,Ann,20,35.5\n,\"Bo, Jr.\",20,4.5\n2026-03-10,Ann,10,0\n,\"Bo, Jr.\",10,20";
    expect((await api("/api/clubs/current/import", { jar: a, method: "POST", body: { text } })).ok, "seed import failed");
    const add = (action, amount, attributedPlayer) => api("/api/poker/live-activity", { jar: a, method: "POST", body: { action, amount, attributedPlayer } });
    expect((await api("/api/poker/live-session/start", { jar: a, method: "POST" })).ok, "could not start the jackpot night");
    expect((await add("buy_in", 10, "Exp")).ok, "jackpot buy-in failed");
    expect((await add("cash_out", 6, "Exp")).ok, "jackpot cash-out failed");
    expect((await api("/api/clubs/current/ledger/resolution", { jar: a, method: "PUT", body: { mode: "jackpot" } })).ok, "jackpot choice refused");
    expect((await api("/api/poker/live-session/end", { jar: a, method: "POST" })).ok, "jackpot night did not close");
    const paid = await api("/api/clubs/current/jackpot/payouts", { jar: a, method: "POST", body: { name: "Bo, Jr.", amount: 1.5 } });
    expect(paid.status === 201, `payout ${paid.status}`);
    const payoutAt = (await paid.json()).payouts[0].at;
    const payoutDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Melbourne", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(payoutAt));

    const tournament = {
      date: "2026-10-04", title: "Export Freezeout", venue: "Hall, Room 2", buyIn: 10, bounty: 2.5, winnerKeepsBounty: true,
      shares: { first: 60, second: 40, third: 0 },
      players: [
        { name: "Ann", finishPlace: 1, entries: 1, knockouts: 1 },
        { name: "Bo, Jr.", finishPlace: 2, entries: 1, knockouts: 0 },
      ],
    };
    expect((await api("/api/clubs/current/tournaments", { jar: a, method: "POST", body: tournament })).status === 201, "could not record the tournament");
    const rivalOnly = { date: "2026-09-01", title: "Import Only", buyIn: 10, players: [{ name: "Imp", finishPlace: 1, entries: 1 }, { name: "Other", finishPlace: 2, entries: 1 }] };
    expect((await api("/api/clubs/current/tournaments", { jar: b, method: "POST", body: rivalOnly })).status === 201, "could not record the other club's tournament");

    const exported = await api("/api/clubs/current/export.csv", { jar: a });
    expect(exported.ok && /text\/csv/.test(exported.headers.get("content-type")), `export ${exported.status}`);
    const csv = await exported.text();
    expect(/attachment/.test(exported.headers.get("content-disposition") ?? "") && /-results\.csv/.test(exported.headers.get("content-disposition") ?? ""), "export should download as a file");
    const nights = await (await api("/api/clubs/current/sessions", { jar: a })).json();
    const jackpotNight = nights.sessions.find((night) => night.jackpot === 4);
    expect(jackpotNight, "the surplus night was not recorded");
    expect(csv.includes(`${jackpotNight.date},Bad Beat Jackpot,0.00,4.00,4.00`), "the surplus row is missing");
    expect(csv.includes(`${payoutDay},"Bad Beat Jackpot payout to Bo, Jr.",1.50,0.00,-1.50`), "the payout row is missing");
    expect(!csv.includes("Import Only") && !csv.includes(",Imp,"), "another club's data was in the cash export");
    const otherCash = await (await api("/api/clubs/current/export.csv", { jar: b })).text();
    expect(!otherCash.includes("Ann") && !otherCash.includes("Bad Beat Jackpot"), "this club's cash export included the other club");

    const copied = await api("/api/clubs/current/import", { jar: b, method: "POST", body: { text: csv } });
    expect(copied.status === 201 && (await copied.json()).imported === 3, "the export did not import cleanly");
    const original = await (await api("/api/poker/dashboard", { jar: a })).json();
    const copy = await (await api("/api/poker/dashboard", { jar: b })).json();
    const shape = (d) => JSON.stringify(d.leaderboard.map((p) => [p.name, p.profitTotal, p.gamesPlayed]));
    expect(shape(original) === shape(copy), `standings differ:\n${shape(original)}\n${shape(copy)}`);
    const copyPot = await (await api("/api/clubs/current/jackpot", { jar: b })).json();
    expect(copyPot.total === 0 && copyPot.payouts.length === 0, "importing the cash file recreated the jackpot");

    const log = await api("/api/clubs/current/tournaments/export/log.csv", { jar: a });
    const results = await api("/api/clubs/current/tournaments/export/results.csv", { jar: a });
    expect(log.ok && results.ok, `tournament export ${log.status}/${results.status}`);
    const logText = await log.text();
    const resultsText = await results.text();
    expect(logText.includes("Export Freezeout") && logText.includes("Hall, Room 2"), "the tournament log is missing the tournament");
    expect(resultsText.includes("Bo, Jr.") && !logText.includes("Import Only") && !resultsText.includes("Import Only"), "tournament export leaked the other club");
    const otherLog = await (await api("/api/clubs/current/tournaments/export/log.csv", { jar: b })).text();
    expect(otherLog.includes("Import Only") && !otherLog.includes("Export Freezeout"), "the other club's tournament export included this club");
    const brought = await api("/api/clubs/current/tournaments/import", { jar: b, method: "POST", body: { logText, resultsText } });
    expect(brought.status === 201 && (await brought.json()).imported === 1, "the tournament export did not import");
    const again = await (await api("/api/poker/dashboard", { jar: b })).json();
    const strip = (event) => { const { id, ...rest } = event; return rest; };
    const fromA = original.tournaments.find((event) => event.title === "Export Freezeout");
    const fromB = again.tournaments.find((event) => event.title === "Export Freezeout");
    expect(fromA && fromB && JSON.stringify(strip(fromA)) === JSON.stringify(strip(fromB)), "the imported tournament differs");

    for (const path of ["/api/clubs/current/export.csv", "/api/clubs/current/tournaments/export/log.csv", "/api/clubs/current/tournaments/export/results.csv"]) {
      expect((await api(path, { jar: member })).status === 401, `a member could download ${path}`);
      expect((await api(path, { jar: outsider })).status === 401, `a signed-in outsider could download ${path}`);
    }
  });

  await check("a lone owner's account deletion takes their club with it", async () => {
    const jar = cookieJar();
    await api("/api/identity/sign-up/email", { jar, method: "POST", headers: origin, body: { name: "Solo Sam", email: `solo-${stamp}@example.com`, password } });
    await api("/api/clubs", { jar, method: "POST", body: { name: `Solo ${stamp}`, playerName: "Solo" } });
    const gone = await api("/api/account/delete", { jar, method: "POST", body: { password } });
    expect(gone.status === 204, `delete ${gone.status}`);
    const signIn = await api("/api/identity/sign-in/email", { method: "POST", headers: origin, body: { email: `solo-${stamp}@example.com`, password } });
    expect(signIn.status === 401, `signed in after deletion: ${signIn.status}`);
  });

  await check("the same month of two years is two separate months, and the old year and quarter filters are gone", async () => {
    const text = "Date,Player,Buy-in,Cash-out\n2024-10-05,Yr A,10,20\n,Yr B,10,0\n2026-10-03,Yr A,10,0\n,Yr B,10,20";
    const imported = await (await api("/api/clubs/current/import", { jar: owner, method: "POST", body: { text } })).json();
    expect(imported.imported === 2, `imported ${imported.imported}`);
    const dash = await (await api("/api/poker/dashboard", { jar: owner })).json();
    const keys = dash.months.map((m) => m.month);
    expect(keys.includes("2024-10") && keys.includes("2026-10"), `months ${keys.join(", ")}`);
    expect(dash.sessions.some((n) => n.date.startsWith("2024")) && dash.sessions.some((n) => n.date.startsWith("2026")), "both years should show");
    expect((await api("/api/clubs/current/years", { jar: owner })).status === 404, "the year route should be gone");
    await api(`/api/clubs/current/import/${imported.batchId}`, { jar: owner, method: "DELETE" });
  });

  await check("a tournament can be recorded and appears with its prizes worked out", async () => {
    const body = {
      date: "2026-10-04", title: "Smoke Bounty", buyIn: 20, bounty: 5,
      players: [
        { name: "Tony", finishPlace: 1, entries: 1, knockouts: 3 },
        { name: "Una", finishPlace: 2, entries: 2, knockouts: 1 },
        { name: "Vic", finishPlace: 3, entries: 1, knockouts: 0 },
        { name: "Wes", finishPlace: 4, entries: 1, knockouts: 0 },
      ],
    };
    expect((await api("/api/clubs/current/tournaments", { jar: guest, method: "POST", body })).status === 403, "a member who is not the host recorded a tournament");
    expect((await api("/api/poker/live-session/start", { jar: guest, method: "POST" })).ok, "guest could not start a night");
    const asHost = await api("/api/clubs/current/tournaments", { jar: guest, method: "POST", body: { ...body, title: "Host Freezeout" } });
    expect(asHost.status === 201, `host record ${asHost.status}`);
    const hostEvent = await asHost.json();
    expect((await api(`/api/clubs/current/tournaments/${hostEvent.id}`, { jar: owner, method: "DELETE" })).status === 204, "could not delete the host's tournament");
    expect((await api("/api/poker/live-session/end", { jar: guest, method: "POST" })).ok, "could not discard the empty night");
    const bad = await api("/api/clubs/current/tournaments", { jar: owner, method: "POST", body: { ...body, players: [body.players[0], { ...body.players[1], finishPlace: 1 }] } });
    expect(bad.status === 400, `duplicate places should be refused, got ${bad.status}`);
    const saved = await api("/api/clubs/current/tournaments", { jar: owner, method: "POST", body });
    expect(saved.status === 201, `record ${saved.status}`);
    const result = await saved.json();
    expect(result.totalCollected === 100 && result.mainPrizePool === 80 && result.dataCheck === "OK", `unexpected result ${JSON.stringify(result)}`);
    const dashboard = await (await api("/api/poker/dashboard", { jar: owner })).json();
    const event = dashboard.tournaments.find((t) => t.title === "Smoke Bounty");
    expect(event && event.winner === "Tony" && event.winnerPrize === 40, `event ${JSON.stringify(event && { w: event.winner, p: event.winnerPrize })}`);
    const net = event.results.reduce((sum, r) => sum + r.netProfit, 0);
    expect(Math.abs(net) < 0.01, `tournament nets ${net}`);
    expect(dashboard.tournamentSnapshot.available, "tournament snapshot missing");
    const removed = await api(`/api/clubs/current/tournaments/${result.id}`, { jar: owner, method: "DELETE" });
    expect(removed.status === 204, `delete ${removed.status}`);
  });

  await check("club settings: name, currency, timezone, rules and points preset", async () => {
    const read = await api("/api/clubs/current/settings", { jar: owner });
    expect(read.ok, `read ${read.status}`);
    const before = await read.json();
    expect(before.presets.length === 3 && before.settings.points.preset === "standard", "unexpected defaults");
    const bad = await api("/api/clubs/current/settings", { jar: owner, method: "PUT", body: { currency: "XX" } });
    expect(bad.status === 400, `bad currency should be refused, got ${bad.status}`);
    const custom = await api("/api/clubs/current/settings", { jar: owner, method: "PUT", body: { points: { preset: "custom", rules: before.settings.points.rules } } });
    expect(custom.status === 400, `custom points should be refused, got ${custom.status}`);
    const saved = await api("/api/clubs/current/settings", {
      jar: owner, method: "PUT",
      body: { name: "Renamed Smoke Club", currency: "gbp", timezone: "America/Los_Angeles", guidelines: "# Rules\nBe kind.", points: { preset: "competitive" } },
    });
    expect(saved.ok, `save ${saved.status}`);
    const after = (await saved.json()).settings;
    expect(after.currency === "GBP" && after.timezone === "America/Los_Angeles", "settings were not stored");
    expect(after.points.preset === "competitive" && after.points.rules.win.flat === 25, "preset was not applied");
    const dashboard = await (await api("/api/poker/dashboard", { jar: owner })).json();
    expect(dashboard.title === "Renamed Smoke Club", `dashboard title is ${dashboard.title}`);
  });

  await check("members can read club settings but not change them", async () => {
    const read = await api("/api/clubs/current/settings", { jar: guest });
    expect(read.ok, `read ${read.status}`);
    const write = await api("/api/clubs/current/settings", { jar: guest, method: "PUT", body: { name: "Hijacked" } });
    expect(write.status === 401, `expected 401, got ${write.status}`);
  });

  await check("Club Buzz, smart import and scheduled games with RSVPs work over the API", async () => {
    const buzz = await api("/api/clubs/current/buzz?tone=banter", { jar: owner });
    expect(buzz.ok, `buzz ${buzz.status}`);
    const buzzJson = await buzz.json();
    expect(Array.isArray(buzzJson.items) && buzzJson.items.length > 0 && buzzJson.ai === false, `unexpected buzz: ${JSON.stringify(buzzJson)}`);

    const smartText = "Date,Player,Buy-in,Cash-out\n2026-08-01,Smart A,10,20\n2026-08-01,Smart B,10,0";
    const preview = await api("/api/clubs/current/import/smart/preview", { jar: owner, method: "POST", body: { text: smartText } });
    expect(preview.ok, `smart preview ${preview.status}`);
    const previewJson = await preview.json();
    expect(previewJson.method === "standard" && previewJson.nights.length === 1, `unexpected smart preview: ${JSON.stringify(previewJson)}`);
    const imported = await api("/api/clubs/current/import/smart", { jar: owner, method: "POST", body: { nights: previewJson.nights } });
    expect(imported.status === 201, `smart import ${imported.status}`);
    const { batchId } = await imported.json();
    expect((await api(`/api/clubs/current/import/${batchId}`, { jar: owner, method: "DELETE" })).ok, "smart import undo failed");

    const startsAt = new Date(Date.now() + 2 * 86_400_000).toISOString();
    expect((await api("/api/clubs/current/schedule", { jar: guest, method: "POST", body: { startsAt, kind: "cash", repeat: "none" } })).status === 401, "a member should not schedule games");
    const scheduled = await api("/api/clubs/current/schedule", {
      jar: owner, method: "POST",
      body: { startsAt, kind: "cash", title: "Friday Night", location: "Sam's", buyIn: "20", seats: "8", repeat: "none" },
    });
    expect(scheduled.status === 201, `schedule ${scheduled.status}`);
    const { id: gameId } = await scheduled.json();
    const rsvp = await api(`/api/clubs/current/schedule/${gameId}/rsvp`, { jar: guest, method: "PUT", body: { status: "in" } });
    expect(rsvp.ok, `rsvp ${rsvp.status}`);
    const rsvpJson = await rsvp.json();
    expect(rsvpJson.games[0]?.rsvps?.going?.includes("Smoke Guest"), `guest missing from going: ${JSON.stringify(rsvpJson)}`);
    expect((await api(`/api/clubs/current/schedule/${gameId}`, { jar: owner, method: "DELETE" })).status === 204, "unschedule failed");
  });
}

console.log("\nSeeding a club for the browser walkthrough");

const viewerEmail = `viewer-${Date.now()}@example.com`;
const viewerPassword = "smoke-test-pass-9";
let dashboard;
const browseJar = cookieJar();
{
  const viewer = browseJar;
  const origin = { origin: BASE };
  await check("a club with a few nights and a tournament is ready to browse", async () => {
    expect((await api("/api/identity/sign-up/email", { jar: viewer, method: "POST", headers: origin, body: { name: "Vera Viewer", email: viewerEmail, password: viewerPassword } })).ok, "sign-up failed");
    expect((await api("/api/clubs", { jar: viewer, method: "POST", body: { name: "Browse Club", playerName: "Vera Viewer" } })).status === 201, "club not created");
    const night = (date, rows) => rows.map(([name, i, o], index) => `${index === 0 ? date : ""},${name},${i},${o}`).join("\n");
    const text = ["Date,Player,Buy-in,Cash-out",
      night("03/03/2026", [["Vera Viewer", 20, 60], ["Ann", 20, 0], ["Bo", 20, 20], ["Cy", 20, 0], ["Di", 20, 20]]),
      night("10/03/2026", [["Vera Viewer", 20, 10], ["Ann", 20, 50], ["Bo", 20, 0], ["Cy", 20, 40], ["Di", 20, 0]]),
      night("07/04/2026", [["Vera Viewer", 20, 0], ["Ann", 20, 30], ["Bo", 20, 40], ["Cy", 20, 10], ["Di", 20, 20]]),
    ].join("\n");
    const imported = await api("/api/clubs/current/import", { jar: viewer, method: "POST", body: { text } });
    expect(imported.ok, `import ${imported.status}`);
    const tournament = await api("/api/clubs/current/tournaments", { jar: viewer, method: "POST", body: {
      date: "2026-04-14", title: "Browse Freezeout", buyIn: 20,
      players: [["Vera Viewer", 1], ["Ann", 2], ["Bo", 3], ["Cy", 4]].map(([name, finishPlace]) => ({ name, finishPlace, entries: 1, knockouts: 0 })),
    } });
    expect(tournament.status === 201, `tournament ${tournament.status}`);
    dashboard = await (await api("/api/poker/dashboard", { jar: viewer })).json();
    expect(dashboard.leaderboard.length >= 4 && dashboard.sessions.length === 3, `seed produced ${dashboard.leaderboard.length} players, ${dashboard.sessions.length} nights`);
  });
}

console.log("\nBrowser (phone-sized screen)");

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: "new",
  args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
});

const pageErrors = [];
const serverErrors = [];
const PHONE = { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

async function newPage(context = browser) {
  const tab = await context.newPage();
  await tab.setViewport(PHONE);
  tab.on("pageerror", (error) => pageErrors.push(error.message));
  tab.on("response", (response) => {
    if (response.status() >= 500) serverErrors.push(`${response.status()} ${response.url()}`);
  });
  return tab;
}

const page = await newPage();
globalThis.onCheckFailed = (name) => page.screenshot({ path: `${OUT}/failed-${name.replace(/\W+/g, "-").slice(0, 60)}.png` });
const visible = (selector, timeout = 15000, on = page) => on.waitForSelector(selector, { visible: true, timeout });
const tap = async (selector, on = page) => {
  await visible(selector, 15000, on);
  // Centre it first so the fixed tab bar never sits on top of what is tapped.
  await on.$eval(selector, (node) => node.scrollIntoView({ block: "center" }));
  await on.click(selector);
};
const fill = async (selector, value, on = page) => {
  await visible(selector, 15000, on);
  // A triple-click does not select text under touch emulation, so select it directly.
  await on.$eval(selector, (input) => { input.focus(); input.select(); });
  await on.keyboard.press("Backspace");
  await on.type(selector, value);
};
const textOf = (on = page) => on.evaluate(() => document.body.innerText);
const waitForText = (pattern, on = page, timeout = 15000) =>
  on.waitForFunction((source) => new RegExp(source).test(document.body.innerText), { timeout }, pattern.source);
const count = (selector, on = page) => on.$$eval(selector, (nodes) => nodes.length);
const back = async (on = page) => {
  await on.goBack();
  await sleep(300);
};

// Finishing with a gap needs a choice: the jackpot when money is left over, otherwise keep it as entered.
async function chooseGap() {
  await sleep(300);
  if (await page.$('[data-testid="gap-jackpot"]')) await tap('[data-testid="gap-jackpot"]');
  else if (await page.$('[data-testid="gap-none"]')) await tap('[data-testid="gap-none"]');
}

async function home(on = page) {
  await on.goto(`${BASE}/dashboard`, { waitUntil: "networkidle2" });
  await visible('[data-testid="tab-standings"]', 20000, on);
}

async function signIn(on, email, password) {
  await on.goto(`${BASE}/`, { waitUntil: "networkidle2" });
  await visible('[data-testid="input-email"]', 15000, on);
  await on.type('[data-testid="input-email"]', email);
  await on.type('[data-testid="input-password"]', password);
  await on.click('[data-testid="button-account-submit"]');
  await visible('[data-testid="tab-standings"]', 20000, on);
}

await check("signing in lands on Standings with the tab bar on screen", async () => {
  await signIn(page, viewerEmail, viewerPassword);
  await visible('[data-testid="list-standings"]');
  const bar = await page.evaluate(() => {
    const nav = document.querySelector('nav[aria-label="Main"] > div');
    const rect = nav.getBoundingClientRect();
    return { bottom: rect.bottom, height: rect.height, viewport: window.innerHeight, scrollW: document.documentElement.scrollWidth, innerW: window.innerWidth };
  });
  expect(bar.height > 40 && bar.bottom <= bar.viewport + 1, `tab bar is off screen (${JSON.stringify(bar)})`);
  expect(bar.scrollW <= bar.innerW + 1, `page scrolls sideways (${bar.scrollW} > ${bar.innerW})`);
  await page.screenshot({ path: `${OUT}/standings.png` });
});

await check("Standings has a podium, a ranked list, months and club points", async () => {
  // All time is the default; club points are monthly, so the toggle is on a month.
  await visible('[data-testid="podium"]');
  await tap('[data-testid^="period-"]:not([data-testid="period-ALL"])');
  await tap('[data-testid="seg-points"]');
  await visible('[data-testid="list-standings"]');
  await tap('[data-testid="seg-money"]');
  await tap('[data-testid="period-ALL"]');
  await visible('[data-testid="podium"]');
  expect((await count('[data-testid^="standing-"]')) >= 4, "fewer than 4 players ranked for all time");
});

await check("tapping a ranked player opens their profile, and back returns", async () => {
  await tap('[data-testid="standing-1"]');
  await visible('[data-testid="card-profile"]');
  const name = await page.$eval('[data-testid="text-profile-name"]', (n) => n.textContent);
  expect(name && name.length > 1, "profile has no name");
  await page.screenshot({ path: `${OUT}/profile.png` });
  await back();
  await visible('[data-testid="list-standings"]');
});

await check("a profile shows trophies, game-by-game results and who they play with", async () => {
  await home();
  await tap('[data-testid="period-ALL"]');
  await tap('[data-testid="standing-1"]');
  await visible('[data-testid="trophy-shelf"]');
  await visible('[data-testid="list-opponents"]');
  expect((await count('[data-testid^="trophy-"]')) >= 9, "the trophy shelf is missing badges");
  await tap('[data-testid="trophy-first-win"]');
  await visible('[data-testid="sheet-trophy"]');
  await page.keyboard.press("Escape");
  await sleep(300);
  await back();
});

await check("the leaderboard sorts by games, wins, average and return", async () => {
  await home();
  await tap('[data-testid="period-ALL"]');
  for (const sort of ["games", "wins", "avg", "roi", "net"]) {
    await tap(`[data-testid="sort-${sort}"]`);
    if (sort === "avg" || sort === "roi") {
      // Average and return rank regulars only, so a small test club may have nobody there yet.
      await visible('[data-testid="text-regulars-note"]');
      continue;
    }
    expect((await count('[data-testid^="standing-"]')) >= 4, `sorting by ${sort} lost rows`);
  }
});

await check("Trends draws running totals, and tournament standings rank tournament results", async () => {
  await home();
  await tap('[data-testid="link-trends"]');
  await visible('[data-testid="chart-running-totals"]');
  await visible('[data-testid="chart-pots"]');
  await back();
  await tap('[data-testid="link-tourney-standings"]');
  await visible('[data-testid="card-tournament-leaderboard"]');
  await waitForText(/[Bb]iggest [Pp]ayout|BIGGEST PAYOUT/);
  await back();
});

await check("Standings shows Club Buzz and opens Insights with leaders and head to head", async () => {
  await home();
  await visible('[data-testid="card-club-buzz"]');
  await tap('[data-testid="button-buzz-tone"]');
  await waitForText(/Buzz voice/);
  await page.keyboard.press("Escape");
  await sleep(250);
  await tap('[data-testid="link-insights"]');
  await visible('[data-testid="insights-totals"]');
  await visible('[data-testid="insights-leaders"]');
  await visible('[data-testid="insights-h2h"]');
  await tap('[data-testid="h2h-pick-b"]');
  await page.waitForFunction(() => document.querySelectorAll('[role="dialog"] button').length >= 2, { timeout: 10000 });
  await page.keyboard.press("Escape");
  await sleep(250);
  await back();
});

await check("Games can be filtered to one player's games", async () => {
  await home();
  await tap('[data-testid="tab-games"]');
  await visible('[data-testid^="game-c"]');
  const all = await count('[data-testid^="game-"]');
  await page.type('[data-testid="input-player-search"]', "zzzz-nobody");
  await waitForText(/No games found/);
  await page.$eval('[data-testid="input-player-search"]', (n) => n.select());
  await page.keyboard.press("Backspace");
  await visible('[data-testid^="game-c"]');
  expect((await count('[data-testid^="game-"]')) === all, "clearing the search did not bring the games back");
});

await check("Games lists cash games and the tournament, and a game opens its results", async () => {
  await home();
  await tap('[data-testid="tab-games"]');
  await visible('[data-testid^="game-c"]');
  expect((await count('[data-testid^="game-c"]')) === 3, "expected 3 cash games");
  expect((await count('[data-testid^="game-t"]')) === 1, "expected 1 tournament");
  await tap('[data-testid="seg-tournament"]');
  expect((await count('[data-testid^="game-c"]')) === 0, "the tournament filter still shows cash games");
  await tap('[data-testid^="game-t"]');
  await visible('[data-testid="list-results"]');
  await waitForText(/Browse Freezeout/);
  await page.screenshot({ path: `${OUT}/tournament.png` });
  await back();
  await tap('[data-testid="seg-all"]');
  await tap('[data-testid^="game-c"]');
  await visible('[data-testid="list-results"]');
  await visible('[data-testid="button-share-results"]');
  await back();
});

await check("You, rules, members, invite, settings, import and jackpot open for the owner", async () => {
  await home();
  await tap('[data-testid="tab-standings"]');
  await tap('[data-testid="button-open-you"]');
  await visible('[data-testid="card-you"]');
  for (const [menu, proof] of [
    ["menu-rules", "text-club-rules"],
    ["menu-members", "list-members"],
    ["menu-invite", "invite-qr"],
    ["menu-settings", "button-save-settings"],
    ["menu-data", "section-smart-import"],
    ["menu-jackpot", "text-jackpot-total"],
    ["menu-account", "text-account-email"],
  ]) {
    await tap(`[data-testid="${menu}"]`);
    await visible(`[data-testid="${proof}"]`);
    await back();
    await visible('[data-testid="card-you"]');
  }
  const link = await page.$('[data-testid="menu-platform"]');
  expect(!link, "a club owner should not see the site usage link");
});

let inviteCode = "";
await check("the owner makes an invite link with a QR code", async () => {
  await home();
  await tap('[data-testid="button-open-you"]');
  await tap('[data-testid="menu-invite"]');
  await visible('[data-testid="invite-qr"]');
  if (await page.$('[data-testid="button-new-invite"]')) await tap('[data-testid="button-new-invite"]');
  await visible('[data-testid^="invite-"] svg');
  inviteCode = await page.$eval('[data-testid^="invite-"]:not([data-testid="invite-qr"])', (node) => node.getAttribute("data-testid").replace("invite-", ""));
  expect(/^[A-Z0-9]{4,}$/.test(inviteCode), `odd invite code ${inviteCode}`);
  await page.screenshot({ path: `${OUT}/invite.png` });
  await back();
});

await check("Chips, scheduled games with RSVPs, Run it back and Count chips work in Record", async () => {
  await home();
  await tap('[data-testid="tab-record"]');
  await tap('[data-testid="link-chips"]');
  await visible('[data-testid="text-chip-total"]');
  await visible('[data-testid="starting-stack"]');
  await fill('[data-testid="chip-count-black"]', "2");
  await waitForText(/\$50/);
  await back();

  await tap('[data-testid="link-schedule"]');
  await tap('[data-testid="button-schedule-save"]');
  await waitForText(/ON THE CALENDAR|On the calendar/);
  await back();
  await tap('[data-testid="tab-standings"]');
  await visible('[data-testid="card-next-game"]');
  await tap('[data-testid="rsvp-in"]');
  await page.waitForFunction(() => document.querySelector('[data-testid="rsvp-in"]')?.getAttribute("aria-pressed") === "true", { timeout: 10000 });
  await tap('[data-testid="tab-record"]');
  await tap('[data-testid="link-schedule"]');
  await waitForText(/ON THE CALENDAR|On the calendar/);
  await tap(".row-item");
  await waitForText(/Remove from the calendar/);
  await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => /Remove from the calendar/.test(b.textContent ?? ""))?.click());
  await tap('[data-testid="button-confirm"]');
  await waitForText(/Schedule a game/);
  await home();
});

await check("a live cash game: seat players, buy in, cash out, change an entry with a reason, finish", async () => {
  await home();
  await tap('[data-testid="tab-record"]');
  await tap('[data-testid="record-cash"]');
  await visible('[data-testid="button-run-it-back"]');
  await tap('[data-testid="cash-stakes-5c/10c"]');
  for (const name of ["Ann", "Bo"]) await tap(`[data-testid="seat-${name}"]`);
  await tap('[data-testid="button-start-game"]');
  await visible('[data-testid="live-table"]');
  await visible('[data-testid="badge-live-stakes"]');
  expect((await page.$eval('[data-testid="badge-live-stakes"]', (n) => n.textContent)) === "5c/10c", "live felt missed stakes badge");
  await visible('[data-testid="live-player-Bo"]');
  await tap('[data-testid="rebuy-Ann"]');
  await waitForText(/2 buy-ins/);
  await tap('[data-testid="live-player-Ann"]');
  await tap('[data-testid="button-count-chips"]');
  await visible('[data-testid="sheet-chip-count"]');
  await fill('[data-testid="chip-count-black"]', "2");
  await tap('[data-testid="button-use-chip-total"]');
  await visible('[data-testid="button-cash-out"]');
  await tap('[data-testid="button-cash-out"]');
  await visible('[data-testid="sheet-player"]', 5000).then(() => sleep(400)).catch(() => undefined);
  await page.screenshot({ path: `${OUT}/live.png` });

  await tap('[data-testid="button-live-menu"]');
  await tap('[data-testid="menu-live-log"]');
  await visible('[data-testid="list-log"]');
  // The newest entry is Ann's cash-out. Changing it needs a reason.
  await page.evaluate(() => [...document.querySelectorAll('[data-testid="list-log"] button')].find((b) => b.textContent === "Change").click());
  await visible('[data-testid="sheet-edit-entry"]');
  await fill("#edit-amount", "45");
  await page.evaluate(() => [...document.querySelectorAll('[data-testid="sheet-edit-entry"] button')].find((b) => /Save change/.test(b.textContent)).click());
  await visible('[data-testid="sheet-edit-entry"] [data-testid="text-error"]');
  await fill('[data-testid="input-edit-reason"]', "Wrong amount");
  await page.evaluate(() => [...document.querySelectorAll('[data-testid="sheet-edit-entry"] button')].find((b) => /Save change/.test(b.textContent)).click());
  await waitForText(/changed: Wrong amount/);

  // Removing an entry asks why, too.
  const before = await count('[data-testid^="remove-"]');
  await page.$$eval('[data-testid^="remove-"]', (nodes) => nodes[nodes.length - 1].click());
  await tap('[data-testid="button-confirm"]');
  await visible('[data-testid="sheet-confirm"] [role="alert"]');
  await fill('[data-testid="input-reason"]', "Entered by mistake");
  await tap('[data-testid="button-confirm"]');
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid^="remove-"]').length === n - 1, { timeout: 10000 }, before);
  const log = await api("/api/poker/live-activity/history", { jar: browseJar });
  expect(log.ok, `history ${log.status}`);
  await back();

  await tap('[data-testid="button-finish-game"]');
  await visible('[data-testid="sheet-finish"]');
  await chooseGap();
  await tap('[data-testid="button-save-game"]');
  await visible('[data-testid="tab-games"]');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^="game-c"]').length === 4, { timeout: 15000 });
});

await check("the latest game can be reopened at the table and finished again", async () => {
  await home();
  await tap('[data-testid="tab-games"]');
  await tap('[data-testid^="game-c"]');
  await tap('[data-testid="button-game-menu"]');
  await tap('[data-testid="button-reopen-game"]');
  await tap('[data-testid="button-confirm"]');
  await visible('[data-testid="button-finish-game"]');
  await tap('[data-testid="button-finish-game"]');
  await chooseGap();
  await tap('[data-testid="button-save-game"]');
  await visible('[data-testid="tab-games"]');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^="game-c"]').length === 4, { timeout: 15000 });
});

await check("discarding a live game records nothing", async () => {
  await home();
  await tap('[data-testid="tab-record"]');
  await tap('[data-testid="record-cash"]');
  for (const name of ["Cy", "Di"]) await tap(`[data-testid="seat-${name}"]`);
  await tap('[data-testid="button-start-game"]');
  await visible('[data-testid="live-player-Di"]');
  await tap('[data-testid="button-live-menu"]');
  await tap('[data-testid="button-discard-game"]');
  await tap('[data-testid="button-confirm"]');
  await visible('[data-testid="record-cash"]');
  const dash = await (await api("/api/poker/dashboard", { jar: browseJar })).json();
  expect(dash.sessions.filter((s) => s.eventType !== "tournament").length === 4, `expected 4 cash games, got ${dash.sessions.length}`);
  const live = await (await api("/api/poker/live-activity", { jar: browseJar })).json();
  // The view falls back to the club's previous game, which is closed.
  expect(live.sessionStatus !== "open", "the discarded game is still open");
});

await check("a live tournament with top-ups and knockouts saves its prizes", async () => {
  await home();
  await tap('[data-testid="tab-record"]');
  await tap('[data-testid="record-tournament"]');
  await fill('[data-testid="input-custom-buyin"]', "12.50");
  await fill('[data-testid="input-custom-bounty"]', "2.50");
  await fill('[data-testid="input-custom-topup"]', "7.50");
  await tap('[data-testid="seg-custom"]');
  await visible('[data-testid="box-custom-split"]');
  await fill('[data-testid="input-share-first"]', "60");
  await fill('[data-testid="input-share-second"]', "40");
  await fill('[data-testid="input-share-third"]', "0");
  await tap('[data-testid="stack-10000"]');
  await tap('[data-testid="clock-turbo"]');
  await tap('[data-testid="topup-10"]');
  await tap('[data-testid="bounty-0"]');
  await page.evaluate(() => [...document.querySelectorAll("button.chip")].find((b) => b.textContent === "$10")?.click());
  for (const name of ["Ann", "Bo", "Cy"]) await tap(`[data-testid="seat-${name}"]`);
  await tap('[data-testid="button-start-game"]');
  await visible('[data-testid="list-still-in"]');
  await visible('[data-testid="card-blind-clock"]');
  await visible('[data-testid="text-avg-stack"]');
  await tap('[data-testid="button-clock-next"]');
  await page.waitForFunction(() => /50\/100/.test(document.querySelector('[data-testid="text-clock-blinds"]')?.textContent ?? ""), { timeout: 10000 });
  await tap('[data-testid="button-room-display"]');
  await visible('[data-testid="room-display"]');
  await tap('[data-testid="button-close-room"]');
  await tap('[data-testid="topup-Ann"]');
  for (const name of ["Cy", "Bo", "Vera Viewer"]) {
    await tap(`[data-testid="bust-${name}"]`);
    await tap('[data-testid="ko-Ann"]');
    await sleep(200);
  }
  await tap('[data-testid="button-tourney-results"]');
  await visible('[data-testid="list-tourney-results"]');
  await page.screenshot({ path: `${OUT}/tournament-results.png` });
  await tap('[data-testid="button-save-tourney"]');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^="game-t"]').length === 2, { timeout: 15000 });
  const dash = await (await api("/api/poker/dashboard", { jar: browseJar })).json();
  const saved = dash.tournaments.find((t) => t.title !== "Browse Freezeout");
  // New games default to a $10 buy-in.
  expect(saved && saved.totalCollected === 50, `expected 4 x $10 + one $10 top-up, got ${saved?.totalCollected}`);
  expect(saved && saved.startingStack === 10000, `expected startingStack 10000, got ${saved?.startingStack}`);
  const ann = saved.results.find((r) => r.player === "Ann");
  expect(ann.finishPlace === 1 && ann.topUp === true && ann.knockouts === 3, `Ann's result: ${JSON.stringify(ann)}`);
});

await check("an admin edits a cash game from its notes and deletes a tournament", async () => {
  await home();
  await tap('[data-testid="tab-games"]');
  await tap('[data-testid="seg-cash"]');
  const last = await page.$$('[data-testid^="game-c"]');
  await last[last.length - 1].click();
  await tap('[data-testid="button-game-menu"]');
  await tap('[data-testid="button-edit-game"]');
  await visible('[data-testid="list-note-rows"]');
  await tap('[data-testid="button-save-night"]');
  await visible('[data-testid="list-results"], [data-testid="tab-games"]');
  await sleep(500);
  await page.goto(`${BASE}/dashboard?view=sessions`, { waitUntil: "networkidle2" });
  await tap('[data-testid="seg-tournament"]');
  const cards = await page.$$('[data-testid^="game-t"]');
  await cards[0].click();
  await tap('[data-testid="button-game-menu"]');
  await tap('[data-testid="button-delete-game"]');
  await tap('[data-testid="button-confirm"]');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid^="game-t"]').length === 1, { timeout: 15000 });
});

const memberEmail = `member-${Date.now()}@example.com`;
await check("a member joins with the invite and sees the club read-only", async () => {
  const member = cookieJar();
  expect((await api("/api/identity/sign-up/email", { jar: member, method: "POST", headers: { origin: BASE }, body: { name: "Mia Member", email: memberEmail, password: viewerPassword } })).ok, "member sign-up failed");
  const preview = await (await api(`/api/invites/${inviteCode}`, { jar: member })).json();
  const ann = preview.claimable.find((p) => p.displayName === "Di");
  const joined = await api(`/api/invites/${inviteCode}/accept`, { jar: member, method: "POST", body: ann ? { claimPlayerId: ann.id } : { name: "Mia Member" } });
  expect(joined.ok, `accept ${joined.status}`);

  const context = await browser.createBrowserContext();
  const phone = await newPage(context);
  try {
    await signIn(phone, memberEmail, viewerPassword);
    await tap('[data-testid="button-open-you"]', phone);
    await visible('[data-testid="menu-members"]', 15000, phone);
    expect(!(await phone.$('[data-testid="menu-settings"]')) && !(await phone.$('[data-testid="menu-data"]')), "a member sees admin menus");
    await tap('[data-testid="menu-members"]', phone);
    await visible('[data-testid="list-members"]', 15000, phone);
    expect(!(await phone.$('[data-testid="input-add-player"]')), "a member can add players");
    await back(phone);
    await tap('[data-testid="menu-invite"]', phone);
    await visible('[data-testid="invite-qr"] svg', 15000, phone);
    expect(!(await phone.$('[data-testid="button-revoke-invite"]')), "a member can turn off the invite");
    await phone.goto(`${BASE}/dashboard?view=sessions`, { waitUntil: "networkidle2" });
    await tap('[data-testid^="game-c"]', phone);
    await visible('[data-testid="list-results"]', 15000, phone);
    expect(!(await phone.$('[data-testid="button-game-menu"]')), "a member can edit or delete games");
    await tap('[data-testid="button-back"]', phone);
    await tap('[data-testid="tab-record"]', phone);
    await sleep(800);
    expect(!(await phone.$('[data-testid="record-notes"]')) && !(await phone.$('[data-testid="record-finished"]')), "a member sees admin-only recording");
    await phone.screenshot({ path: `${OUT}/member-record.png` });
  } finally {
    await context.close();
  }
});

await check("a club owner does not see site usage at /admin", async () => {
  await page.goto(`${BASE}/admin`, { waitUntil: "networkidle2" });
  await page.waitForSelector("h1", { timeout: 15000 });
  const state = await page.evaluate(() => ({ text: document.body.innerText, usage: !!document.querySelector('[data-testid="section-platform-usage"]') }));
  expect(/404/.test(state.text) && !state.usage, "a club owner should get a not-found page");
});

await check("the platform owner sees usage across clubs and cannot change them from the page", async () => {
  const platformEmail = (process.env.PLATFORM_ADMIN_EMAILS ?? "").split(",")[0].trim().toLowerCase();
  expect(platformEmail.includes("@"), "start the API with PLATFORM_ADMIN_EMAILS set, and pass the same value to smoke");
  const origin = { origin: BASE };
  const password = "smoke-test-pass-9";
  expect((await api("/api/poker/usage", { jar: browseJar, method: "POST", body: { section: "live", pageView: true, activeSeconds: 15 } })).status === 202, "could not record usage");

  const owner = cookieJar();
  const signedUp = await api("/api/identity/sign-up/email", { jar: owner, method: "POST", headers: origin, body: { name: "Platform Owner", email: platformEmail, password } });
  if (!signedUp.ok) {
    expect((await api("/api/identity/sign-in/email", { jar: owner, method: "POST", headers: origin, body: { email: platformEmail, password } })).ok, `platform sign-in ${signedUp.status}`);
  }
  const mine = await api("/api/clubs/me", { jar: owner });
  const hasClub = mine.ok && ((await mine.clone().json()).clubs ?? []).length > 0;
  if (!hasClub) {
    expect((await api("/api/clubs", { jar: owner, method: "POST", body: { name: "Platform Club", playerName: "Platform Owner" } })).status === 201, "platform club not created");
  }
  const usage = await api("/api/platform/usage", { jar: owner });
  expect(usage.status === 200, `platform usage ${usage.status}`);
  const payload = await usage.json();
  expect(payload.clubs.some((club) => club.name === "Browse Club"), "usage did not include the other club");
  expect(!JSON.stringify(payload).includes("@"), "usage included an email address");

  const context = await browser.createBrowserContext();
  const phone = await newPage(context);
  try {
    await signIn(phone, platformEmail, password);
    await tap('[data-testid="button-open-you"]', phone);
    await visible('[data-testid="menu-platform"]', 15000, phone);
    await phone.goto(`${BASE}/admin`, { waitUntil: "networkidle2" });
    await phone.waitForSelector('[data-testid="section-platform-usage"]', { timeout: 15000 });
    const pageState = await phone.evaluate(() => ({
      clubs: [...document.querySelectorAll("[data-testid^=text-platform-club-]")].map((node) => node.textContent),
      note: document.querySelector('[data-testid="text-platform-readonly"]')?.textContent ?? "",
      forms: document.querySelectorAll("form").length,
      buttons: [...document.querySelectorAll("button")].map((node) => node.textContent ?? ""),
      text: document.body.innerText,
    }));
    expect(pageState.clubs.includes("Browse Club"), `clubs on the page: ${pageState.clubs.join(", ")}`);
    expect(/View only/.test(pageState.note), "the page should say it is view only");
    expect(!pageState.text.includes(viewerEmail), "the page shows an email address");
    expect(pageState.forms === 0, "the usage page has forms");
    expect(!pageState.buttons.some((label) => /delete|reset|save|merge|import/i.test(label)), `unexpected controls: ${pageState.buttons.join(" | ")}`);
    await phone.screenshot({ path: `${OUT}/platform-usage.png`, fullPage: true });
  } finally {
    await context.close();
  }
});

await check("terms and privacy are readable without signing in, and sign-up asks for agreement", async () => {
  // A clean browser context, so this is a first-time visitor and not the member signed in above.
  const visitorContext = await browser.createBrowserContext();
  const visitor = await visitorContext.newPage();
  await visitor.setViewport({ width: 390, height: 844 });
  for (const path of ["/terms", "/privacy"]) {
    await visitor.goto(`${BASE}${path}`, { waitUntil: "networkidle2" });
    const h1 = await visitor.$eval("h1", (n) => n.textContent);
    expect(h1 && h1.length > 3, `${path} has no heading`);
    const text = await visitor.evaluate(() => document.body.innerText);
    expect(/18/.test(text) || path === "/privacy", `${path} should mention the age requirement`);
    if (path === "/privacy") {
      expect(/usage is visible only to the platform owner/i.test(text), "privacy should say usage is for the platform owner only");
    }
  }
  await visitor.goto(`${BASE}/`, { waitUntil: "networkidle2" });
  await visitor.waitForSelector('[data-testid="tab-signup"]', { timeout: 15000 });
  await visitor.click('[data-testid="tab-signup"]');
  await visitor.waitForSelector('[data-testid="checkbox-terms"]');
  const disabledBefore = await visitor.$eval('[data-testid="button-account-submit"]', (b) => b.disabled);
  expect(disabledBefore === true, "the Create account button should wait for the agreement box");
  await visitor.click('[data-testid="checkbox-terms"]');
  const disabledAfter = await visitor.$eval('[data-testid="button-account-submit"]', (b) => b.disabled);
  expect(disabledAfter === false, "ticking the box should enable the button");
  await visitorContext.close();
});

await check("no script errors or server errors during the run", async () => {
  expect(pageErrors.length === 0, `script errors: ${[...new Set(pageErrors)].slice(0, 3).join(" | ")}`);
  expect(serverErrors.length === 0, `server errors: ${[...new Set(serverErrors)].slice(0, 3).join(" | ")}`);
});

await browser.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
if (failed.length) {
  for (const f of failed) console.log(` - ${f.name}: ${f.detail}`);
  process.exit(1);
}
