# Poker Clubs: working notes

Invite-only poker club results tracker (React + Vite site, Express 5 API, Better Auth, Drizzle + Postgres).
Read `README.md` first, then `docs/MULTI_CLUB_PLAN.md` (what was built, phase by phase, and what is left).
This is the general product. The separate Monash Poker Society site lives in another repo and folder
(`../Monash Poker Dashboard`, `abs-j/monash-poker-dashboard`). It may be changed from here for the move onto
Poker Clubs (`docs/MONASH_MIGRATION_PLAN.md`), on its own branch (e.g. `redirect-to-pokerclubs`), never on its `main`.
Publishing it on Replit stays the user's step.

## State

On 8 Dec 2026 the site was rebuilt phone-first around recording games and seeing results (`docs/REDESIGN.md`): three tabs, one dark theme. Wrapped, share cards and recaps were removed from the UI (their data stays); badges, club buzz, trends, head-to-head, tournament standings and the sortable leaderboard came back on 9 Dec. The public `/demo` build remains (`docs/DEMO.md`). MVP-ready. Phases 1 to 5 are done: multi-club data, accounts and invites, native results and CSV/Sheet import,
club settings and points rules, years, tournaments, email (Resend), Terms/Privacy, account and club deletion,
CSV export. Pushed to the private repo `abs-j/poker-clubs` as one clean commit; the old 234-commit Monash-derived
history exists only on the local branch `full-history` (it contains Monash screenshots; don't push it public).

On 11 Dec 2026 AI import (any format), AI Club Buzz, one shared AI key, and HG Poker-inspired features (scheduled games
with RSVPs, share results, Insights, Run it back, chip counter) were added (`docs/AI_AND_HG_FEATURES.md`). Two new
tables (`scheduled_games`, `game_rsvps`) need a schema push before deploying.

## Next, in order

1. **Deploy on Replit**: done. Live at https://pokerclubs.abhayjhade.com (Autoscale). Still to do: run the launch checklist in
   `docs/DEPLOY.md` end to end (restore drill, `LIVE_SITE_URL`).
2. **Resend**: live site reports email on. Confirm real delivery (`docs/EMAIL_SETUP.md`) and `VITE_CONTACT_EMAIL`.
3. **Before making the repo public:** real Monash member first names in the tests/mockup are replaced (done). The legacy
   Monash code is gone. Have the Terms/Privacy text (`artifacts/poker-dashboard/src/views/legal.tsx`) reviewed.
4. Nice to have: avatars out of Postgres. (The public landing page, editing a recorded night, and tournament CSV import/export are done.)

## Run it

Node 24 (`fnm use 24`), pnpm, Postgres. Copy `.env.local.example` to `.env.local`, then `./scripts/dev-local.sh`
(API :8080, site :5173). With no mail key emails go to the server log and `GET /api/dev/emails`.

`PLATFORM_ADMIN_EMAILS` is a comma-separated list of account emails that may open the view-only platform usage page
(`/admin`: sign-ins, time on site and sections opened, across every club). Unset or empty means nobody. Set it in
Replit Secrets; the page does not change club data. Club admins do not see usage.

## Verify changes

```sh
pnpm run typecheck
pnpm --filter @workspace/api-server test       # node --experimental-strip-types needs Node 22+/24
pnpm --filter @workspace/poker-dashboard test
PORT=3000 BASE_PATH=/ pnpm --filter @workspace/poker-dashboard build
```

End-to-end: `scripts/smoke/smoke.mjs` (run it from a folder with `puppeteer-core` installed). It needs the real API and
site running against an empty or throwaway database; it creates its own accounts and clubs:
`SMOKE_BASE_URL=http://localhost:5173 CHROME_PATH=<chrome> node scripts/smoke/smoke.mjs`.
CI (`.github/workflows/ci.yml`) does this on every push.
Last local run (9 Dec 2026): 137 API tests, 91 dashboard tests, typecheck clean, smoke 54/54.

## Things that bit before

- Every club's data is scoped by `club_id`; the active club comes from the signed-in membership, never a default.
  Any new route must take its club from `memberClubId(res)` / `adminClubId(res)`.
- Everyone signs in with an account (Better Auth). The old Monash mode (access codes, admin password, Google Sheet
  reader and mirror, public snapshot, default club) was removed on 31 Oct 2026. Its unused tables and columns
  (`auth_sessions`, `login_throttle`, `clubs.hashtag`, `invites.emailed_to`, `live_activity_events.sheet_hash`) are still in the
  schema so no push drops data.
- No migration files: schema changes are applied with `pnpm --filter @workspace/db run push`. The API refuses to start
  (clear message) if tables or recent columns are missing; add new columns to `lib/schema-check.ts`.
- The dashboard payload is validated by generated zod schemas from `lib/api-spec/openapi.yaml`, which strips unknown fields.
  New club data therefore goes through separate endpoints (see `lib/account-api.ts` in the site) instead of the dashboard payload.
- Better Auth in production only trusts `APP_URL` (and `TRUSTED_ORIGINS`); localhost is trusted only outside production.
- This machine's system Python lacks root certificates: fetch with `curl`, not `urllib`.
- Postgres' unix-socket path is too long under the temp dir; start a throwaway one with `-c unix_socket_directories=''`.
