import { create } from "zustand";

import { wsClient } from "@/api/wsClient";
import { soundEngine, type SoundName } from "@/lib/audio";
import {
  emptyFeedbackStats,
  evaluateFromParentCache,
  evaluatePointsLost,
  type GameFeedbackStats,
  type MoveFeedbackEvent,
  type MoveFeedbackMode,
  type MoveFeedbackTier,
} from "@/lib/moveFeedback";
import type { AnalysisUpdate, GameStateSnapshot, GraphData, StoneColor } from "@/types/katrain";

const MODE_STORAGE_KEY = "kt_move_feedback_mode";
const SOUND_STORAGE_KEY = "kt_move_feedback_sound";

function loadMode(): MoveFeedbackMode {
  try {
    const raw = localStorage.getItem(MODE_STORAGE_KEY);
    if (raw === "off" || raw === "positive" || raw === "coach") return raw;
  } catch {
    /* ignore */
  }
  return "positive";
}

function loadSound(): boolean {
  try {
    const raw = localStorage.getItem(SOUND_STORAGE_KEY);
    if (raw === "0" || raw === "false") return false;
  } catch {
    /* ignore */
  }
  return true;
}

interface PendingHumanMove {
  nodeId: string;
  parentNodeId: string | null;
  prevHumanMoveNumber: number | null;
  moveNumber: number;
  coords: [number, number];
  gtp: string;
  player: StoneColor;
  boardSize: [number, number];
}

export interface ComboBannerState {
  id: number;
  streak: number;
  createdAt: number;
}

export type AchievementRarity = "bronze" | "silver" | "gold" | "emerald" | "amethyst" | "divine";

export interface AchievementUnlockToast {
  seq: number;
  id: string;
  rarity: AchievementRarity;
  tierIndex?: number;
  maxTiers?: number;
}

interface FeedbackStoreState {
  mode: MoveFeedbackMode;
  soundEnabled: boolean;
  gameId: string | null;
  activeBurst: MoveFeedbackEvent | null;
  pinnedBadge: MoveFeedbackEvent | null;
  comboBanner: ComboBannerState | null;
  unlockToast: AchievementUnlockToast | null;
  stats: GameFeedbackStats;

  setMode: (mode: MoveFeedbackMode) => void;
  setSoundEnabled: (enabled: boolean) => void;
  clearVisuals: () => void;
  clearUnlockToast: () => void;
  resetForGame: (gameId: string | null) => void;
  cacheAnalysis: (analysis: AnalysisUpdate, globalSoundOn: boolean) => void;
  onGraphUpdate: (graph: GraphData, globalSoundOn: boolean) => void;
  onStateSnapshot: (
    prevGs: GameStateSnapshot | null,
    nextGs: GameStateSnapshot,
    globalSoundOn: boolean
  ) => void;
}

// Non-reactive caches to avoid unnecessary React re-renders during high-frequency analysis
const parentAnalysisCache = new Map<string, AnalysisUpdate>();
const evaluatedNodes = new Set<string>();
let pendingMoves: PendingHumanMove[] = [];
/** Tracks the moveNumber of the most recent human move (> 4) to enforce strict consecutive streaks. */
let lastHumanMoveNumber: number | null = null;
let lastStreakMoveNumber: number | null = null;
let eventSeq = 0;

function comboSoundForStreak(streak: number): SoundName {
  if (streak >= 8) return "feedback_combo_5";
  if (streak >= 5) return "feedback_combo_4";
  if (streak === 4) return "feedback_combo_3";
  if (streak === 3) return "feedback_combo_2";
  return "feedback_combo_1";
}

function playFeedbackSound(
  tier: MoveFeedbackTier | null,
  streak: number,
  keepsStreak: boolean,
  enabled: boolean,
  globalSoundOn: boolean
) {
  if (!enabled || !globalSoundOn) return;

  let name: SoundName | null = null;
  let vol = 0.3;
  let delayMs = 85;

  if (tier === "divine") {
    name = "feedback_divine";
    vol = 0.42;
    delayMs = 75;
  } else if (tier === "brilliant") {
    name = "feedback_brilliant";
    vol = 0.36;
    delayMs = 75;
  } else if (keepsStreak && streak >= 3) {
    // Pentatonic pitch-escalating combo chime: gentle and clear, never startling
    name = comboSoundForStreak(streak);
    vol = Math.min(0.36, 0.27 + streak * 0.012);
    delayMs = 85;
  } else if (tier === "best") {
    name = "feedback_best";
    vol = 0.3;
    delayMs = 85;
  } else if (keepsStreak && streak === 2) {
    name = "feedback_combo_1";
    vol = 0.25;
    delayMs = 90;
  } else if (tier === "blunder") {
    name = "feedback_blunder";
    vol = 0.28;
    delayMs = 55;
  }

  if (!name) return;
  const soundToPlay = name;
  window.setTimeout(() => {
    void soundEngine.play(soundToPlay, vol);
  }, delayMs);
}

