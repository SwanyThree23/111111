// Pure fan segmentation (no DB). One segment per fan, highest priority first.
export type Segment = 'at_risk' | 'superfan' | 'regular' | 'new' | 'casual';

export interface FanFacts {
  tipCents: number;
  streamsAttended: number;   // distinct streams watched >= 30s
  firstSeen: number;         // ms
  lastSeen: number;          // ms
}

const DAY = 24 * 60 * 60 * 1000;

export function classifyFan(f: FanFacts, now: number): Segment {
  if (f.streamsAttended >= 3 && now - f.lastSeen > 30 * DAY) return 'at_risk';
  if (f.tipCents >= 2000 || (f.streamsAttended >= 5 && f.tipCents > 0)) return 'superfan';
  if (f.streamsAttended >= 3) return 'regular';
  if (now - f.firstSeen <= 14 * DAY) return 'new';
  return 'casual';
}
