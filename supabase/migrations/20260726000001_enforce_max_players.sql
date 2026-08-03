-- ============================================================================
-- Migration: Add room player limit trigger
-- Prevents inserting more than 8 players per room at the database level
-- ============================================================================

CREATE OR REPLACE FUNCTION enforce_max_players()
RETURNS TRIGGER AS $$
DECLARE
    current_count INTEGER;
BEGIN
    SELECT COUNT(*) INTO current_count
    FROM room_players
    WHERE room_id = NEW.room_id;

    IF current_count >= 8 THEN
        RAISE EXCEPTION 'Room is full (maximum 8 players)';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_enforce_max_players
    BEFORE INSERT ON room_players
    FOR EACH ROW
    EXECUTE FUNCTION enforce_max_players();