export const useFeedbackStore = create<FeedbackStoreState>((set, get) => {
  const commitFeedback = (
    move: PendingHumanMove,
    tier: MoveFeedbackTier | null,
    pointsLost: number,
    keepsStreak: boolean,
    globalSoundOn: boolean,
    expectedPrevHumanMoveNumber: number | null,
    meta?: { scoreGap?: number; wrGap?: number }
  ) => {
    const state = get();
    const prevStats = state.stats;
    // Strict consecutive check: only continue streak if the immediately preceding human move
    // also kept the streak (never carry a streak across a missed/blundered/unresolved move!).
    const canContinue =
      keepsStreak &&
      expectedPrevHumanMoveNumber !== null &&
      lastStreakMoveNumber === expectedPrevHumanMoveNumber;
    const nextStreak = keepsStreak ? (canContinue ? prevStats.currentStreak + 1 : 1) : 0;
    if (keepsStreak) {
      lastStreakMoveNumber = move.moveNumber;
    } else if (lastStreakMoveNumber === null || move.moveNumber >= lastStreakMoveNumber) {
      lastStreakMoveNumber = null;
    }

    const nextStats: GameFeedbackStats = {
      bestCount: prevStats.bestCount + (tier === "best" ? 1 : 0),
      brilliantCount: prevStats.brilliantCount + (tier === "brilliant" ? 1 : 0),
      divineCount: prevStats.divineCount + (tier === "divine" ? 1 : 0),
      divineMoves:
        tier === "divine"
          ? [...prevStats.divineMoves, { moveNumber: move.moveNumber, gtp: move.gtp }]
          : prevStats.divineMoves,
      currentStreak: nextStreak,
      maxStreak: Math.max(prevStats.maxStreak, nextStreak),
    };

    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const patch: Partial<FeedbackStoreState> = { stats: nextStats };

    if (tier) {
      eventSeq += 1;
      const evt: MoveFeedbackEvent = {
        id: eventSeq,
        nodeId: move.nodeId,
        moveNumber: move.moveNumber,
        gtp: move.gtp,
        coords: move.coords,
        player: move.player,
        tier,
        pointsLost,
        streak: nextStreak,
        createdAt: now,
      };
      patch.activeBurst = evt;
      patch.pinnedBadge = evt;
    }

    // Live persistent combo meter starting at 2-in-a-row!
    if (keepsStreak && nextStreak >= 2) {
      eventSeq += 1;
      patch.comboBanner = {
        id: eventSeq,
        streak: nextStreak,
        createdAt: now,
      };
    } else if (!keepsStreak && state.comboBanner) {
      patch.comboBanner = null;
    }

    playFeedbackSound(tier, nextStreak, keepsStreak, state.soundEnabled, globalSoundOn);
    set(patch);

    // Persist career achievements asynchronously whenever a positive tier or 3+ streak happens
    const isPositiveTier = tier === "best" || tier === "brilliant" || tier === "divine";
    if (isPositiveTier || (keepsStreak && nextStreak >= 3)) {
      void wsClient
        .call("coach_achievement_record", {
          tier: isPositiveTier ? tier : null,
          streak: keepsStreak ? nextStreak : 0,
          game_id: state.gameId,
          move_number: move.moveNumber,
          gtp: move.gtp,
          board_size: move.boardSize?.[0] ?? null,
          player: move.player,
          score_gap: meta?.scoreGap ?? null,
          wr_gap: meta?.wrGap ?? null,
        })
        .then((res) => {
          const unlocked = (
            res as {
              newly_unlocked?: {
                id: string;
                rarity: AchievementRarity;
                tier_index?: number;
                max_tiers?: number;
              }[];
            } | null
          )?.newly_unlocked;
          if (unlocked && unlocked.length > 0) {
            const top = unlocked[unlocked.length - 1];
            eventSeq += 1;
            set({
              unlockToast: {
                seq: eventSeq,
                id: top.id,
                rarity: top.rarity,
                tierIndex: top.tier_index,
                maxTiers: top.max_tiers,
              },
            });
          }
        })
        .catch(() => {
          /* ignore offline */
        });
    }
  };

  return {
    mode: loadMode(),
    soundEnabled: loadSound(),
    gameId: null,
    activeBurst: null,
    pinnedBadge: null,
    comboBanner: null,
    unlockToast: null,
    stats: emptyFeedbackStats(),

    setMode: (mode) => {
      try {
        localStorage.setItem(MODE_STORAGE_KEY, mode);
      } catch {
        /* ignore */
      }
      if (mode === "off") {
        set({ mode, activeBurst: null, pinnedBadge: null, comboBanner: null });
      } else {
        set({ mode });
      }
    },

    setSoundEnabled: (soundEnabled) => {
      try {
        localStorage.setItem(SOUND_STORAGE_KEY, soundEnabled ? "1" : "0");
      } catch {
        /* ignore */
      }
      set({ soundEnabled });
    },

    clearVisuals: () => set({ activeBurst: null, pinnedBadge: null, comboBanner: null }),
    clearUnlockToast: () => set({ unlockToast: null }),

    resetForGame: (gameId) => {
      parentAnalysisCache.clear();
      evaluatedNodes.clear();
      pendingMoves = [];
      lastHumanMoveNumber = null;
      lastStreakMoveNumber = null;
      set({
        gameId,
        activeBurst: null,
        pinnedBadge: null,
        comboBanner: null,
        stats: emptyFeedbackStats(),
      });
    },

    onGraphUpdate: (graph, globalSoundOn) => {
      const state = get();
      if (state.mode === "off" || pendingMoves.length === 0 || !graph?.points?.length) return;

      const byMove = new Map<number, number>();
      for (const pt of graph.points) {
        if (typeof pt.points_lost === "number" && Number.isFinite(pt.points_lost)) {
          byMove.set(pt.move_number, pt.points_lost);
        }
      }
      if (byMove.size === 0) return;

      const remaining: PendingHumanMove[] = [];
      for (const move of pendingMoves) {
        if (evaluatedNodes.has(move.nodeId)) continue;
        const pts = byMove.get(move.moveNumber);
        if (pts === undefined) {
          remaining.push(move);
          continue;
        }
        evaluatedNodes.add(move.nodeId);
        let upgradedTier: MoveFeedbackTier | null = null;
        if (pts <= 0.35 && move.parentNodeId) {
          const parentAn = parentAnalysisCache.get(move.parentNodeId) ?? null;
          const instant = evaluateFromParentCache({
            coords: move.coords,
            moveNumber: move.moveNumber,
            boardSize: move.boardSize,
            parentAnalysis: parentAn,
          });
          if (instant) upgradedTier = instant.tier;
        }
        const evalRes = evaluatePointsLost({
          moveNumber: move.moveNumber,
          pointsLost: pts,
          mode: state.mode,
        });
        commitFeedback(
          move,
          evalRes.tier === "divine" ? "divine" : (upgradedTier ?? evalRes.tier),
          evalRes.pointsLost,
          evalRes.keepsStreak,
          globalSoundOn,
          move.prevHumanMoveNumber
        );
      }
      pendingMoves = remaining.slice(-4);
    },

    cacheAnalysis: (analysis, globalSoundOn) => {
      if (!analysis?.node_id) return;
      if (analysis.analysis_exists) {
        parentAnalysisCache.set(analysis.node_id, analysis);
        if (parentAnalysisCache.size > 32) {
          const oldest = parentAnalysisCache.keys().next().value;
          if (oldest) parentAnalysisCache.delete(oldest);
        }
      }

      const state = get();
      if (state.mode === "off" || pendingMoves.length === 0) return;

      const remaining: PendingHumanMove[] = [];
      for (const move of pendingMoves) {
        if (evaluatedNodes.has(move.nodeId)) continue;

        let resolvedPointsLost: number | null = null;
        if (
          analysis.node_id === move.nodeId &&
          analysis.analysis_exists &&
          analysis.points_lost !== null &&
          analysis.points_lost !== undefined
        ) {
          resolvedPointsLost = Number(analysis.points_lost);
        } else if (analysis.stone_evals?.length) {
          // Crucial: even after AI immediately plays the next move, `stone_evals`
          // carries the exact `points_lost` for the human's move!
          const se = analysis.stone_evals.find(
            (s) =>
              s.x === move.coords[0] &&
              s.y === move.coords[1] &&
              s.move_number === move.moveNumber &&
              s.player === move.player
          );
          if (se && typeof se.points_lost === "number" && Number.isFinite(se.points_lost)) {
            resolvedPointsLost = se.points_lost;
          }
        }

        if (resolvedPointsLost === null || !Number.isFinite(resolvedPointsLost)) {
          remaining.push(move);
          continue;
        }

        evaluatedNodes.add(move.nodeId);

        // If pointsLost is near 0, also check parent cache for brilliant/divine upgrade
        let upgradedTier: MoveFeedbackTier | null = null;
        if (resolvedPointsLost <= 0.35 && move.parentNodeId) {
          const parentAn = parentAnalysisCache.get(move.parentNodeId) ?? null;
          const instant = evaluateFromParentCache({
            coords: move.coords,
            moveNumber: move.moveNumber,
            boardSize: move.boardSize,
            parentAnalysis: parentAn,
          });
          if (instant) upgradedTier = instant.tier;
        }

        const evalRes = evaluatePointsLost({
          moveNumber: move.moveNumber,
          pointsLost: resolvedPointsLost,
          mode: state.mode,
          winrate: analysis.winrate,
        });
        commitFeedback(
          move,
          evalRes.tier === "divine" ? "divine" : (upgradedTier ?? evalRes.tier),
          evalRes.pointsLost,
          evalRes.keepsStreak,
          globalSoundOn,
          move.prevHumanMoveNumber
        );
      }

      pendingMoves = remaining.slice(-4);
    },

    onStateSnapshot: (prevGs, nextGs, globalSoundOn) => {
      const nextGameId = nextGs.game_id ?? null;
      const state = get();

      if ((nextGameId && state.gameId && nextGameId !== state.gameId) || nextGs.move_number === 0) {
        get().resetForGame(nextGameId);
        return;
      }
      if (nextGameId && !state.gameId) {
        set({ gameId: nextGameId });
      }

      // Keep human's pinnedBadge visible during AI's immediate reply (+1 move),
      // only clear when navigating backwards, jumping, or when a new human move arrives.
      if (state.pinnedBadge) {
        const delta = nextGs.move_number - state.pinnedBadge.moveNumber;
        if (delta < 0 || delta > 1) {
          set({ pinnedBadge: null });
        }
      }

      if (state.mode === "off") return;
      if (nextGs.mode !== "play" || nextGs.end_result) return;
      if (!prevGs) return;

      const isForwardStep =
        nextGs.parent_node_id === prevGs.current_node_id &&
        nextGs.move_number === prevGs.move_number + 1;
      if (!isForwardStep) {
        pendingMoves = [];
        return;
      }

      const lastMove = nextGs.last_move;
      if (!lastMove || lastMove.is_pass || !lastMove.coords) return;

      // Strictly human moves ONLY!
      const playerInfo = nextGs.players?.[lastMove.player];
      if (!playerInfo?.is_human) {
        return;
      }

      // New human move clears previous human badge
      if (state.pinnedBadge) {
        set({ pinnedBadge: null });
      }

      const nodeId = nextGs.current_node_id;
      if (evaluatedNodes.has(nodeId)) return;

      const prevHumanMn = lastHumanMoveNumber;
      if (nextGs.move_number > 4) {
        lastHumanMoveNumber = nextGs.move_number;
      }

      const move: PendingHumanMove = {
        nodeId,
        parentNodeId: prevGs.current_node_id ?? null,
        prevHumanMoveNumber: prevHumanMn,
        moveNumber: nextGs.move_number,
        coords: lastMove.coords,
        gtp: lastMove.gtp,
        player: lastMove.player,
        boardSize: nextGs.board_size,
      };

      // Stage A (0ms): instant check against parent cached KataGo candidates
      const parentAnalysis = prevGs.current_node_id
        ? parentAnalysisCache.get(prevGs.current_node_id) ?? null
        : null;
      const instant = evaluateFromParentCache({
        coords: move.coords,
        moveNumber: move.moveNumber,
        boardSize: move.boardSize,
        parentAnalysis,
      });

      if (instant) {
        evaluatedNodes.add(nodeId);
        commitFeedback(move, instant.tier, instant.pointsLost, true, globalSoundOn, prevHumanMn, {
          scoreGap: instant.scoreGap,
          wrGap: instant.wrGap,
        });
      } else {
        // If parent already had candidates and human didn't play #1, immediately clear the visible
        // combo banner so a blunder never leaves an old combo hanging on screen while waiting for Stage B!
        if (move.moveNumber > 4 && parentAnalysis?.candidate_moves?.length) {
          const matched = parentAnalysis.candidate_moves.find(
            (c) => c.coords && c.coords[0] === move.coords[0] && c.coords[1] === move.coords[1]
          );
          if (!matched || (matched.pointsLost ?? 0) > 0.35) {
            lastStreakMoveNumber = null;
            if (state.stats.currentStreak > 0 || state.comboBanner) {
              set({
                comboBanner: null,
                stats: { ...state.stats, currentStreak: 0 },
              });
            }
          }
        }
        // Queue for Stage B (resolved via node analysis, `stone_evals`, or `graph_update`)
        pendingMoves.push(move);
        if (pendingMoves.length > 4) pendingMoves.shift();
      }
    },
  };
});
