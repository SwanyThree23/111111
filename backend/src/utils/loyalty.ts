// Pure loyalty scoring (no DB). Public-facing: never exposes money amounts, only points.

export const MAX_CHAT_POINTS = 200;

export function xpFor(attended: number, messages: number, tipCents: number): number {
  return attended * 10 + Math.min(messages, MAX_CHAT_POINTS) + Math.floor(tipCents / 100) * 5;
}

// Current streak = how many of the creator's most recent streams, back to back, the fan attended.
// `attendedByStream` is ordered oldest -> newest, true when the fan watched that stream.
export function currentStreak(attendedByStream: boolean[]): number {
  let n = 0;
  for (let i = attendedByStream.length - 1; i >= 0 && attendedByStream[i]; i--) n++;
  return n;
}

export function longestStreak(attendedByStream: boolean[]): number {
  let best = 0, run = 0;
  for (const a of attendedByStream) { run = a ? run + 1 : 0; best = Math.max(best, run); }
  return best;
}

export function badgesFor(attended: number, streak: number, tipped: boolean): string[] {
  const out: string[] = [];
  if (streak >= 10) out.push('Streak 10');
  else if (streak >= 5) out.push('Streak 5');
  else if (streak >= 3) out.push('Streak 3');
  if (attended >= 10) out.push('Veteran');
  else if (attended >= 3) out.push('Regular');
  if (tipped) out.push('Supporter');
  return out;
}
