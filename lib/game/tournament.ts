import { costOf, type Entry, type RunResult } from './model';

export type Difficulty = RunResult['difficulty'];

/** Official competition uses the best of three runs, with cost as the final performance tie-break. */
export function compareResults(a: RunResult, b: RunResult): number {
  if (a.success !== b.success) return a.success ? -1 : 1;
  if (a.success && a.time !== b.time) return a.time - b.time;
  if (!a.success && a.progress !== b.progress) return b.progress - a.progress;
  return a.cost - b.cost;
}

export function bestResult(entry: Entry, difficulty: Difficulty = 'standard'): RunResult | undefined {
  return entry.results.filter(result => result.difficulty === difficulty).slice().sort(compareResults)[0];
}

/** A zero comparator is a real performance tie; names or submission order never break it. */
export function compareEntries(a: Entry, b: Entry, difficulty: Difficulty = 'standard'): number {
  const ar = bestResult(a, difficulty), br = bestResult(b, difficulty);
  if (ar && !br) return -1;
  if (!ar && br) return 1;
  if (ar && br) return compareResults(ar, br);
  return costOf(a.design) - costOf(b.design);
}

export function rankEntries(entries: Entry[], difficulty: Difficulty = 'standard'): Entry[] {
  return [...entries].sort((a, b) => compareEntries(a, b, difficulty) || a.nickname.localeCompare(b.nickname) || a.id.localeCompare(b.id));
}

export function getFirstPlaceTie(entries: Entry[], difficulty: Difficulty = 'standard'): string[] {
  const ranked = rankEntries(entries.filter(entry => bestResult(entry, difficulty)), difficulty);
  if (!ranked.length) return [];
  return ranked.filter(entry => compareEntries(entry, ranked[0], difficulty) === 0).map(entry => entry.id).sort();
}

function hash32(value: string): number {
  let valueHash = 2166136261;
  for (let i = 0; i < value.length; i++) valueHash = Math.imul(valueHash ^ value.charCodeAt(i), 16777619);
  valueHash += valueHash << 13; valueHash ^= valueHash >>> 7;
  valueHash += valueHash << 3; valueHash ^= valueHash >>> 17; valueHash += valueHash << 5;
  return valueHash >>> 0;
}

/** Reproducible draw. Freeze and publish the seed before sudden-death runs begin. */
export function resolveSeededTie(ids: string[], seed: string): { championId: string | null; seed: string; order: string[] } {
  const contestants = [...new Set(ids)].sort();
  const context = `${seed}|${contestants.join('|')}`;
  const order = contestants.sort((a, b) => hash32(`${context}|${a}`) - hash32(`${context}|${b}`) || a.localeCompare(b));
  return { championId: order[0] ?? null, seed, order };
}
