# AI features and HG Poker-inspired features (Dec 2026)

## One AI key for everything

`artifacts/api-server/src/lib/ai-client.ts` is the only place that talks to an AI model (OpenRouter chat completions).
The key used is the club's own (saved in Club settings, encrypted with `secret-box`), or else the optional site-wide
`OPENROUTER_API_KEY`. Every AI feature shares one allowance: 80 calls per club per day (in memory, per instance).
The old separate `ANTHROPIC_API_KEY` screenshot reader is gone; `/sessions/notes-image` now uses the same key.

| Feature | Where | AI's job | Safety |
| --- | --- | --- | --- |
| Import past games, any format | Record > Past games, or You > Import and export | Plan the columns of an odd spreadsheet from its first 30 rows, or transcribe notes, chats and photos to JSON | A standard sheet uses no AI. Column plans are applied row by row on the server, so amounts are never retyped. Everything ends in `parseHistory`, is previewed (games can be left out) and saved through `commitImport` with one undo. |
| Notes and photo reader | Record > From notes or a photo, live cash game | Transcribe to `Name - in -> out` lines | Parsed and shown for checking before saving |
| Club Buzz | Standings | Reword facts in a chosen voice (Banter, Friendly, Hype) | Facts (leaders, podium, streaks, records, milestones, comebacks) are computed in `club-buzz.ts`; a rewrite that drops the person is replaced by the plain fact. Cached per result set, so one call per new game per voice. Works without a key (plain headlines). |

Endpoints: `POST /api/clubs/current/import/smart/preview` (returns the nights read), `POST /api/clubs/current/import/smart`
(saves the checked nights), `GET /api/clubs/current/buzz?tone=&refresh=1` (refresh: admins only).

## From HG Poker

What was brought across, adapted to a club app:

- **Scheduled games with RSVPs** (`scheduled_games`, `game_rsvps`; `routes/schedule.ts`): admins schedule one-off, weekly
  or fortnightly games with place, buy-in, seats and a note. Members answer In, Maybe or Can't from the Next game card on
  Standings; past the seat limit "in" answers go on a first-come waitlist. Repeating games roll forward on their own
  and their answers reset. "Share to the group chat" sends the invite text.
- **Share results**: a game's results and who pays whom (the bank's lines, or the fewest payments when there is no bank)
  as one message for the group chat.
- **Insights**: totals, category leaders (most games, most wins, biggest win, toughest night, hottest streak, best average,
  most often up, tournament titles), money on the table by month, and any two players head to head.
- **Run it back**: game setup fills in the last game's players and stakes.
- **Chip counter**: a chip set per club (saved on the phone), stack counting, a starting-stack planner, and
  "Count chips" in the live cash-out sheet.

Not brought across: subscriptions and game passes, Lock Screen and Dynamic Island widgets (web app), a TV room display,
multi-table seating, push notifications.

## Deploying

Two new tables: run `pnpm --filter @workspace/db run push` before the new API starts (the schema check refuses to
start otherwise).
