# 🎬 Movie Clash

A real-time, server-authoritative multiplayer movie-guessing party game built for concurrent browser sessions without a custom game server. Every round drops up to **8 players** into a synchronized countdown to name a **unique** film from a shared celebrity's filmography — duplicate valid answers penalize the whole group, wrong or blank guesses take a fixed hit, and last player standing (or highest score after the final round) wins.

[![Next.js 15](https://img.shields.io/badge/Next.js-15-000000?logo=next.js&logoColor=white)](https://nextjs.org/)
[![React 19](https://img.shields.io/badge/React-19-20232A?logo=react&logoColor=61DAFB)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Supabase Realtime](https://img.shields.io/badge/Supabase-Realtime-3FCF8E?logo=supabase&logoColor=white)](https://supabase.com/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Database-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![TMDb API](https://img.shields.io/badge/TMDb-API-01B4E4?logo=themoviedatabase&logoColor=white)](https://www.themoviedb.org/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](#license--acknowledgments)

**[Live Demo](https://your-live-demo-url.example)** *(replace with deployed URL)* · **[Source Code](https://github.com/stilldhairya-ui/Movie-Clash)** · **[Architecture](#architecture)** · **[Setup & Migrations](#setup--database-details)**

---

### Preview *(add gameplay GIF / screenshots)*

> Replace the placeholder slots below with a short demo GIF or screenshots committed to `public/` or hosted externally.

| Lobby | Live Round | Reveal Screen | Winner Screen |
| :---: | :---: | :---: | :---: |
| `![Lobby screenshot](docs/screenshots/lobby.png)` | `![Live round screenshot](docs/screenshots/live-round.png)` | `![Reveal screen screenshot](docs/screenshots/reveal.png)` | `![Winner screen screenshot](docs/screenshots/winner.png)` |

<!-- Tip: once captured, drop a gameplay.gif banner right above the table. -->

---

## Key Engineering Highlights

Rather than running a stateful Node/WebSocket simulation server, Movie Clash pushes concurrency control, state synchronization, and authorization straight into **PostgreSQL + Supabase Realtime + Next.js Server Actions**.

1. **Postgres-as-state-bus + Supabase Realtime (CDC) with a ref-counted channel registry**
   The authoritative match state lives on a single `rooms` row (`status`, `current_round`, `current_celebrity`, `round_ends_at`, `current_round_results`, `played_celebrity_ids`, `celebrity_seed`, `next_celebrity_cache`). One atomic `UPDATE` fans out via Postgres CDC to all clients (`rooms`, `room_players`, `rounds`, `submissions`, `round_skips` are in the `supabase_realtime` publication). `src/hooks/useRealtimeChannel.ts` provides a module-level ref-counted singleton channel registry with deferred teardown (`setTimeout(..., 0)`) to prevent Phoenix `"tried to join multiple times"` crashes across React StrictMode and navigation remounts. *(Note: the individual room hooks in `src/hooks/` currently open dedicated per-topic channels and remove them on unmount rather than routing through the shared registry.)*

2. **Server-authoritative settlement with atomic locking for idempotency**
   `settleRound` (`src/app/actions/room.ts`) runs exclusively with the Supabase service-role client (never the browser) and is the sole writer of `room_players.score`, `room_players.eliminated`, and `rooms.current_round_results`. At timer-zero, multiple clients may invoke `settleRound` concurrently; an atomic conditional write (`UPDATE rounds SET ended_at = now WHERE id = $1 AND ended_at IS NULL`) selects exactly one winner. Losing callers wait/retry and return the winner's canonical `rooms.current_round_results` payload (with a history-anchored fallback if the write has not yet landed), guaranteeing zero double-deductions and identical reveal screens on every device.

3. **Transactional `skip_round` RPC with advisory lock + `submissions.celebrity_id` stale-submission guard**
   Majority skip votes call `abortAndRestartRound` → Postgres RPC `skip_round(p_room_id UUID)` (`supabase/migrations/20260809000001_atomic_skip_round_with_lock.sql`). The RPC takes a transaction-level advisory lock (`pg_advisory_xact_lock` keyed on `md5(p_room_id::text)`), flips `rooms.status` to the transient `skipping_round` state as an exit guard, re-verifies the vote threshold (even: `n / 2`; odd: `floor(n / 2) + 1`), clears votes/submissions, picks an unplayed replacement celebrity, increments `celebrity_seed`, resets `round_ends_at`, clears `next_celebrity_cache`, and unlocks status back to `playing` — preventing double-skips when multiple clients detect majority at once. *(Implementation note: the migration header describes serializable intent; in PostgreSQL the function inherits the caller's transaction isolation level, so mutual exclusion is actually enforced by `pg_advisory_xact_lock` + the `skipping_round` guard.)* To defeat mid-flight answer overlap during a skip, `submissions.celebrity_id` tags the exact `person_id` each player was viewing on submit; `settleRound` excludes any mismatched row with `0` penalty.

4. **Anonymous Auth + Row Level Security (RLS) + security-definer lifecycle RPCs**
   Players never create passwords — `ensureAnonAuth` (`src/lib/auth.ts`) deduplicates concurrent `signInAnonymously()` calls so every visitor gets an `auth.uid()`. RLS is enabled across all 8 tables (`people`, `titles`, `person_titles`, `rooms`, `room_players`, `rounds`, `submissions`, `round_skips`): clients can only insert their own `submissions` (`is_my_player`) and `round_skips`, and only the host (`is_room_host`) can mutate room settings or rounds. The RLS helper predicates (`get_my_player_id`, `is_room_member`, `is_room_host`, `is_my_player`) are `STABLE` (`SECURITY INVOKER`), while the cross-user cleanup RPCs/trigger (`handle_player_exit`, `handle_player_exit_instant`, and `on_room_player_deleted`) are `SECURITY DEFINER` with `SET search_path = public` and explicit `auth.uid()` / room-membership checks — allowing surviving clients to evict crashed tabs (via Supabase Presence leave with a 1.5 s grace window), migrate host privileges to the earliest joiner, and cascade-delete empty rooms even though `rooms` has no client `DELETE` policy.

5. **Deterministic client countdown synced to `round_ends_at` + background `next_celebrity_cache` pre-fetch**
   No host-broadcast timer ticks: the server writes a single UTC deadline (`rooms.round_ends_at = now() + guess_time`) on round start and skip, and `useTimer` polls `Date.now()` every 250 ms against that timestamp (`Math.ceil(msLeft / 1000)`) so all clients hit zero together. While the timer ticks, `useHostPrefetch` polls every 5 s (host-only, idempotent) to call `prefetchNextCelebrity`, writing `{ name, image_url }` into `rooms.next_celebrity_cache`. Clients receive it over Realtime (`useCelebrityCache`), `startNextRound` consumes it immediately instead of querying the pool mid-transition (falling back to a live pick on cache miss), and `skip_round` invalidates it if the active celebrity is swapped.

---

## Architecture

### Game flow

```text
          ┌───────────────┐
          │ Landing page  │  (deterministic Murmur3-seeded dust particles)
          └───────┬───────┘
                  │
         ┌────────┴────────┐
         ▼                 ▼
   ┌──────────┐      ┌──────────┐
   │  Create  │      │   Join   │  (4-digit keypad + keyboard + nickname)
   └────┬─────┘      └────┬─────┘
        │                 │
        └────────┬────────┘  joinRoom() → UPSERT-style rejoin on (room_id, user_id)
                 ▼           partial unique index preserves host seat on refresh
        ┌─────────────────┐
        │      Lobby      │  players toggle Ready Up; Presence tracks online state
        │ (host settings) │  first player in empty room = is_host
        └────────┬────────┘
                 ▼ startGame() (host-only, service-role)
                 │  1) INSERT rounds row      ← round exists BEFORE status flips
                 │  2) UPDATE rooms row once  → clients navigate via Realtime
                 ▼
        ┌─────────────────┐
        │  PLAY round N   │  shared current_celebrity { name, image_url }
        │ countdown timer │  all clients count vs rooms.round_ends_at
        │ + host prefetch │  background fill → rooms.next_celebrity_cache
        └────────┬────────┘
                 │ players submitAnswer()  (tags submissions.celebrity_id; RLS)
                 ▼         │ majority Vote to Skip?
        ┌────────────────┐ │  → abortAndRestartRound() → skip_round() RPC
        │   timer = 0    │◄┘  pg_advisory_xact_lock + skipping_round guard
        │ or all submit  │    fresh celebrity, SAME round, 0 score change
        └────────┬────────┘
                 ▼ settleRound() (service-role, atomic ends_at lock)
                 │  filter stale celebrity_id → validate vs credits (local DB)
                 │  apply scores/eliminations → write current_round_results ONCE
                 ▼
        ┌─────────────────┐
        │  Reveal screen  │  every client renders the SAME canonical payload
        └────────┬────────┘
                 │ host → startNextRound() (consumes next_celebrity_cache,
                 │                         clears slot, triggers re-fill)
                 ▼
        repeat ... ──► WinnerScreen when <= 1 active player OR round == num_rounds
```

### Core features

- **Room creation & joining** — 4-digit room codes, up to **8 players** (`MAX_PLAYERS = 8` enforced in code and by DB trigger), movie-themed fallback nicknames (`src/lib/names.ts`), and host session recovery via `(room_id, user_id)` partial unique index (`idx_room_players_room_user`).
- **Configurable match rules** — gender filter (`Actor` / `Actress` / `Both`), industry filter (`Bollywood` / `Hollywood` / `Both`), starting points (`50–500` DB constraint; UI stepper allows `10–500`), rounds (`3–20`), and guess timer (`10–120` s).
- **Local-first credit validation** — `fetchLocalPersonCredits` (`src/app/actions/tmdb.ts`) checks synced `person_titles` + `titles` in Postgres first, falling back to live TMDb only for unsynced celebrities.
- **Title normalization** — `src/lib/normalize.ts` lowercases, converts full-width CJK punctuation, strips punctuation, collapses whitespace, and drops leading articles (`the`/`a`/`an`) and trailing roman numeral suffixes (`ii`–`vi`) on title comparison.
- **Presence & automatic cleanup** — `useRoomPresence` detects closed/crashed tabs, waits `1500 ms` to absorb lobby → play navigation remounts, then calls `handle_player_exit_instant` to migrate host and purge empty rooms; `cleanupStaleRooms` (`src/app/actions/cleanup.ts`) handles 24-hour stale `waiting`/`finished` room sweeps.
- **Admin & dev tooling** — `/admin` dashboard (`ADMIN_PASSWORD`-gated via `verifyAdminPassword`) supports CSV celebrity import, TMDb ID lookup/credit sync with retry/cancel/suspicious-sync recovery, and stale-room cleanup. `/dev/supabase-health` provides dev-only health checks.

---

## Project Structure

```text
Movie-Clash/
├── src/
│   ├── app/                              # Next.js 15 App Router (pages + server actions)
│   │   ├── layout.tsx                    # Root layout: Cinzel font, GA, dark theme
│   │   ├── page.tsx                      # Landing page (seeded dust particles + splash)
│   │   ├── globals.css                   # Tailwind v4 + custom theme/styles
│   │   ├── create/page.tsx               # Create room + host rule configuration
│   │   ├── join/page.tsx                 # 4-digit keypad/keyboard join + nickname
│   │   ├── room/[code]/page.tsx          # Lobby, roster, Ready Up, startGame
│   │   ├── room/[code]/play/page.tsx     # Gameplay, timer, skip votes, reveal, winner
│   │   ├── movies/page.tsx               # Movie browsing page
│   │   ├── compare/page.tsx              # Movie comparison page
│   │   ├── admin/page.tsx                # Admin dashboard (ADMIN_PASSWORD gated)
│   │   ├── dev/supabase-health/page.tsx  # Dev health check route
│   │   └── actions/                      # Server Actions ("use server")
│   │       ├── room.ts                   # joinRoom, startGame, startNextRound,
│   │       │                             #   settleRound, abortAndRestartRound,
│   │       │                             #   prefetchNextCelebrity
│   │       ├── tmdb.ts                   # fetchLocalPersonCredits, fetchPersonCredits
│   │       ├── auth.ts                   # verifyAdminPassword (/admin gate)
│   │       ├── cleanup.ts                # cleanupStaleRooms (24h expiry)
│   │       └── admin.ts                  # CSV import, stats, TMDb sync actions
│   ├── components/ui/                    # Badge, Button, Card, CinematicSplash,
│   │                                     #   ErrorFallback, Input, LaserBackground,
│   │                                     #   LoadingSpinner, Scoreboard, WinnerScreen
│   ├── hooks/                            # Client Realtime & state hooks
│   │   ├── useRealtimeChannel.ts         # Ref-counted singleton channel registry
│   │   ├── useRealtimeRoom.ts            # Composite hook + auth/sessionStorage guard
│   │   ├── useRoom.ts                    # rooms row CDC + status-driven routing
│   │   ├── useRoomPlayers.ts             # room_players CDC + roster actions
│   │   ├── useRoomPresence.ts            # Presence tracking + leave grace + exit RPC
│   │   ├── useRound.ts                   # rounds + people(*) CDC
│   │   ├── useSubmissions.ts             # submissions CDC + celebrity_id tagging
│   │   ├── useRoundSkips.ts              # round_skips CDC + vote toggle
│   │   ├── useTimer.ts                   # 250 ms poll vs rooms.round_ends_at
│   │   ├── useCelebrityCache.ts          # rooms.next_celebrity_cache CDC
│   │   └── useHostPrefetch.ts            # Host-only 5 s background prefetch worker
│   ├── lib/
│   │   ├── supabase/                     # client.ts, server.ts, admin.ts,
│   │   │                                 #   middleware.ts, realtime.ts, database.ts
│   │   ├── auth.ts                       # ensureAnonAuth (deduped anonymous sign-in)
│   │   ├── scoring.ts                    # validateAnswer, validateRound, computeFinalScores
│   │   ├── normalize.ts                  # normalizeTitle, normalizeAnswer, titlesMatch
│   │   ├── names.ts                      # Movie-themed nickname generator/deduplicator
│   │   ├── tmdb.ts                       # TMDb v3 wrapper with in-memory TTL cache
│   │   └── constants.ts                  # AVATAR_COLORS, MAX_PLAYERS (= 8)
│   ├── types/                            # database.ts, movie.ts, realtime.ts
│   └── middleware.ts                     # Refreshes Supabase SSR session cookies
├── supabase/
│   └── migrations/                       # 30 versioned SQL migrations (active schema)
├── Clash/supabase/migrations/            # Empty legacy directory (unused)
├── database/seed/
│   ├── actors/                           # 5 Bollywood/Hollywood CSV rosters
│   └── actor_movies/                     # bollywood_actors_movies_01.csv
├── data/                                 # people.csv, titles.csv, person_titles.csv
├── scripts/
│   ├── seed.ts                           # npm run db:seed
│   └── import-celebrity-images.ts        # npm run import:celebrity-images
├── public/                               # Static assets directory (currently empty)
├── next.config.ts                        # Allows image.tmdb.org remote images
├── .env.local.example                    # Environment variable template
└── package.json
```

**Where the core engineering lives:**

| Concern | Location |
| --- | --- |
| Authoritative round lifecycle & settlement | `src/app/actions/room.ts`, `src/lib/scoring.ts` |
| Atomic skip lock, RLS & host migration | `supabase/migrations/*.sql` |
| Realtime hooks & channel registry | `src/hooks/*`, `src/lib/supabase/realtime.ts` |
| Local-first TMDb credit validation | `src/app/actions/tmdb.ts`, `src/lib/tmdb.ts` |
| Anonymous Auth & session refresh | `src/lib/auth.ts`, `src/lib/supabase/middleware.ts`, `src/middleware.ts` |
| Typed database & Realtime contracts | `src/types/database.ts`, `src/types/realtime.ts` |

---

## Scoring

Computed **exclusively server-side** inside `settleRound` via `validateRound` (`src/lib/scoring.ts`). Clients only render the server's `rooms.current_round_results` payload.

| Case | Score Change | Notes |
| --- | :---: | --- |
| **Unique correct** title | `0` | Safe — no penalty |
| **Duplicate valid** title (matched by ≥ 2 players) | `−groupSize` | Applied to every player in the duplicate group |
| **Wrong or blank** answer | `−5` | Default `wrongAnswerPenalty` |
| **Stale submission** (`celebrity_id !== round.person_id`) | `0` | Excluded from scoring (mid-skip race guard) |
| Score reaches `≤ 0` | **Eliminated** | Player is excluded from subsequent rounds |

> **Precedence:** Validation runs before duplicate counting — only **valid** film titles are grouped as duplicates (`validCounts` in `src/lib/scoring.ts`). Two players submitting the same wrong answer each receive `−5`, not `−2`.
>
> **Game over:** Triggered when `≤ 1` active player remains **or** `round_number >= num_rounds`.

---

## Controls

| Screen / Action | Input |
| --- | --- |
| Join room — enter digit | Number keys `0`–`9` or on-screen keypad |
| Join room — delete digit | `Backspace` or on-screen backspace |
| Join room — clear code | `Escape` |
| Join room — submit | `Enter` or **Join Room** button |
| Lobby — toggle ready | **Ready Up** button |
| Lobby — start match (host) | **Lights, Camera, Action!** button (≥ 2 players, all ready) |
| Live round — submit guess | `Enter` or Submit button |
| Live round — skip vote | **Vote to Skip** / **Withdraw Vote** (under **Skip Actor**) |
| Reveal — advance round (host) | **Next Round →** button |

---

## Environment Variables

Copy `.env.local.example` to `.env.local` (git-ignored). Never expose `SUPABASE_SERVICE_ROLE_KEY` to client code.

| Variable | Required | Used In | Notes |
| --- | :---: | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | ✅ | App & scripts | Supabase project URL (`scripts/seed.ts` also accepts `SUPABASE_URL`) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | ✅ | App & scripts | Public anon key (`scripts/seed.ts` also accepts `SUPABASE_KEY`) |
| `SUPABASE_SERVICE_ROLE_KEY` | ✅ | Server / scripts | Server-only; bypasses RLS for settlement & admin tasks |
| `ADMIN_PASSWORD` | ✅ | `src/app/actions/auth.ts` | Protects `/admin` dashboard |
| `TMDB_READ_ACCESS_TOKEN` | ✅ | `src/lib/tmdb.ts` | TMDb v4 Bearer token (preferred) |
| `TMDB_API_KEY` | ⬜ | `src/lib/tmdb.ts` | Legacy v3 query-param fallback if no v4 token |
| `NEXT_PUBLIC_GA_ID` | ⬜ | `src/app/layout.tsx` | Google Analytics ID via `@next/third-parties/google` *(not in `.env.local.example`)* |
| `DEBUG_SYNC` | ⬜ | TMDb sync | Verbose per-title sync logging |
| `SYNC_PERSON_TIMEOUT_MS` | ⬜ | TMDb sync | Max ms per celebrity sync |
| `SYNC_PROGRESS_FILE` | ⬜ | TMDb sync | Sync resume checkpoint path |

---

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Next.js development server (`next dev`) |
| `npm run build` | Build the production bundle (`next build`) |
| `npm start` | Start the production server (`next start`) |
| `npm run lint` | Run ESLint (`next lint`) |
| `npm run db:seed` | Seed `people`/`titles` via `tsx scripts/seed.ts` |
| `npm run import:celebrity-images` | Backfill celebrity profile images via `tsx scripts/import-celebrity-images.ts` |
| `npx supabase db push` | Apply the 30 migrations in `supabase/migrations/` |
| `npx tsc --noEmit` | Run strict TypeScript type-checking |

---

## Setup & Database Details

<details>
<summary><strong>Prerequisites & Local Installation</strong></summary>

### Prerequisites

- **Node.js ≥ 18** (Node 20+ recommended; uses `tsx` for seed/import scripts)
- **npm**
- A **Supabase project** with Postgres, Realtime, and **Allow anonymous sign-ins** enabled in Auth settings
- A **TMDb API** token/key from [themoviedb.org/settings/api](https://www.themoviedb.org/settings/api)
- **Supabase CLI** (usable via `npx supabase ...`)

### Steps

```bash
# 1. Install dependencies
npm install

# 2. Create local env file
cp .env.local.example .env.local

# 3. Populate Supabase, ADMIN_PASSWORD, and TMDb variables in .env.local

# 4. Push schema, RLS policies, RPCs, and Realtime publication config
npx supabase db push

# 5. Seed celebrities & titles from CSV data
npm run db:seed

# 6. (Optional) backfill celebrity profile images from TMDb
npm run import:celebrity-images

# 7. Start the dev server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

</details>

<details>
<summary><strong>Database Schema, Migrations & RPC Reference (30 migrations)</strong></summary>

All active migrations live in `supabase/migrations/` (note: `Clash/supabase/migrations/` is an empty legacy folder and is not used).

### Key Tables

- **`people`, `titles`, `person_titles`** — celebrity catalog, movie catalog, and many-to-many filmography credits (public read-only under RLS).
- **`rooms`** — authoritative state bus: `code` (unique 4-digit), `status` (`waiting` | `playing` | `skipping_round` | `finished`), `category`, `industry`, `initial_points` (`CHECK BETWEEN 50 AND 500`), `num_rounds` (`BETWEEN 3 AND 20`), `guess_time` (`BETWEEN 10 AND 120`), `current_round`, `current_celebrity` (JSONB), `current_round_results` (JSONB), `round_ends_at`, `celebrity_seed`, `played_celebrity_ids` (`UUID[]`), `next_celebrity_cache` (JSONB).
- **`room_players`** — player roster per room (`is_host`, `is_ready`, `score`, `eliminated`, `sort_order`, `user_id`). Backed by partial unique index `idx_room_players_room_user` on `(room_id, user_id) WHERE user_id IS NOT NULL` and a `max_players` trigger enforcing 8 players.
- **`rounds`** — per-round row linking `room_id`, `round_number`, `person_id`, `started_at`, `ended_at` (used as the atomic settlement lock).
- **`submissions`** — player guesses per round with `celebrity_id` version tag, `normalized`, `is_duplicate`, `score_change`, and resolved `title_id`.
- **`round_skips`** — per-round skip votes (one row per player per round).

### Realtime Publication & Replica Identity

- Published tables in `supabase_realtime`: `rooms`, `room_players`, `rounds`, `submissions`, `round_skips`.
- `REPLICA IDENTITY FULL` is configured on `submissions`, `round_skips` (`20260802000001_add_round_skips_and_eliminated.sql`), and `room_players` (`20260807000001_room_players_replica_identity_full.sql`) so `DELETE` CDC events carry full row identifiers.

### Notable Migrations & Database Functions

| Migration | Purpose |
| --- | --- |
| `20260723190001`–`20260723190009` | Enums, core tables (`people`, `titles`, `person_titles`, `rooms`, `room_players`, `rounds`, `submissions`), and initial seed |
| `20260723190010_enable_realtime.sql` | Adds core tables to `supabase_realtime` publication |
| `20260723190011_row_level_security.sql` | Enables RLS + defines `STABLE` (`SECURITY INVOKER`) helpers: `get_my_player_id`, `is_room_member`, `is_room_host`, `is_my_player` |
| `20260726000001_enforce_max_players.sql` | Trigger enforcing `MAX_PLAYERS = 8` on `room_players` |
| `20260731000001`–`20260731000005` | TMDb sync columns, `sync_status` tracking, `titles` schema normalization |
| `20260802000001_add_round_skips_and_eliminated.sql` | Adds `round_skips`, `room_players.eliminated`, RLS, Realtime, and `REPLICA IDENTITY FULL` |
| `20260803000001_add_room_current_round_state.sql` | Adds `current_round` and `current_celebrity` JSONB state bus columns |
| `20260804000001_room_cleanup_host_migration.sql` | `SECURITY DEFINER` `handle_player_exit` RPC + `on_room_player_deleted` trigger (host migration + cascade purge) |
| `20260805000001_player_lifecycle_upsert_instant_exit.sql` | Partial unique index `idx_room_players_room_user` + `SECURITY DEFINER` `handle_player_exit_instant` RPC |
| `20260806000001_add_room_current_round_results.sql` | Adds `rooms.current_round_results` canonical reveal payload |
| `20260807000001_room_players_replica_identity_full.sql` | Sets `REPLICA IDENTITY FULL` on `room_players` |
| `20260808000001_add_room_round_ends_at.sql` | Adds `rooms.round_ends_at` UTC deadline for synced countdowns |
| `20260809000001_atomic_skip_round_with_lock.sql` | Adds `skipping_round` enum, `celebrity_seed`, and `skip_round(p_room_id)` RPC with `pg_advisory_xact_lock` |
| `20260809000002_celebrity_round_history.sql` | Adds `rooms.played_celebrity_ids` to avoid repeat actors in a match |
| `20260809000003_celebrity_prefetch_cache.sql` | Adds `rooms.next_celebrity_cache` for zero-lag round transitions |
| `20260809000004_submission_celebrity_version.sql` | Adds `submissions.celebrity_id` stale-submission version tag |

</details>

---

## License & Acknowledgments

- **License:** Intended under the **MIT License** *(note: no `LICENSE` file is currently committed at the repository root — add one before distributing or accepting external contributions).*
- **The Movie Database (TMDb):** This product uses the TMDb API but is not endorsed or certified by TMDb. Celebrity names, images (`image.tmdb.org`), and filmography data are provided under TMDb's API terms of service.
- **Supabase:** Powers PostgreSQL, Realtime CDC, Presence, anonymous Auth, and Row Level Security.
- **Next.js / React / Tailwind CSS:** Application framework, UI runtime, and styling foundation.
