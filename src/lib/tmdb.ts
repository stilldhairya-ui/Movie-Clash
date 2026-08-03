// ============================================================================
// TMDb API wrapper
// ============================================================================
// Thin wrapper around The Movie Database v3 API with in-memory caching.
// All functions are server-only (require TMDB_READ_ACCESS_TOKEN or TMDB_API_KEY).
//
// Authentication priority:
//   1. TMDB_READ_ACCESS_TOKEN  (Bearer token — preferred for v4 auth)
//   2. TMDB_API_KEY            (api_key query param — legacy fallback)
//
// Usage:
//   import { tmdb } from "@/lib/tmdb";
//   const person = await tmdb.searchPerson("Shah Rukh Khan");
//   const credits = await tmdb.getCombinedCredits(person.id);
// ============================================================================

const TMDB_BASE = "https://api.themoviedb.org/3";
const TMDB_IMG  = "https://image.tmdb.org/t/p";

// ── In-memory cache ─────────────────────────────────────────────────────────

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry<unknown>>();

function getCached<T>(key: string): T | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.data as T;
}

function setCache<T>(key: string, data: T, ttlMs: number): void {
  cache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

// ── Types ───────────────────────────────────────────────────────────────────

export interface TmdbPersonSearchResult {
  id: number;
  name: string;
  known_for_department: string;
  profile_path: string | null;
  popularity: number;
  known_for: {
    id: number;
    title?: string;
    name?: string;
    media_type: string;
  }[];
}

export interface TmdbPersonSearchResponse {
  page: number;
  results: TmdbPersonSearchResult[];
  total_pages: number;
  total_results: number;
}

export interface TmdbCastCredit {
  id: number;
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  character: string;
  media_type: string;
  release_date?: string;
  first_air_date?: string;
  poster_path: string | null;
  backdrop_path: string | null;
  vote_average: number;
  popularity: number;
  genre_ids: number[];
  episode_count?: number;
}

export interface TmdbCombinedCreditsResponse {
  id: number;
  cast: TmdbCastCredit[];
}

export interface NormalizedCredit {
  tmdbId: number | null;
  title: string;
  originalTitle: string;
  character: string;
  mediaType: string;
  releaseYear: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  voteAverage: number;
  popularity: number;
  genreIds: number[];
}

// ── Authentication ──────────────────────────────────────────────────────────

interface TmdbAuth {
  /** Bearer token (v4 Read Access Token). Null if not configured. */
  bearerToken: string | null;
  /** Legacy v3 API key. Null if not configured. */
  apiKey: string | null;
}

/**
 * Resolve TMDb credentials once. Prefers the v4 Read Access Token;
 * falls back to the v3 API key. Throws if neither is set.
 */
function resolveAuth(): TmdbAuth {
  const bearerToken = process.env.TMDB_READ_ACCESS_TOKEN || null;
  const apiKey = process.env.TMDB_API_KEY || null;

  const hasBearer = bearerToken && bearerToken !== "YOUR_TMDB_READ_ACCESS_TOKEN_HERE";
  const hasApiKey = apiKey && apiKey !== "YOUR_TMDB_API_KEY_HERE";

  if (!hasBearer && !hasApiKey) {
    throw new Error(
      "No TMDb credentials configured. Set at least one of:\n" +
      "  • TMDB_READ_ACCESS_TOKEN  (preferred — get yours at https://www.themoviedb.org/settings/api)\n" +
      "  • TMDB_API_KEY            (legacy fallback)"
    );
  }

  return {
    bearerToken: hasBearer ? bearerToken : null,
    apiKey: hasApiKey ? apiKey : null,
  };
}

// ── Generic fetcher ─────────────────────────────────────────────────────────

async function tmdbFetch<T>(path: string, params?: Record<string, string>, signal?: AbortSignal): Promise<T> {
  const auth = resolveAuth();
  const url = new URL(`${TMDB_BASE}${path}`);

  // Build headers: Bearer token takes precedence over api_key query param
  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  let authMethod: string;

  if (auth.bearerToken) {
    headers.Authorization = `Bearer ${auth.bearerToken}`;
    authMethod = "Bearer token (v4 Read Access Token)";
  } else {
    url.searchParams.set("api_key", auth.apiKey!);
    authMethod = "api_key query param (v3 API key)";
  }

  if (params) {
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, v);
    }
  }

  const finalUrl = url.toString();
  const maskedUrl = auth.bearerToken
    ? finalUrl
    : finalUrl.replace(/api_key=[^&]+/, "api_key=***MASKED***");

  console.log("[TMDb] ─── Request (axios) ───");
  console.log(`[TMDb] URL:        ${maskedUrl}`);
  console.log(`[TMDb] Auth:       ${authMethod}`);
  console.log(`[TMDb] Headers:    ${JSON.stringify({ ...headers, Authorization: headers.Authorization ? "Bearer ***MASKED***" : undefined })}`);

  try {
    const response = await axios.get<T>(finalUrl, {
      headers,
      timeout: 15000,
      signal,
    });

    console.log(`[TMDb] HTTP ${response.status} ${response.statusText ?? "OK"}`);
    return response.data;
  } catch (axiosErr) {
    if (axios.isAxiosError(axiosErr)) {
      console.error("[TMDb] ─── AXIOS ERROR ───");
      console.error(`[TMDb] URL attempted:  ${maskedUrl}`);
      console.error(`[TMDb] error.name:     ${axiosErr.name}`);
      console.error(`[TMDb] error.message:  ${axiosErr.message}`);
      if (axiosErr.code) {
        console.error(`[TMDb] error.code:     ${axiosErr.code}`);
      }
      if (axiosErr.response) {
        console.error(`[TMDb] HTTP status:    ${axiosErr.response.status}`);
        console.error(`[TMDb] statusText:     ${axiosErr.response.statusText}`);
        console.error(`[TMDb] response body:  ${JSON.stringify(axiosErr.response.data)}`);
      } else if (axiosErr.request) {
        console.error(`[TMDb] No response received`);
        console.error(`[TMDb] request URL:    ${axiosErr.request.path ?? maskedUrl}`);
      }
      if (axiosErr.stack) {
        console.error(`[TMDb] error.stack:\n${axiosErr.stack}`);
      }
      if (axiosErr.cause) {
        console.error(`[TMDb] error.cause: ${JSON.stringify(axiosErr.cause, null, 2)}`);
      }
      console.error("[TMDb] ─── END AXIOS ERROR ───");
    } else {
      console.error("[TMDb] ─── UNKNOWN ERROR ───");
      console.error(`[TMDb] ${JSON.stringify(axiosErr, null, 2)}`);
    }
    throw axiosErr;
  }
}

// ── Public API ──────────────────────────────────────────────────────────────

