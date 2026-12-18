// Pure helpers for creator retention analytics (no DB access, unit-testable).

export interface Sample { at: number; viewers: number }

// Average concurrent viewers per slice of the broadcast, as a share of the peak (1 = peak).
// Returns null when there are too few samples for a meaningful curve.
export function retentionCurve(samples: Sample[], start: number, end: number, buckets = 10): number[] | null {
  if (samples.length < 3 || end <= start) return null;
  const peak = Math.max(...samples.map((s) => s.viewers));
  if (peak <= 0) return null;
  const width = (end - start) / buckets;
  const sums = new Array<number>(buckets).fill(0);
  const counts = new Array<number>(buckets).fill(0);
  for (const s of samples) {
    if (s.at < start || s.at > end) continue;
    const i = Math.min(buckets - 1, Math.floor((s.at - start) / width));
    sums[i] += s.viewers; counts[i] += 1;
  }
  // Empty buckets carry the previous value so sparse sampling doesn't show false drops.
  const out: number[] = [];
  let prev = 0;
  for (let i = 0; i < buckets; i++) {
    const v = counts[i] ? sums[i] / counts[i] / peak : prev;
    out.push(Math.round(v * 1000) / 1000); prev = v;
  }
  return out;
}

// Share of people in each stream's audience (by id) who show up again in the next stream, averaged over pairs.
export function nextStreamReturnRate(audiences: Set<string>[]): number | null {
  const rates: number[] = [];
  for (let i = 0; i + 1 < audiences.length; i++) {
    if (audiences[i].size === 0) continue;
    let back = 0;
    for (const id of audiences[i]) if (audiences[i + 1].has(id)) back++;
    rates.push(back / audiences[i].size);
  }
  return rates.length ? rates.reduce((a, b) => a + b, 0) / rates.length : null;
}

// Share of distinct people seen in at least two different streams.
export function repeatRate(audiences: Set<string>[]): number | null {
  const seen = new Map<string, number>();
  for (const a of audiences) for (const id of a) seen.set(id, (seen.get(id) ?? 0) + 1);
  if (seen.size === 0) return null;
  let repeat = 0;
  for (const n of seen.values()) if (n >= 2) repeat++;
  return repeat / seen.size;
}
