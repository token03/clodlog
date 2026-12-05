import type { CardScanMatch } from './types';

export interface TemporalConsensusUpdate {
  lockedMatch: CardScanMatch | null;
  candidates: CardScanMatch[];
  progress: number;
}

interface VoteEntry {
  cardId: string;
  score: number;
  visualScore: number;
  ocrBoost: number;
  margin: number;
  match: CardScanMatch;
}

function getMargin(matches: CardScanMatch[]): number {
  if (matches.length === 0) return 0;
  if (matches.length === 1) return matches[0]!.score;
  return matches[0]!.score - matches[1]!.score;
}

/**
 * Multi-frame consensus tracker:
 * - Eliminates single-frame motion blur glitches
 * - Auto-locks instantaneously on unmistakable visual+OCR confirmation
 * - Locks in 2-3 frames (~150-250ms) on steady visual recognition
 */
export class TemporalConsensusTracker {
  private history: VoteEntry[] = [];
  private missCount = 0;

  reset(): void {
    this.history = [];
    this.missCount = 0;
  }

  recordMiss(): TemporalConsensusUpdate {
    this.missCount++;
    if (this.missCount >= 4) {
      this.history = [];
    }
    return {
      lockedMatch: null,
      candidates: [],
      progress: 0,
    };
  }

  push(matches: CardScanMatch[]): TemporalConsensusUpdate {
    const top1 = matches[0];
    if (!top1 || (top1.visualScore < 0.50 && top1.score < 0.84)) {
      return this.recordMiss();
    }

    this.missCount = 0;
    const margin = getMargin(matches);
    const entry: VoteEntry = {
      cardId: top1.cardId,
      score: top1.score,
      visualScore: top1.visualScore,
      ocrBoost: top1.ocrBoost,
      margin,
      match: top1,
    };

    this.history.push(entry);
    if (this.history.length > 5) {
      this.history.shift();
    }

    // 1. Instant lock: unmistakable visual + strong margin, OR verified multi-field OCR identity
    const instantVisualLock =
      top1.visualScore >= 0.85 && (margin >= 0.10 || top1.ocrBoost >= 0.10);
    const instantOcrLock =
      (top1.visualScore >= 0.68 && top1.ocrBoost >= 0.18 && margin >= 0.08) ||
      (top1.score >= 0.86 && top1.ocrBoost >= 0.24 && margin >= 0.14);
    if (instantVisualLock || instantOcrLock) {
      return {
        lockedMatch: top1,
        candidates: matches.slice(0, 3),
        progress: 1,
      };
    }

    // 2. Two consecutive agreeing frames (~150ms)
    const n = this.history.length;
    if (n >= 2) {
      const prev = this.history[n - 2]!;
      if (prev.cardId === entry.cardId) {
        const avgScore = (prev.score + entry.score) * 0.5;
        const avgMargin = (prev.margin + entry.margin) * 0.5;
        if (avgScore >= 0.78 || (avgScore >= 0.71 && avgMargin >= 0.055)) {
          return {
            lockedMatch: top1,
            candidates: matches.slice(0, 3),
            progress: 1,
          };
        }
      }
    }

    // 3. Majority consensus (3 of last 4 frames) for harder holos/glare (~250ms)
    if (n >= 3) {
      const recent = this.history.slice(-4);
      const votes = recent.filter((e) => e.cardId === entry.cardId);
      if (votes.length >= 3) {
        const avgScore = votes.reduce((s, e) => s + e.score, 0) / votes.length;
        const avgMargin = votes.reduce((s, e) => s + e.margin, 0) / votes.length;
        if (avgScore >= 0.66 && avgMargin >= 0.035) {
          return {
            lockedMatch: top1,
            candidates: matches.slice(0, 3),
            progress: 1,
          };
        }
      }
    }

    // Progress indicator (0..0.85) for subtle corner glow feedback
    const recentSame = this.history
      .slice(-3)
      .filter((e) => e.cardId === entry.cardId).length;
    const progress = Math.min(0.85, (recentSame / 3) * 0.6 + Math.max(0, top1.score - 0.55));

    return {
      lockedMatch: null,
      candidates: top1.score >= 0.58 ? matches.slice(0, 3) : [],
      progress,
    };
  }
}
