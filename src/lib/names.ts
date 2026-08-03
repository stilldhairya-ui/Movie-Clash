// ============================================================================
// Nickname helpers
// ============================================================================
// Movie-themed default nicknames for players who don't want to type their own,
// plus helpers to guarantee uniqueness inside a room.
//
// Usage:
//   import { resolveNickname, makeUniqueName } from "@/lib/names";
//   const name = makeUniqueName(resolveNickname(input), takenNames);
// ============================================================================

const PREFIXES = [
  "Popcorn", "Couch", "Snape", "Bollywood", "Hollywood", "Binge", "Reel",
  "Scene", "Flick", "Silver", "Golden", "Cinema", "Block", "Bloop", "Star",
  "Action", "Drama", "Comedy", "Midnight", "BoxOffice", "Screen", "Director",
  "Cameo", "Sequel", "Preview", "Projector", "Soundtrack", "Chameleon",
];

const SUFFIXES = [
  "Pirate", "Critic", "Movie", "Maniac", "Buff", "Watcher", "Addict", "Pro",
  "Rookie", "King", "Queen", "Buddy", "Hunter", "Snob", "Maven", "Guru",
  "Fan", "Nerd", "Ghost", "Legend", "Villain", "Hero", "Wizard", "Empire",
];

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

/** Generate a quirky, movie-themed default nickname. */
export function generateDefaultNickname(): string {
  let name = `${pick(PREFIXES)}${pick(SUFFIXES)}`;
  // Avoid silly collisions like "PopcornPopcorn".
  if (name.length > 20) {
    name = name.slice(0, 20);
  }
  return name;
}

/**
 * Resolve a raw nickname input into a valid display name.
 * Falls back to a random default when blank or too long.
 */
export function resolveNickname(raw: string | null | undefined): string {
  const trimmed = raw?.trim() ?? "";
  if (trimmed.length >= 1 && trimmed.length <= 20) return trimmed;
  return generateDefaultNickname();
}

/**
 * Guarantee uniqueness against a set of already-taken names by appending
 * a number ("PopcornPirate2", "PopcornPirate3", ...).
 */
export function makeUniqueName(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  const head = base.slice(0, 17);
  let i = 2;
  while (i < 999) {
    const candidate = `${head}${i}`;
    if (!taken.has(candidate)) return candidate;
    i += 1;
  }
  return `${head}${Math.floor(Math.random() * 1000)}`;
}
