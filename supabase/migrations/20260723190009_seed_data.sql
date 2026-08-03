-- ============================================================================
-- Seed: Populate people and titles from the existing mock data
-- This file is NOT auto-run by migrations; execute manually when needed.
-- ============================================================================

-- ── People ──────────────────────────────────────────────────────────────
INSERT INTO people (name, gender, industry, image_url)
VALUES
    ('Shah Rukh Khan',     'male',   'bollywood', NULL),
    ('Tom Hanks',          'male',   'hollywood', NULL),
    ('Deepika Padukone',   'female', 'bollywood', NULL),
    ('Robert Downey Jr.',  'male',   'hollywood', NULL),
    ('Alia Bhatt',         'female', 'bollywood', NULL),
    ('Leonardo DiCaprio',  'male',   'hollywood', NULL),
    ('Aamir Khan',         'male',   'bollywood', NULL),
    ('Margot Robbie',      'female', 'hollywood', NULL)
ON CONFLICT (name, industry) DO NOTHING;

-- ── Titles ──────────────────────────────────────────────────────────────
-- normalized_title matches the sync service's normalizeTitle() output so the
-- sync can match (and backfill tmdb_id on) these seed rows instead of
-- duplicating them. tmdb_id is left NULL — the sync fills it in.
INSERT INTO titles (title, normalized_title, release_year)
VALUES
    ('DDLJ',                    'ddlj',                    1995),
    ('Inception',               'inception',               2010),
    ('Dangal',                  'dangal',                  2016),
    ('Barbie',                  'barbie',                  2023),
    ('3 Idiots',                '3 idiots',                2009),
    ('Raazi',                   'raazi',                   2018),
    ('Titanic',                 'titanic',                 1997),
    ('Gangubai',                'gangubai',                2022),
    ('War',                     'war',                     2019),
    ('Pathaan',                 'pathaan',                 2023),
    ('Forrest Gump',            'forrest gump',            1994),
    ('Cast Away',               'cast away',               2000),
    ('Padmaavat',               'padmaavat',               2018),
    ('Piku',                    'piku',                    2015),
    ('Iron Man',                'iron man',                2008),
    ('Sherlock Holmes',         'sherlock holmes',         2009),
    ('Gangubai Kathiawadi',     'gangubai kathiawadi',     2022)
ON CONFLICT (normalized_title, release_year) DO NOTHING;

-- ── Person ↔ Title links ───────────────────────────────────────────────
-- Link each actor to some of their well-known movies
WITH p AS (SELECT id, name FROM people),
     t AS (SELECT id, title FROM titles)
INSERT INTO person_titles (person_id, title_id)
SELECT p.id, t.id
FROM p
JOIN t ON
    -- Shah Rukh Khan
    (p.name = 'Shah Rukh Khan'       AND t.title IN ('DDLJ', 'Pathaan'))
    OR
    -- Tom Hanks
    (p.name = 'Tom Hanks'            AND t.title IN ('Forrest Gump', 'Cast Away'))
    OR
    -- Deepika Padukone
    (p.name = 'Deepika Padukone'     AND t.title IN ('Padmaavat', 'Piku'))
    OR
    -- Robert Downey Jr.
    (p.name = 'Robert Downey Jr.'    AND t.title IN ('Iron Man', 'Sherlock Holmes'))
    OR
    -- Alia Bhatt
    (p.name = 'Alia Bhatt'           AND t.title IN ('Raazi', 'Gangubai Kathiawadi'))
    OR
    -- Leonardo DiCaprio
    (p.name = 'Leonardo DiCaprio'    AND t.title IN ('Inception', 'Titanic'))
    OR
    -- Aamir Khan
    (p.name = 'Aamir Khan'           AND t.title IN ('3 Idiots', 'Dangal'))
    OR
    -- Margot Robbie
    (p.name = 'Margot Robbie'        AND t.title IN ('Barbie'))
ON CONFLICT DO NOTHING;
