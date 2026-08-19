// ============================================================================
// Supabase Database type
// ============================================================================
// Matches the schema defined in supabase/migrations/*.sql.
// Pass this generic to createBrowserClient / createServerClient for full
// type safety on every .from() call.
//
// Usage:
//   import { createBrowserClient } from "@supabase/ssr";
//   import { Database } from "@/types/database";
//   const supabase = createBrowserClient<Database>(url, key);
// ============================================================================

// ── Enums ──────────────────────────────────────────────────────────────────

export type Gender = "male" | "female" | "other";
export type Industry = "bollywood" | "hollywood" | "other";
export type RoomStatus = "waiting" | "playing" | "skipping_round" | "finished";
export type RoundType = "name_movie" | "name_person" | "trivia";
export type SyncStatus = "pending" | "syncing" | "completed" | "failed";

/**
 * The denormalised celebrity payload broadcast on the rooms row. Written by
 * the server when a game/round starts; every client reads it from Realtime so
 * all players see the exact same randomly chosen celebrity simultaneously.
 */
export interface CurrentCelebrity {
  name: string;
  image_url: string | null;
}

/** Canonical verdict for one player in a settled round. */
export type RoundResultStatus = "correct_unique" | "duplicate" | "wrong_or_blank";

/**
 * One player's finalized evaluation for a settled round. Computed ONCE by the
 * server-side settlement (settleRound) and written to `rooms.current_round_results`;
 * every client renders the reveal screen from this shared payload. Never derived
 * locally.
 */
export interface RoundResult {
  room_player_id: string;
  user_id: string | null;
  username: string;
  avatar: string;
  color: string;
  guess: string;
  is_correct: boolean;
  is_duplicate: boolean;
  /** Positive number of points deducted (0 when correct/unique). */
  points_deducted: number;
  display_status: RoundResultStatus;
  /** Signed score delta applied to the player (−5, −groupSize, or 0). */
  score_change: number;
  new_score: number;
  group_size: number;
  eliminated: boolean;
  round_id: string;
}

// ── Database ───────────────────────────────────────────────────────────────

