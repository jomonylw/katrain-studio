import type { AnalysisUpdate, StoneColor } from "@/types/katrain";

export type MoveFeedbackMode = "off" | "positive" | "coach";

export type MoveFeedbackTier = "divine" | "brilliant" | "best" | "inaccuracy" | "blunder";

export interface MoveFeedbackEvent {
  id: number;
  nodeId: string;
  moveNumber: number;
  gtp: string;
  coords: [number, number];
  player: StoneColor;
  tier: MoveFeedbackTier;
  pointsLost: number;
  streak: number;
  createdAt: number;
}

export interface GameFeedbackStats {
  bestCount: number;
  brilliantCount: number;
  divineCount: number;
  divineMoves: { moveNumber: number; gtp: string }[];
  currentStreak: number;
  maxStreak: number;
}

export function emptyFeedbackStats(): GameFeedbackStats {
  return {
    bestCount: 0,
    brilliantCount: 0,
    divineCount: 0,
    divineMoves: [],
    currentStreak: 0,
    maxStreak: 0,
  };
}

export interface InstantEvalResult {
  tier: "divine" | "brilliant" | "best";
  pointsLost: number;
  scoreGap?: number;
  wrGap?: number;
}

/**
 * Stage A (0ms): evaluate a newly played human move immediately against the cached
 * KataGo candidate moves from the parent position.
 */
export function evaluateFromParentCache(params: {
  coords: [number, number];
  moveNumber: number;
  boardSize: [number, number];
  parentAnalysis: AnalysisUpdate | null;
}): InstantEvalResult | null {
  const { coords, moveNumber, boardSize, parentAnalysis } = params;
  if (!parentAnalysis || !parentAnalysis.candidate_moves?.length) return null;
  if (moveNumber <= 4) return null;

  const matched = parentAnalysis.candidate_moves.find(
    (c) => c.coords && c.coords[0] === coords[0] && c.coords[1] === coords[1]
  );
  if (!matched || matched.order !== 0) return null;

  const second = parentAnalysis.candidate_moves.find((c) => c.order === 1);
  const scoreGap = second ? Math.abs((matched.scoreLead ?? 0) - (second.scoreLead ?? 0)) : 0;
  const wrGap = second ? Math.abs((matched.winrate ?? 0) - (second.winrate ?? 0)) : 0;
  const prior = typeof matched.prior === "number" ? matched.prior : null;
  const parentWr = typeof parentAnalysis.winrate === "number" ? parentAnalysis.winrate : 0.5;
  const isGarbageTime = parentWr > 0.96 || parentWr < 0.04;
  const isSmallBoard = boardSize[0] <= 11;

  // Legendary hidden tier: Divine Move ("神之一手")
  const divinePriorLimit = isSmallBoard ? 0.12 : 0.08;
  const divineScoreGap = isSmallBoard ? 2.5 : 3.0;
  if (
    moveNumber >= 10 &&
    !isGarbageTime &&
    prior !== null &&
    prior < divinePriorLimit &&
    (scoreGap >= divineScoreGap || wrGap >= 0.12)
  ) {
    return { tier: "divine", pointsLost: 0, scoreGap, wrGap };
  }

  // Brilliant move ("!! 妙手"): require midgame contact (>= move 9 on 9x9, >= move 12 on larger boards)
  // and exclude obvious forced/instinctive responses (prior >= 0.55) so opening moves stay "AI Best".
  const brilliantMinMove = isSmallBoard ? 9 : 12;
  const notObvious = prior === null || prior < 0.55;
  if (
    moveNumber >= brilliantMinMove &&
    !isGarbageTime &&
    ((prior !== null && prior < 0.3 && (scoreGap >= 0.8 || wrGap >= 0.04)) ||
      (notObvious && (scoreGap >= 1.5 || wrGap >= 0.08)))
  ) {
    return { tier: "brilliant", pointsLost: 0, scoreGap, wrGap };
  }

  // Avoid cheap spam on forced obvious endgame dame in already-decided games
  if (isGarbageTime && prior !== null && prior > 0.8 && scoreGap < 1.0) {
    return null;
  }

  return {
    tier: "best",
    pointsLost: Math.max(0, Number(matched.pointsLost ?? 0)),
  };
}

export interface NodeEvalResult {
  tier: MoveFeedbackTier | null;
  pointsLost: number;
  keepsStreak: boolean;
}

/**
 * Stage B (post-analysis): evaluate from exact KataGo points_lost (from either the node's own
 * analysis or `stone_evals` after AI has already replied).
 */
export function evaluatePointsLost(params: {
  moveNumber: number;
  pointsLost: number;
  mode: MoveFeedbackMode;
  winrate?: number | null;
}): NodeEvalResult {
  const { moveNumber, pointsLost, mode, winrate } = params;
  const isGarbageTime =
    typeof winrate === "number" && Number.isFinite(winrate) && (winrate > 0.96 || winrate < 0.04);

  // Human played a move that actually beat KataGo's prior 500-visit top choice by >= 1.5 pts!
  if (moveNumber >= 10 && !isGarbageTime && pointsLost <= -1.5) {
    return {
      tier: "divine",
      pointsLost: 0,
      keepsStreak: true,
    };
  }

  if (pointsLost <= 0.35) {
    const counts = moveNumber > 4;
    return {
      tier: counts ? "best" : null,
      pointsLost: Math.max(0, pointsLost),
      keepsStreak: counts,
    };
  }

  if (mode === "coach") {
    if (pointsLost >= 4.0) {
      return { tier: "blunder", pointsLost, keepsStreak: false };
    }
    if (pointsLost >= 2.0) {
      return { tier: "inaccuracy", pointsLost, keepsStreak: false };
    }
  }

  return {
    tier: null,
    pointsLost,
    keepsStreak: false,
  };
}
