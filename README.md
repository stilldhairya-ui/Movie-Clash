# 🎬 Movie Clash

A real-time, multiplayer movie-guessing party game. Players see a randomly chosen celebrity on every round and race to submit a **unique** movie title from that actor's filmography. Guess a duplicate and you take a hit — score the unique correct answer and you stay safe.

Built with **Next.js 15 (App Router) + React 19 + TypeScript + Tailwind CSS v4**, backed by **Supabase** (Postgres + Realtime broadcasting + anonymous Auth + Row Level Security), and fed with celebrity/film data from **TMDb**.

![License](https://img.shields.io/badge/license-MIT-green)

---

## Table of Contents

- [Features](#features)
- [Architecture](#architecture)
- [Project Structure](#project-structure)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [How to Play](#how-to-play)
- [Scoring](#scoring)
- [Controls](#controls)
- [Database & Migrations](#database--migrations)
- [Scripts](#scripts)
- [Contribution & Workflow](#contribution--workflow)
- [License & Acknowledgments](#license--acknowledgments)

---

## Features

- **Real-time multiplayer rooms** — create a room with a 4-digit code, share it with friends, and join with a movie-themed nickname. Up to **8 players** per room.
- **Gameplay-controlled by the host** — the host configures gender/industry filters, starting points, number of rounds, and guess time, then starts the game. The host *never* picks the celebrity.
- **Deterministic, simultaneous round timer** — every client counts down against the same absolute `round_ends_at` timestamp stored on the room row, so all players reach zero at the exact same instant.
- **Unique-answer scoring** — a single shared payload (`rooms.current_round_results`) is computed **once server-side** and broadcast to every client. Clients render the reveal screen; they never evaluate their own answers.
- **Skip-vote system** — players can vote to skip a round; a majority triggers a transactional restart with a fresh celebrity (no score change).
- **Background pre-fetch cache** — the host silently pre-fetches the *next* celebrity into `rooms.next_celebrity_cache` while the current round ticks, making round transitions instant.
- **Anonymous Auth + Row Level Security** — no sign-up required. Supabase anonymous auth gates every write; RLS policies enforce membership/host rules on the database itself.
- **Winner screen & elimination** — players with score ≤ 0 are eliminated; the game ends when one active player remains or all rounds are complete.
- **Type-safe end-to-end** — the Supabase client is fully typed from the generated `Database` interface, so every `.from()` call is checked at compile time.

---

## Architecture

Movie Clash is an **event-driven realtime application**. There is no shared simulation loop; instead, **Postgres is the single source of truth**, and **Supabase Realtime broadcasts row changes (CDC) to every connected client** so all players stay synchronized.

### Design patterns

1. **Postgres-as-state-bus.** The authoritative game state lives on a single `rooms` row. When the host starts a round, the server writes `{ status: "playing", current_celebrity, round_ends_at, ... }` in **one UPDATE**. Every client subscribes to that row and reacts to the same payload — no isolated per-client navigation, no drift.

2. **Server-authoritative settlement.** `settleRound` runs with the **service-role client** (bypasses RLS) and is the *only* writer of scores and eliminations. It validates answers against the person's credits, applies penalties, persists results, and publishes the canonical payload once. An **atomic lock** (clearing `rounds.ended_at` first) guarantees idempotency under concurrent calls at timer-zero.

3. **Denormalized celebrity payload.** A random celebrity is a single JSONB field (`current_celebrity` = `{ name, image_url }`) broadcast on the room row. All clients show the identical celebrity at the same time.

4. **Ref-counted Realtime channels.** A module-level singleton registry with per-channel reference counting avoids the Phoenix "tried to join multiple times" error and lets hooks share a single channel instance.

5. **Host session recovery via UPSERT.** `joinRoom` reuses an existing `(room_id, user_id)` slot (overwriting only the nickname), so a re-entering host keeps `is_host = true` and a crash/new-tab never creates a duplicate seat.

### Game flow

```
          ┌──────────────┐
          │  Landing page │  (deterministic seeded dust particles)
          └──────┬───────┘
                 │
        ┌────────┴────────┐
        ▼                 ▼
   ┌─────────┐       ┌──────────┐
   │  Create  │       │  Join     │  (4-digit keypad + nickname)
   └────┬────┘       └────┬─────┘
        │                 │
        └────────┬────────┘   joinRoom()  →  room_players row (RLS-gated)
                 ▼
        ┌─────────────────┐
        │      Lobby       │  players join, host sees roster
        │ (choose filters) │  first player in empty room = host
        └────────┬────────┘
                 ▼ startGame()  (host-only, service-role)
                 │  1) INSERT round row        ← round exists BEFORE status flips
                 │  2) UPDATE rooms row once   → clients react via Realtime
                 ▼
        ┌─────────────────┐
        │   PLAY round N   │  show current_celebrity {name, image}
        │  countdown timer │  every client counts vs round_ends_at
        └────────┬────────┘
                 │ players submitAnswer()  (self-insert only, RLS)
                 ▼         │ skipped? → skip_round() RPC (serializable txn,
        ┌────────────────┐ │            advisory lock → abortAndRestartRound)
        │   timer = 0     │◄┘   fresh celebrity, SAME round, no score change
        └────────┬────────┘
                 ▼ settleRound()  (atomic lock, authoritative scoring)
                 │  validate vs credits → penalize → write scores/elim
                 │  publish rooms.current_round_results EXACTLY once
                 ▼
        ┌─────────────────┐
        │   Reveal screen  │  all clients render the SAME shared payload
        └────────┬────────┘
                 │ host → startNextRound()  (consumes pre-fetched cache
                 │                          instantly, then re-fills)
                 ▼
        repeat ... ──► winner when 1 alive OR all num_rounds done
```

---

## Project Structure

```
movie-clash/
├── src/
│   ├── app/                        # Next.js App Router (pages + server actions)
│   │   ├── layout.tsx              # Root layout: Cinzel font, GA, dark theme
│   │   ├── page.tsx                # Landing page
│   │   ├── globals.css             # Global styles + Tailwind v4
│   │   ├── create/page.tsx         # Create room + settings (gender/industry/
│   │   │                           #   points/rounds/guess time, scramble code)
│   │   ├── join/page.tsx           # 4-digit keypad join + nickname
│   │   ├── room/[code]/page.tsx    # Lobby + startGame handler
│   │   ├── room/[code]/play/page.tsx  # Gameplay screen (submit/timer/reveal)
│   │   ├── movies/page.tsx         # Movie browsing page
│   │   ├── compare/page.tsx        # Movie comparison page
│   │   ├── admin/page.tsx          # Admin dashboard (ADMIN_PASSWORD gated)
│   │   ├── dev/supabase-health/    # Dev-only health checks (prod-guarded)
│   │   └── actions/                # Server actions ("use server")
│   │       ├── room.ts             # startGame/settleRound/skip/join/prefetch
│   │       ├── tmdb.ts             # fetchLocalPersonCredits (gameplay validation)
│   │       ├── auth.ts             # ensureAnonAuth
│   │       ├── cleanup.ts          # cleanupStaleRooms (24h expiry)
│   │       └── admin.ts
│   ├── components/ui/              # Base component library (Button, Card, Input,
│   │   │                           #   Badge, Scoreboard, WinnerScreen, ...)
│   │   └── index.ts                # Re-exports
│   ├── hooks/                      # Realtime state hooks (see below)
│   │   ├── useRealtimeChannel.ts   # Ref-counted channel registry
│   │   ├── useRoom.ts              # room row → status-based navigation
│   │   ├── useRoomPlayers.ts       # roster via CDC
│   │   ├── useRound.ts             # rounds + people(*) join
│   │   ├── useSubmissions.ts       # answer submission
│   │   ├── useTimer.ts             # absolute end-time countdown
│   │   ├── useRoomPresence.ts      # presence channel + leave grace
│   │   ├── useRoundSkips.ts        # skip votes
│   │   ├── useCelebrityCache.ts    # next_celebrity_cache
│   │   ├── useHostPrefetch.ts      # host-only background pre-fetch
│   │   └── useRealtimeRoom.ts      # composite hook
│   ├── lib/
│   │   ├── supabase/
│   │   │   ├── client.ts           # createBrowserClient
│   │   │   ├── server.ts           # createServerClient + cookies
│   │   │   ├── admin.ts            # Service-role client (bypasses RLS)
│   │   │   ├── middleware.ts       # session refresh
│   │   │   ├── realtime.ts         # typed onPostgresChanges helper
│   │   │   └── database.ts         # typed DB helper functions
│   │   ├── auth.ts                 # anonymous auth / session reuse
│   │   ├── normalize.ts            # title normalization (articles, full-width)
│   │   ├── scoring.ts              # validateRound (unique/duplicate/wrong)
│   │   ├── names.ts                # unique movie-themed nicknames
│   │   ├── tmdb.ts                 # TMDb v3 wrapper with TTL cache
│   │   └── constants.ts            # AVATAR_COLORS, MAX_PLAYERS (=8)
│   └── types/
│       ├── database.ts             # Supabase Database types (Row/Insert/Update)
│       │                           #   incl. RoundResult, CurrentCelebrity
│       └── realtime.ts             # DbRoom, DbSubmission, SubmissionWithPlayer...
├── supabase/
│   └── migrations/                 # SQL schema + seed + RLS (see below)
├── database/
│   └── seed/
│       ├── actors/                 # CSV rosters (bollywood/hollywood, male/female)
│       └── actor_movies/           # Actor → movie credit CSVs
├── data/                           # Static data assets
├── scripts/
│   ├── seed.ts                     # npm run db:seed  (seeds people/titles)
│   └── import-celebrity-images.ts  # npm run import:celebrity-images
├── public/                         # Static assets / images
├── Clash/supabase/                 # (legacy/alternate Supabase project files)
├── .env.local.example              # Environment variable template
└── package.json
```

**Where the game logic lives:**

| Concern | Location |
| --- | --- |
| Authoritative game rules & scoring | `src/app/actions/room.ts`, `src/lib/scoring.ts` |
| Celebrity/film validation | `src/app/actions/tmdb.ts`, `src/lib/tmdb.ts` |
| Realtime state & navigation | `src/hooks/*` |
| Data/session/RLS layer | `src/lib/supabase/*` |
| Type contracts | `src/types/database.ts`, `src/types/realtime.ts` |

---

## Prerequisites

- **Node.js ≥ 18** (project targets Node 20+; uses `tsx` for scripts)
- **npm** (or your preferred Node package manager)
- A **Supabase project** (free tier is fine) — provides Postgres, Realtime, anonymous Auth, and RLS
- A **TMDb API key** — get one at <https://www.themoviedb.org/settings/api> (v4 `TMDB_READ_ACCESS_TOKEN` preferred; `TMDB_API_KEY` used as fallback)
- The **Supabase CLI** for applying migrations (`npx supabase ...` works without a global install)

---

## Installation

```bash
# 1. Install dependencies
npm install

# 2. Copy the environment template
cp .env.local.example .env.local

# 3. Fill in .env.local (see below)

# 4. Apply the database schema + RLS + seed data
npx supabase db push

# 5. Seed the people/titles roster from the CSV data
npm run db:seed

# 6. (Optional) backfill celebrity profile images
npm run import:celebrity-images

# 7. Start the development server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### Environment variables

| Variable | Required | Notes |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | ✅ | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ✅ | Public anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | ✅ | Server-only; **never** expose to the client |
| `ADMIN_PASSWORD` | ✅ | Guards `/admin` dashboard |
| `TMDB_READ_ACCESS_TOKEN` | ✅ | TMDb v4 auth token (preferred) |
| `TMDB_API_KEY` | ⬜ | Fallback if no v4 token |
| `DEBUG_SYNC` | ⬜ | Verbose per-title sync logging |
| `SYNC_PERSON_TIMEOUT_MS` | ⬜ | Max ms a single celebrity may take |
| `SYNC_PROGRESS_FILE` | ⬜ | Sync resume checkpoint file |

> 🔒 `.env.local` is git-ignored. Keep `SUPABASE_SERVICE_ROLE_KEY` server-only — it bypasses Row Level Security.

---

## How to Play

1. **Create a room** on the landing page and set the game up:
   - **Gender filter** — Male / Female / Both
   - **Industry filter** — Bollywood / Hollywood / Both
   - **Starting points** — 50–500 (default 100)
   - **Number of rounds** — 3–20
   - **Guess time** — 10–120 seconds
2. **Share the 4-digit room code** with up to 7 friends. Each player joins with a nickname and is auto-assigned a movie-themed avatar + color.
3. The **host** clicks *"Lights, Camera, Action!"* to start. The first player in an empty room becomes host automatically.
4. Each round, everyone sees the **same randomly selected celebrity**. Type a movie title that actor has appeared in and submit it.
5. Rounds auto-settle when the countdown hits zero (all clients hit zero simultaneously), or sooner when the host advances.
6. The reveal screen shows each player's guess and the unique/duplicate/incorrect verdict.
7. Players with score ≤ 0 are **eliminated**. The winner is the last player standing (or the leader when all rounds are played).
8. Players can **vote to skip** a current round; a majority restarts the round with a fresh celebrity and no score change.

---

## Scoring

Scoring is computed **exclusively server-side** in `settleRound` (via `validateRound` in `src/lib/scoring.ts`). Clients never self-assess.

| Case | Penalty |
| --- | --- |
| **Unique correct** answer | `0` (safe — stays alive) |
| **Duplicate** answer (same title as another player) | `−groupSize` for every matching player |
| **Wrong or blank** answer | `−5` |
| Score reaches `≤ 0` | **Eliminated** |

Precedence on matches: **duplicate detection takes priority** over correctness, so two players naming the same real film are both penalized rather than both rewarded.

Game-over conditions: **one active player remains** *or* **all `num_rounds` are complete**.

---

## Controls

| Action | Input |
| --- | --- |
| Submit guess | `Enter` (or tapping **Submit**) |
| Join room — enter digit | Number row / `Numpad0`–`Numpad9` / on-screen keypad |
| Join room — delete digit | `Backspace` / `Delete` / on-screen backspace |
| Skip current round (vote) | **Skip** button |
| Ready up (lobby) | **Ready** button |
| Advance round / start game | **Next Round** / **Lights, Camera, Action!** (host only) |

Gameplay is fully responsive and touch-friendly for mobile play.

---

## Database & Migrations

The schema lives in `supabase/migrations/`. Notable migrations:

- **Enum & core tables** — `people`, `titles`, `person_titles` (celebrity filmography), `rooms`, `room_players`, `rounds`, `submissions`, `round_skips`.
- **Constraints** — `rooms` enforce `initial_points` (50–500), `num_rounds` (3–20), `guess_time` (10–120); `submissions` are unique per round per player.
- **`20260723190011_row_level_security.sql`** — the RLS model:
  - Writes require an **authenticated (anonymous) user**.
  - Submit is allowed only if `room_players.user_id = auth.uid()` (self-insert).
  - Membership / host checks are enforced via security-definer functions (`is_room_member`, `is_room_host`, `is_my_player`, `get_my_player_id`).
- **`20260809000004_submission_celebrity_version.sql`** — adds `submissions.celebrity_id` so stale submissions (typed for a previous celebrity during a skip) can be detected and discarded with zero penalty.
- **RPC functions** — `skip_round` (single serializable transaction with a session-level advisory lock making double-skip physically impossible), `handle_player_exit(_instant)`, `get_my_player_id`, `is_room_member`, `is_room_host`, `is_my_player`.

Server-side actions use the **service-role client** (bypasses RLS) and therefore re-validate authorization (e.g. `requireHost`) in code.

---

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Next.js development server |
| `npm run build` | Production build |
| `npm start` | Start the production server |
| `npm run lint` | Run ESLint |
| `npm run db:seed` | Seed celebrities/titles from `database/seed` CSVs |
| `npm run import:celebrity-images` | Backfill profile images from TMDb |
| `npx supabase db push` | Apply database migrations |

---

## Contribution & Workflow

1. **Fork** the repository and create a feature branch (`git checkout -b feat/your-feature`).
2. **Run migrations first** if your change touches the schema — always add a new, versioned migration in `supabase/migrations/` rather than editing an existing one that's already applied.
3. Make your changes, keeping the **server-authoritative** pattern in mind: gameplay state and scoring belong on the server (actions + service-role client), not the client.
4. **Run `npm run lint`** and, if your change affects types, verify `npx tsc --noEmit`.
5. Update the project structure tree in this README if you add or move files.
6. Open a **Pull Request** describing what changed and why (reference any relevant DB migrations).

Guidelines:

- **Never commit secrets.** `.env.local` contains service-role keys and must stay git-ignored.
- **Follow the existing realtime pattern** — subscribe through the ref-counted `useRealtimeChannel` helper; never open raw channels without ref counting.
- **Keep scoring on the server.** If you change scoring rules, update `src/lib/scoring.ts` and `settleRound` together, and mirror any user-facing changes here.
- **Data attribution** — game content comes from TMDb; see the acknowledgment below.

---

## License & Acknowledgments

**License:** This project is MIT-licensed. See the `LICENSE` file for details. *(Add a `LICENSE` file if you haven't already.)*

**Acknowledgments:**

- **The Movie Database (TMDb)** — this product uses the TMDb API but is not endorsed or certified by TMDb. Celebrity names, images, and filmography data are provided by TMDb under their API terms of service. Images are served from TMDb's CDN and may not be scaled or cropped except as permitted.
- **Supabase** — provides the Postgres database, Realtime broadcast layer, anonymous Auth, and Row Level Security that power the entire multiplayer architecture.
- **Next.js / React / Tailwind CSS** — the web framework and styling foundation.

---

> **Movie Clash** · A realtime celebrity movie-guessing party game.
