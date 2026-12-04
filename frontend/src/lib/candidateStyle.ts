import type { CandidateMove } from "@/types/katrain";

export type CandidateStyle = "calm" | "sharp";

export interface CandidateStyleTag {
  style: CandidateStyle;
  scoreStdev: number;
}

/**
 * Relative calm-vs-sharp classifier across viable candidate moves in the same position.
 *
 * Uses the median `scoreStdev` of viable moves (pointsLost <= 1.2, visits >= 5) rather than
 * fixed global thresholds, because opening positions naturally have much higher scoreStdev
 * than endgame positions. Returns labels only when a candidate diverges meaningfully from
 * its peers (>= 15% relative AND >= 2.0 points absolute difference).
 */
export function classifyCandidateStyles(
  candidates: CandidateMove[]
): Map<string, CandidateStyleTag> {
  const result = new Map<string, CandidateStyleTag>();
  const viable = candidates.filter(
    (c) =>
      typeof c.scoreStdev === "number" &&
      Number.isFinite(c.scoreStdev) &&
      c.scoreStdev > 0 &&
      c.pointsLost <= 1.2 &&
      c.visits >= 5
  );
  if (viable.length < 2) return result;

  const sorted = viable.map((c) => c.scoreStdev as number).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median =
    sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;

  for (const c of viable) {
    const sd = c.scoreStdev as number;
    if (sd <= median * 0.85 && median - sd >= 2.0) {
      result.set(c.move, { style: "calm", scoreStdev: sd });
    } else if (sd >= median * 1.15 && sd - median >= 2.0) {
      result.set(c.move, { style: "sharp", scoreStdev: sd });
    }
  }
  return result;
}
