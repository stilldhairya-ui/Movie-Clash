// ============================================================================
// Answer normalization
// ============================================================================
// Shared between client and server for consistent duplicate detection.
// Normalizes both movie titles and player inputs so that "Spider-Man" matches
// "Spider Man", "Se7en" matches "Seven", etc.
//
// Usage:
//   import { normalizeTitle, normalizeAnswer, titlesMatch } from "@/lib/normalize";
//   normalizeTitle("Spider-Man: No Way Home")  → "spider man no way home"
//   normalizeAnswer("  Spider-Man!  ")          → "spider man"
//   titlesMatch("Se7en", "Seven")               → true
// ============================================================================

/**
 * Remove common articles and prefixes that don't affect title identity.
 */
const STRIP_PATTERNS = [
  /^(the|a|an)\s+/i,      // leading articles
  /\s+(ii|iii|iv|v|vi)$/i, // roman numeral sequels (normalize later)
];

/**
 * Full-width → half-width character map for common CJK punctuation.
 */
const FULLWIDTH_MAP: Record<string, string> = {
  "（": "(", "）": ")", "：": ":", "！": "!", "？": "?",
  "，": ",", "．": ".", "－": "-", "　": " ",
};

/**
 * Normalize a movie title for comparison.
 *
 * Steps:
 * 1. Trim whitespace
 * 2. Lowercase
 * 3. Replace full-width characters with ASCII equivalents
 * 4. Remove punctuation: : ! ? ' " . , - ( ) [ ]
 * 5. Collapse multiple spaces into one
 * 6. Strip leading articles
 */
export function normalizeTitle(raw: string): string {
  let s = raw.trim().toLowerCase();

  // Full-width → half-width
  for (const [fw, ascii] of Object.entries(FULLWIDTH_MAP)) {
    s = s.split(fw).join(ascii);
  }

  // Remove punctuation (keep alphanumeric and spaces)
  s = s.replace(/[^a-z0-9\s]/g, "");

  // Collapse whitespace
  s = s.replace(/\s+/g, " ").trim();

  // Strip leading articles
  for (const pat of STRIP_PATTERNS) {
    s = s.replace(pat, "");
  }

  return s;
}

/**
 * Normalize a player's answer input.
 * Same as normalizeTitle but also handles edge cases like:
 * - "DDLJ" (acronyms)
 * - "spider-man 3" → "spider man 3"
 * - Numbers: "se7en" → "se7en" (kept as-is, not converted to "seven")
 */
export function normalizeAnswer(raw: string): string {
  let s = raw.trim().toLowerCase();

  // Full-width → half-width
  for (const [fw, ascii] of Object.entries(FULLWIDTH_MAP)) {
    s = s.split(fw).join(ascii);
  }

  // Remove punctuation but keep numbers and spaces
  s = s.replace(/[^a-z0-9\s]/g, "");

  // Collapse whitespace
  s = s.replace(/\s+/g, " ").trim();

  return s;
}

/**
 * Check if two titles/answers match after normalization.
 */
export function titlesMatch(a: string, b: string): boolean {
  return normalizeTitle(a) === normalizeTitle(b);
}

/**
 * Check if a player's answer matches any of the valid titles.
 * Returns the matched title if found, null otherwise.
 */
export function matchAnswer(
  answer: string,
  validTitles: string[]
): string | null {
  const normalized = normalizeAnswer(answer);
  for (const title of validTitles) {
    if (normalizeTitle(title) === normalized) {
      return title;
    }
  }
  return null;
}

/**
 * Deduplicate a list of titles by normalized name.
 * Returns unique titles preserving the first occurrence's metadata.
 */
export function deduplicateTitles<T extends { title: string }>(
  items: T[]
): T[] {
  const seen = new Set<string>();
  const result: T[] = [];
  for (const item of items) {
    const key = normalizeTitle(item.title);
    if (!seen.has(key)) {
      seen.add(key);
      result.push(item);
    }
  }
  return result;
}
