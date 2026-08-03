// ============================================================================
// Answer validation and scoring
// ============================================================================
// Validates player answers against TMDb credits and computes per-round
// scoring with deduplication penalties.
//
// Scoring model:
//   - Each player starts with `initialPoints` (default 100)
//   - Unique correct answer = no penalty (0 score_change)
//   - Duplicate correct answer = penalty of `groupSize` per player in group
//   - Wrong or blank answer = penalty of `wrongAnswerPenalty` (default 5)
//   - Players eliminated when their score drops to 0 or below
//
// Usage:
//   import { validateRound } from "@/lib/scoring";
//   const results = validateRound(submissions, validTitles, { initialPoints: 100 });
// ============================================================================

import { normalizeTitle } from "@/lib/normalize";

// ── Types ───────────────────────────────────────────────────────────────────

export interface SubmissionInput {
  id: string;
  room_player_id: string;
  answer: string;
}

export interface ValidationResult {
  submissionId: string;
  playerId: string;
  answer: string;
  normalized: string;
  isValid: boolean;
  matchedTitle: string | null;
  isDuplicate: boolean;
  groupSize: number;
  scoreChange: number;
}

export interface ScoringOptions {
  initialPoints: number;
  /** Penalty for wrong or blank answers (default: 5) */
  wrongAnswerPenalty?: number;
  /** Penalty for duplicate answers (default: 0 = groupSize penalty) */
  duplicatePenalty?: number;
}

// ── Core validation ─────────────────────────────────────────────────────────

/**
 * Validate a single answer against the list of valid TMDb titles.
 */
export function validateAnswer(
  answer: string,
  validTitles: string[]
): { isValid: boolean; matchedTitle: string | null; normalized: string } {
  // Normalize like a title so leading articles on the answer are stripped too:
  // "The Lunchbox" matches the stored title "Lunchbox".
  const normalized = normalizeTitle(answer);
  if (!normalized) {
    return { isValid: false, matchedTitle: null, normalized };
  }

  for (const title of validTitles) {
    if (normalizeTitle(title) === normalized) {
      return { isValid: true, matchedTitle: title, normalized };
    }
  }

  return { isValid: false, matchedTitle: null, normalized };
}

/**
 * Validate all submissions for a round and compute scores.
 *
 * @param submissions - All submissions for this round
 * @param validTitles - TMDb titles this person appeared in
 * @param options - Scoring configuration
 */
export function validateRound(
  submissions: SubmissionInput[],
  validTitles: string[],
  options: ScoringOptions
): ValidationResult[] {
  const { wrongAnswerPenalty = 5 } = options;

  // Step 1: Validate each answer
  const validated = submissions.map((sub) => {
    const { isValid, matchedTitle, normalized } = validateAnswer(
      sub.answer,
      validTitles
    );
    return {
      submissionId: sub.id,
      playerId: sub.room_player_id,
      answer: sub.answer,
      normalized,
      isValid,
      matchedTitle,
      isDuplicate: false,
      groupSize: 0,
      scoreChange: 0,
    };
  });

  // Step 2: Count occurrences of each normalized answer (only valid answers)
  const validCounts = new Map<string, number>();
  for (const v of validated) {
    if (v.isValid) {
      validCounts.set(v.normalized, (validCounts.get(v.normalized) ?? 0) + 1);
    }
  }

  // Step 3: Mark duplicates and assign scores
  for (const v of validated) {
    if (!v.isValid) {
      // Wrong or blank answer — apply the wrong answer penalty (default -5)
      v.scoreChange = -wrongAnswerPenalty;
      continue;
    }

    const groupSize = validCounts.get(v.normalized) ?? 1;
    v.groupSize = groupSize;
    v.isDuplicate = groupSize > 1;

    if (v.isDuplicate) {
      // Duplicate: penalty = groupSize (per the spec)
      v.scoreChange = -groupSize;
    } else {
      // Unique correct answer: no penalty
      v.scoreChange = 0;
    }
  }

  return validated;
}

/**
 * Compute final scores after a round.
 * Takes initial scores + validation results, returns updated scores per player.
 */
export function computeFinalScores(
  initialScores: Map<string, number>,
  results: ValidationResult[]
): Map<string, number> {
  const finalScores = new Map(initialScores);

  for (const r of results) {
    const current = finalScores.get(r.playerId) ?? 0;
    finalScores.set(r.playerId, current + r.scoreChange);
  }

  return finalScores;
}
