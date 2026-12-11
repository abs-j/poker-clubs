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

## Brought back (9 Dec 2026)

After launch these returned in the new style (`src/app/insights.tsx`, `src/app/charts.tsx`, `src/app/screens/trends.tsx`;
`lib/achievements.ts` and `lib/career.ts` restored with their tests):

- Standings: your last game, a leaderboard sortable by net, games, wins, average and return (with bars), badge emoji on
  rows, tapping a row in Club points opens that player's points breakdown, the month's highlights, club buzz, and links
  to Trends and Tournaments.
- Trends: running totals for chosen players, pot size by game, month by month.
- Tournaments: a tournament-only table (money, wins, knockouts), bounty hunters, prize money and the biggest payout.
- Profile: recent form, more stats (worst game, longest win streak), points breakdown, game-by-game bars, the trophy
  shelf, you vs them, and who they play with most.
- Games: find games by player.
- A toast when you earn a new badge (the first visit only records what you have).

## Removed from the UI

Wrapped, share cards, recaps, the live QR, the install card, the first-view tour, the demo tour and the light theme.
Their data stays in the database.
