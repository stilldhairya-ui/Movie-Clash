/**
 * Movie Clash — Celebrity Portrait Importer (Wikimedia → Supabase Storage)
 *
 * One-time / re-runnable data-ingestion utility. It makes the game's celebrity
 * images fully independent of TMDb by:
 *
 *   1. Reading every celebrity from the `people` table (id, name, tmdb_person_id).
 *   2. Discovering the person's lead portrait via the English Wikipedia /
 *      Wikimedia API (`action=query&prop=pageimages`).
 *   3. Downloading the actual image bytes (never storing a remote URL).
 *   4. Normalising with `sharp`: JPEG, quality ~85, max 600x900, aspect
 *      preserved, metadata stripped.
 *   5. Uploading to the PUBLIC `celebrities` bucket under a deterministic
 *      filename: `{tmdb_person_id}.jpg` (falls back to the people UUID).
 *   6. Pointing `people.image_url` at the Supabase public Storage URL.
 *
 * Idempotent / resumable:
 *   - People whose `image_url` is already set are skipped.
 *   - If the deterministic storage file already exists, the image is NOT
 *     re-downloaded or re-uploaded — the public URL is simply backfilled into
 *     the database. This also recovers interrupted runs.
 *   - Uploads never overwrite unless `--force` is passed.
 *
 * Usage:
 *   npm run import:celebrity-images
 *   npm run import:celebrity-images -- --force   # re-download everything
 *
 * This script MUST NOT call TMDb in any way. Delete it after the import is done.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import type { Database } from "../src/types/database";

type Db = SupabaseClient<Database>;

// ── Config ──────────────────────────────────────────────────────────────────

const BUCKET = "celebrities";
const MAX_WIDTH = 600;
const MAX_HEIGHT = 900;
const JPEG_QUALITY = 85;
const MIN_IMAGE_DIMENSION = 150;
const MAX_ATTEMPTS = 3;
const RETRY_BASE_MS = 1000;
const WIKI_DELAY_MS = 350;
const WIKI_TIMEOUT_MS = 20000;
const USER_AGENT = "MovieClash-ImageImporter/1.0 (data ingestion; contact: admin@movieclash.local)";
const WIKI_API = "https://en.wikipedia.org/w/api.php";

const FORCE = process.argv.includes("--force");

const __dirname = dirname(fileURLToPath(import.meta.url));
const ENV_PATH = join(__dirname, "..", ".env.local");

// ── Load .env.local (tsx does not auto-load it) ────────────────────────────

function loadEnvFile(path: string): void {
  if (!existsSync(path)) return;
  for (const rawLine of readFileSync(path, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (value.startsWith('"') && value.endsWith('"')) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

// ── Types ───────────────────────────────────────────────────────────────────

interface PersonRow {
  id: string;
  name: string;
  tmdb_person_id: number | null;
  image_url: string | null;
}

interface DiscoveredImage {
  source: string;
  width: number;
  height: number;
}

interface Candidate extends DiscoveredImage {
  title: string;
  score: number;
}

interface ImportStats {
  total: number;
  success: number;
  skipped: number;
  failed: number;
  alreadyHad: number;
  downloaded: number;
  uploaded: number;
  noImage: number;
  errors: { name: string; reason: string }[];
}

// ── Logging helpers ─────────────────────────────────────────────────────────

function banner(title: string): void {
  console.log("");
  console.log("==================================================");
  console.log(title);
  console.log("==================================================");
}

function formatDuration(ms: number): string {
  const totalSecs = Math.round(ms / 1000);
  const m = Math.floor(totalSecs / 60);
  const s = totalSecs % 60;
  return `${m}m ${s}s`;
}

// ── Small utilities ─────────────────────────────────────────────────────────

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stripQuery(url: string): string {
  const q = url.indexOf("?");
  return q === -1 ? url : url.slice(0, q);
}

function normalizeForMatch(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // strip accents
    .replace(/[^a-z0-9\s]/g, " ") // punctuation → space
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Score how well a Wikipedia article title matches the celebrity name.
 * 100 exact · 90 exact-after-disambiguation · 60 one contains the other · 0 no.
 */
