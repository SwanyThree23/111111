// Pure poll helpers (no DB).
export function tally(optionCount: number, votes: { optionIndex: number }[]): number[] {
  const counts = new Array<number>(optionCount).fill(0);
  for (const v of votes) if (v.optionIndex >= 0 && v.optionIndex < optionCount) counts[v.optionIndex]++;
  return counts;
}

// Index of the single leader, or null when nobody voted or the top spot is tied.
export function winnerIndex(counts: number[]): number | null {
  const max = Math.max(0, ...counts);
  if (max === 0) return null;
  const leaders = counts.flatMap((c, i) => (c === max ? [i] : []));
  return leaders.length === 1 ? leaders[0] : null;
}
