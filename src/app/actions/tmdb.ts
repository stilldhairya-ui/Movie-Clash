"use server";

import { tmdb, type NormalizedCredit } from "@/lib/tmdb";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Server action: search TMDb for a person and return their acting credits.
 * Only callable from server-side (protects the API key).
 * @deprecated Use fetchLocalPersonCredits for gameplay validation.
 */
export async function fetchPersonCredits(
  personName: string
): Promise<{ credits: NormalizedCredit[]; personId: number | null; error: string | null }> {
  try {
    const person = await tmdb.findPerson(personName);
    if (!person) {
      return { credits: [], personId: null, error: "Person not found on TMDb" };
    }

    const credits = await tmdb.getTitlesForPerson(person.id);
    return { credits, personId: person.id, error: null };
  } catch (err) {
    return {
      credits: [],
      personId: null,
      error: err instanceof Error ? err.message : "Failed to fetch TMDb credits",
    };
  }
}

/**
 * Server action: fetch a person's acting credits from the local DB.
 * This is the primary method for gameplay validation — never hits live TMDb.
 * Falls back to live TMDb only if the person has not been synced yet.
 */
export async function fetchLocalPersonCredits(
  personId: string
): Promise<{ credits: NormalizedCredit[]; error: string | null; source: "local" | "live" }> {
  try {
    const supabase = createAdminClient();

    // Fetch person_titles + titles from local DB
    const { data: personTitles, error: ptError } = await supabase
      .from("person_titles")
      .select(`
        character,
        credit_order,
        titles (
          tmdb_id,
          title,
          normalized_title,
          release_year,
          media_type,
          poster_path
        )
      `)
      .eq("person_id", personId)
      .order("credit_order", { ascending: true });

    if (ptError) {
      return { credits: [], error: `DB error: ${ptError.message}`, source: "local" };
    }

    // If we have local credits, use them
    if (personTitles && personTitles.length > 0) {
      const credits: NormalizedCredit[] = personTitles
        .filter((pt) => pt.titles) // Only include entries with valid title references
        .map((pt) => {
          const t = pt.titles as unknown as {
            tmdb_id: number | null;
            title: string;
            release_year: number | null;
            media_type: string;
            poster_path: string | null;
          };
          return {
            tmdbId: t.tmdb_id,
            title: t.title,
            originalTitle: t.title,
            character: pt.character ?? "",
            mediaType: t.media_type,
            releaseYear: t.release_year,
            posterPath: t.poster_path,
            backdropPath: null,
            voteAverage: 0,
            popularity: 0,
            genreIds: [],
          };
        });

      return { credits, error: null, source: "local" };
    }

    // Fallback: person not synced yet, try live TMDb
    const { data: person } = await supabase
      .from("people")
      .select("tmdb_person_id, name")
      .eq("id", personId)
      .single();

    if (!person?.tmdb_person_id) {
      return { credits: [], error: "Person has no TMDb ID — cannot fetch credits", source: "local" };
    }

    const liveCredits = await tmdb.getTitlesForPerson(person.tmdb_person_id);
    return { credits: liveCredits, error: null, source: "live" };
  } catch (err) {
    return {
      credits: [],
      error: err instanceof Error ? err.message : "Failed to fetch credits",
      source: "local",
    };
  }
}
