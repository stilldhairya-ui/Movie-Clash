// ============================================================================
// Realtime types — re-exports from database.ts + CDC/payload types
// ============================================================================
// Prefer importing from @/types/database directly for new code.
// This file exists for backward compatibility with existing hooks.
// ============================================================================

import type { Tables } from "./database";

// Re-export row types from the Database type (eliminates duplication)
export type DbRoom = Tables<"rooms">;
export type DbRoomPlayer = Tables<"room_players">;
export type DbRound = Tables<"rounds">;
export type DbSubmission = Tables<"submissions">;
export type DbRoundSkip = Tables<"round_skips">;
export type DbPerson = Tables<"people">;
export type DbTitle = Tables<"titles">;

export type DbPersonTitle = {
  person_id: string;
  title_id: string;
  created_at: string;
};

// Re-export enums from database.ts
export type { RoomStatus, RoundType, DatabaseEnums } from "./database";
export type { Enum as EnumValue } from "./database";

// ── Join types (used by realtime hooks) ────────────────────────────────────

export interface RoundWithPerson extends DbRound {
  people: DbPerson;
}

export interface SubmissionWithPlayer extends DbSubmission {
  room_players: Pick<DbRoomPlayer, "id" | "name" | "avatar" | "color">;
}

// ── CDC payload types ──────────────────────────────────────────────────────

export interface PostgresChangesPayload<T> {
  eventType: "INSERT" | "UPDATE" | "DELETE";
  new: T;
  old: Partial<T>;
  schema: string;
  table: string;
  errors: null | string[];
}

export interface BroadcastPayload<T = Record<string, unknown>> {
  event: string;
  payload: T;
  broadcast: {
    event: string;
    payload: T;
  };
  type: "broadcast";
}
