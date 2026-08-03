"use server";

import { createAdminClient } from "@/lib/supabase/admin";
import type { Gender, Industry } from "@/types/database";
import {
  syncAllCredits,
  retryFailedSync,
  lookupTmdbIds,
  getSyncProgress,
  abortSync,
} from "@/lib/tmdb";
import type { SyncProgress } from "@/lib/tmdb";

// ── CSV Parsing ────────────────────────────────────────────────────────────

interface CsvRow {
  name: string;
  gender: string;
  industry: string;
}

/**
 * Parse a CSV string into structured rows.
 * Accepts headers: `actor_name` or `name`, `gender`, `industry`.
 */
function parseCsv(content: string): CsvRow[] {
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) return [];

  const header = lines[0].toLowerCase().split(",").map((h) => h.trim());
  const nameIdx = header.indexOf("actor_name") !== -1 ? header.indexOf("actor_name") : header.indexOf("name");
  const genderIdx = header.indexOf("gender");
  const industryIdx = header.indexOf("industry");

  if (nameIdx === -1 || genderIdx === -1 || industryIdx === -1) {
    throw new Error(
      `CSV must have columns: name (or actor_name), gender, industry. Found: ${header.join(", ")}`
    );
  }

  return lines.slice(1).map((line) => {
    // Handle quoted fields (e.g., names with commas)
    const fields = parseCsvLine(line);
    return {
      name: (fields[nameIdx] ?? "").trim(),
      gender: (fields[genderIdx] ?? "").trim(),
      industry: (fields[industryIdx] ?? "").trim(),
    };
  });
}

/** Parse a single CSV line, handling quoted fields. */
function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ",") {
        fields.push(current);
        current = "";
      } else {
        current += ch;
      }
    }
  }
  fields.push(current);
  return fields;
}

// ── Normalization ──────────────────────────────────────────────────────────

function normalizeGender(raw: string): Gender {
  const lower = raw.toLowerCase();
  if (lower === "male" || lower === "man" || lower === "m") return "male";
  if (lower === "female" || lower === "woman" || lower === "f") return "female";
  return "other";
}

function normalizeIndustry(raw: string): Industry {
  const lower = raw.toLowerCase();
  if (lower.includes("bollywood") || lower.includes("indian")) return "bollywood";
  if (lower.includes("hollywood") || lower.includes("american")) return "hollywood";
  return "other";
}

// ── Import Result ──────────────────────────────────────────────────────────

export interface ImportResult {
  totalRows: number;
  imported: number;
  duplicatesSkipped: number;
  errors: string[];
}

/**
 * Server action: import celebrities from CSV content into the people table.
 * Deduplicates by name (case-insensitive). Skips rows that already exist.
 */
export async function importCelebrities(
  csvContent: string
): Promise<ImportResult> {
  const result: ImportResult = {
    totalRows: 0,
    imported: 0,
    duplicatesSkipped: 0,
    errors: [],
  };

  let rows: CsvRow[];
  try {
    rows = parseCsv(csvContent);
  } catch (err) {
    result.errors.push(err instanceof Error ? err.message : "Failed to parse CSV");
    return result;
  }

  result.totalRows = rows.length;
  if (rows.length === 0) return result;

  const supabase = createAdminClient();

  // Fetch existing names (case-insensitive) to detect duplicates
  const { data: existingPeople } = await supabase
    .from("people")
    .select("name");

  const existingNames = new Set(
    (existingPeople ?? []).map((p) => p.name.toLowerCase())
  );

  // Filter valid rows and check for in-CSV duplicates
  const seenInCsv = new Set<string>();
  const toInsert: {
    name: string;
    gender: Gender;
    industry: Industry;
    known_for_department: string;
  }[] = [];

  for (const row of rows) {
    // Validate required fields
    if (!row.name || !row.gender) {
      result.errors.push(`Skipping row: missing name or gender (got "${row.name}", "${row.gender}")`);
      continue;
    }

    const gender = normalizeGender(row.gender);
    const industry = normalizeIndustry(row.industry || "other");
    const nameKey = row.name.toLowerCase();

    // Skip DB duplicates
    if (existingNames.has(nameKey)) {
      result.duplicatesSkipped++;
      continue;
    }

    // Skip in-CSV duplicates
    if (seenInCsv.has(nameKey)) {
      result.duplicatesSkipped++;
      continue;
    }
    seenInCsv.add(nameKey);

    toInsert.push({
      name: row.name,
      gender,
      industry,
      known_for_department: "Acting",
    });
  }

  // Batch insert (500 at a time)
  const BATCH_SIZE = 500;
  for (let i = 0; i < toInsert.length; i += BATCH_SIZE) {
    const batch = toInsert.slice(i, i + BATCH_SIZE);
    const { error } = await supabase
      .from("people")
      .insert(batch);

    if (error) {
      result.errors.push(`Batch insert error: ${error.message}`);
    } else {
      result.imported += batch.length;
    }
  }

  return result;
}

