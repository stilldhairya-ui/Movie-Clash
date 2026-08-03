// ============================================================================
// Anonymous auth helper
// ============================================================================
// Row Level Security requires every write to come from an authenticated user
// (see supabase/migrations/20260723190011_row_level_security.sql). This helper
// signs the visitor in anonymously on first use so RLS checks like
// `user_id = auth.uid()` pass.
//
// NOTE: The Supabase project must have "Allow anonymous sign-ins" enabled in
// Auth settings for signInAnonymously() to work.
//
// Usage:
//   const userId = await ensureAnonAuth();  // auth.uid() for RLS writes
// ============================================================================

import { createClient } from "@/lib/supabase/client";

let pendingAuth: Promise<string | null> | null = null;

export async function ensureAnonAuth(
  credentials?: { options?: { data?: { [key: string]: unknown }; captchaToken?: string } }
): Promise<string | null> {
  const supabase = createClient();

  // Reuse an existing session (anon or email) if one is already active.
  try {
    const { data } = await supabase.auth.getSession();
    if (data.session?.user?.id) return data.session.user.id;
  } catch {
    return null;
  }

  // Deduplicate concurrent sign-in attempts. Auth setup problems (e.g. the
  // Supabase project has "Allow anonymous sign-ins" disabled, or network
  // failure) reject here; we swallow the rejection and return null so callers
  // can surface a clean notice instead of an unhandled promise rejection that
  // blows up the UI with a fatal error boundary.
  if (!pendingAuth) {
    pendingAuth = supabase.auth
      .signInAnonymously(credentials)
      .then(({ data: res }) => res.user?.id ?? null)
      .catch(() => null)
      .finally(() => {
        pendingAuth = null;
      });
  }

  return pendingAuth;
}
