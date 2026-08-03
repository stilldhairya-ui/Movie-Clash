import { createClient } from "@/lib/supabase/client";
import type { RealtimeChannel } from "@supabase/supabase-js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecord = { [key: string]: any };

interface PostgresChangePayload<T> {
  eventType: "INSERT" | "UPDATE" | "DELETE";
  new: T;
  old: Partial<T>;
  schema: string;
  table: string;
  commit_timestamp: string;
  errors: null | string[];
}

/**
 * Typed helper to register a Postgres CDC listener on a Supabase channel.
 *
 * Accepts either an existing `RealtimeChannel` or a channel name string. When
 * given a name it creates the channel (via the shared client singleton), so the
 * caller owns a fully pre-configured channel that is ready for `.subscribe()`.
 *
 * IMPORTANT: this function only registers the `.on("postgres_changes", ...)`
 * callback. It does NOT call `.subscribe()`. The caller MUST call `.subscribe()`
 * after every desired `.on()` has been registered — calling `.on()` on a channel
 * that already invoked `.subscribe()` throws:
 *   "tried to register a postgres_changes callback on a channel that has
 *   already invoked .subscribe()".
 *
 * Works around TypeScript overload-resolution issues that arise when the
 * Supabase client's generic `Database` parameter defaults to `any`,
 * causing `.on("postgres_changes", ...)` to fail type-checking.
 */
export function onPostgresChanges<T extends AnyRecord>(
  channel: RealtimeChannel | string,
  filter: {
    event: "*" | "INSERT" | "UPDATE" | "DELETE";
    schema: string;
    table?: string;
    filter?: string;
  },
  callback: (payload: PostgresChangePayload<T>) => void
): RealtimeChannel {
  const ch = typeof channel === "string" ? createClient().channel(channel) : channel;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const on = (ch.on as any).bind(ch);
  return on("postgres_changes", filter, callback) as RealtimeChannel;
}