export const tmdb = {
  /**
   * Search for a person by name. Returns top results sorted by popularity.
   * CACHED for 24 hours (names don't change often).
   */
  async searchPerson(
    name: string,
    page = 1,
    signal?: AbortSignal
  ): Promise<TmdbPersonSearchResponse> {
    const cacheKey = `person_search:${name.toLowerCase()}:${page}`;
    const cached = getCached<TmdbPersonSearchResponse>(cacheKey);
    if (cached) return cached;

    const data = await tmdbFetch<TmdbPersonSearchResponse>("/search/person", {
      query: name,
      page: String(page),
      include_adult: "false",
    }, signal);

    setCache(cacheKey, data, 24 * 60 * 60 * 1000);
    return data;
  },

  /**
   * Get the best matching person for a given name.
   * Returns null if no results found.
   */
  async findPerson(name: string, signal?: AbortSignal): Promise<TmdbPersonSearchResult | null> {
    const results = await this.searchPerson(name, 1, signal);
    // Prefer known actors (department = Acting) with highest popularity
    const actor = results.results.find(
      (r) => r.known_for_department === "Acting"
    );
    return actor ?? results.results[0] ?? null;
  },

  /**
   * Get combined movie & TV credits for a person.
   * CACHED for 24 hours.
   */
  async getCombinedCredits(
    personId: number,
    signal?: AbortSignal
  ): Promise<TmdbCombinedCreditsResponse> {
    const cacheKey = `credits:${personId}`;
    const cached = getCached<TmdbCombinedCreditsResponse>(cacheKey);
    if (cached) return cached;

    const data = await tmdbFetch<TmdbCombinedCreditsResponse>(
      `/person/${personId}/combined_credits`,
      undefined,
      signal
    );

    setCache(cacheKey, data, 24 * 60 * 60 * 1000);
    return data;
  },

  /**
   * Get combined credits and normalize them into a flat list of titles.
   * Filters to Acting credits only.
   */
  async getTitlesForPerson(
    personId: number
  ): Promise<NormalizedCredit[]> {
    const credits = await this.getCombinedCredits(personId);

    return credits.cast
      .filter((c) => c.media_type === "movie" || c.media_type === "tv")
      .map((c) => ({
        tmdbId: c.id,
        title: c.title ?? c.name ?? "Unknown",
        originalTitle: c.original_title ?? c.original_name ?? c.title ?? c.name ?? "Unknown",
        character: c.character,
        mediaType: c.media_type,
        releaseYear: extractYear(c.release_date ?? c.first_air_date),
        posterPath: c.poster_path,
        backdropPath: c.backdrop_path,
        voteAverage: c.vote_average,
        popularity: c.popularity,
        genreIds: c.genre_ids,
      }))
      .sort((a, b) => b.popularity - a.popularity);
  },

  /**
   * Get the image URL for a profile or poster path.
   * @param path TMDb path (e.g., "/abc123.jpg")
   * @param size Poster size: "w92" | "w154" | "w185" | "w342" | "w500" | "original"
   */
  imageUrl(path: string | null, size: string = "w342"): string | null {
    if (!path) return null;
    return `${TMDB_IMG}/${size}${path}`;
  },
};

// ── Helpers ─────────────────────────────────────────────────────────────────

function extractYear(dateStr: string | undefined): number | null {
  if (!dateStr) return null;
  const match = dateStr.match(/^(\d{4})/);
  return match ? parseInt(match[1], 10) : null;
}

// ── Cache invalidation (for manual use) ─────────────────────────────────────

export function invalidatePersonCache(name: string): void {
  cache.delete(`person_search:${name.toLowerCase()}:1`);
}

export function invalidateCreditsCache(personId: number): void {
  cache.delete(`credits:${personId}`);
}

// ══════════════════════════════════════════════════════════════════════════════
// Production sync: TMDb → Local DB
// ══════════════════════════════════════════════════════════════════════════════
// Batch processing, rate limiting, retry with backoff, transaction-safe upserts.
// All functions use the admin client — never expose credentials.
//
// Set DEBUG_SYNC=true in .env.local for verbose per-title logging.

import axios from "axios";
import fs from "node:fs";
import { createAdminClient } from "@/lib/supabase/admin";
import { normalizeTitle } from "@/lib/normalize";
import type { SyncStatus } from "@/types/database";

const SYNC_BATCH_SIZE = 20;
const SYNC_RATE_LIMIT_MS = 250;
const SYNC_MAX_RETRIES = 3;
const SYNC_RETRY_BASE_MS = 1000;

// Max time a single celebrity may take before the sync moves on.
// Overridable via SYNC_PERSON_TIMEOUT_MS (default 10 minutes).
const SYNC_PERSON_TIMEOUT_MS =
  Math.max(1000, parseInt(process.env.SYNC_PERSON_TIMEOUT_MS ?? "600000", 10) || 600000);

// Checkpoint file for progress persistence (resume support).
// Overridable via SYNC_PROGRESS_FILE.
const SYNC_PROGRESS_FILE = process.env.SYNC_PROGRESS_FILE || ".sync-progress.json";

// ── Logging ────────────────────────────────────────────────────────────────

const DEBUG_SYNC = process.env.DEBUG_SYNC === "true";

function syncLog(...args: unknown[]): void {
  console.log("[SYNC]", ...args);
}

function syncErr(...args: unknown[]): void {
  console.error("[SYNC]", ...args);
}

function formatDuration(ms: number): string {
  const secs = Math.floor(ms / 1000);
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

// ── Filter stats for a single person ───────────────────────────────────────

interface FilterStats {
  totalRaw: number;
  moviesKept: number;
  tvKept: number;
  crew: number;
  voice: number;
  self: number;
  archiveFootage: number;
  skippedOther: number;
}

// ── Sync result for a single person ────────────────────────────────────────

interface SinglePersonSyncResult {
  newTitles: number;
  existingTitles: number;
  relationsCreated: number;
  filterStats: FilterStats;
  tmdbPersonId: number;
  titlesFound: number;
  moviesInserted: number;
  tvInserted: number;
  resolutionFailures: number;
  relationFailures: number;
}

// ── Abort & Progress ───────────────────────────────────────────────────────

let syncAbortController: AbortController | null = null;

export interface SyncProgress {
  totalPeople: number;
  processedPeople: number;
  totalTitles: number;
  newTitles: number;
  existingTitles?: number;
  updatedTitles: number;
  personTitlesCreated: number;
  moviesInserted?: number;
  tvInserted?: number;
  succeeded: number;
  failed: number;
  skippedCompleted?: number;
  errors: string[];
  currentPerson: string;
  status: "idle" | "running" | "completed" | "cancelled" | "error";
}

let currentProgress: SyncProgress = {
  totalPeople: 0,
  processedPeople: 0,
  totalTitles: 0,
  newTitles: 0,
  updatedTitles: 0,
  personTitlesCreated: 0,
  succeeded: 0,
  failed: 0,
  errors: [],
  currentPerson: "",
  status: "idle",
};

/** Get the current sync progress snapshot. */
export function getSyncProgress(): SyncProgress {
  return { ...currentProgress };
}

/** Abort a running sync. */
export function abortSync(): void {
  if (syncAbortController) {
    syncAbortController.abort();
    syncAbortController = null;
  }
}

/** Sleep for ms milliseconds, checking abort signal. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      },
      { once: true }
    );
  });
}

// ── Graceful shutdown ──────────────────────────────────────────────────────

let shutdownRequested = false;
let shutdownHandlersInstalled = false;

/**
 * SIGINT (Ctrl+C) / SIGTERM handler.
 * While a sync is running, the first signal stops it gracefully — the current
 * database operation finishes, then the sync cancels between celebrities.
 * A second signal forces an immediate exit.
 */
function handleShutdownSignal(signal: NodeJS.Signals): void {
  if (!syncAbortController) {
    // No sync running — restore default behaviour so the process can exit.
    syncLog(`Received ${signal} — no sync running.`);
    unregisterShutdownHandlers();
    process.kill(process.pid, signal);
    return;
  }
  if (shutdownRequested) {
    syncErr(`Received ${signal} again — forcing immediate exit.`);
    process.exit(0);
    return;
  }
  shutdownRequested = true;
  syncLog(`Received ${signal} — stopping gracefully...`);
  syncLog("Finishing the current database operation, then cancelling the sync.");
  syncLog("Press Ctrl+C again to force exit.");
  abortSync();
}

/** Install process signal handlers. Only active while a sync is running. */
function registerShutdownHandlers(): void {
  if (shutdownHandlersInstalled) return;
  process.on("SIGINT", handleShutdownSignal);
  process.on("SIGTERM", handleShutdownSignal);
  shutdownHandlersInstalled = true;
}

/** Remove process signal handlers after a sync finishes. */
function unregisterShutdownHandlers(): void {
  if (!shutdownHandlersInstalled) return;
  process.off("SIGINT", handleShutdownSignal);
  process.off("SIGTERM", handleShutdownSignal);
  shutdownHandlersInstalled = false;
}

// ── Timeout / cancellation guards ──────────────────────────────────────────

/** Throw an AbortError if the signal has been aborted. */
function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }
}

