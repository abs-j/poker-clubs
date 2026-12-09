# Phone-first redesign (Dec 2026)

The site was rebuilt around two jobs: **record games** and **see how games and players went**.
API changes: `createInvite` accepts a `role` (admin links need the owner, as before), and a new discard endpoint (below).

## Structure

Three tabs and a screen stack (`src/app/nav.tsx`). Every pushed screen adds a history entry, so the phone's back
gesture works. Old links `?view=live` and `?view=sessions` open Record and Games.

- **Standings**: what you owe or are owed, months and All time, Money or Club points, a podium and the ranked list.
  The avatar opens **You** (club and account menus).
- **Record**: a live cash game (one host), a tournament (run on the host's phone, saved at the end), notes or a photo
  (admins), or a finished tournament (admins). Turns into **Live** while a game is open.
- **Games**: every game by month. A game shows results, settle-up, a note, and edit, reopen or delete for those allowed.

## Files (`artifacts/poker-dashboard/src`)

- `index.css`: one dark theme, Inter and Space Grotesk. Component classes (`.card`, `.btn`, `.chip`, `.seg`, `.field`, ...).
- `app/format.ts`, `app/ui.tsx` (sheets, required-reason confirm, toasts with Undo, tab bar), `app/data.tsx`
  (cash nights and tournaments joined into one `Game` list), `app/nav.tsx`.
- `app/screens/`: `standings`, `profile`, `games`, `record` (setup, live table, log, finish), `tourney`
  (live tournament and the results editor), `notes`, `you` (You, rules, clubs, account), `admin` (members, invite,
  settings, import/export, jackpot).
- Reused as they were: `views/welcome.tsx`, `views/legal.tsx`, `views/platform-usage.tsx`, and inside the new screens
  `club-data-panel`, `merge-names`, `settle-history`, `ai-reader-settings`, `jackpot-panel`.

## Rules the screens follow

- Changing or removing a live entry asks why (1 to 500 characters); the reason is kept in the log.
- Finish is always available. Players who never cashed out are named; a gap needs a choice (jackpot, one player, keep it).
- Discard (host or admin) calls `POST /api/poker/live-session/discard`, which deletes the open game and its entries in one
  transaction. A game that was saved and then reopened is refused (409): finish it again, or delete it from Games.
- Tournament top-ups: set the amount at setup, then "+$X" on a player still in. Prize maths mirror the server.

## Removed from the UI

Badges, Wrapped, share cards, recaps, club buzz, charts, the first-view tour, the demo tour and the light theme.
Their data stays in the database; their code and lib tests were deleted.
