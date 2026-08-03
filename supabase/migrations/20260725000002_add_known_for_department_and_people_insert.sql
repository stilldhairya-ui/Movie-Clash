-- ============================================================================
-- Migration: Add known_for_department + INSERT policy on people
-- ============================================================================

-- 1. Add known_for_department column (TMDb department, e.g. "Acting")
ALTER TABLE people
  ADD COLUMN IF NOT EXISTS known_for_department TEXT;

-- 2. Allow authenticated users to insert people (admin import + TMDb sync)
CREATE POLICY "Authenticated users can insert people"
  ON people FOR INSERT
  WITH CHECK (auth.uid() IS NOT NULL);

-- 3. Allow authenticated users to update people (TMDb sync fills tmdb_person_id, profile_path)
CREATE POLICY "Authenticated users can update people"
  ON people FOR UPDATE
  USING (auth.uid() IS NOT NULL);
