-- ============================================================================
-- Migration: Create custom enum types
-- Movie Clash – Supabase schema
-- ============================================================================

-- Gender of a person (maps to Actor / Actress game category)
CREATE TYPE gender AS ENUM ('male', 'female', 'other');

-- Film industry
CREATE TYPE industry AS ENUM ('bollywood', 'hollywood', 'other');

-- Room lifecycle
CREATE TYPE room_status AS ENUM ('waiting', 'playing', 'finished');

-- Future game-mode support (e.g. "name_movie", "name_person", "trivia")
CREATE TYPE round_type AS ENUM (
    'name_movie',   -- current: given a person, name a movie they starred in
    'name_person',  -- future: given a movie, name a cast member
    'trivia'        -- future: answer a trivia question
);
