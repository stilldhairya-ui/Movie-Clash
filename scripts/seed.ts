/**
 * Movie Clash — Database Seed Script
 *
 * Reads CSV files from data/ and upserts them into Supabase:
 *   1. people.csv        → people table
 *   2. titles.csv        → titles table
 *   3. person_titles.csv → person_titles junction table
 *
 * Usage:
 *   npm run db:seed                        # uses env vars from .env.local
 *   SUPABASE_URL=... SUPABASE_KEY=... npm run db:seed
 *
 * The script uses ON CONFLICT DO NOTHING so it is safe to run repeatedly.
 */

import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database, Gender, Industry } from "../src/types/database";
import { normalizeTitle } from "../src/lib/normalize";

// ── Config ──────────────────────────────────────────────────────────────────

const BATCH_SIZE = 500;
const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = resolve(__dirname, "..", "data");

const SUPABASE_URL =
  process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "";

// ── CSV Parser ──────────────────────────────────────────────────────────────

interface CsvRow {
  [header: string]: string;
}

function parseCsv(text: string): CsvRow[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
  if (lines.length === 0) return [];

  const headers = lines[0]!.split(",").map((h) => h.trim());

  return lines.slice(1).map((line) => {
    const values = line.split(",").map((v) => v.trim());
    const row: CsvRow = {};
    for (let i = 0; i < headers.length; i++) {
      row[headers[i]!] = values[i] ?? "";
    }
    return row;
  });
}

function loadCsv(filename: string): CsvRow[] {
  const path = resolve(DATA_DIR, filename);
  console.log(`  Reading ${path}`);
  const text = readFileSync(path, "utf-8");
  return parseCsv(text);
}

// ── Batch Helpers ───────────────────────────────────────────────────────────

function chunk<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size));
  }
  return chunks;
}

// ── Logging ─────────────────────────────────────────────────────────────────

function log(emoji: string, msg: string) {
  console.log(`  ${emoji}  ${msg}`);
}

function logBatch(emoji: string, label: string, index: number, total: number, inserted: number) {
  const pct = Math.round(((index + 1) / total) * 100);
  log(emoji, `${label}: batch ${index + 1}/${total} — inserted ${inserted} rows (${pct}%)`);
}

// ── People ──────────────────────────────────────────────────────────────────

interface PersonRow {
  name: string;
  gender: Gender;
  industry: Industry;
  image_url: string | null;
}

async function seedPeople(
  client: SupabaseClient<Database>
): Promise<Map<string, string>> {
  console.log("\n── Seeding people ──");

  const rows = loadCsv("people.csv");
  const people: PersonRow[] = rows
    .map((r) => ({
      name: r.name,
      gender: (r.gender as Gender) || "other",
      industry: (r.industry as Industry) || "other",
      image_url: r.image_url || null,
    }))
    .filter((r) => r.name && r.gender && r.industry);

  log("📋", `Loaded ${people.length} people from CSV`);

  const batches = chunk(people, BATCH_SIZE);
  let insertedTotal = 0;
  let skippedTotal = 0;

  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i]!;
    const { data, error } = await client
      .from("people")
      .upsert(batch, { onConflict: "name,industry", ignoreDuplicates: true })
      .select("id, name, industry");

    if (error) {
      log("❌", `Batch ${i + 1} error: ${error.message}`);
      continue;
    }

    const inserted = data?.length ?? 0;
    insertedTotal += inserted;
    skippedTotal += batch.length - inserted;
    logBatch("✅", "People", i, batches.length, inserted);
  }

  log("📊", `People complete: ${insertedTotal} inserted, ${skippedTotal} skipped (duplicates)`);
  log("🔍", "Fetching all people for ID lookup...");

  const { data: allPeople, error: fetchError } = await client
    .from("people")
    .select("id, name, industry");

  if (fetchError) {
    log("❌", `Failed to fetch people: ${fetchError.message}`);
    return new Map();
  }

  const idMap = new Map<string, string>();
  for (const p of allPeople ?? []) {
    idMap.set(`${p.name}::${p.industry}`, p.id);
  }
  log("✅", `Indexed ${idMap.size} people for ID resolution`);
  return idMap;
}

// ── Titles ──────────────────────────────────────────────────────────────────

interface TitleRow {
  title: string;
  normalized_title: string;
  release_year: number | null;
}

async function seedTitles(
  client: SupabaseClient<Database>
): Promise<Map<string, string>> {
  console.log("\n── Seeding titles ──");

  const rows = loadCsv("titles.csv");
  const titles: TitleRow[] = rows
    .map((r) => ({
      title: r.title,
      normalized_title: normalizeTitle(r.title),
      release_year: r.release_year ? parseInt(r.release_year, 10) : null,
    }))
    .filter((r) => r.title);

  log("📋", `Loaded ${titles.length} titles from CSV`);

  const batches = chunk(titles, BATCH_SIZE);
  let insertedTotal = 0;
  let skippedTotal = 0;

  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i]!;
    const { data, error } = await client
      .from("titles")
      .upsert(batch, { onConflict: "normalized_title,release_year", ignoreDuplicates: true })
      .select("id, title, release_year");

    if (error) {
      log("❌", `Batch ${i + 1} error: ${error.message}`);
      continue;
    }

    const inserted = data?.length ?? 0;
    insertedTotal += inserted;
    skippedTotal += batch.length - inserted;
    logBatch("✅", "Titles", i, batches.length, inserted);
  }

  log("📊", `Titles complete: ${insertedTotal} inserted, ${skippedTotal} skipped (duplicates)`);
  log("🔍", "Fetching all titles for ID lookup...");

  const { data: allTitles, error: fetchError } = await client
    .from("titles")
    .select("id, title, release_year");

  if (fetchError) {
    log("❌", `Failed to fetch titles: ${fetchError.message}`);
    return new Map();
  }

  const idMap = new Map<string, string>();
  for (const t of allTitles ?? []) {
    const key = t.release_year != null ? `${t.title}::${t.release_year}` : `${t.title}::null`;
    idMap.set(key, t.id);
  }
  log("✅", `Indexed ${idMap.size} titles for ID resolution`);
  return idMap;
}