function titleMatchScore(name: string, title: string): number {
  const n = normalizeForMatch(name);
  if (!n) return 0;
  const t = normalizeForMatch(title);
  if (!t) return 0;
  if (t === n) return 100;
  const base = normalizeForMatch(title.replace(/\s*\([^)]*\)\s*$/, ""));
  if (base === n) return 90;
  if (title.toLowerCase().includes("disambiguation")) return 0;
  const shorter = n.length < t.length ? n : t;
  if (shorter.length >= 4 && (t.includes(n) || n.includes(t))) return 60;
  return 0;
}

function isPortraitRatio(width: number, height: number): boolean {
  if (width <= 0 || height <= 0) return false;
  const ratio = width / height;
  return ratio >= 0.5 && ratio <= 1.4;
}

/** Pick the best candidate, preferring portraits; rejects extreme landscapes. */
function pickBest(list: Candidate[]): Candidate | null {
  const portrait = list.filter((c) => isPortraitRatio(c.width, c.height));
  const pool = portrait.length > 0 ? portrait : list;
  const best = [...pool].sort(
    (a, b) =>
      a.width / a.height - b.width / b.height ||
      b.width * b.height - a.width * a.height
  )[0];
  if (best.width / best.height > 1.8) return null;
  return best;
}

/**
 * Apply confidence rules; null means "not confident enough → no image".
 * An exact same-name title wins outright; otherwise a single disambiguated
 * (90) match wins; several same-name people → ambiguous.
 */
function rankCandidates(candidates: Candidate[]): Candidate | null {
  if (candidates.length === 0) return null;
  const exact = candidates.filter((c) => c.score === 100);
  if (exact.length === 1) return pickBest(exact);
  if (exact.length > 1) return null; // several same-name pages → ambiguous
  const strong = candidates.filter((c) => c.score >= 90);
  if (strong.length === 1) return pickBest(strong);
  const weak = candidates.filter((c) => c.score === 60);
  if (candidates.length === 1) return pickBest(weak); // lone substring match
  return null;
}

// ── Supabase Storage helpers ────────────────────────────────────────────────

/**
 * Existence check via the Storage list/search API.
 * (HEAD against a public Supabase object URL returns 400, so it is not used.)
 */
async function storageHasFile(
  supabase: Db,
  filename: string
): Promise<boolean> {
  const { data, error } = await supabase.storage
    .from(BUCKET)
    .list("", { search: filename });
  if (error) {
    throw new Error(`Storage list failed: ${error.message}`);
  }
  return (data ?? []).some((f) => f.name === filename);
}

/** Upload; never overwrites unless --force. Returns true if uploaded. */
async function uploadFile(
  supabase: Db,
  filename: string,
  bytes: Buffer
): Promise<boolean> {
  const { error } = await supabase.storage.from(BUCKET).upload(filename, bytes, {
    contentType: "image/jpeg",
    upsert: FORCE,
  });
  if (error) {
    if (!FORCE && /already exists/i.test(error.message)) return false;
    throw new Error(`Upload failed: ${error.message}`);
  }
  return true;
}

function publicUrlFor(
  supabase: Db,
  filename: string
): string {
  return supabase.storage.from(BUCKET).getPublicUrl(filename).data.publicUrl;
}

// ── Wikimedia / Wikipedia discovery ─────────────────────────────────────────

async function wikiApi(params: URLSearchParams): Promise<Record<string, any>> {
  const url = `${WIKI_API}?${params.toString()}`;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(WIKI_TIMEOUT_MS),
      });
      if (res.status === 429) {
        const waitMs = (parseInt(res.headers.get("retry-after") ?? "3", 10) || 3) * 1000;
        if (attempt < MAX_ATTEMPTS) {
          console.log(`    → Wikimedia rate limited; waiting ${Math.round(waitMs / 1000)}s...`);
          await sleep(waitMs);
          continue;
        }
        throw new Error("Wikimedia rate limited (HTTP 429)");
      }
      if (!res.ok) {
        throw new Error(`Wikimedia HTTP ${res.status} ${res.statusText}`);
      }
      return (await res.json()) as Record<string, any>;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < MAX_ATTEMPTS) {
        const delay = RETRY_BASE_MS * 2 ** (attempt - 1) + Math.random() * 400;
        console.log(`    → Wikimedia request failed; retry ${attempt}/${MAX_ATTEMPTS - 1} in ${Math.round(delay)}ms...`);
        await sleep(delay);
      }
    }
  }
  throw lastError ?? new Error("Wikimedia request failed");
}

