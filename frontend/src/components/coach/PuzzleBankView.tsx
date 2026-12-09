import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cpu,
  Lightbulb,
  Loader2,
  Maximize2,
  Minimize2,
  RotateCcw,
  Send,
  Shuffle,
  Sparkles,
  Swords,
  XCircle,
} from "lucide-react";

import { chatCompletion, type ChatMessage } from "@/api/llmClient";
import { InteractivePuzzleBoard, type PuzzleStepOverlay } from "@/components/coach/InteractivePuzzleBoard";
import { Button } from "@/components/ui/button";
import { soundEngine } from "@/lib/audio";
import {
  applyPuzzleMove,
  extractMainLine,
  hasWinningLeaf,
  transformCoord,
  transformRegion,
  transformTree,
  type BoardStone,
  type PuzzleCatalog,
  type PuzzleItem,
  type PuzzleTreeNode,
  type StoneColor,
} from "@/lib/puzzleGoRules";
import {
  localizeFoundationsUnit,
  localizePackBadge,
  localizePackLevel,
  localizePackTitle,
  localizePuzzleIntent,
  localizePuzzlePrompt,
  localizePuzzleTitle,
  localizeTierLabel,
  resolvePuzzleText,
} from "@/lib/puzzleI18n";
import { cn, gtpToCoords } from "@/lib/utils";
import { llmConfig, useCoachStore } from "@/stores/coachStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

const INTENT_KEYS = ["save_or_capture", "connect_or_cut", "life_and_weak_groups", "territory"] as const;

const COORD_SPLIT_RE = /(\b[A-HJ-T]\d{1,2}\b)/g;
const COORD_EXACT_RE = /^[A-HJ-T]\d{1,2}$/;

function PuzzleProseWithCoords({
  text,
  onHover,
}: {
  text: string;
  onHover: (coord: string | null) => void;
}) {
  const parts = text.split(COORD_SPLIT_RE);
  return (
    <span className="leading-relaxed">
      {parts.map((part, idx) =>
        COORD_EXACT_RE.test(part) ? (
          <span
            key={idx}
            onMouseEnter={() => onHover(part)}
            onMouseLeave={() => onHover(null)}
            className="mx-0.5 inline-block cursor-pointer rounded bg-secondary px-1 py-0.5 font-mono text-[11px] font-semibold text-foreground underline decoration-dotted underline-offset-2 hover:bg-primary/20"
          >
            {part}
          </span>
        ) : (
          <span key={idx}>{part}</span>
        )
      )}
    </span>
  );
}

interface PuzzleBankViewProps {
  open: boolean;
  expanded?: boolean;
  initialIntent?: string | null;
  onClearInitialIntent?: () => void;
}