// ── Admin Stats ────────────────────────────────────────────────────────────

export interface AdminStats {
  totalCelebrities: number;
  bollywoodActors: number;
  bollywoodActresses: number;
  hollywoodActors: number;
  hollywoodActresses: number;
  unsyncedProfiles: number;
  syncedProfiles: number;
  totalTitles: number;
  totalPersonTitles: number;
}

/**
 * Server action: fetch admin dashboard statistics.
 */
export async function getAdminStats(): Promise<AdminStats> {
  const supabase = createAdminClient();

  const { data: people } = await supabase
    .from("people")
    .select("gender, industry, tmdb_person_id");

  const { count: titleCount } = await supabase
    .from("titles")
    .select("*", { count: "exact", head: true });

  const { count: ptCount } = await supabase
    .from("person_titles")
    .select("*", { count: "exact", head: true });

  const rows = people ?? [];

  return {
    totalCelebrities: rows.length,
    bollywoodActors: rows.filter(
      (p) => p.industry === "bollywood" && p.gender === "male"
    ).length,
    bollywoodActresses: rows.filter(
      (p) => p.industry === "bollywood" && p.gender === "female"
    ).length,
    hollywoodActors: rows.filter(
      (p) => p.industry === "hollywood" && p.gender === "male"
    ).length,
    hollywoodActresses: rows.filter(
      (p) => p.industry === "hollywood" && p.gender === "female"
    ).length,
    unsyncedProfiles: rows.filter((p) => !p.tmdb_person_id).length,
    syncedProfiles: rows.filter((p) => !!p.tmdb_person_id).length,
    totalTitles: titleCount ?? 0,
    totalPersonTitles: ptCount ?? 0,
  };
}

// ── TMDb Sync Actions ─────────────────────────────────────────────────────

/**
 * Server action: start a full sync of all people's credits from TMDb → local DB.
 * This is a long-running operation — polls progress via getSyncStatus().
 * Errors are logged server-side, never swallowed.
 *
 * @param force When true, reprocesses every celebrity (including completed
 *   ones). When false (default), only syncs people whose status is
 *   `pending`, `syncing`, or `failed` — completed ones are always skipped.
 */
export async function startFullSync(force = false): Promise<{ started: boolean; error?: string }> {
  const progress = getSyncProgress();
  if (progress.status === "running") {
    console.error("[SYNC] startFullSync rejected: sync already in progress");
    return { started: false, error: "Sync already in progress" };
  }

  // Fire and forget — the sync runs in background on the server
  // All logging happens inside syncAllCredits via syncLog/syncErr
  (async () => {
    // Step 1: Look up TMDb IDs for people who don't have one yet.
    // A lookup crash must not block the credit sync below.
    try {
      await lookupTmdbIds();
    } catch (err) {
      console.error("[SYNC] TMDb ID lookup crashed — continuing with credit sync:");
      console.error("[SYNC] Error:", err instanceof Error ? err.message : String(err));
    }

    // Step 2: Sync credits for all people with TMDb IDs
    await syncAllCredits(undefined, force);
  })().catch((err) => {
    console.error("[SYNC] startFullSync background task crashed:");
    console.error("[SYNC] Error:", err instanceof Error ? err.message : String(err));
    if (err instanceof Error && err.stack) {
      console.error("[SYNC] Stack trace:\n" + err.stack);
    }
  });
  return { started: true };
}