/**
 * Reject a promise if it does not settle within `ms`.
 * Prevents a celebrity from ever running unbounded.
 */
function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label} exceeded max processing time (${Math.round(ms / 1000)}s)`)),
      ms
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Per-celebrity AbortSignal: aborts when the global sync signal aborts or
 * when the per-celebrity timeout elapses.
 */
function createPersonRun(syncSignal: AbortSignal, timeoutMs: number): {
  signal: AbortSignal;
  timedOut: () => boolean;
  done: () => void;
} {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  if (syncSignal.aborted) {
    controller.abort();
  } else {
    syncSignal.addEventListener("abort", onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    done: () => {
      clearTimeout(timer);
      syncSignal.removeEventListener("abort", onAbort);
    },
  };
}

// ── Progress persistence (resume support) ─────────────────────────────────

interface SyncCheckpoint {
  updatedAt: string;
  completed: string[];
}

/** Load the set of person DB IDs completed in a previous run. */
function loadSyncCheckpoint(): Set<string> {
  try {
    if (!fs.existsSync(SYNC_PROGRESS_FILE)) return new Set();
    const raw = fs.readFileSync(SYNC_PROGRESS_FILE, "utf8");
    const data = JSON.parse(raw) as Partial<SyncCheckpoint>;
    if (!Array.isArray(data.completed)) return new Set();
    return new Set(data.completed.filter((id): id is string => typeof id === "string"));
  } catch (err) {
    syncErr(`Could not read sync checkpoint (${SYNC_PROGRESS_FILE}): ${err instanceof Error ? err.message : String(err)}`);
    return new Set();
  }
}

/** Persist completed person IDs so an interrupted sync can resume. */
function saveSyncCheckpoint(completed: Set<string>): void {
  const checkpoint: SyncCheckpoint = {
    updatedAt: new Date().toISOString(),
    completed: [...completed],
  };
  try {
    fs.writeFileSync(SYNC_PROGRESS_FILE, JSON.stringify(checkpoint, null, 2), "utf8");
  } catch (err) {
    syncErr(`Could not write sync checkpoint (${SYNC_PROGRESS_FILE}): ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Remove the checkpoint file after a fully successful sync. */