// ── Person-Titles ───────────────────────────────────────────────────────────

interface PersonTitleRow {
  person_name: string;
  person_industry: string;
  title_name: string;
  title_year: string;
}

async function seedPersonTitles(
  client: SupabaseClient<Database>,
  personIds: Map<string, string>,
  titleIds: Map<string, string>
): Promise<void> {
  console.log("\n── Seeding person_titles ──");

  const rows = loadCsv("person_titles.csv");
  const links: { person_id: string; title_id: string }[] = [];

  let unresolved = 0;

  for (const row of rows) {
    const personKey = `${row.person_name}::${row.person_industry}`;
    const year = row.title_year ? parseInt(row.title_year, 10) : null;
    const titleKey = year != null ? `${row.title_name}::${year}` : `${row.title_name}::null`;

    const personId = personIds.get(personKey);
    const titleId = titleIds.get(titleKey);

    if (personId && titleId) {
      links.push({ person_id: personId, title_id: titleId });
    } else {
      unresolved++;
      if (!personId) {
        log("⚠️", `Person not found: "${row.person_name}" (${row.person_industry})`);
      }
      if (!titleId) {
        log("⚠️", `Title not found: "${row.title_name}" (${row.title_year})`);
      }
    }
  }

  log("📋", `Resolved ${links.length} links, ${unresolved} unresolved`);

  if (links.length === 0) {
    log("⚠️", "No links to insert");
    return;
  }

  const batches = chunk(links, BATCH_SIZE);
  let insertedTotal = 0;
  let skippedTotal = 0;

  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i]!;
    const { data, error } = await client
      .from("person_titles")
      .upsert(batch, { onConflict: "person_id,title_id", ignoreDuplicates: true })
      .select("person_id, title_id");

    if (error) {
      log("❌", `Batch ${i + 1} error: ${error.message}`);
      continue;
    }

    const inserted = data?.length ?? 0;
    insertedTotal += inserted;
    skippedTotal += batch.length - inserted;
    logBatch("✅", "Person-Titles", i, batches.length, inserted);
  }

  log("📊", `Person-Titles complete: ${insertedTotal} inserted, ${skippedTotal} skipped (duplicates)`);
}

// ── Summary Query ───────────────────────────────────────────────────────────

async function printSummary(client: SupabaseClient<Database>): Promise<void> {
  console.log("\n── Database Summary ──");

  const counts = [
    { table: "people", emoji: "👤" },
    { table: "titles", emoji: "🎬" },
    { table: "person_titles", emoji: "🔗" },
  ];

  for (const { table, emoji } of counts) {
    const { count, error } = await client
      .from(table)
      .select("*", { count: "exact", head: true });

    if (error) {
      log("❌", `${table}: ${error.message}`);
    } else {
      log(emoji, `${table}: ${count ?? 0} rows`);
    }
  }

  // Industry breakdown
  const { data: industryRows } = await client
    .from("people")
    .select("industry")
    .limit(10000);

  if (industryRows) {
    const breakdown: Record<string, number> = {};
    for (const row of industryRows) {
      breakdown[row.industry] = (breakdown[row.industry] ?? 0) + 1;
    }
    log("🌍", `By industry: ${Object.entries(breakdown).map(([k, v]) => `${k}=${v}`).join(", ")}`);
  }

  // Gender breakdown
  const { data: genderRows } = await client
    .from("people")
    .select("gender")
    .limit(10000);

  if (genderRows) {
    const breakdown: Record<string, number> = {};
    for (const row of genderRows) {
      breakdown[row.gender] = (breakdown[row.gender] ?? 0) + 1;
    }
    log("⚧", `By gender: ${Object.entries(breakdown).map(([k, v]) => `${k}=${v}`).join(", ")}`);
  }
}

// ── Main ────────────────────────────────────────────────────────────────────

async function main() {
  console.log("╔══════════════════════════════════════╗");
  console.log("║   Movie Clash — Database Seeder      ║");
  console.log("╚══════════════════════════════════════╝");

  if (!SUPABASE_URL || !SUPABASE_KEY) {
    console.error("\n❌ Missing environment variables.");
    console.error("   Set SUPABASE_URL and SUPABASE_KEY (or NEXT_PUBLIC_SUPABASE_URL/ANON_KEY)");
    console.error("   in your .env.local file or export them in your shell.\n");
    process.exit(1);
  }

  log("🔌", `Connecting to ${SUPABASE_URL}`);

  const client = createClient<Database>(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: false },
  });

  const startTime = Date.now();

  try {
    const personIds = await seedPeople(client);
    const titleIds = await seedTitles(client);
    await seedPersonTitles(client, personIds, titleIds);
    await printSummary(client);
  } catch (err) {
    console.error("\n❌ Fatal error:", err);
    process.exit(1);
  }

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`\n✨ Done in ${elapsed}s\n`);
}

main();