function extractImage(page: Record<string, any>): DiscoveredImage | null {
  const thumb = page.thumbnail as { source?: string; width?: number; height?: number } | undefined;
  const orig = page.original as { source?: string; width?: number; height?: number } | undefined;
  if (thumb?.source) {
    return { source: stripQuery(thumb.source), width: thumb.width ?? 0, height: thumb.height ?? 0 };
  }
  if (orig?.source) {
    return { source: stripQuery(orig.source), width: orig.width ?? 0, height: orig.height ?? 0 };
  }
  return null;
}

/** Resolve the celebrity's best portrait from Wikipedia, or null. */
async function discoverImage(name: string): Promise<DiscoveredImage | null> {
  const candidates: Candidate[] = [];

  // Strategy 1: full-text search (handles case, accents, alternate spellings).
  const searchParams = new URLSearchParams({
    action: "query",
    format: "json",
    generator: "search",
    gsrsearch: name,
    gsrlimit: "10",
    gsrnamespace: "0",
    prop: "pageimages|info",
    piprop: "thumbnail|original",
    pithumbsize: String(MAX_WIDTH),
    inprop: "url",
    redirects: "1",
  });
  const search = await wikiApi(searchParams);
  await sleep(WIKI_DELAY_MS);

  for (const page of Object.values((search?.query?.pages ?? {}) as Record<string, any>)) {
    if (!page || page.missing) continue;
    const score = titleMatchScore(name, page.title ?? "");
    if (score <= 0) continue;
    const img = extractImage(page);
    if (img) candidates.push({ title: page.title, score, ...img });
  }

  // Strategy 2: exact-title lookup (only when search produced no match).
  if (candidates.length === 0) {
    const titlesParams = new URLSearchParams({
      action: "query",
      format: "json",
      titles: name,
      prop: "pageimages|info",
      piprop: "thumbnail|original",
      pithumbsize: String(MAX_WIDTH),
      inprop: "url",
      redirects: "1",
    });
    const titles = await wikiApi(titlesParams);
    await sleep(WIKI_DELAY_MS);

    for (const page of Object.values((titles?.query?.pages ?? {}) as Record<string, any>)) {
      if (!page || page.missing) continue;
      const score = titleMatchScore(name, page.title ?? "");
      if (score <= 0) continue;
      const img = extractImage(page);
      if (img) candidates.push({ title: page.title, score, ...img });
    }
  }

  const ranked = rankCandidates(candidates);
  if (ranked) return ranked;

  // Strategy 3: this game is exclusively about actors/actresses, so when the
  // generic search is ambiguous (or empty) try the explicit "(actor)"/"(actress)"
  // article titles. Only accepted if exactly one of them has an image.
  const actor = await discoverActorFallback(name);
  if (actor) return actor;

  return null;
}

/**
 * Fallback for names whose search is ambiguous: query `Name (actor)` and
 * `Name (actress)` directly. Returns the single winner, or null when neither
 * (or both) have an image.
 */
async function discoverActorFallback(name: string): Promise<Candidate | null> {
  const titlesParams = new URLSearchParams({
    action: "query",
    format: "json",
    titles: `${name} (actor)|${name} (actress)`,
    prop: "pageimages|info",
    piprop: "thumbnail|original",
    pithumbsize: String(MAX_WIDTH),
    inprop: "url",
    redirects: "1",
  });
  const data = await wikiApi(titlesParams);
  await sleep(WIKI_DELAY_MS);

  const candidates: Candidate[] = [];
  for (const page of Object.values((data?.query?.pages ?? {}) as Record<string, any>)) {
    if (!page || page.missing) continue;
    const score = titleMatchScore(name, page.title ?? "");
    if (score < 90) continue; // only explicit actor/actress pages count
    const img = extractImage(page);
    if (img) candidates.push({ title: page.title, score, ...img });
  }
  return candidates.length === 1 ? pickBest(candidates) : null;
}