function clearSyncCheckpoint(): void {
  try {
    if (fs.existsSync(SYNC_PROGRESS_FILE)) fs.unlinkSync(SYNC_PROGRESS_FILE);
  } catch (err) {
    syncErr(`Could not remove sync checkpoint (${SYNC_PROGRESS_FILE}): ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Fetch with retry and exponential backoff. */
async function fetchWithRetry<T>(
  fn: () => Promise<T>,
  maxRetries = SYNC_MAX_RETRIES,
  signal?: AbortSignal
): Promise<T> {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      if (attempt < maxRetries) {
        const delay = SYNC_RETRY_BASE_MS * Math.pow(2, attempt) + Math.random() * 500;
        syncLog(`  Retry ${attempt + 1}/${maxRetries} in ${Math.round(delay)}ms...`);
        await sleep(delay, signal);
      }
    }
  }
  throw lastError ?? new Error("Unknown error after retries");
}

// ── Single person sync ─────────────────────────────────────────────────────

/**
 * Resolve a credit to a `titles` row, creating it if needed.
 * Idempotent by design:
 *   1. Match by TMDb ID (the canonical dedupe key).
 *   2. Match by normalized title + release year, so legacy rows created
 *      before `tmdb_id` existed (e.g. seed data) are reused and backfilled
 *      with the TMDb ID instead of being duplicated.
 *   3. Insert a new row as a last resort.
 * Returns null if the title could not be resolved (already logged).
 */
async function resolveTitle(
  supabase: ReturnType<typeof createAdminClient>,
  credit: NormalizedCredit,
  signal?: AbortSignal
): Promise<{ titleId: string; isNew: boolean } | null> {
  throwIfAborted(signal);

  if (credit.tmdbId === null) {
    syncErr(`  Credit "${credit.title}" has no TMDb ID — skipping`);
    return null;
  }

  const normalized = normalizeTitle(credit.title);

  // Builder for the legacy (name + year) match, reused after insert races.
  const legacyQuery = () => {
    let q = supabase
      .from("titles")
      .select("id, tmdb_id")
      .eq("normalized_title", normalized);
    if (credit.releaseYear !== null) {
      q = q.eq("release_year", credit.releaseYear);
    } else {
      q = q.is("release_year", null);
    }
    return q.limit(2);
  };

  // 1. Canonical dedupe: by TMDb ID.
  const { data: byTmdb, error: lookupError } = await supabase
    .from("titles")
    .select("id, tmdb_id")
    .eq("tmdb_id", credit.tmdbId)
    .maybeSingle();

  if (lookupError) {
    syncErr(`  Supabase query failed: SELECT titles WHERE tmdb_id = ${credit.tmdbId}`);
    syncErr(`  Error: ${lookupError.message}`);
    if (lookupError.hint) syncErr(`  Hint: ${lookupError.hint}`);
    return null;
  }

  if (byTmdb) {
    if (DEBUG_SYNC) syncLog(`  [EXISTS] ${credit.title} (tmdb_id=${credit.tmdbId})`);
    return { titleId: byTmdb.id, isNew: false };
  }

  // 2. Legacy rows: match by normalized title + year, backfill tmdb_id.
  const { data: legacy, error: legacyError } = await legacyQuery();

  if (legacyError) {
    syncErr(`  Legacy lookup failed: SELECT titles WHERE normalized_title = '${normalized}'`);
    syncErr(`  Error: ${legacyError.message}`);
    return null;
  }

  if (legacy && legacy.length > 0) {
    const row = legacy[0]!;
    if (row.tmdb_id === null) {
      const { error: backfillError } = await supabase
        .from("titles")
        .update({ tmdb_id: credit.tmdbId })
        .eq("id", row.id);
      if (backfillError) {
        syncErr(`  Failed to backfill tmdb_id on "${credit.title}": ${backfillError.message}`);
      }
    }
    if (DEBUG_SYNC) syncLog(`  [LEGACY] ${credit.title} (matched by title + year)`);
    return { titleId: row.id, isNew: false };
  }

  // 3. Insert a new title row.
  const { data: inserted, error: insertError } = await supabase
    .from("titles")
    .insert({
      tmdb_id: credit.tmdbId,
      title: credit.title,
      normalized_title: normalized,
      release_year: credit.releaseYear,
      media_type: credit.mediaType,
      poster_path: credit.posterPath,
    })
    .select("id, tmdb_id")
    .single();

  if (insertError || !inserted) {
    // Insert failed — surface the DB error unconditionally. It is the
    // authoritative reason a title could not be created (missing default,
    // constraint, RLS policy, …) and must never be hidden behind DEBUG_SYNC.
    if (insertError) {
      syncErr(`  Insert failed for "${credit.title}": ${insertError.message}`);
      if (insertError.hint) syncErr(`  Hint: ${insertError.hint}`);
    }

    const { data: fallback, error: fallbackError } = await legacyQuery();

    if (fallbackError) {
      syncErr(`  Fallback query failed: SELECT titles WHERE normalized_title = '${normalized}'`);
      syncErr(`  Error: ${fallbackError.message}`);
      return null;
    }

    if (fallback && fallback.length > 0) {
      const row = fallback[0]!;
      if (row.tmdb_id === null) {
        await supabase.from("titles").update({ tmdb_id: credit.tmdbId }).eq("id", row.id);
      }
      return { titleId: row.id, isNew: false };
    }

    syncErr(`  Could not find or insert title "${credit.title}" (tmdb_id=${credit.tmdbId})`);
    return null;
  }

  if (DEBUG_SYNC) syncLog(`  [NEW] ${credit.title} (tmdb_id=${credit.tmdbId})`);
  return { titleId: inserted.id, isNew: true };
}

/**
 * Sync a single person's acting credits from TMDb → local DB.
 * Logs everything to the server terminal.
 *
 * Sync state is tracked with explicit DB columns so a celebrity is NEVER
 * marked synced before the database writes actually finished:
 *   - On entry the person is marked `syncing`.
 *   - Only after every title write AND every person_titles write succeeds is
 *     the person marked `completed` with a fresh `last_synced`.
 *   - Any failure (TMDb request, missing column, failed title/relationship
 *     insert, validation) leaves the previous `last_synced` untouched, marks
 *     the person `failed`, and saves the error in `sync_error`. The error is
 *     then re-thrown so the caller counts the celebrity as failed and the
 *     rest of the sync continues.
 *
 * Throws on error — never swallows exceptions.
 * If `signal` aborts, the current database operation finishes, then the
 * sync aborts at the next checkpoint.
 */
export async function syncSinglePersonCredits(
  personId: string,
  signal?: AbortSignal
): Promise<SinglePersonSyncResult> {
  const supabase = createAdminClient();

  // Look up the person in DB
  const { data: person, error: personError } = await supabase
    .from("people")
    .select("id, tmdb_person_id, name")
    .eq("id", personId)
    .single();

  if (personError || !person) {
    throw new Error(
      `Supabase query failed: SELECT people WHERE id = '${personId}'\n` +
      `Error: ${personError?.message ?? "No rows returned"}\n` +
      `Stack: ${personError?.hint ?? "N/A"}`
    );
  }

  if (!person.tmdb_person_id) {
    throw new Error(`Person "${person.name}" (${personId}) has no tmdb_person_id`);
  }

  const personForSync: { id: string; tmdb_person_id: number; name: string } = {
    id: person.id,
    tmdb_person_id: person.tmdb_person_id,
    name: person.name,
  };

  syncLog(`TMDb Person ID: ${person.tmdb_person_id}`);

  try {
    // Mark syncing so an interrupted run is easy to spot and retry.
    await setPersonSyncStatus(supabase, personForSync, "syncing");
    return await syncPersonInner(supabase, personForSync, signal);
  } catch (err) {
    // A graceful abort is not a failure — leave the person for the next run.
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }

    const msg = err instanceof Error ? err.message : String(err);
    syncErr(`  Failed to sync "${person.name}": ${msg}`);
    try {
      // Keep the previous last_synced; only record the failure.
      await setPersonSyncStatus(supabase, person, "failed", msg.slice(0, 1000));
    } catch (statusErr) {
      syncErr(`  Could not record failure status for "${person.name}": ${statusErr instanceof Error ? statusErr.message : String(statusErr)}`);
    }
    throw err;
  }
}

/**
 * Update a person's sync tracking fields.
 * `failed`/`pending`/`syncing` NEVER touch `last_synced` — the timestamp is
 * only ever written here for `completed`.
 */
async function setPersonSyncStatus(
  supabase: ReturnType<typeof createAdminClient>,
  person: { id: string; name: string },
  status: SyncStatus,
  errorMsg?: string | null
): Promise<void> {
  const update: { sync_status: SyncStatus; sync_error: string | null; last_synced?: string } = {
    sync_status: status,
    sync_error: errorMsg ?? null,
  };
  if (status === "completed") {
    update.last_synced = new Date().toISOString();
  }
  const { error } = await supabase.from("people").update(update).eq("id", person.id);
  if (error) {
    throw new Error(`Failed to update sync status for "${person.name}": ${error.message}`);
  }
}

/**
 * Fetch, filter and persist a single person's credits.
 * Throws if any part of the database write failed to complete.
 */
async function syncPersonInner(
  supabase: ReturnType<typeof createAdminClient>,
  person: { id: string; tmdb_person_id: number; name: string },
  signal?: AbortSignal
): Promise<SinglePersonSyncResult> {
  // Fetch raw combined credits from TMDb
  syncLog("Fetching TMDb credits...");
  let rawCredits: TmdbCombinedCreditsResponse;
  try {
    rawCredits = await fetchWithRetry(
      () => tmdb.getCombinedCredits(person.tmdb_person_id, signal),
      SYNC_MAX_RETRIES,
      signal
    );
  } catch (err) {
    const url = `${TMDB_BASE}/person/${person.tmdb_person_id}/combined_credits`;
    syncErr(`TMDb API request failed: GET ${url}`);
    syncErr(`Error: ${err instanceof Error ? err.message : String(err)}`);
    if (err instanceof Error && err.stack) {
      syncErr(`Stack trace:\n${err.stack}`);
    }
    throw err;
  }

  throwIfAborted(signal);

  const allCast = rawCredits.cast ?? [];
  syncLog(`Credits received: ${allCast.length}`);

  // Filter and categorize
  const filterStats: FilterStats = {
    totalRaw: allCast.length,
    moviesKept: 0,
    tvKept: 0,
    crew: 0,
    voice: 0,
    self: 0,
    archiveFootage: 0,
    skippedOther: 0,
  };

  const keptCredits: NormalizedCredit[] = [];

  for (const c of allCast) {
    // Categorize non-acting credits by department / known_for_department
    // TMDb combined_credits cast array can include non-acting roles
    // We determine the category by department field from the credit
    const isMovie = c.media_type === "movie";
    const isTv = c.media_type === "tv";

    if (!isMovie && !isTv) {
      filterStats.skippedOther++;
      if (DEBUG_SYNC) syncLog(`  [SKIP] ${c.title ?? c.name} — media_type: ${c.media_type}`);
      continue;
    }

    // Check for voice/self/archive by character patterns
    // TMDb doesn't always flag these, but we check character field
    const character = (c.character ?? "").toLowerCase();
    if (character.includes("(voice)")) {
      filterStats.voice++;
      if (DEBUG_SYNC) syncLog(`  [VOICE] ${c.title ?? c.name} — character: ${c.character}`);
      continue;
    }
    if (character === "self" || character === "himself" || character === "herself") {
      filterStats.self++;
      if (DEBUG_SYNC) syncLog(`  [SELF] ${c.title ?? c.name}`);
      continue;
    }
    if (character.includes("archive") || character.includes("(archiv")) {
      filterStats.archiveFootage++;
      if (DEBUG_SYNC) syncLog(`  [ARCHIVE] ${c.title ?? c.name}`);
      continue;
    }

    // This is an acting credit — keep it
    const credit: NormalizedCredit = {
      tmdbId: c.id,
      title: c.title ?? c.name ?? "Unknown",
      originalTitle: c.original_title ?? c.original_name ?? c.title ?? c.name ?? "Unknown",
      character: c.character,
      mediaType: c.media_type,
      releaseYear: extractYear(c.release_date ?? c.first_air_date),
      posterPath: c.poster_path,
      backdropPath: c.backdrop_path,
      voteAverage: c.vote_average,
      popularity: c.popularity,
      genreIds: c.genre_ids,
    };

    if (isMovie) filterStats.moviesKept++;
    else filterStats.tvKept++;
    keptCredits.push(credit);
  }

  syncLog(`Titles processed: ${keptCredits.length}`);
  syncLog(`Movies kept: ${filterStats.moviesKept}`);
  syncLog(`TV series kept: ${filterStats.tvKept}`);
  if (filterStats.crew > 0) syncLog(`Skipped:`);
  if (filterStats.crew > 0) syncLog(`  Crew: ${filterStats.crew}`);
  if (filterStats.voice > 0) syncLog(`  Voice: ${filterStats.voice}`);
  if (filterStats.self > 0) syncLog(`  Self: ${filterStats.self}`);
  if (filterStats.archiveFootage > 0) syncLog(`  Archive footage: ${filterStats.archiveFootage}`);
  if (filterStats.skippedOther > 0) syncLog(`  Other media_type: ${filterStats.skippedOther}`);

  if (keptCredits.length === 0) {
    // No acting credits is a valid (empty) sync — mark completed.
    syncLog("No acting credits to insert");
    await setPersonSyncStatus(supabase, person, "completed");
    syncLog("Marked completed");
    return {
      newTitles: 0,
      existingTitles: 0,
      relationsCreated: 0,
      filterStats,
      tmdbPersonId: person.tmdb_person_id,
      titlesFound: 0,
      moviesInserted: 0,
      tvInserted: 0,
      resolutionFailures: 0,
      relationFailures: 0,
    };
  }

  // Sort by popularity descending (most prominent titles first)
  keptCredits.sort((a, b) => b.popularity - a.popularity);

  // Database operations
  syncLog("Writing to database...");
  let newTitles = 0;
  let existingTitles = 0;
  let relationsCreated = 0;
  let moviesInserted = 0;
  let tvInserted = 0;
  let resolutionFailures = 0;
  let relationFailures = 0;

  throwIfAborted(signal);

  for (let i = 0; i < keptCredits.length; i += SYNC_BATCH_SIZE) {
    const batch = keptCredits.slice(i, i + SYNC_BATCH_SIZE);

    for (const credit of batch) {
      const resolution = await resolveTitle(supabase, credit, signal);

      if (!resolution) {
        resolutionFailures++;
        continue;
      }

      if (resolution.isNew) {
        newTitles++;
        if (credit.mediaType === "movie") {
          moviesInserted++;
        } else {
          tvInserted++;
        }
      } else {
        existingTitles++;
      }

      // Upsert person_title relationship
      const { error: ptError } = await supabase
        .from("person_titles")
        .upsert(
          {
            person_id: person.id,
            title_id: resolution.titleId,
            character: credit.character || null,
            credit_order: i + batch.indexOf(credit),
          },
          { onConflict: "person_id,title_id" }
        );

      if (ptError) {
        syncErr(`  Supabase upsert failed: person_titles (person=${person.id}, title=${resolution.titleId})`);
        syncErr(`  Error: ${ptError.message}`);
        if (ptError.hint) syncErr(`  Hint: ${ptError.hint}`);
        relationFailures++;
      } else {
        relationsCreated++;
      }
    }

    // Rate limit between batches
    if (i + SYNC_BATCH_SIZE < keptCredits.length) {
      await sleep(SYNC_RATE_LIMIT_MS, signal);
    }
  }

  // ── Validation ──
  // A celebrity is only marked completed once every title write and every
  // relationship write succeeded. Any silent failure fails the whole person.
  if (resolutionFailures > 0 || relationFailures > 0) {
    const reasons: string[] = [];
    if (resolutionFailures > 0) {
      reasons.push(`${resolutionFailures} title(s) could not be inserted or matched`);
    }
    if (relationFailures > 0) {
      reasons.push(`${relationFailures} person_titles relation(s) failed to insert`);
    }
    throw new Error(reasons.join("; "));
  }

  throwIfAborted(signal);

  // ── Mark completed ONLY NOW — after all database writes are verified ──
  syncLog("Database inserts successful");
  await setPersonSyncStatus(supabase, person, "completed");
  syncLog("Marked completed");

  syncLog(`Inserted titles: ${newTitles}`);
  syncLog(`Existing titles: ${existingTitles}`);
  syncLog(`Relations created: ${relationsCreated}`);

  return {
    newTitles,
    existingTitles,
    relationsCreated,
    filterStats,
    tmdbPersonId: person.tmdb_person_id,
    titlesFound: keptCredits.length,
    moviesInserted,
    tvInserted,
    resolutionFailures,
    relationFailures,
  };
}

// ── TMDb ID lookup ─────────────────────────────────────────────────────────

/**
 * Look up TMDb person IDs for all people in the DB who don't have one yet.
 * Searches TMDb by name, updates the people table with tmdb_person_id and profile_path.
 * Returns the number of people newly linked.
 * Supports graceful shutdown: Ctrl+C finishes the current DB operation and stops.
 */
export async function lookupTmdbIds(
  onProgress?: (progress: SyncProgress) => void
): Promise<{ linked: number; failed: number; skipped: number }> {
  const supabase = createAdminClient();
  syncAbortController = new AbortController();
  const signal = syncAbortController.signal;
  shutdownRequested = false;
  registerShutdownHandlers();

  syncLog("");
  syncLog("==================================================");
  syncLog("TMDb ID Lookup — Linking people to TMDb profiles");
  syncLog("==================================================");

  let linked = 0;
  let failed = 0;
  const skipped = 0;

  try {
    // Fetch all people without tmdb_person_id
    const { data: unlinked, error: fetchError } = await supabase
      .from("people")
      .select("id, name")
      .is("tmdb_person_id", null)
      .order("name");

    if (fetchError || !unlinked) {
      syncErr(`Failed to fetch unlinked people: ${fetchError?.message ?? "No data"}`);
      return { linked: 0, failed: 0, skipped: 0 };
    }

    syncLog(`People without TMDb ID: ${unlinked.length}`);

    if (unlinked.length === 0) {
      syncLog("All people already have TMDb IDs. Nothing to do.");
      return { linked: 0, failed: 0, skipped: 0 };
    }

    for (let idx = 0; idx < unlinked.length; idx++) {
      if (signal.aborted) {
        syncLog("");
        syncLog("TMDb ID LOOKUP CANCELLED");
        syncLog(`Linked: ${linked}`);
        syncLog(`Failed: ${failed}`);
        syncLog(`Skipped (not processed): ${unlinked.length - idx}`);
        return { linked, failed, skipped: unlinked.length - idx };
      }

      const person = unlinked[idx];
      const personRun = createPersonRun(signal, SYNC_PERSON_TIMEOUT_MS);

      try {
        const searchResult = await withTimeout(
          tmdb.searchPerson(person.name, 1, personRun.signal),
          SYNC_PERSON_TIMEOUT_MS,
          `TMDb ID lookup for "${person.name}"`
        );
        const acting = searchResult.results.filter(
          (r) => r.known_for_department === "Acting"
        );

        if (acting.length === 0) {
          syncLog(`[${idx + 1}/${unlinked.length}] ${person.name} — no TMDb match`);
          failed++;
          continue;
        }

        // Pick the best match (first result, sorted by popularity)
        const best = acting[0]!;

        // Update the person record
        const { error: updateError } = await supabase
          .from("people")
          .update({
            tmdb_person_id: best.id,
            profile_path: best.profile_path,
            known_for_department: best.known_for_department,
          })
          .eq("id", person.id);

        if (updateError) {
          syncErr(`[${idx + 1}/${unlinked.length}] ${person.name} — DB update error: ${updateError.message}`);
          failed++;
          continue;
        }

        linked++;
        syncLog(`[${idx + 1}/${unlinked.length}] ${person.name} → TMDb ID ${best.id} (${best.name})`);
      } catch (err) {
        if (personRun.timedOut()) {
          syncErr(`[${idx + 1}/${unlinked.length}] ${person.name} — TIMED OUT after ${SYNC_PERSON_TIMEOUT_MS / 1000}s`);
        } else {
          syncErr(`[${idx + 1}/${unlinked.length}] ${person.name} — FAILED`);
          if (err instanceof Error) {
            syncErr(`  error.name:    ${err.name}`);
            syncErr(`  error.message: ${err.message}`);
            if (err.stack) {
              syncErr(`  error.stack:\n${err.stack}`);
            }
            if (err.cause) {
              if (err.cause instanceof Error) {
                syncErr(`  error.cause.name:    ${err.cause.name}`);
                syncErr(`  error.cause.message: ${err.cause.message}`);
                if (err.cause.stack) syncErr(`  error.cause.stack:\n${err.cause.stack}`);
              } else {
                syncErr(`  error.cause: ${JSON.stringify(err.cause, null, 2)}`);
              }
            }
            const errCode = (err as NodeJS.ErrnoException).code;
            if (errCode) {
              syncErr(`  error.code:   ${errCode}`);
            }
          } else {
            syncErr(`  thrown value:  ${JSON.stringify(err, null, 2)}`);
          }
        }
        failed++;
      } finally {
        personRun.done();
      }

      // Rate limit: 250ms between lookups
      if (idx < unlinked.length - 1) {
        await sleep(SYNC_RATE_LIMIT_MS, signal);
      }
    }

    syncLog("");
    syncLog("==================================================");
    syncLog("TMDb ID Lookup Complete");
    syncLog(`Linked: ${linked}`);
    syncLog(`Failed: ${failed}`);
    syncLog("==================================================");

    return { linked, failed, skipped };
  } finally {
    syncAbortController = null;
    unregisterShutdownHandlers();
  }
}

// ── Full sync ──────────────────────────────────────────────────────────────

/**
 * Full sync: iterate over all eligible people, fetch their credits, and upsert.
 * Logs everything to the server terminal.
 * Uses AbortController for cancellation.
 * Supports graceful shutdown and resume from a progress checkpoint.
 *
 * Normal mode only syncs people who are not `completed` — i.e. `pending` /
 * `syncing` / `failed` (or with no status yet). Completed celebrities are
 * always skipped in normal mode.
 * Force mode reprocesses everyone, ignoring sync_status entirely.
 */
export async function syncAllCredits(
  onProgress?: (progress: SyncProgress) => void,
  force = false
): Promise<SyncProgress> {
  const supabase = createAdminClient();
  syncAbortController = new AbortController();
  const signal = syncAbortController.signal;
  const startedAt = Date.now();

  currentProgress = {
    totalPeople: 0,
    processedPeople: 0,
    totalTitles: 0,
    newTitles: 0,
    existingTitles: 0,
    updatedTitles: 0,
    personTitlesCreated: 0,
    succeeded: 0,
    failed: 0,
    skippedCompleted: 0,
    errors: [],
    currentPerson: "",
    status: "running",
  };

  try {
    if (shutdownRequested) {
      syncLog("");
      syncLog("Full sync skipped — a graceful shutdown was already requested.");
      currentProgress.status = "cancelled";
      onProgress?.(currentProgress);
      return currentProgress;
    }
    shutdownRequested = false;
    registerShutdownHandlers();

    // ── Pre-flight counts ──
    const { count: totalCount, error: totalCountError } = await supabase
      .from("people")
      .select("*", { count: "exact", head: true });

    const { count: completedCount, error: completedCountError } = await supabase
      .from("people")
      .select("*", { count: "exact", head: true })
      .eq("sync_status", "completed");

    const { count: failedCount, error: failedCountError } = await supabase
      .from("people")
      .select("*", { count: "exact", head: true })
      .eq("sync_status", "failed");

    const countError = totalCountError ?? completedCountError ?? failedCountError;
    if (countError) {
      syncErr(`Pre-flight count failed: ${countError.message}`);
    }

    const pendingCount =
      totalCount != null && completedCount != null && failedCount != null
        ? Math.max(0, totalCount - completedCount - failedCount)
        : null;

    // ── Fetch all people that are syncable (have a TMDb ID) ──
    const { data: allPeople, error: fetchError } = await supabase
      .from("people")
      .select("id, tmdb_person_id, name, last_synced, sync_status, sync_error")
      .not("tmdb_person_id", "is", null)
      .order("name");

    if (fetchError) {
      syncErr(`QUERY ERROR: ${fetchError.message}`);
      syncErr(`Error code: ${fetchError.code}`);
      syncErr(`Error details: ${fetchError.details}`);
      syncErr(`Error hint: ${fetchError.hint}`);
    }

    if (fetchError || !allPeople) {
      const msg = `Failed to fetch people: ${fetchError?.message ?? "No data returned"}`;
      syncErr(msg);
      currentProgress.status = "error";
      currentProgress.errors.push(msg);
      return currentProgress;
    }

    // ── Eligibility ──
    // Force: reprocess everything. Normal: only sync people who are not
    // marked `completed` (i.e. pending / syncing / failed / legacy NULL).
    // Completed celebrities are always skipped in normal mode.
    const stale = allPeople.filter((p) => {
      if (force) return true;
      return p.sync_status !== "completed";
    });

    const skippedCount = allPeople.length - stale.length;

    // Resume: skip celebrities already completed in a previous run
    // (ignored entirely in force mode — a force sync starts fresh).
    if (force) {
      clearSyncCheckpoint();
    }
    const completedIds = force ? new Set<string>() : loadSyncCheckpoint();
    const peopleToSync = stale.filter((p) => !completedIds.has(p.id));
    const resumedCount = stale.length - peopleToSync.length;

    // Banner
    syncLog("");
    syncLog("==================================================");
    syncLog(force ? "TMDb Force Sync Started" : "TMDb Full Sync Started");
    syncLog(`Total celebrities in database: ${totalCount ?? "?"}`);
    syncLog(`Previously completed: ${completedCount ?? "?"}`);
    syncLog(`Pending sync: ${pendingCount ?? "?"}`);
    syncLog(`Failed retries: ${failedCount ?? "?"}`);
    if (skippedCount > 0) {
      syncLog(`Skipped (completed, normal sync): ${skippedCount}`);
    }
    if (resumedCount > 0 && !force) {
      syncLog(`Resumed (already completed, skipped): ${resumedCount}`);
    }
    syncLog(`Celebrities to sync: ${peopleToSync.length}`);
    syncLog(`Started at: ${new Date().toISOString()}`);
    syncLog("==================================================");

    currentProgress.totalPeople = peopleToSync.length;
    currentProgress.skippedCompleted = skippedCount;
    onProgress?.(currentProgress);

    for (let idx = 0; idx < peopleToSync.length; idx++) {
      if (signal.aborted) {
        syncLog("");
        syncLog("SYNC CANCELLED BY USER");
        currentProgress.status = "cancelled";
        return currentProgress;
      }

      const person = peopleToSync[idx];
      currentProgress.currentPerson = person.name;

      syncLog("");
      syncLog(`[${idx + 1}/${peopleToSync.length}] ${person.name}`);

      onProgress?.(currentProgress);

      const personRun = createPersonRun(signal, SYNC_PERSON_TIMEOUT_MS);

      try {
        const result = await withTimeout(
          syncSinglePersonCredits(person.id, personRun.signal),
          SYNC_PERSON_TIMEOUT_MS,
          `Celebrity "${person.name}"`
        );

        currentProgress.newTitles += result.newTitles;
        currentProgress.existingTitles = (currentProgress.existingTitles ?? 0) + result.existingTitles;
        currentProgress.personTitlesCreated += result.relationsCreated;
        currentProgress.moviesInserted = (currentProgress.moviesInserted ?? 0) + result.moviesInserted;
        currentProgress.tvInserted = (currentProgress.tvInserted ?? 0) + result.tvInserted;
        currentProgress.succeeded++;

        completedIds.add(person.id);
        saveSyncCheckpoint(completedIds);
      } catch (err) {
        if (signal.aborted) {
          syncLog("");
          syncLog(`Sync cancelled while processing ${person.name} — stopping gracefully.`);
          currentProgress.processedPeople++;
          currentProgress.status = "cancelled";
          onProgress?.(currentProgress);
          return currentProgress;
        }

        let errMsg = err instanceof Error ? err.message : String(err);
        if (personRun.timedOut()) {
          errMsg = `Timed out after ${SYNC_PERSON_TIMEOUT_MS / 1000}s (max processing time)`;
        }
        const errStack = err instanceof Error ? err.stack : "";

        syncErr("");
        syncErr(`FAILED ${person.name}`);
        syncErr("Reason:");
        syncErr(errMsg);
        syncErr(`  Person ID (DB): ${person.id}`);
        syncErr(`  TMDb Person ID: ${person.tmdb_person_id ?? "N/A"}`);
        if (errStack) {
          syncErr(`  Stack trace:\n${errStack}`);
        }
        syncErr("---");

        currentProgress.errors.push(`${person.name}: ${errMsg}`);
        currentProgress.failed++;
      } finally {
        personRun.done();
      }

      currentProgress.processedPeople++;
      onProgress?.(currentProgress);

      syncLog(`${currentProgress.processedPeople}/${currentProgress.totalPeople} completed — ${currentProgress.failed} failed`);

      // Rate limit between people
      if (idx < peopleToSync.length - 1) {
        await sleep(SYNC_RATE_LIMIT_MS, signal);
      }
    }

    // Final summary
    const totalElapsed = Date.now() - startedAt;
    syncLog("");
    syncLog("==================================================");
    syncLog("SYNC COMPLETE");
    syncLog("");
    syncLog(`Celebrities processed: ${currentProgress.processedPeople}`);
    syncLog(`Completed: ${currentProgress.succeeded}`);
    syncLog(`Failed: ${currentProgress.failed}`);
    syncLog(`Skipped: ${skippedCount}`);
    syncLog("");
    syncLog(`Inserted titles: ${currentProgress.newTitles}`);
    syncLog(`Existing titles: ${currentProgress.existingTitles ?? 0}`);
    syncLog(`Movies inserted: ${currentProgress.moviesInserted ?? 0}`);
    syncLog(`TV inserted: ${currentProgress.tvInserted ?? 0}`);
    syncLog(`Relations created: ${currentProgress.personTitlesCreated}`);
    syncLog(`Errors: ${currentProgress.errors.length}`);
    syncLog("");
    syncLog(`Duration: ${formatDuration(totalElapsed)}`);
    syncLog("==================================================");

    if (currentProgress.failed === 0) {
      clearSyncCheckpoint();
    }

    currentProgress.status = "completed";
    onProgress?.(currentProgress);
    return currentProgress;
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      syncLog("");
      syncLog("SYNC CANCELLED");
      currentProgress.status = "cancelled";
    } else {
      const errMsg = err instanceof Error ? err.message : String(err);
      const errStack = err instanceof Error ? err.stack : "";
      syncErr("");
      syncErr("SYNC FATAL ERROR");
      syncErr(`Error: ${errMsg}`);
      if (errStack) syncErr(`Stack trace:\n${errStack}`);
      currentProgress.status = "error";
      currentProgress.errors.push(errMsg);
    }
    return currentProgress;
  } finally {
    syncAbortController = null;
    unregisterShutdownHandlers();
  }
}

// ── Retry failed sync ──────────────────────────────────────────────────────

/**
 * Retry syncing only people who previously failed
 * (sync_status = 'failed', or legacy rows with no status yet).
 * Same logging pattern as syncAllCredits.
 * Supports graceful shutdown and resume from a progress checkpoint.
 */
export async function retryFailedSync(
  onProgress?: (progress: SyncProgress) => void
): Promise<SyncProgress> {
  const supabase = createAdminClient();
  syncAbortController = new AbortController();
  const signal = syncAbortController.signal;
  const startedAt = Date.now();

  currentProgress = {
    totalPeople: 0,
    processedPeople: 0,
    totalTitles: 0,
    newTitles: 0,
    existingTitles: 0,
    updatedTitles: 0,
    personTitlesCreated: 0,
    succeeded: 0,
    failed: 0,
    skippedCompleted: 0,
    errors: [],
    currentPerson: "",
    status: "running",
  };

  try {
    if (shutdownRequested) {
      syncLog("");
      syncLog("Retry sync skipped — a graceful shutdown was already requested.");
      currentProgress.status = "cancelled";
      onProgress?.(currentProgress);
      return currentProgress;
    }
    shutdownRequested = false;
    registerShutdownHandlers();

    // ── Pre-flight counts ──
    const { count: totalCount, error: totalCountError } = await supabase
      .from("people")
      .select("*", { count: "exact", head: true });

    const { count: failedCount, error: failedCountError } = await supabase
      .from("people")
      .select("*", { count: "exact", head: true })
      .eq("sync_status", "failed");

    const countError = totalCountError ?? failedCountError;
    if (countError) {
      syncErr(`Pre-flight count failed: ${countError.message}`);
    }

    syncLog(`People: total=${totalCount ?? "?"} failed=${failedCount ?? "?"}`);

    // Retry targets: people with a TMDb ID whose sync failed previously
    const { data: people, error: fetchError } = await supabase
      .from("people")
      .select("id, tmdb_person_id, name, last_synced, sync_status, sync_error")
      .not("tmdb_person_id", "is", null)
      .order("name");

    if (fetchError || !people) {
      const msg = `Failed to fetch people: ${fetchError?.message ?? "No data returned"}`;
      syncErr(msg);
      currentProgress.status = "error";
      currentProgress.errors.push(msg);
      return currentProgress;
    }

    const failedPeople = (people ?? []).filter(
      (p) => p.sync_status === "failed" || p.sync_status == null
    );

    // Resume: skip celebrities already completed in a previous run
    const completedIds = loadSyncCheckpoint();
    const peopleToSync = failedPeople.filter((p) => !completedIds.has(p.id));
    const resumedCount = failedPeople.length - peopleToSync.length;

    syncLog("");
    syncLog("==================================================");
    syncLog("TMDb Retry Failed Sync Started");
    syncLog(`Total celebrities in database: ${totalCount ?? "?"}`);
    syncLog(`Failed retries: ${failedCount ?? "?"}`);
    syncLog(`Celebrities to retry: ${peopleToSync.length}`);
    if (resumedCount > 0) {
      syncLog(`Resumed (already completed, skipped): ${resumedCount}`);
    }
    syncLog(`Started at: ${new Date().toISOString()}`);
    syncLog("==================================================");

    currentProgress.totalPeople = peopleToSync.length;
    onProgress?.(currentProgress);

    for (let idx = 0; idx < peopleToSync.length; idx++) {
      if (signal.aborted) {
        syncLog("");
        syncLog("SYNC CANCELLED BY USER");
        currentProgress.status = "cancelled";
        return currentProgress;
      }

      const person = peopleToSync[idx];
      currentProgress.currentPerson = person.name;

      syncLog("");
      syncLog(`[${idx + 1}/${peopleToSync.length}] ${person.name}`);

      onProgress?.(currentProgress);

      const personRun = createPersonRun(signal, SYNC_PERSON_TIMEOUT_MS);

      try {
        const result = await withTimeout(
          syncSinglePersonCredits(person.id, personRun.signal),
          SYNC_PERSON_TIMEOUT_MS,
          `Celebrity "${person.name}"`
        );

        currentProgress.newTitles += result.newTitles;
        currentProgress.existingTitles = (currentProgress.existingTitles ?? 0) + result.existingTitles;
        currentProgress.personTitlesCreated += result.relationsCreated;
        currentProgress.moviesInserted = (currentProgress.moviesInserted ?? 0) + result.moviesInserted;
        currentProgress.tvInserted = (currentProgress.tvInserted ?? 0) + result.tvInserted;
        currentProgress.succeeded++;

        completedIds.add(person.id);
        saveSyncCheckpoint(completedIds);
      } catch (err) {
        if (signal.aborted) {
          syncLog("");
          syncLog(`Sync cancelled while processing ${person.name} — stopping gracefully.`);
          currentProgress.processedPeople++;
          currentProgress.status = "cancelled";
          onProgress?.(currentProgress);
          return currentProgress;
        }

        let errMsg = err instanceof Error ? err.message : String(err);
        if (personRun.timedOut()) {
          errMsg = `Timed out after ${SYNC_PERSON_TIMEOUT_MS / 1000}s (max processing time)`;
        }
        const errStack = err instanceof Error ? err.stack : "";

        syncErr("");
        syncErr(`FAILED ${person.name}`);
        syncErr("Reason:");
        syncErr(errMsg);
        syncErr(`  Person ID (DB): ${person.id}`);
        syncErr(`  TMDb Person ID: ${person.tmdb_person_id ?? "N/A"}`);
        if (errStack) {
          syncErr(`  Stack trace:\n${errStack}`);
        }
        syncErr("---");

        currentProgress.errors.push(`${person.name}: ${errMsg}`);
        currentProgress.failed++;
      } finally {
        personRun.done();
      }

      currentProgress.processedPeople++;
      onProgress?.(currentProgress);

      syncLog(`${currentProgress.processedPeople}/${currentProgress.totalPeople} completed — ${currentProgress.failed} failed`);

      if (idx < peopleToSync.length - 1) {
        await sleep(SYNC_RATE_LIMIT_MS, signal);
      }
    }

    // Final summary
    const totalElapsed = Date.now() - startedAt;
    syncLog("");
    syncLog("==================================================");
    syncLog("RETRY SYNC COMPLETE");
    syncLog("");
    syncLog(`Celebrities processed: ${currentProgress.processedPeople}`);
    syncLog(`Completed: ${currentProgress.succeeded}`);
    syncLog(`Failed: ${currentProgress.failed}`);
    syncLog("");
    syncLog(`Inserted titles: ${currentProgress.newTitles}`);
    syncLog(`Existing titles: ${currentProgress.existingTitles ?? 0}`);
    syncLog(`Movies inserted: ${currentProgress.moviesInserted ?? 0}`);
    syncLog(`TV inserted: ${currentProgress.tvInserted ?? 0}`);
    syncLog(`Relations created: ${currentProgress.personTitlesCreated}`);
    syncLog(`Errors: ${currentProgress.errors.length}`);
    syncLog("");
    syncLog(`Duration: ${formatDuration(totalElapsed)}`);
    syncLog("==================================================");

    if (currentProgress.failed === 0) {
      clearSyncCheckpoint();
    }

    currentProgress.status = "completed";
    onProgress?.(currentProgress);
    return currentProgress;
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      syncLog("");
      syncLog("SYNC CANCELLED");
      currentProgress.status = "cancelled";
    } else {
      const errMsg = err instanceof Error ? err.message : String(err);
      const errStack = err instanceof Error ? err.stack : "";
      syncErr("");
      syncErr("RETRY SYNC FATAL ERROR");
      syncErr(`Error: ${errMsg}`);
      if (errStack) syncErr(`Stack trace:\n${errStack}`);
      currentProgress.status = "error";
      currentProgress.errors.push(errMsg);
    }
    return currentProgress;
  } finally {
    syncAbortController = null;
    unregisterShutdownHandlers();
  }
}