/**
 * Server action: get current sync progress.
 */
export async function getSyncStatus(): Promise<SyncProgress> {
  return getSyncProgress();
}

/**
 * Server action: cancel a running sync.
 */
export async function cancelSyncAction(): Promise<{ cancelled: boolean }> {
  abortSync();
  return { cancelled: true };
}

/**
 * Server action: retry syncing only people who failed previously.
 * Errors are logged server-side, never swallowed.
 */
export async function retryFailed(): Promise<{ started: boolean; error?: string }> {
  const progress = getSyncProgress();
  if (progress.status === "running") {
    console.error("[SYNC] retryFailed rejected: sync already in progress");
    return { started: false, error: "Sync already in progress" };
  }

  // Fire and forget — all logging happens inside retryFailedSync
  (async () => {
    // Step 1: Look up TMDb IDs for people who don't have one yet.
    // A lookup crash must not block the retry sync below.
    try {
      await lookupTmdbIds();
    } catch (err) {
      console.error("[SYNC] TMDb ID lookup crashed — continuing with retry sync:");
      console.error("[SYNC] Error:", err instanceof Error ? err.message : String(err));
    }

    // Step 2: Retry syncing people who failed
    await retryFailedSync();
  })().catch((err) => {
    console.error("[SYNC] retryFailed background task crashed:");
    console.error("[SYNC] Error:", err instanceof Error ? err.message : String(err));
    if (err instanceof Error && err.stack) {
      console.error("[SYNC] Stack trace:\n" + err.stack);
    }
  });
  return { started: true };
}

// ── Sync Status Recovery ───────────────────────────────────────────────────

export interface ResetSuspiciousResult {
  reset: number;
  names: string[];
}

/**
 * Server action: reset suspicious sync records.
 *
 * A celebrity marked `completed` must have at least one person_titles row.
 * If it has none, its title/relationship writes must have failed while the
 * old sync still stamped last_synced — so it is reset to `pending` (with
 * sync_error cleared and last_synced set to NULL) and will be re-synced.
 *
 * Detection is data-driven (no hardcoded names) and safe to run repeatedly.
 */
export async function resetSuspiciousSyncs(): Promise<ResetSuspiciousResult> {
  const supabase = createAdminClient();

  const { data: completedPeople, error: peopleError } = await supabase
    .from("people")
    .select("id, name")
    .eq("sync_status", "completed");

  if (peopleError) {
    throw new Error(`Failed to fetch completed people: ${peopleError.message}`);
  }

  const { data: relationRows, error: relError } = await supabase
    .from("person_titles")
    .select("person_id");

  if (relError) {
    throw new Error(`Failed to fetch person_titles: ${relError.message}`);
  }

  const peopleWithRelations = new Set(
    (relationRows ?? []).map((r) => r.person_id).filter((id): id is string => typeof id === "string")
  );

  const suspicious = (completedPeople ?? []).filter((p) => !peopleWithRelations.has(p.id));

  const names: string[] = [];
  for (const person of suspicious) {
    const { error: updateError } = await supabase
      .from("people")
      .update({ sync_status: "pending", sync_error: null, last_synced: null })
      .eq("id", person.id);

    if (updateError) {
      console.error(`[SYNC] Failed to reset "${person.name}": ${updateError.message}`);
      continue;
    }
    names.push(person.name);
  }

  return { reset: names.length, names };
}