export interface Database {
  public: {
    Tables: {
      people: {
        Row: {
          id: string;
          name: string;
          gender: Gender;
          industry: Industry;
          image_url: string | null;
          tmdb_person_id: number | null;
          profile_path: string | null;
          known_for_department: string | null;
          last_synced: string | null;
          sync_status: SyncStatus;
          sync_error: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          gender: Gender;
          industry?: Industry;
          image_url?: string | null;
          tmdb_person_id?: number | null;
          profile_path?: string | null;
          known_for_department?: string | null;
          last_synced?: string | null;
          sync_status?: SyncStatus;
          sync_error?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          gender?: Gender;
          industry?: Industry;
          image_url?: string | null;
          tmdb_person_id?: number | null;
          profile_path?: string | null;
          known_for_department?: string | null;
          last_synced?: string | null;
          sync_status?: SyncStatus;
          sync_error?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };

      titles: {
        Row: {
          id: string;
          tmdb_id: number | null;
          title: string;
          normalized_title: string;
          release_year: number | null;
          media_type: string;
          poster_path: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          tmdb_id?: number | null;
          title: string;
          normalized_title: string;
          release_year?: number | null;
          media_type?: string;
          poster_path?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          tmdb_id?: number | null;
          title?: string;
          normalized_title?: string;
          release_year?: number | null;
          media_type?: string;
          poster_path?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };

      person_titles: {
        Row: {
          person_id: string;
          title_id: string;
          character: string | null;
          credit_order: number;
          created_at: string;
        };
        Insert: {
          person_id: string;
          title_id: string;
          character?: string | null;
          credit_order?: number;
          created_at?: string;
        };
        Update: {
          person_id?: string;
          title_id?: string;
          character?: string | null;
          credit_order?: number;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "person_titles_person_id_fkey";
            columns: ["person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "person_titles_title_id_fkey";
            columns: ["title_id"];
            isOneToOne: false;
            referencedRelation: "titles";
            referencedColumns: ["id"];
          },
        ];
      };

      rooms: {
        Row: {
          id: string;
          code: string;
          status: RoomStatus;
          category: string;
          industry: string;
          initial_points: number;
          num_rounds: number;
          guess_time: number;
          game_mode: string;
          current_round: number | null;
          current_celebrity: CurrentCelebrity | null;
          current_round_results: RoundResult[] | null;
          round_ends_at: string | null;
          celebrity_seed: number;
          played_celebrity_ids: string[];
          next_celebrity_cache: CurrentCelebrity | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          code: string;
          status?: RoomStatus;
          category?: string;
          industry?: string;
          initial_points?: number;
          num_rounds?: number;
          guess_time?: number;
          game_mode?: string;
          current_round?: number | null;
          current_celebrity?: CurrentCelebrity | null;
          current_round_results?: RoundResult[] | null;
          round_ends_at?: string | null;
          celebrity_seed?: number;
          played_celebrity_ids?: string[];
          next_celebrity_cache?: CurrentCelebrity | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          code?: string;
          status?: RoomStatus;
          category?: string;
          industry?: string;
          initial_points?: number;
          num_rounds?: number;
          guess_time?: number;
          game_mode?: string;
          current_round?: number | null;
          current_celebrity?: CurrentCelebrity | null;
          current_round_results?: RoundResult[] | null;
          round_ends_at?: string | null;
          celebrity_seed?: number;
          played_celebrity_ids?: string[];
          next_celebrity_cache?: CurrentCelebrity | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };

      room_players: {
        Row: {
          id: string;
          room_id: string;
          user_id: string | null;
          name: string;
          avatar: string;
          color: string;
          is_host: boolean;
          is_ready: boolean;
          score: number;
          eliminated: boolean;
          sort_order: number;
          joined_at: string;
        };
        Insert: {
          id?: string;
          room_id: string;
          user_id?: string | null;
          name: string;
          avatar?: string;
          color?: string;
          is_host?: boolean;
          is_ready?: boolean;
          score?: number;
          eliminated?: boolean;
          sort_order?: number;
          joined_at?: string;
        };
        Update: {
          id?: string;
          room_id?: string;
          user_id?: string | null;
          name?: string;
          avatar?: string;
          color?: string;
          is_host?: boolean;
          is_ready?: boolean;
          score?: number;
          eliminated?: boolean;
          sort_order?: number;
          joined_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "room_players_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
        ];
      };

      rounds: {
        Row: {
          id: string;
          room_id: string;
          round_number: number;
          person_id: string;
          round_type: RoundType;
          started_at: string | null;
          ended_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          room_id: string;
          round_number: number;
          person_id: string;
          round_type?: RoundType;
          started_at?: string | null;
          ended_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          room_id?: string;
          round_number?: number;
          person_id?: string;
          round_type?: RoundType;
          started_at?: string | null;
          ended_at?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "rounds_room_id_fkey";
            columns: ["room_id"];
            isOneToOne: false;
            referencedRelation: "rooms";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rounds_person_id_fkey";
            columns: ["person_id"];
            isOneToOne: false;
            referencedRelation: "people";
            referencedColumns: ["id"];
          },
        ];
      };

      submissions: {
        Row: {
          id: string;
          round_id: string;
          room_player_id: string;
          answer: string;
          normalized: string;
          is_duplicate: boolean;
          score_change: number;
          title_id: string | null;
          celebrity_id: string | null;
          submitted_at: string;
        };
        Insert: {
          id?: string;
          round_id: string;
          room_player_id: string;
          answer: string;
          normalized: string;
          is_duplicate?: boolean;
          score_change?: number;
          title_id?: string | null;
          celebrity_id?: string | null;
          submitted_at?: string;
        };
        Update: {
          id?: string;
          round_id?: string;
          room_player_id?: string;
          answer?: string;
          normalized?: string;
          is_duplicate?: boolean;
          score_change?: number;
          title_id?: string | null;
          celebrity_id?: string | null;
          submitted_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "submissions_round_id_fkey";
            columns: ["round_id"];
            isOneToOne: false;
            referencedRelation: "rounds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "submissions_room_player_id_fkey";
            columns: ["room_player_id"];
            isOneToOne: false;
            referencedRelation: "room_players";
            referencedColumns: ["id"];
          },
        ];
      };

      round_skips: {
        Row: {
          id: string;
          round_id: string;
          room_player_id: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          round_id: string;
          room_player_id: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          round_id?: string;
          room_player_id?: string;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "round_skips_round_id_fkey";
            columns: ["round_id"];
            isOneToOne: false;
            referencedRelation: "rounds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "round_skips_room_player_id_fkey";
            columns: ["room_player_id"];
            isOneToOne: false;
            referencedRelation: "room_players";
            referencedColumns: ["id"];
          },
        ];
      };
    };

    Views: Record<string, never>;

    Functions: {
      get_my_player_id: {
        Args: { target_room_id: string };
        Returns: string | null;
      };
      is_room_member: {
        Args: { target_room_id: string };
        Returns: boolean;
      };
      is_room_host: {
        Args: { target_room_id: string };
        Returns: boolean;
      };
      is_my_player: {
        Args: { target_player_id: string };
        Returns: boolean;
      };
      handle_player_exit: {
        Args: { room_code_param: string; leaving_user_id: string };
        Returns: undefined;
      };
      handle_player_exit_instant: {
        Args: { room_code_param: string; leaving_user_id: string };
        Returns: undefined;
      };
      skip_round: {
        Args: { p_room_id: string };
        Returns: boolean;
      };
    };
  };
}

// ── Convenience aliases ────────────────────────────────────────────────────

export type Tables<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];

export type TablesInsert<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Insert"];

export type TablesUpdate<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Update"];

// ── Enum lookups (outside the schema so they don't affect GenericSchema) ──

export type DatabaseEnums = {
  gender: Gender;
  industry: Industry;
  room_status: RoomStatus;
  round_type: RoundType;
};

export type Enum<T extends keyof DatabaseEnums> = DatabaseEnums[T];