/** Download raw image bytes. Validates HTTP status + content-type + size. */
async function downloadImage(source: string): Promise<Buffer> {
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(source, {
        headers: { "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(WIKI_TIMEOUT_MS),
      });
      if (!res.ok) {
        throw new Error(`Image download HTTP ${res.status} ${res.statusText}`);
      }
      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.startsWith("image/")) {
        throw new Error(`Response is not an image (content-type: "${contentType || "unknown"}")`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 500) {
        throw new Error(`Downloaded file is suspiciously small (${buf.length} bytes)`);
      }
      return buf;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      if (attempt < MAX_ATTEMPTS) {
        const delay = RETRY_BASE_MS * 2 ** (attempt - 1) + Math.random() * 400;
        console.log(`    → Download failed; retry ${attempt}/${MAX_ATTEMPTS - 1} in ${Math.round(delay)}ms...`);
        await sleep(delay);
      }
    }
  }
  throw lastError ?? new Error("Image download failed");
}

/** Normalise with sharp: JPEG q85, max 600x900, aspect preserved, metadata stripped. */
async function processImage(raw: Buffer): Promise<Buffer> {
  const { data, info } = await sharp(raw, { failOn: "error" })
    .rotate()
    .resize({
      width: MAX_WIDTH,
      height: MAX_HEIGHT,
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: JPEG_QUALITY, progressive: true })
    .toBuffer({ resolveWithObject: true });

  if (info.width < MIN_IMAGE_DIMENSION || info.height < MIN_IMAGE_DIMENSION) {
    throw new Error(`Processed image too small (${info.width}x${info.height})`);
  }
  return data;
}

// ── Database helpers ────────────────────────────────────────────────────────

function filenameFor(person: PersonRow): string {
  const base = person.tmdb_person_id ?? person.id;
  return `${base}.jpg`;
}

async function updateImageUrl(
  supabase: Db,
  person: PersonRow,
  filename: string
): Promise<void> {
  const url = publicUrlFor(supabase, filename);
  const { error } = await supabase
    .from("people")
    .update({ image_url: url })
    .eq("id", person.id);
  if (error) {
    throw new Error(`Database update failed: ${error.message}`);
  }
}

// ── Per-celebrity import ────────────────────────────────────────────────────

interface PersonResult {
  status: "success" | "noimage" | "failed";
  downloaded: boolean;
  uploaded: boolean;
  reason?: string;
}

async function importCelebrity(
  supabase: Db,
  person: PersonRow
): Promise<PersonResult> {
  const filename = filenameFor(person);

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      // Resume path: file exists but image_url is missing → backfill only.
      const exists = await storageHasFile(supabase, filename);
      if (exists && !FORCE) {
        console.log("  → Image already in storage");
        console.log("  → Backfilling database...");
        await updateImageUrl(supabase, person, filename);
        console.log("  → Database updated");
        return { status: "success", downloaded: false, uploaded: false };
      }

      console.log("  → Searching Wikimedia...");
      const found = await discoverImage(person.name);
      if (!found) {
        return { status: "noimage", downloaded: false, uploaded: false, reason: "No reliable portrait found on Wikimedia" };
      }
      console.log(`  → Image found (${found.width}×${found.height})`);

      console.log("  → Downloading...");
      const raw = await downloadImage(found.source);

      console.log("  → Processing image...");
      const jpeg = await processImage(raw);

      console.log("  → Uploading to Supabase...");
      const uploaded = await uploadFile(supabase, filename, jpeg);
      if (!uploaded) {
        console.log("    (file already present — skipped upload)");
      }

      console.log("  → Database updated");
      await updateImageUrl(supabase, person, filename);

      return { status: "success", downloaded: true, uploaded };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (attempt < MAX_ATTEMPTS) {
        const delay = RETRY_BASE_MS * 2 ** (attempt - 1) + Math.random() * 400;
        console.log(`    → Attempt ${attempt} failed (${msg}); retry ${attempt}/${MAX_ATTEMPTS - 1} in ${Math.round(delay)}ms...`);
        await sleep(delay);
      } else {
        return { status: "failed", downloaded: false, uploaded: false, reason: msg };
      }
    }
  }

  return { status: "failed", downloaded: false, uploaded: false, reason: "Unknown error" };
}

// ── Verification ────────────────────────────────────────────────────────────

