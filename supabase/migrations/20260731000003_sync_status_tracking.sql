-- ============================================================================
-- Migration: Sync status tracking for people
--
-- Adds reliable sync state so a celebrity can NEVER be marked "synced" when
-- the underlying title/relationship writes failed.
--
-- New columns:
--   people.sync_status  TEXT  'pending' | 'syncing' | 'completed' | 'failed'
--   people.sync_error   TEXT  last error message (only meaningful on 'failed')
--
-- `last_synced` already exists and is preserved; it is only ever written
-- AFTER a successful sync (by the new completion logic).
--
-- This migration also RECOVERS the records that were incorrectly marked
-- completed by the old sync (they have a last_synced timestamp but no
-- person_titles rows because their title writes failed). No names are
-- hardcoded — detection is data-driven and rerunnable.
--
-- Safe to run repeatedly (ADD COLUMN IF NOT EXISTS / guarded DO blocks).
-- ============================================================================

-- ── Add tracking columns ────────────────────────────────────────────────────
ALTER TABLE people ADD COLUMN IF NOT EXISTS sync_status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE people ADD COLUMN IF NOT EXISTS sync_error  TEXT;

-- ── Backfill status from the existing timestamp ─────────────────────────────
-- Anyone with a last_synced timestamp was considered synced by the old code.
UPDATE people
SET sync_status = 'completed'
WHERE sync_status = 'pending' AND last_synced IS NOT NULL;

-- ── Recovery: reset suspicious "completed" records ──────────────────────────
-- A completed celebrity must have at least one person_titles row. The old sync
-- updated last_synced even when every title/relationship write failed, so the
-- falsely-marked celebrities (title import failed) have ZERO relationships.
-- Reset them to pending (clear error + timestamp) so the next sync redoes them.
UPDATE people p
SET sync_status = 'pending',
    sync_error  = NULL,
    last_synced = NULL
WHERE (p.sync_status = 'completed' OR p.last_synced IS NOT NULL)
  AND NOT EXISTS (SELECT 1 FROM person_titles pt WHERE pt.person_id = p.id);

-- ── Index for status-based queries (sync filtering, admin stats) ───────────
CREATE INDEX IF NOT EXISTS idx_people_sync_status ON people (sync_status);
CREATE INDEX IF NOT EXISTS idx_people_last_synced  ON people (last_synced);