export function PuzzleBankView({
  open,
  expanded = false,
  initialIntent = null,
  onClearInitialIntent,
}: PuzzleBankViewProps) {
  const t = useKaTrainStore((s) => s.t);
  const lang = useKaTrainStore((s) => s.lang);
  const rpc = useKaTrainStore((s) => s.rpc);
  const closeModal = useKaTrainStore((s) => s.closeModal);
  const soundEnabled = useKaTrainStore((s) => s.config?.timer?.sound !== false);
  const [boardLoadBusy, setBoardLoadBusy] = useState(false);

  const [catalog, setCatalog] = useState<PuzzleCatalog | null>(null);
  const [selectedTier, setSelectedTier] = useState<string>("beginner");
  const [selectedPack, setSelectedPack] = useState<string>("");
  const [selectedIntent, setSelectedIntent] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "unsolved" | "wrong">("all");
  const [selectedUnit, setSelectedUnit] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const pendingResumeIdRef = useRef<string | null>(null);

  const [puzzles, setPuzzles] = useState<PuzzleItem[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(false);

  // Per-puzzle interactive state (persist user toggles across close / restart)
  const [sym, setSym] = useState(0);
  const [randomSym, setRandomSym] = useState<boolean>(() => {
    try {
      return localStorage.getItem("kt_puzzle_random_sym") === "1";
    } catch {
      return false;
    }
  });
  const [autoNext, setAutoNext] = useState<boolean>(() => {
    try {
      return localStorage.getItem("kt_puzzle_auto_next") === "1";
    } catch {
      return false;
    }
  });
  const [fullBoard, setFullBoard] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem("kt_puzzle_random_sym", randomSym ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, [randomSym]);

  useEffect(() => {
    try {
      localStorage.setItem("kt_puzzle_auto_next", autoNext ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, [autoNext]);

  const [stones, setStones] = useState<BoardStone[]>([]);
  const [curNode, setCurNode] = useState<PuzzleTreeNode | null>(null);
  const [stepCount, setStepCount] = useState(0);
  const [lastMove, setLastMove] = useState<string | null>(null);
  const [wrongMove, setWrongMove] = useState<string | null>(null);
  const [status, setStatus] = useState<"playing" | "solved" | "failed" | "off_tree" | "alt_ok">("playing");
  const [statusNote, setStatusNote] = useState<string>("");
  const [hintTier, setHintTier] = useState<0 | 1 | 2 | 3>(0);

  // KataGo refutation & LLM Coach state
  const [refuteBusy, setRefuteBusy] = useState(false);
  const [refuteSteps, setRefuteSteps] = useState<PuzzleStepOverlay[]>([]);
  const [refuteScoreDiff, setRefuteScoreDiff] = useState<number | null>(null);
  const [coachBusy, setCoachBusy] = useState(false);
  const [coachMessages, setCoachMessages] = useState<{ role: "user" | "assistant"; content: string }[]>([]);
  const [coachInput, setCoachInput] = useState("");
  const [highlightCoord, setHighlightCoord] = useState<string | null>(null);

  const coachContextRef = useRef<ChatMessage[]>([]);
  const replyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoNextTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refuteTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const clearTimers = useCallback(() => {
    if (replyTimerRef.current) {
      clearTimeout(replyTimerRef.current);
      replyTimerRef.current = null;
    }
    if (autoNextTimerRef.current) {
      clearTimeout(autoNextTimerRef.current);
      autoNextTimerRef.current = null;
    }
    for (const tid of refuteTimersRef.current) clearTimeout(tid);
    refuteTimersRef.current = [];
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  // Load catalog on open and resume the exact last pack + puzzle
  useEffect(() => {
    if (!open) return;
    let alive = true;
    rpc<PuzzleCatalog>("puzzle_catalog", {})
      .then((cat) => {
        if (!alive) return;
        setCatalog(cat);
        if (initialIntent) {
          pendingResumeIdRef.current = null;
          setSelectedIntent(initialIntent);
          setSelectedPack("");
          setSelectedUnit(null);
          setStatusFilter("unsolved");
          onClearInitialIntent?.();
        } else {
          const targetPack = cat.resume?.pack || "basics";
          const targetId = cat.resume?.puzzle_id || null;
          const packMeta = cat.packs.find((p) => p.id === targetPack);
          if (packMeta?.tier) {
            setSelectedTier(packMeta.tier);
          }
          const needsUnit = packMeta && (packMeta.count > 200 || packMeta.id === "foundations_13") && packMeta.units > 1;
          const targetUnit = needsUnit
            ? (cat.resume?.unit ??
                packMeta.unit_stats?.find((u) => u.solved < u.total)?.unit ??
                1)
            : null;
          pendingResumeIdRef.current = targetId;
          setSelectedIntent(null);
          setSelectedUnit(targetUnit);
          setStatusFilter("all");
          setSelectedPack(targetPack);
          // If the same pack is already loaded in memory, jump directly to the resumed puzzle
          if (targetId && puzzles.length > 0 && puzzles[0]?.pack === targetPack) {
            const idx = puzzles.findIndex((p) => p.id === targetId);
            if (idx >= 0) {
              setIndex(idx);
              pendingResumeIdRef.current = null;
            }
          }
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialIntent]);

  // Load puzzle list whenever filter/pack/intent/unit changes
  useEffect(() => {
    if (!open) return;
    if (!selectedPack && !selectedIntent) return;
    let alive = true;
    setLoading(true);
    rpc<{ puzzles: PuzzleItem[]; total: number }>("puzzle_list", {
      pack: selectedIntent ? undefined : selectedPack,
      intent: selectedIntent || undefined,
      unit: selectedUnit ?? undefined,
      status: statusFilter,
      limit: 1500,
    })
      .then((res) => {
        if (!alive) return;
        const list = res.puzzles || [];
        setPuzzles(list);
        const resumeId = pendingResumeIdRef.current || catalog?.resume?.puzzle_id;
        pendingResumeIdRef.current = null;
        const resumeIdx = resumeId ? list.findIndex((p) => p.id === resumeId) : -1;
        const firstUnsolved = list.findIndex((p) => !p.solved);
        setIndex(resumeIdx >= 0 ? resumeIdx : firstUnsolved >= 0 ? firstUnsolved : 0);
      })
      .catch(() => {
        if (alive) setPuzzles([]);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open, rpc, selectedPack, selectedIntent, selectedUnit, statusFilter]);

  const rawPuzzle = puzzles[index] ?? null;

  // Apply symmetry transform to current puzzle
  const activePuzzle = useMemo(() => {
    if (!rawPuzzle) return null;
    const sz = rawPuzzle.board_size;
    const s = sym & 7;
    const stonesList: BoardStone[] = rawPuzzle.stones.map(([x, y, player]) => {
      const [tx, ty] = transformCoord(x, y, sz, s);
      return { x: tx, y: ty, player };
    });
    const marksList: [number, number, string][] = (rawPuzzle.marks || []).map(([x, y, label]) => {
      const [tx, ty] = transformCoord(x, y, sz, s);
      return [tx, ty, label];
    });
    const tree = transformTree(rawPuzzle.tree, sz, s);
    const region = transformRegion(rawPuzzle.region, sz, s);
    return {
      ...rawPuzzle,
      boardStones: stonesList,
      boardMarks: marksList,
      boardTree: tree,
      boardRegion: region,
    };
  }, [rawPuzzle, sym]);

  const resetCurrentPuzzle = useCallback(
    (newSym?: number) => {
      clearTimers();
      if (!rawPuzzle) return;
      const lockSym = rawPuzzle.pack === "foundations_13" || rawPuzzle.answer_mode === "point";
      const nextSym = lockSym ? 0 : newSym !== undefined ? newSym : randomSym ? Math.floor(Math.random() * 8) : 0;
      setSym(nextSym);
      const sz = rawPuzzle.board_size;
      const initialStones: BoardStone[] = rawPuzzle.stones.map(([x, y, player]) => {
        const [tx, ty] = transformCoord(x, y, sz, nextSym);
        return { x: tx, y: ty, player };
      });
      setStones(initialStones);
      setCurNode(transformTree(rawPuzzle.tree, sz, nextSym));
      setStepCount(0);
      setLastMove(null);
      setWrongMove(null);
      setStatus("playing");
      setStatusNote("");
      setHintTier(0);
      setRefuteSteps([]);
      setRefuteScoreDiff(null);
      setRefuteBusy(false);
      setCoachMessages([]);
      setCoachInput("");
      coachContextRef.current = [];
      setCoachBusy(false);
      setHighlightCoord(null);
    },
    [clearTimers, randomSym, rawPuzzle]
  );

  // Reset whenever puzzle changes
  useEffect(() => {
    if (rawPuzzle) {
      resetCurrentPuzzle(randomSym ? Math.floor(Math.random() * 8) : 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawPuzzle?.id]);

  const mainLine = useMemo(
    () => (activePuzzle ? extractMainLine(activePuzzle.boardTree, 6) : []),
    [activePuzzle]
  );

  // Level 2 & 3 hints based on current tree node
  const currentBestNode = useMemo(() => {
    if (!curNode) return null;
    const kids = curNode.children || [];
    return (
      kids.find((c) => c.result !== "fail" && hasWinningLeaf(c)) ||
      kids.find((c) => c.result !== "fail") ||
      null
    );
  }, [curNode]);
  const currentBestMove = currentBestNode?.move ?? null;
  const currentBestExplanation = useMemo(() => {
    const exp = currentBestNode?.explanation?.trim() || "";
    if (!exp || /^(correct!?|right!?)$/i.test(exp)) return null;
    return exp;
  }, [currentBestNode]);

  const hintRegion = useMemo<[number, number, number, number] | null>(() => {
    if (hintTier < 2 || !currentBestMove || !activePuzzle) return null;
    const pt = gtpToCoords(currentBestMove);
    if (!pt) return null;
    const sz = activePuzzle.board_size;
    return [
      Math.max(0, pt[0] - 1),
      Math.min(sz - 1, pt[0] + 1),
      Math.max(0, pt[1] - 1),
      Math.min(sz - 1, pt[1] + 1),
    ];
  }, [activePuzzle, currentBestMove, hintTier]);

  const recordOutcome = useCallback(
    (puzzle: PuzzleItem, solved: boolean) => {
      void rpc("puzzle_record", { puzzle_id: puzzle.id, solved, pack: puzzle.pack }).then(() => {
        setPuzzles((prev) =>
          prev.map((p) =>
            p.id === puzzle.id ? { ...p, solved: solved || p.solved, wrong: solved ? false : !p.solved } : p
          )
        );
        void rpc<PuzzleCatalog>("puzzle_catalog", {}).then(setCatalog).catch(() => {});
      });
    },
    [rpc]
  );

  const goNext = useCallback(() => {
    clearTimers();
    if (!puzzles.length) return;
    setIndex((i) => (i + 1 < puzzles.length ? i + 1 : 0));
  }, [clearTimers, puzzles.length]);

  const goPrev = useCallback(() => {
    clearTimers();
    if (!puzzles.length) return;
    setIndex((i) => (i > 0 ? i - 1 : puzzles.length - 1));
  }, [clearTimers, puzzles.length]);

  const handleSelectPoint = useCallback(
    (gtp: string) => {
      if (!activePuzzle || !curNode || status !== "playing") return;
      const playerColor: StoneColor = activePuzzle.to_play;
      const oppColor: StoneColor = playerColor === "B" ? "W" : "B";
      const localizedExp = resolvePuzzleText(activePuzzle.i18n?.explanation, lang, "");

      // Point-selection mode (e.g. trueEye / legalMove): click target intersection directly without placing a stone
      if (activePuzzle.answer_mode === "point") {
        const pt = gtpToCoords(gtp);
        if (!pt) return;
        const occupied = stones.some((s) => s.x === pt[0] && s.y === pt[1]);
        if (occupied) return;
        const kids = curNode.children || [];
        const match = kids.find((c) => c.move?.toUpperCase() === gtp.toUpperCase());
        if (match && match.result !== "fail") {
          setStatus("solved");
          setLastMove(gtp);
          setWrongMove(null);
          if (soundEnabled) void soundEngine.play("stone");
          const exp = localizedExp || match.explanation?.trim() || "";
          const hasRealExp = Boolean(exp && !/^(correct!?|right!?)$/i.test(exp));
          setStatusNote(
            hasRealExp
              ? t("puzzle:status-solved-exp", { exp }, "Nice! {exp}")
              : t("puzzle:status-solved", undefined, "Nice! Puzzle solved.")
          );
          recordOutcome(activePuzzle, true);
          if (autoNext) {
            autoNextTimerRef.current = setTimeout(() => goNext(), hasRealExp ? 2400 : 1000);
          }
        } else {
          setWrongMove(gtp);
          setStatus("failed");
          setStatusNote(
            t("puzzle:status-point-wrong", { move: gtp }, "{move} is not the right point. Check the clues and try again.")
          );
          recordOutcome(activePuzzle, false);
        }
        return;
      }

      const applied = applyPuzzleMove(stones, activePuzzle.board_size, gtp, playerColor);
      if (!applied.ok) {
        if (applied.reason === "suicide") {
          setStatusNote(
            t("puzzle:status-suicide", undefined, "Illegal suicide point (zero liberties). Try another spot.")
          );
        }
        return;
      }

      const kids = curNode.children || [];
      const match = kids.find((c) => c.move?.toUpperCase() === gtp.toUpperCase());

      if (!match) {
        // Off-tree move: don't immediately lock out, let user verify with KataGo or retry
        setWrongMove(gtp);
        setStatus("off_tree");
        setStatusNote(
          t(
            "puzzle:status-off-tree",
            { move: gtp },
            "{move} is not in the main solution tree. Click 'Verify with KataGo' to see the refutation, or Retry."
          )
        );
        recordOutcome(activePuzzle, false);
        return;
      }

      // Apply user move on board with sound
      setStones(applied.stones);
      setLastMove(gtp);
      setWrongMove(null);
      setHintTier(0);
      setStepCount((n) => n + 1);
      if (soundEnabled) {
        void soundEngine.play(applied.captured > 0 ? "capture" : "stone");
      }

      if (match.result === "fail") {
        setStatus("failed");
        setStatusNote(
          match.explanation ||
            t("puzzle:status-fail", undefined, "That move has a flaw. Look for a sharper continuation.")
        );
        recordOutcome(activePuzzle, false);
        return;
      }

      const oppKids = match.children || [];
      if (!oppKids.length) {
        // Reached winning leaf!
        setStatus("solved");
        const exp = localizedExp || match.explanation?.trim() || "";
        const hasRealExp = Boolean(exp && !/^(correct!?|right!?)$/i.test(exp));
        setStatusNote(
          hasRealExp
            ? t("puzzle:status-solved-exp", { exp }, "Nice! {exp}")
            : t("puzzle:status-solved", undefined, "Nice! Puzzle solved.")
        );
        recordOutcome(activePuzzle, true);
        if (autoNext) {
          autoNextTimerRef.current = setTimeout(() => goNext(), hasRealExp ? 2200 : 900);
        }
        return;
      }

      // Opponent replies automatically from tree after a short natural pause
      setStatusNote(
        match.explanation || t("puzzle:status-good-continue", undefined, "Good move, waiting for opponent's reply…")
      );
      const oppReply = oppKids[0];
      replyTimerRef.current = setTimeout(() => {
        if (!oppReply?.move) return;
        const oppApplied = applyPuzzleMove(applied.stones, activePuzzle.board_size, oppReply.move, oppColor);
        if (oppApplied.ok) {
          setStones(oppApplied.stones);
          setLastMove(oppReply.move);
          setStepCount((n) => n + 1);
          if (soundEnabled) {
            void soundEngine.play(oppApplied.captured > 0 ? "capture" : "stone");
          }
        }
        setCurNode(oppReply);
        if (!oppReply.children?.length) {
          if (oppReply.result === "fail") {
            setStatus("failed");
            setStatusNote(
              oppReply.explanation ||
                t("puzzle:status-countered", undefined, "Refuted by opponent's counter. Try again.")
            );
            recordOutcome(activePuzzle, false);
          } else {
            setStatus("solved");
            setStatusNote(
              oppReply.explanation || t("puzzle:status-solved", undefined, "Nice! Puzzle solved.")
            );
            recordOutcome(activePuzzle, true);
            if (autoNext) {
              autoNextTimerRef.current = setTimeout(() => goNext(), 900);
            }
          }
        } else if (oppReply.explanation) {
          setStatusNote(oppReply.explanation);
        }
      }, 260);
    },
    [activePuzzle, autoNext, curNode, goNext, lang, recordOutcome, soundEnabled, status, stones, t]
  );

  // KataGo local verification + real-capture stepped 3-move punishment
  const handleKataGoRefute = useCallback(async () => {
    if (!activePuzzle || !wrongMove || refuteBusy) return;
    clearTimers();
    setRefuteBusy(true);
    setRefuteSteps([]);
    setRefuteScoreDiff(null);
    try {
      const res = await rpc<{
        ok?: boolean;
        error?: string;
        alternative_ok?: boolean;
        score_diff?: number | null;
        steps?: PuzzleStepOverlay[];
        reply?: string | null;
      }>("puzzle_refute", {
        board_size: activePuzzle.board_size,
        stones: stones.map((s) => [s.x, s.y, s.player]),
        to_play: activePuzzle.to_play,
        move: wrongMove,
        best_move: currentBestMove || undefined,
        region: activePuzzle.boardRegion,
        plies: 3,
        visits: 90,
        timeout: 15,
      });
      if (res?.error) {
        setStatusNote(
          t("puzzle:refute-unavailable", { error: res.error }, "KataGo verification unavailable ({error}).")
        );
        return;
      }
      const diff = typeof res?.score_diff === "number" ? res.score_diff : null;
      setRefuteScoreDiff(diff);
      if (res?.alternative_ok) {
        setStatus("alt_ok");
        setStatusNote(
          t(
            "puzzle:refute-alt-ok",
            { move: wrongMove },
            "Verified by KataGo: {move} is also a valid good move (virtually equal to the main line)!"
          )
        );
        recordOutcome(activePuzzle, true);
        return;
      }

      const pvSteps = res.steps || [];
      const diffLabel =
        diff !== null && diff > 0.5
          ? t("puzzle:refute-loss-suffix", { pts: diff.toFixed(1) }, " (~{pts} pts lost)")
          : "";
      const seq = pvSteps.map((s) => s.move).join(" → ");
      setStatusNote(
        seq
          ? t(
              "puzzle:refute-seq",
              { move: wrongMove, loss: diffLabel, seq },
              "{move} has a flaw{loss}. Refutation: {seq} (stepped with real captures; click Retry to reset)."
            )
          : t(
              "puzzle:refute-loss-only",
              { move: wrongMove, loss: diffLabel },
              "KataGo judges {move} as a significant loss{loss}. Try another point."
            )
      );

      // Step 0: genuinely place the user's wrong move on the board with real capture rules
      const afterWrong = applyPuzzleMove(stones, activePuzzle.board_size, wrongMove, activePuzzle.to_play);
      if (!afterWrong.ok) {
        setRefuteSteps(pvSteps);
        return;
      }
      let liveStones = afterWrong.stones;
      setStones(liveStones);
      setLastMove(wrongMove);
      setWrongMove(null);
      if (soundEnabled) {
        void soundEngine.play(afterWrong.captured > 0 ? "capture" : "stone");
      }

      // Steps 1..N: play opponent's refutation sequence step by step with real captures!
      const shown: PuzzleStepOverlay[] = [];
      pvSteps.forEach((step, idx) => {
        const tid = setTimeout(() => {
          const applied = applyPuzzleMove(liveStones, activePuzzle.board_size, step.move, step.player);
          if (applied.ok) {
            liveStones = applied.stones;
            setStones(liveStones);
            setLastMove(step.move);
            if (soundEnabled) {
              void soundEngine.play(applied.captured > 0 ? "capture" : "stone");
            }
          }
          shown.push(step);
          setRefuteSteps([...shown]);
        }, (idx + 1) * 420);
        refuteTimersRef.current.push(tid);
      });
    } catch {
      setStatusNote(t("puzzle:refute-failed", undefined, "KataGo verification request failed."));
    } finally {
      setRefuteBusy(false);
    }
  }, [activePuzzle, clearTimers, currentBestMove, recordOutcome, refuteBusy, rpc, soundEnabled, stones, t, wrongMove]);

  const handleLoadToMainBoard = useCallback(async () => {
    if (!activePuzzle || boardLoadBusy) return;
    const currentMoves = useKaTrainStore.getState().gameState?.move_number ?? 0;
    if (currentMoves > 0) {
      const ok = window.confirm(
        t(
          "puzzle:confirm-replace-board",
          undefined,
          "There is an active game on the main board. Replace it with this puzzle for sparring?"
        )
      );
      if (!ok) return;
    }
    setBoardLoadBusy(true);
    try {
      const localizedTitle = localizePuzzleTitle(activePuzzle.title, t);
      await rpc("puzzle_load_to_board", {
        puzzle_id: activePuzzle.id,
        pack: activePuzzle.pack,
        title: localizedTitle,
        board_size: activePuzzle.board_size,
        stones: activePuzzle.boardStones.map((s) => [s.x, s.y, s.player]),
        to_play: activePuzzle.to_play,
        region: activePuzzle.boardRegion,
      });
      useCoachStore.getState().setActiveBoardPuzzle(localizedTitle);
      closeModal();
    } finally {
      setBoardLoadBusy(false);
    }
  }, [activePuzzle, boardLoadBusy, closeModal, rpc]);

  // Evidence-grounded streaming LLM Coach (with automatic tactical facts + KataGo refutation)
  const handleAskCoach = useCallback(async () => {
    if (!activePuzzle || coachBusy) return;
    setCoachBusy(true);
    setCoachMessages([{ role: "assistant", content: "" }]);
    try {
      const persona = useSettingsStore.getState().persona();
      const cfg = llmConfig("quick");
      const intentName = localizePuzzleIntent(activePuzzle.intent, t) || t("puzzle:intent-default", undefined, "Local reading");
      const baseStones = activePuzzle.boardStones.map((s) => [s.x, s.y, s.player]);
      const attemptedWrong = wrongMove || (refuteSteps.length > 0 ? lastMove : null);

      // 1. Fetch instant pure-Python tactical evidence + (if wrong move not refuted yet) KataGo refutation in parallel
      const [evRes, refRes] = await Promise.all([
        rpc<Record<string, unknown>>("puzzle_coach_evidence", {
          board_size: activePuzzle.board_size,
          stones: baseStones,
          to_play: activePuzzle.to_play,
          best_move: currentBestMove || mainLine[0] || "",
          wrong_move: attemptedWrong || "",
          main_line: mainLine,
          marks: activePuzzle.boardMarks,
          refute_steps: refuteSteps,
          lang: "cn",
        }).catch(() => null),
        attemptedWrong && refuteSteps.length === 0
          ? rpc<{
              ok?: boolean;
              alternative_ok?: boolean;
              score_diff?: number | null;
              steps?: PuzzleStepOverlay[];
            }>("puzzle_refute", {
              board_size: activePuzzle.board_size,
              stones: baseStones,
              to_play: activePuzzle.to_play,
              move: attemptedWrong,
              best_move: currentBestMove || mainLine[0] || undefined,
              region: activePuzzle.boardRegion,
              plies: 3,
              visits: 100,
            }).catch(() => null)
          : Promise.resolve(null),
      ]);

      const effectiveSteps = refuteSteps.length > 0 ? refuteSteps : refRes?.steps || [];
      const effectiveDiff = refuteScoreDiff ?? (typeof refRes?.score_diff === "number" ? refRes.score_diff : null);

      const playedInfo = attemptedWrong
        ? `学生刚才尝试了 ${attemptedWrong}，没走对${effectiveDiff && effectiveDiff > 0.5 ? `（约亏 ${effectiveDiff.toFixed(1)} 目）` : ""}。${
            effectiveSteps.length ? `KataGo 算出的对手惩罚序列：${effectiveSteps.map((s) => s.move).join(" -> ")}。` : ""
          }`
        : status === "solved" || status === "alt_ok"
          ? `学生已经走出了正解，主线是 ${mainLine.join(" -> ")}。`
          : `学生卡住了还没走出正解，请直接帮他看懂这题的破局点。`;

      const evidenceJson = evRes ? JSON.stringify(evRes) : "{}";
      const toneLine = persona?.tone ? `教学风格：${persona.tone}（教练角色：${persona.name || "围棋教练"}）。` : "";
      const voiceLine = persona?.voicePrompt?.trim()
        ? `说话人设与语气（仅控制表达风格，绝不违背下方战术事实）：${persona.voicePrompt.trim().slice(0, 600)}`
        : "";

      const sysMsg: ChatMessage = {
        role: "system",
        content: [
          "你是一位专业且耐心的围棋入门教练，正在陪学生在练习室刷题。",
          toneLine,
          voiceLine,
          "严格规则：",
          "1. 下方【代码验证的战术事实】是 100% 真实的盘面气数、棋形、提子与反击序列；只能引用事实中出现的坐标和气数，绝对禁止臆造不存在的坐标或气数。",
          "2. 禁止提及「引擎」「KataGo」「算法」「JSON」「证据包」，像真人围棋老师一样自然讲解。",
          "3. 用入门大白话，按「① 这题核心目的 → ② 错着/常见误区会出什么事 → ③ 正解靠什么成立」三段讲清（控制在 180~260 字内，不要使用 Markdown 列表或加粗符号）。",
          "4. 提到具体落点时直接写标准 GTP 坐标（如 D6），界面会自动高亮棋盘。",
        `5. Output language: respond strictly in ${lang === "en" ? "English" : lang === "jp" ? "Japanese" : lang === "ko" ? "Korean" : lang === "tw" ? "Traditional Chinese" : "Simplified Chinese"}.`,
        ]
          .filter(Boolean)
          .join("\n"),
      };
      const userMsg: ChatMessage = {
        role: "user",
        content: [
          `题目：${activePuzzle.title}`,
          `要求：${activePuzzle.prompt}`,
          `方向提示：${activePuzzle.hint}`,
          `核心意图：${intentName}，${activePuzzle.board_size}路，轮到${activePuzzle.to_play === "B" ? "黑" : "白"}先`,
          `标准正解主线：${mainLine.join(" -> ")}`,
          currentBestExplanation ? `原题作者说明：${currentBestExplanation}` : "",
          `学生当前情况：${playedInfo}`,
          `【代码验证的战术事实】：${evidenceJson}`,
        ]
          .filter(Boolean)
          .join("\n"),
      };

      let streamed = "";
      const res = await chatCompletion(cfg, [sysMsg, userMsg], {
        onDelta: (chunk: string) => {
          streamed += chunk;
          setCoachMessages([{ role: "assistant", content: streamed }]);
        },
      });
      const finalReply =
        (res.content || streamed || "").trim() ||
        t("puzzle:coach-empty", undefined, "No response from coach. Please check your LLM settings.");
      setCoachMessages([{ role: "assistant", content: finalReply }]);
      coachContextRef.current = [sysMsg, userMsg, { role: "assistant", content: finalReply }];
    } catch {
      setCoachMessages([
        {
          role: "assistant",
          content: t(
            "puzzle:coach-error",
            undefined,
            "Unable to connect to AI Coach (configure API key in Coach Settings). You can still use Hint and Verify with KataGo."
          ),
        },
      ]);
    } finally {
      setCoachBusy(false);
    }
  }, [
    activePuzzle,
    coachBusy,
    currentBestExplanation,
    currentBestMove,
    lang,
    lastMove,
    mainLine,
    refuteScoreDiff,
    refuteSteps,
    rpc,
    status,
    t,
    wrongMove,
  ]);

  const handleCoachFollowUp = useCallback(async () => {
    const q = coachInput.trim();
    if (!q || coachBusy || coachContextRef.current.length === 0) return;
    setCoachInput("");
    setCoachBusy(true);
    const nextUser: ChatMessage = { role: "user", content: q };
    const historyMsgs = [...coachContextRef.current, nextUser];
    setCoachMessages((prev) => [...prev, { role: "user", content: q }, { role: "assistant", content: "" }]);
    try {
      const cfg = llmConfig("quick");
      let streamed = "";
      const res = await chatCompletion(cfg, historyMsgs, {
        onDelta: (chunk: string) => {
          streamed += chunk;
          setCoachMessages((prev) => {
            const copy = [...prev];
            copy[copy.length - 1] = { role: "assistant", content: streamed };
            return copy;
          });
        },
      });
      const finalReply =
        (res.content || streamed || "").trim() ||
        t("puzzle:coach-empty-short", undefined, "No response from coach.");
      setCoachMessages((prev) => {
        const copy = [...prev];
        copy[copy.length - 1] = { role: "assistant", content: finalReply };
        return copy;
      });
      coachContextRef.current = [...historyMsgs, { role: "assistant", content: finalReply }];
    } catch {
      setCoachMessages((prev) => {
        const copy = [...prev];
        copy[copy.length - 1] = {
          role: "assistant",
          content: t("puzzle:coach-followup-error", undefined, "Follow-up failed. Please check network or LLM settings."),
        };
        return copy;
      });
    } finally {
      setCoachBusy(false);
    }
  }, [coachBusy, coachInput, t]);

  // Keyboard shortcuts while Practice Studio is open
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const k = e.key.toLowerCase();
      if (k === "h") {
        e.preventDefault();
        setHintTier((t) => (t < 3 ? ((t + 1) as 1 | 2 | 3) : 3));
      } else if (k === "r") {
        e.preventDefault();
        resetCurrentPuzzle(sym);
      } else if (k === "arrowright" || (k === "enter" && (status === "solved" || status === "alt_ok"))) {
        e.preventDefault();
        goNext();
      } else if (k === "arrowleft") {
        e.preventDefault();
        goPrev();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [goNext, goPrev, open, resetCurrentPuzzle, status, sym]);

  const currentPackMeta = useMemo(
    () => catalog?.packs.find((p) => p.id === selectedPack) ?? null,
    [catalog, selectedPack]
  );

  const unitNumbers = useMemo(() => {
    const count = currentPackMeta?.units || 0;
    return Array.from({ length: count }, (_, i) => i + 1);
  }, [currentPackMeta?.units]);

  return (
    <div className="relative flex flex-1 min-h-0 flex-col gap-3 overflow-hidden">
      {/* Compact Top Control Bar — clean tinted strip with breathing room */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-secondary/45 px-3 py-2">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setDrawerOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md border border-border/80 bg-card px-2.5 py-1 text-xs font-medium text-foreground shadow-2xs hover:bg-accent/50 transition-colors cursor-pointer"
          >
            <span>
              {selectedIntent
                ? t(
                    "puzzle:intent-selected-prefix",
                    { intent: localizePuzzleIntent(selectedIntent, t) },
                    "Focus · {intent}"
                  )
                : currentPackMeta
                  ? localizePackTitle(currentPackMeta.id, currentPackMeta.title, t)
                  : t("puzzle:select-pack", undefined, "Select Pack")}
            </span>
            {selectedUnit !== null && (
              <span className="text-muted-foreground">
                ·{" "}
                {selectedPack === "foundations_13"
                  ? localizeFoundationsUnit(selectedUnit, t)
                  : t("puzzle:unit-label", { unit: selectedUnit }, "Unit {unit}")}
              </span>
            )}
            <ChevronDown className={cn("h-3.5 w-3.5 text-muted-foreground transition-transform", drawerOpen && "rotate-180")} />
          </button>

          {catalog && (
            <span className="text-[11px] tabular-nums text-muted-foreground">
              {t(
                "puzzle:solved-progress",
                { solved: catalog.solved, total: catalog.total },
                "Solved {solved} / {total}"
              )}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 text-[11px]">
          <div className="flex items-center gap-0.5 rounded-md bg-card/70 p-0.5 text-muted-foreground border border-border/50">
            {(["all", "unsolved", "wrong"] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={cn(
                  "rounded px-2 py-0.5 transition-colors cursor-pointer",
                  statusFilter === st
                    ? "bg-secondary font-medium text-foreground"
                    : "hover:text-foreground"
                )}
              >
                {st === "all"
                  ? t("puzzle:filter-all", undefined, "All")
                  : st === "unsolved"
                    ? t("puzzle:filter-unsolved", undefined, "Unsolved")
                    : t("puzzle:filter-wrong", undefined, "Mistakes")}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setRandomSym((v) => !v)}
            title={t(
              "puzzle:random-sym-tooltip",
              undefined,
              "Randomly rotate/mirror puzzles to prevent position memorization"
            )}
            className={cn(
              "inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition-colors",
              randomSym ? "text-primary font-medium" : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Shuffle className="h-3 w-3" />
            {t("puzzle:random-sym", undefined, "Random Rotate")}
          </button>

          <label className="inline-flex cursor-pointer items-center gap-1 text-muted-foreground hover:text-foreground">
            <input
              type="checkbox"
              checked={autoNext}
              onChange={(e) => setAutoNext(e.target.checked)}
              className="h-3 w-3 accent-primary"
            />
            {t("puzzle:auto-next", undefined, "Auto Next")}
          </label>
        </div>
      </div>

      {/* Floating 5-Tier Pack / Intent / Unit Selector — overlays cleanly without squishing the board */}
      {drawerOpen && catalog && (
        <div className="absolute left-0 right-0 top-12 z-20 max-h-[76%] overflow-y-auto rounded-xl border border-border bg-card p-3.5 shadow-xl space-y-3 text-xs">
          {/* 5-Tier Rank Tabs */}
          <div className="flex flex-wrap items-center gap-1 border-b border-border/60 pb-2.5">
            {(catalog.tiers || ["beginner", "elementary", "intermediate", "advanced", "dan"]).map((tier) => {
              const tierPacks = catalog.packs.filter((p) => (p.tier || "beginner") === tier);
              if (tierPacks.length === 0) return null;
              const isTierActive = selectedTier === tier;
              return (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setSelectedTier(tier)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer",
                    isTierActive
                      ? "bg-primary text-primary-foreground shadow-2xs"
                      : "bg-secondary/60 text-muted-foreground hover:bg-secondary hover:text-foreground"
                  )}
                >
                  {localizeTierLabel(tier, t)}
                </button>
              );
            })}
          </div>

          {/* 3-4 Clean Pack Cards for the Selected Tier */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {catalog.packs
              .filter((p) => (p.tier || "beginner") === selectedTier)
              .map((pack) => {
                const active = !selectedIntent && selectedPack === pack.id;
                const badgeText = localizePackBadge(pack.badge, t);
                const pct = pack.count > 0 ? Math.min(100, Math.round((pack.solved / pack.count) * 100)) : 0;
                return (
                  <button
                    key={pack.id}
                    type="button"
                    onClick={() => {
                      setSelectedIntent(null);
                      setSelectedPack(pack.id);
                      const needsUnit = (pack.count > 200 || pack.id === "foundations_13") && pack.units > 1;
                      const nextUnit = needsUnit
                        ? (pack.unit_stats?.find((u) => u.solved < u.total)?.unit ?? 1)
                        : null;
                      setSelectedUnit(nextUnit);
                      setDrawerOpen(false);
                    }}
                    className={cn(
                      "flex flex-col items-start rounded-lg border p-2.5 text-left transition-colors cursor-pointer",
                      active
                        ? "border-primary/60 bg-primary/10"
                        : "border-border/70 bg-card/60 hover:bg-secondary/60"
                    )}
                  >
                    <div className="flex w-full items-start justify-between gap-1.5">
                      <div className="font-medium text-foreground leading-snug">
                        {localizePackTitle(pack.id, pack.title, t)}
                      </div>
                      {badgeText && (
                        <span
                          className={cn(
                            "shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-medium",
                            pack.badge === "classic"
                              ? "bg-amber-500/12 text-amber-700 dark:text-amber-300"
                              : pack.badge === "topic_13"
                                ? "bg-sky-500/12 text-sky-700 dark:text-sky-300"
                                : "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                          )}
                        >
                          {badgeText}
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[10px] text-muted-foreground">
                      {localizePackLevel(pack.id, pack.level, t)}
                    </div>
                    <div className="mt-2 flex w-full items-center justify-between text-[10px] tabular-nums text-muted-foreground">
                      <span>
                        {t("puzzle:pack-count", { solved: pack.solved, count: pack.count }, "{solved} / {count}")}
                      </span>
                      {pack.units > 1 && <span>{t("puzzle:units-count", { count: pack.units }, "{count} units")}</span>}
                    </div>
                    <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-secondary">
                      <div className="h-full rounded-full bg-primary/80 transition-all" style={{ width: `${pct}%` }} />
                    </div>
                  </button>
                );
              })}
          </div>

          {/* Unit / Topic Selector for Current Pack */}
          {!selectedIntent && currentPackMeta && unitNumbers.length > 1 && (
            <div className="space-y-1.5 border-t border-border/50 pt-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-muted-foreground">
                  {selectedPack === "foundations_13"
                    ? t("puzzle:topics-prefix", undefined, "Topics (13×13):")
                    : t("puzzle:units-prefix", undefined, "Units (25 / unit):")}
                </span>
                {currentPackMeta.count <= 200 && selectedPack !== "foundations_13" && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedUnit(null);
                      setDrawerOpen(false);
                    }}
                    className={cn(
                      "rounded px-1.5 py-0.5 text-[10px] cursor-pointer",
                      selectedUnit === null
                        ? "bg-secondary font-medium text-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {t("puzzle:filter-all", undefined, "All")}
                  </button>
                )}
              </div>
              <div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto pr-1">
                {unitNumbers.map((u) => {
                  const uStat = currentPackMeta.unit_stats?.find((s) => s.unit === u);
                  const done = Boolean(uStat && uStat.total > 0 && uStat.solved >= uStat.total);
                  const started = Boolean(uStat && uStat.solved > 0 && !done);
                  return (
                    <button
                      key={u}
                      type="button"
                      onClick={() => {
                        setSelectedUnit(u);
                        setDrawerOpen(false);
                      }}
                      className={cn(
                        "inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10.5px] tabular-nums transition-colors cursor-pointer border",
                        selectedUnit === u
                          ? "border-primary/60 bg-primary/15 font-semibold text-primary"
                          : done
                            ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            : started
                              ? "border-border/70 bg-secondary/70 text-foreground"
                              : "border-transparent bg-secondary/40 text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <span>
                        {selectedPack === "foundations_13" ? `${u}. ${localizeFoundationsUnit(u, t)}` : u}
                      </span>
                      {uStat && (
                        <span className="text-[9.5px] opacity-75">
                          {uStat.solved}/{uStat.total}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quick Coach Intent Filter */}
          <div className="flex flex-wrap items-center gap-1.5 border-t border-border/50 pt-2">
            <span className="text-[11px] text-muted-foreground">
              {t("puzzle:by-intent", undefined, "By Coach Focus:")}
            </span>
            {INTENT_KEYS.map((key) => {
              const stat = catalog.intents[key];
              if (!stat || stat.total === 0) return null;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setSelectedIntent(key);
                    setSelectedPack("");
                    setSelectedUnit(null);
                    setDrawerOpen(false);
                  }}
                  className={cn(
                    "rounded px-2 py-0.5 text-[11px] transition-colors cursor-pointer",
                    selectedIntent === key
                      ? "bg-primary/15 font-medium text-primary"
                      : "bg-secondary/60 text-muted-foreground hover:text-foreground"
                  )}
                >
                  {localizePuzzleIntent(key, t)} ({stat.solved}/{stat.total})
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Main Content */}
      {loading ? (
        <div className="flex flex-1 items-center justify-center gap-2 py-16 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          {t("puzzle:loading", undefined, "Loading puzzles…")}
        </div>
      ) : !activePuzzle ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 py-16 text-xs text-muted-foreground">
          <span>{t("puzzle:empty-filter", undefined, "No puzzles match this filter.")}</span>
          <Button variant="outline" size="sm" onClick={() => setStatusFilter("all")}>
            {t("puzzle:show-all", undefined, "Show All Puzzles")}
          </Button>
        </div>
      ) : (
        <div className="grid flex-1 min-h-0 overflow-hidden grid-cols-1 md:grid-cols-[minmax(320px,1.25fr)_1fr] gap-5">
          {/* Left: Interactive Puzzle Board — fills available space cleanly without ever overflowing */}
          <div className="flex h-full min-h-0 w-full items-center justify-center overflow-hidden">
            <div
              className={cn(
                "relative h-full w-full max-h-full overflow-hidden rounded-xl border border-border/80 bg-secondary/15 p-1.5",
                expanded ? "max-w-[740px]" : "max-w-[520px]"
              )}
            >
              <InteractivePuzzleBoard
                boardSize={activePuzzle.board_size}
                stones={stones}
                marks={activePuzzle.boardMarks}
                region={activePuzzle.boardRegion}
                fullBoard={fullBoard}
                toPlay={activePuzzle.to_play}
                disabled={status !== "playing"}
                lastMove={lastMove}
                wrongMove={wrongMove}
                hintRegion={hintRegion}
                hintMove={hintTier >= 3 ? currentBestMove : null}
                refuteSteps={refuteSteps}
                highlightCoord={highlightCoord}
                onSelectPoint={handleSelectPoint}
              />
              {activePuzzle.board_size > 9 && (
                <button
                  type="button"
                  onClick={() => setFullBoard((v) => !v)}
                  title={
                    fullBoard
                      ? t("puzzle:view-local-tooltip", undefined, "Zoom to local area")
                      : t("puzzle:view-full-tooltip", undefined, "View full board")
                  }
                  className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded bg-card/85 px-2 py-1 text-[10px] font-medium text-foreground border border-border/80 hover:bg-card"
                >
                  {fullBoard ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
                  {fullBoard
                    ? t("puzzle:view-local", undefined, "Local")
                    : t("puzzle:view-full", undefined, "Full Board")}
                </button>
              )}
            </div>
          </div>

          {/* Right: Editorial Prompt, Feedback & Coach Area */}
          <div className="flex min-h-0 flex-col justify-between gap-3">
            <div className="space-y-3 overflow-y-auto pr-1">
              {/* Clean Editorial Header */}
              <div className="space-y-1 border-b border-border/60 pb-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <span
                      className={cn(
                        "inline-block h-3 w-3 rounded-full border",
                        activePuzzle.to_play === "B"
                          ? "bg-slate-900 border-slate-600"
                          : "bg-white border-slate-400"
                      )}
                    />
                    <span>
                      {activePuzzle.i18n?.title
                        ? resolvePuzzleText(activePuzzle.i18n.title, lang, activePuzzle.title)
                        : localizePuzzleTitle(activePuzzle.title, t)}
                    </span>
                    {activePuzzle.solved && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />}
                  </div>
                  <span className="text-[11px] tabular-nums text-muted-foreground">
                    {index + 1} / {puzzles.length}
                  </span>
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {localizePuzzleIntent(activePuzzle.intent, t) || activePuzzle.skill} ·{" "}
                  {t("puzzle:difficulty-label", { diff: activePuzzle.difficulty }, "Difficulty {diff}/5")}
                  {stepCount > 0 && ` · ${t("puzzle:steps-played", { count: stepCount }, "{count} moves")}`}
                </div>
              </div>

              {/* Prompt */}
              <p className="text-[13px] leading-relaxed text-foreground/90">
                {activePuzzle.i18n?.prompt
                  ? resolvePuzzleText(activePuzzle.i18n.prompt, lang, activePuzzle.prompt)
                  : localizePuzzlePrompt(activePuzzle.prompt, t)}
              </p>

              {/* Level 1-3 Socratic Hint */}
              {hintTier >= 1 && (
                <div className="rounded-lg border-l-2 border-amber-500/70 bg-amber-500/5 px-3 py-2 text-xs text-foreground/90 space-y-1">
                  <div className="font-medium text-amber-600 dark:text-amber-400">
                    {hintTier === 1
                      ? t("puzzle:hint-tier-1", undefined, "Direction Hint")
                      : hintTier === 2
                        ? t("puzzle:hint-tier-2", undefined, "Focus Area (3×3 zone highlighted)")
                        : t("puzzle:hint-tier-3", { move: currentBestMove || "—" }, "Best first move: {move}")}
                  </div>
                  {(activePuzzle.i18n?.hint || activePuzzle.hint) && (
                    <p className="text-muted-foreground">
                      {activePuzzle.i18n?.hint
                        ? resolvePuzzleText(activePuzzle.i18n.hint, lang, activePuzzle.hint)
                        : activePuzzle.hint}
                    </p>
                  )}
                  {hintTier >= 3 && (activePuzzle.i18n?.explanation || currentBestExplanation) && (
                    <p className="border-t border-amber-500/20 pt-1 text-foreground/90">
                      {t("puzzle:explanation-prefix", undefined, "Explanation: ")}
                      <PuzzleProseWithCoords
                        text={
                          activePuzzle.i18n?.explanation
                            ? resolvePuzzleText(activePuzzle.i18n.explanation, lang, currentBestExplanation || "")
                            : currentBestExplanation || ""
                        }
                        onHover={setHighlightCoord}
                      />
                    </p>
                  )}
                </div>
              )}

              {/* Interactive Verdict / Status */}
              {statusNote && (
                <div
                  className={cn(
                    "rounded-lg border-l-2 px-3 py-2 text-xs leading-relaxed",
                    status === "solved" || status === "alt_ok"
                      ? "border-emerald-500 bg-emerald-500/8 text-emerald-700 dark:text-emerald-300"
                      : status === "failed" || status === "off_tree"
                        ? "border-rose-500 bg-rose-500/8 text-rose-700 dark:text-rose-300"
                        : "border-border bg-secondary/40 text-foreground/85"
                  )}
                >
                  <div className="flex items-start gap-1.5">
                    {(status === "solved" || status === "alt_ok") && (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    )}
                    {(status === "failed" || status === "off_tree") && (
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    )}
                    <PuzzleProseWithCoords text={statusNote} onHover={setHighlightCoord} />
                  </div>
                </div>
              )}

              {/* On-demand Evidence-Grounded LLM Coach + Multi-turn Follow-up */}
              {coachMessages.length > 0 && (
                <div className="rounded-lg border border-border/70 bg-card/70 px-3 py-2.5 text-xs space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-medium text-primary">
                    <span className="inline-flex items-center gap-1.5">
                      <Sparkles className="h-3 w-3" />
                      {t("puzzle:coach-box-title", undefined, "AI Coach Explanation (hover coords to highlight)")}
                    </span>
                    {coachBusy && <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />}
                  </div>
                  <div className="space-y-2">
                    {coachMessages.map((m, idx) =>
                      m.role === "user" ? (
                        <div key={idx} className="border-t border-border/40 pt-1.5 text-[11px] text-muted-foreground">
                          {t("puzzle:coach-q-prefix", { q: m.content }, "Q: {q}")}
                        </div>
                      ) : (
                        <div key={idx} className="text-foreground/90 whitespace-pre-wrap">
                          {m.content ? (
                            <PuzzleProseWithCoords text={m.content} onHover={setHighlightCoord} />
                          ) : (
                            <span className="text-muted-foreground">
                              {t("puzzle:coach-thinking", undefined, "Analyzing liberties & shape…")}
                            </span>
                          )}
                        </div>
                      )
                    )}
                  </div>
                  {coachContextRef.current.length > 0 && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleCoachFollowUp();
                      }}
                      className="flex items-center gap-1.5 border-t border-border/50 pt-2"
                    >
                      <input
                        type="text"
                        value={coachInput}
                        onChange={(e) => setCoachInput(e.target.value)}
                        placeholder={t("puzzle:coach-input-placeholder", undefined, "Ask a follow-up, e.g. Why not E5?")}
                        disabled={coachBusy}
                        className="flex-1 bg-transparent text-xs text-foreground placeholder:text-muted-foreground/70 outline-none"
                      />
                      <button
                        type="submit"
                        disabled={coachBusy || !coachInput.trim()}
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-40 cursor-pointer"
                        title={t("puzzle:coach-send", undefined, "Send follow-up")}
                      >
                        <Send className="h-3 w-3" />
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>

            {/* Action Bar */}
            <div className="space-y-2 border-t border-border/60 pt-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 text-xs"
                  onClick={() => setHintTier((t) => (t < 3 ? ((t + 1) as 1 | 2 | 3) : 3))}
                  disabled={status === "solved" || status === "alt_ok"}
                >
                  <Lightbulb className="h-3.5 w-3.5" />
                  {hintTier === 0
                    ? t("puzzle:btn-hint", undefined, "Hint (H)")
                    : hintTier === 1
                      ? t("puzzle:btn-hint-zone", undefined, "Show Area")
                      : t("puzzle:btn-hint-answer", undefined, "Show Answer")}
                </Button>

                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 text-xs"
                  onClick={() => resetCurrentPuzzle(sym)}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {t("puzzle:btn-retry", undefined, "Retry (R)")}
                </Button>

                {(status === "off_tree" || status === "failed") &&
                  wrongMove &&
                  activePuzzle.answer_mode !== "point" && (
                    <Button
                      size="sm"
                      variant={activePuzzle.classic_one_move ? "default" : "outline"}
                      className="h-7 gap-1 text-xs"
                      disabled={refuteBusy}
                      onClick={() => void handleKataGoRefute()}
                    >
                      {refuteBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Cpu className="h-3.5 w-3.5" />}
                      {t("puzzle:btn-verify-katago", undefined, "Verify with KataGo")}
                    </Button>
                  )}

                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 text-xs"
                  disabled={coachBusy}
                  onClick={() => void handleAskCoach()}
                >
                  {coachBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  {t("puzzle:btn-ask-coach", undefined, "Ask Coach")}
                </Button>

                {activePuzzle.answer_mode !== "point" && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 gap-1 text-xs"
                    disabled={boardLoadBusy}
                    onClick={() => void handleLoadToMainBoard()}
                    title={t(
                      "puzzle:btn-spar-tooltip",
                      undefined,
                      "Load this puzzle onto the main board and spar against full-strength KataGo"
                    )}
                  >
                    {boardLoadBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Swords className="h-3.5 w-3.5" />}
                    {t("puzzle:btn-spar-board", undefined, "Spar on Main Board")}
                  </Button>
                )}
              </div>

              <div className="flex items-center justify-between pt-1">
                <Button size="sm" variant="ghost" className="h-7 gap-1 text-xs" onClick={goPrev}>
                  <ChevronLeft className="h-3.5 w-3.5" />
                  {t("puzzle:btn-prev", undefined, "Previous")}
                </Button>
                <Button
                  size="sm"
                  variant={status === "solved" || status === "alt_ok" ? "default" : "ghost"}
                  className="h-7 gap-1 text-xs"
                  onClick={goNext}
                >
                  {t("puzzle:btn-next", undefined, "Next")}
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