async function verify(
  supabase: Db,
  people: PersonRow[]
): Promise<void> {
  banner("VERIFICATION");

  const { count: totalCount, error: totalErr } = await supabase
    .from("people")
    .select("*", { count: "exact", head: true });

  const { count: withImage, error: withErr } = await supabase
    .from("people")
    .select("*", { count: "exact", head: true })
    .not("image_url", "is", null);

  const { count: withoutImage, error: withoutErr } = await supabase
    .from("people")
    .select("*", { count: "exact", head: true })
    .is("image_url", null);

  const { data: files, error: filesErr } = await supabase.storage
    .from(BUCKET)
    .list("", { limit: 1000 });

  const fileNames = (files ?? []).map((f) => f.name);
  const uniqueNames = new Set(fileNames);

  console.log(`Total people:            ${totalCount ?? "?"}`);
  console.log(`People with image_url:   ${withImage ?? "?"}`);
  console.log(`People without image_url:${withoutImage ?? "?"}`);
  console.log(`Files in ${BUCKET} bucket: ${fileNames.length}`);
  console.log(`Unique filenames:        ${uniqueNames.size}`);
  if (fileNames.length !== uniqueNames.size) {
    console.log("⚠ Duplicate filenames detected in storage!");
  }

  if (totalErr) console.log(`  (count error: ${totalErr.message})`);
  if (withErr) console.log(`  (count error: ${withErr.message})`);
  if (withoutErr) console.log(`  (count error: ${withoutErr.message})`);
  if (filesErr) console.log(`  (storage list error: ${filesErr.message})`);

  // Cross-check: every expected filename should exist in storage.
  const missingFiles = people
    .map((p) => filenameFor(p))
    .filter((f) => !uniqueNames.has(f));
  if (missingFiles.length > 0) {
    console.log("");
    console.log("Missing storage files:");
    for (const f of missingFiles) console.log(`  ✗ ${f}`);
  } else {
    console.log("Storage files OK: every celebrity has an object in the bucket.");
  }

  // Cross-check: every non-null image_url should equal its expected public URL.
  const { data: withUrls } = await supabase
    .from("people")
    .select("id, name, tmdb_person_id, image_url")
    .not("image_url", "is", null);
  let mismatched = 0;
  for (const row of (withUrls ?? []) as PersonRow[]) {
    const expected = publicUrlFor(supabase, filenameFor(row));
    if (row.image_url !== expected) {
      mismatched++;
      console.log(`  ✗ ${row.name}: image_url does not match expected storage URL`);
    }
  }
  console.log(mismatched === 0 ? "URLs OK: every image_url matches its storage object." : `${mismatched} URL mismatch(es).`);

  // Sample: prove the public URLs are actually servable (GET, not HEAD).
  const samples = fileNames.slice(0, 5);
  if (samples.length > 0) {
    console.log("");
    console.log("Sampling public GET requests:");
    for (const f of samples) {
      try {
        const res = await fetch(publicUrlFor(supabase, f));
        const ok = res.status === 200 && (res.headers.get("content-type") ?? "").startsWith("image/");
        console.log(`  ${ok ? "✓" : "✗"} ${f} → HTTP ${res.status} ${res.headers.get("content-type") ?? ""}`);
        await res.arrayBuffer();
      } catch (err) {
        console.log(`  ✗ ${f} → ${err instanceof Error ? err.message : String(err)}`);
      }
      await sleep(150);
    }
  }

  // List people still missing an image.
  if (withoutImage && withoutImage > 0) {
    const { data: missing } = await supabase
      .from("people")
      .select("name")
      .is("image_url", null)
      .order("name");
    console.log("");
    console.log(`People still without image_url (${(missing ?? []).length}):`);
    for (const m of missing ?? []) console.log(`  • ${m.name}`);
  }
}

// ── Main ────────────────────────────────────────────────────────────────────

async function main(
  supabase: Db,
  people: PersonRow[]
): Promise<void> {
  const startedAt = Date.now();
  const stats: ImportStats = {
    total: people.length,
    success: 0,
    skipped: 0,
    failed: 0,
    alreadyHad: 0,
    downloaded: 0,
    uploaded: 0,
    noImage: 0,
    errors: [],
  };

  let cancelled = false;
  process.on("SIGINT", () => {
    cancelled = true;
    console.log("\nInterrupt received — stopping before the next celebrity.");
  });

  try {
    // Verify the bucket exists and is public (never create a duplicate).
    const { data: bucket, error: bucketError } = await supabase.storage.getBucket(BUCKET);
    if (bucketError || !bucket) {
      throw new Error(
        `Bucket "${BUCKET}" is missing or could not be read (${bucketError?.message ?? "unknown"}). ` +
        `Create it manually in the Supabase dashboard.`
      );
    }
    if (!bucket.public) {
      console.error(`⚠ Bucket "${BUCKET}" is NOT public — the game would need auth to load images.`);
      process.exit(1);
    }

    banner("CELEBRITY IMAGE IMPORT");
    console.log(`Total celebrities: ${people.length}`);
    console.log(`Storage bucket: ${BUCKET}`);
    console.log(`Source: Wikimedia/Wikipedia`);
    console.log(`Mode: ${FORCE ? "FORCE (re-download everything)" : "idempotent (skip existing)"}`);
    banner("");

    for (let i = 0; i < people.length; i++) {
      const person = people[i]!;
      const label = `[${i + 1}/${people.length}] ${person.name}`;

      if (cancelled) {
        console.log(`\nInterrupted at ${label}. Partial results are safe to resume.`);
        break;
      }

      console.log("");
      console.log(label);

      if (person.image_url && !FORCE) {
        console.log("  — SKIP (already imported)");
        stats.skipped++;
        stats.alreadyHad++;
        continue;
      }

      const result = await importCelebrity(supabase, person);

      if (result.status === "success") {
        console.log("  ✓ SUCCESS");
        stats.success++;
        if (result.downloaded) stats.downloaded++;
        if (result.uploaded) stats.uploaded++;
      } else if (result.status === "noimage") {
        console.log("  ✗ NO RELIABLE IMAGE FOUND");
        stats.failed++;
        stats.noImage++;
        stats.errors.push({ name: person.name, reason: result.reason ?? "No reliable image" });
      } else {
        console.log("  ✗ FAILED");
        console.log(`  Reason: ${result.reason ?? "Unknown error"}`);
        stats.failed++;
        stats.errors.push({ name: person.name, reason: result.reason ?? "Unknown error" });
      }
    }

    const elapsed = Date.now() - startedAt;

    console.log("");
    console.log("==================================================");
    console.log("IMAGE IMPORT COMPLETE");
    console.log("==================================================");
    console.log(`Total:        ${stats.total}`);
    console.log(`Successful:   ${stats.success}`);
    console.log(`Skipped:      ${stats.skipped}`);
    console.log(`Failed:       ${stats.failed}`);
    console.log(`Already had:  ${stats.alreadyHad}`);
    console.log(`Downloaded:   ${stats.downloaded}`);
    console.log(`Uploaded:     ${stats.uploaded}`);
    console.log(`No reliable image: ${stats.noImage}`);
    console.log("");
    console.log("Failed celebrities:");
    if (stats.errors.length === 0) {
      console.log("  (none)");
    } else {
      for (const e of stats.errors) {
        console.log(`  - ${e.name} — ${e.reason}`);
      }
    }
    console.log("");
    console.log(`Duration: ${formatDuration(elapsed)}`);
    console.log("==================================================");

    await verify(supabase, people);

    console.log("");
    console.log("Re-run (resume only the missing/failed):  npm run import:celebrity-images");
    console.log("Force re-import everything:               npm run import:celebrity-images -- --force");

    if (stats.failed > 0) {
      process.exitCode = 1;
    }
  } catch (err) {
    console.error("");
    console.error("FATAL ERROR:");
    console.error(err instanceof Error ? err.message : String(err));
    if (err instanceof Error && err.stack) {
      console.error(err.stack);
    }
    process.exit(1);
  }
}

async function run(): Promise<void> {
  loadEnvFile(ENV_PATH);

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!supabaseUrl || !serviceRoleKey) {
    console.error("Missing NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY in .env.local");
    process.exit(1);
  }

  const supabase = createClient<Database>(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  const { data, error } = await supabase
    .from("people")
    .select("id, name, tmdb_person_id, image_url")
    .order("name");
  if (error) {
    console.error(`Failed to fetch people: ${error.message}`);
    process.exit(1);
  }

  const people = (data ?? []) as PersonRow[];
  if (people.length === 0) {
    console.error("people table is empty — nothing to import.");
    process.exit(1);
  }

  await main(supabase, people);
}

run();
