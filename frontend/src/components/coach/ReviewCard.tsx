import { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Lightbulb,
  Loader2,
  Maximize2,
  Minimize2,
  RotateCcw,
  Swords,
  Trash2,
  XCircle,
} from "lucide-react";

import { ProblemBoardCanvas } from "@/components/coach/ProblemBoardCanvas";
import { PuzzleBankView } from "@/components/coach/PuzzleBankView";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { CoachProblem } from "@/lib/coachProfile";
import { judgeGuess } from "@/lib/coachSocratic";
import type { EvidencePack } from "@/lib/coachTypes";
import { cn } from "@/lib/utils";
import { useCoachStore } from "@/stores/coachStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

const DIFFICULTY_META: Record<string, { key: string; fallback: string }> = {
  easy: { key: "coach:difficulty-easy", fallback: "Basic" },
  medium: { key: "coach:difficulty-medium", fallback: "Intermediate" },
  hard: { key: "coach:difficulty-hard", fallback: "Critical" },
};

function formatReviewStatus(problem: CoachProblem): { label: string; tone: string } {
  const t = useKaTrainStore.getState().t;
  const nowSec = Date.now() / 1000;
  const reviews = problem.reviews || 0;
  const isDue = !problem.due || problem.due <= nowSec;

  if (reviews === 0) {
    return {
      label: t("coach:review-status-new", undefined, "New · First Practice"),
      tone: "bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/30",
    };
  }
  if (isDue) {
    return {
      label: t("coach:review-status-due", { count: reviews }, "Practiced {count}× · Due today"),
      tone: "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/35",
    };
  }
  const diffHours = Math.max(1, Math.round((problem.due - nowSec) / 3600));
  const dueText =
    diffHours >= 24
      ? t("coach:review-due-days", { days: Math.round(diffHours / 24) }, "Due in {days}d")
      : t("coach:review-due-hours", { hours: diffHours }, "Due in {hours}h");
  const mastered = (problem.interval || 0) >= 6;
  return {
    label: t("coach:review-status-scheduled", { count: reviews, due: dueText }, "Practiced {count}× · {due}"),
    tone: mastered
      ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
      : "bg-secondary text-muted-foreground border-border",
  };
}

export function ReviewCard() {
  const t = useKaTrainStore((s) => s.t);
  const activeModal = useKaTrainStore((s) => s.activeModal);
  const closeModal = useKaTrainStore((s) => s.closeModal);
  const rpc = useKaTrainStore((s) => s.rpc);
  const setStatusToast = useKaTrainStore((s) => s.setStatusToast);
  const refreshProblemCount = useCoachStore((s) => s.refreshProblemCount);
  const practiceTab = useCoachStore((s) => s.practiceTab);
  const setPracticeTab = useCoachStore((s) => s.setPracticeTab);
  const practiceIntentFilter = useCoachStore((s) => s.practiceIntentFilter);
  const clearPracticeIntentFilter = useCoachStore((s) => s.clearPracticeIntentFilter);

  const [problems, setProblems] = useState<CoachProblem[]>([]);
  const [dueOnly, setDueOnly] = useState(false);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [fullBoard, setFullBoard] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [guess, setGuess] = useState<string | null>(null);
  const [verdict, setVerdict] = useState<"exact" | "close" | "miss" | null>(null);
  const [hoverCoord, setHoverCoord] = useState<string | null>(null);

  const open = activeModal === "coach-review";
  const current = problems[index];

  const loadProblems = useCallback(
    async (onlyDue: boolean) => {
      setBusy(true);
      setGuess(null);
      setVerdict(null);
      setShowHint(false);
      setHoverCoord(null);
      try {
        const res = await rpc<{ problems: CoachProblem[] }>("coach_problems_list", {
          due_only: onlyDue,
          limit: 50,
        });
        setProblems(res.problems || []);
        setIndex(0);
      } finally {
        setBusy(false);
      }
    },
    [rpc]
  );

  useEffect(() => {
    if (!open) return;
    void loadProblems(dueOnly);
  }, [open, dueOnly, loadProblems]);

  const evaluateMove = (moveGtp: string) => {
    if (!current) return;
    const upper = moveGtp.toUpperCase();
    const evidence = {
      best: { move: current.best || "" },
      alternatives: (current.alternatives || []).map((m) => ({ move: m, points_lost: 1.5 })),
    } as unknown as EvidencePack;
    const judgement = judgeGuess(upper, evidence);
    setGuess(upper);
    setVerdict(judgement.verdict);
    const quality = judgement.verdict === "exact" ? 5 : judgement.verdict === "close" ? 3 : 1;
    void rpc<{ problem?: CoachProblem }>("coach_review_problem", { id: current.id, quality }).then((res) => {
      if (res?.problem) {
        setProblems((prev) => prev.map((p) => (p.id === current.id ? { ...p, ...res.problem } : p)));
      }
      void refreshProblemCount();
    });
  };

  const revealAnswer = () => {
    if (!current) return;
    setGuess(null);
    setVerdict("miss");
    void rpc<{ problem?: CoachProblem }>("coach_review_problem", { id: current.id, quality: 1 }).then((res) => {
      if (res?.problem) {
        setProblems((prev) => prev.map((p) => (p.id === current.id ? { ...p, ...res.problem } : p)));
      }
      void refreshProblemCount();
    });
  };

  const goTo = useCallback(
    (nextIdx: number) => {
      setGuess(null);
      setVerdict(null);
      setShowHint(false);
      setHoverCoord(null);
      setIndex(Math.max(0, Math.min(problems.length - 1, nextIdx)));
    },
    [problems.length]
  );

  const retryCurrent = useCallback(() => {
    setGuess(null);
    setVerdict(null);
    setHoverCoord(null);
  }, []);

  const deleteCurrent = async () => {
    if (!current) return;
    await rpc("coach_delete_problem", { id: current.id });
    const nextList = problems.filter((p) => p.id !== current.id);
    setProblems(nextList);
    setIndex((i) => Math.max(0, Math.min(nextList.length - 1, i)));
    setGuess(null);
    setVerdict(null);
    setShowHint(false);
    setHoverCoord(null);
    void refreshProblemCount();
  };

  const loadCurrentToBoard = async () => {
    if (!current) return;
    setBusy(true);
    try {
      const res = await rpc<{ ok?: boolean; source?: string; move_number?: number; error?: string }>(
        "coach_problem_load_to_board",
        { id: current.id }
      );
      if (res?.ok) {
        closeModal();
        setStatusToast({
          message:
            res.source === "history"
              ? t(
                  "coach:review-loaded-history",
                  { move: res.move_number ?? Math.max(0, current.move_number - 1) },
                  "Restored original game at move #{move} — play to continue"
                )
              : t(
                  "coach:review-loaded-snapshot",
                  undefined,
                  "Loaded problem position to main board — play to continue"
                ),
          level: 0,
          ts: Date.now(),
        });
      } else if (res?.error) {
        setStatusToast({ message: res.error, level: 2, ts: Date.now() });
      }
    } finally {
      setBusy(false);
    }
  };

  // Keyboard shortcuts matching PuzzleBankView
  useEffect(() => {
    if (!open || practiceTab !== "mistakes") return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const k = e.key.toLowerCase();
      if (k === "h" && !verdict && current?.played) {
        e.preventDefault();
        setShowHint((v) => !v);
      } else if (k === "r") {
        e.preventDefault();
        retryCurrent();
      } else if (k === "arrowright") {
        e.preventDefault();
        if (index < problems.length - 1) goTo(index + 1);
      } else if (k === "arrowleft") {
        e.preventDefault();
        if (index > 0) goTo(index - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, practiceTab, verdict, current?.played, index, problems.length, goTo, retryCurrent]);

  const nowSec = Date.now() / 1000;
  const dueCount = problems.filter((p) => !p.due || p.due <= nowSec).length;
  const masteredCount = problems.filter((p) => (p.interval || 0) >= 6).length;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && closeModal()}>
      <DialogContent
        onOpenAutoFocus={(e) => e.preventDefault()}
        className={cn(
          "flex flex-col gap-3 transition-[width,height,max-width] duration-150",
          expanded
            ? "w-[calc(100vw-24px)] max-w-none h-[calc(100vh-24px)]"
            : "max-w-5xl h-[86vh]"
        )}
      >
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          title={
            expanded
              ? t("ui:window-restore", undefined, "Restore window")
              : t("ui:window-maximize", undefined, "Maximize window")
          }
          aria-label={
            expanded
              ? t("ui:window-restore", undefined, "Restore window")
              : t("ui:window-maximize", undefined, "Maximize window")
          }
          className="absolute right-11 top-4 rounded-md p-1 text-muted-foreground opacity-75 transition hover:bg-accent hover:text-foreground hover:opacity-100 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </button>

        <DialogHeader className="shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 pr-14">
            <div className="flex items-center gap-3">
              <DialogTitle className="flex items-center gap-2 text-base">
                <BookOpen className="h-4 w-4 text-primary" />
                {t("ui:practice-studio", undefined, "Practice Studio")}
              </DialogTitle>
              <div className="flex items-center gap-0.5 rounded-md border border-border bg-secondary/40 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setPracticeTab("bank")}
                  className={cn(
                    "rounded px-2.5 py-0.5 cursor-pointer transition-colors",
                    practiceTab === "bank" ? "bg-card text-foreground font-medium shadow-2xs" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {t("ui:practice-tab-bank", undefined, "Puzzle Bank")}
                </button>
                <button
                  type="button"
                  onClick={() => setPracticeTab("mistakes")}
                  className={cn(
                    "rounded px-2.5 py-0.5 cursor-pointer transition-colors",
                    practiceTab === "mistakes" ? "bg-card text-foreground font-medium shadow-2xs" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {t("ui:practice-tab-mistakes", undefined, "Mistake Book")}
                  {problems.length > 0 ? ` (${problems.length})` : ""}
                </button>
              </div>
            </div>
          </div>
          <DialogDescription className="sr-only">
            {t(
              "coach:review-description",
              undefined,
              "Practice tactical puzzles and review game mistakes with AI Coach and KataGo."
            )}
          </DialogDescription>
        </DialogHeader>

        {practiceTab === "bank" ? (
          <PuzzleBankView
            open={open && practiceTab === "bank"}
            expanded={expanded}
            initialIntent={practiceIntentFilter}
            onClearInitialIntent={clearPracticeIntentFilter}
          />
        ) : (
          <div className="relative flex flex-1 min-h-0 flex-col gap-3 overflow-hidden">
            {/* Unified Top Control Bar — mirrors PuzzleBankView */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-secondary/45 px-3 py-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-2.5 text-muted-foreground tabular-nums">
                <span className="font-medium text-foreground">
                  {dueOnly
                    ? t("coach:review-filter-due", undefined, "Due Today")
                    : t("coach:review-filter-all", undefined, "All Problems")}
                </span>
                <span>
                  {t(
                    "puzzle:mistake-summary",
                    { total: problems.length, due: dueCount, mastered: masteredCount },
                    "{total} problems · {due} due · {mastered} mastered"
                  )}
                </span>
              </div>
              <div className="flex items-center gap-0.5 rounded-md border border-border/50 bg-card/70 p-0.5 text-muted-foreground">
                <button
                  type="button"
                  onClick={() => setDueOnly(true)}
                  className={cn(
                    "rounded px-2 py-0.5 transition-colors cursor-pointer",
                    dueOnly ? "bg-secondary font-medium text-foreground" : "hover:text-foreground"
                  )}
                >
                  {t("coach:review-filter-due", undefined, "Due Today")}
                </button>
                <button
                  type="button"
                  onClick={() => setDueOnly(false)}
                  className={cn(
                    "rounded px-2 py-0.5 transition-colors cursor-pointer",
                    !dueOnly ? "bg-secondary font-medium text-foreground" : "hover:text-foreground"
                  )}
                >
                  {t("coach:review-filter-all", undefined, "All Problems")}
                </button>
              </div>
            </div>

            {busy ? (
              <div className="flex flex-1 items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin text-primary" />{" "}
                {t("coach:review-loading", undefined, "Loading problems…")}
              </div>
            ) : !current ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 py-12 text-center text-xs text-muted-foreground">
                <div>
                  {dueOnly
                    ? t(
                        "coach:review-empty-due",
                        undefined,
                        'No problems due today. Switch to "All Problems" to keep practicing.'
                      )
                    : t("coach:review-empty-all", undefined, "No problems in your problem book yet.")}
                </div>
                <div className="text-[11px] opacity-80">
                  {t(
                    "coach:review-empty-hint",
                    undefined,
                    'Save turning points from "Review Interview", or click "Generate Problems" in "Coach Profile".'
                  )}
                </div>
                {dueOnly && (
                  <Button size="sm" variant="outline" className="mt-1" onClick={() => setDueOnly(false)}>
                    {t("coach:review-filter-all", undefined, "All Problems")}
                  </Button>
                )}
              </div>
            ) : (
              <div className="grid flex-1 min-h-0 overflow-hidden grid-cols-1 md:grid-cols-[minmax(320px,1.25fr)_1fr] gap-5">
                {/* Left: Unified Board Frame — fills height & scales with expanded mode */}
                <div className="flex h-full min-h-0 w-full items-center justify-center overflow-hidden">
                  <div
                    className={cn(
                      "relative h-full w-full max-h-full overflow-hidden rounded-xl border border-border/80 bg-secondary/15 p-1.5",
                      expanded ? "max-w-[740px]" : "max-w-[520px]"
                    )}
                  >
                    <ProblemBoardCanvas
                      problem={current}
                      fullBoard={fullBoard}
                      guess={guess}
                      verdict={verdict}
                      showHint={showHint}
                      highlightedCoord={hoverCoord}
                      onSelectPoint={evaluateMove}
                    />
                    {(current.board_size?.[0] ?? 19) > 9 && (
                      <button
                        type="button"
                        onClick={() => setFullBoard((v) => !v)}
                        title={
                          fullBoard
                            ? t("coach:review-view-local", undefined, "Local View")
                            : t("coach:review-view-full", undefined, "Full Board")
                        }
                        className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded border border-border/80 bg-card/85 px-2 py-1 text-[10px] font-medium text-foreground hover:bg-card cursor-pointer"
                      >
                        {fullBoard ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
                        {fullBoard
                          ? t("coach:review-view-local", undefined, "Local View")
                          : t("coach:review-view-full", undefined, "Full Board")}
                      </button>
                    )}
                  </div>
                </div>

                {/* Right: Editorial Prompt, Feedback & Action Area — mirrors PuzzleBankView */}
                <div className="flex min-h-0 flex-col justify-between gap-3">
                  <div className="space-y-3 overflow-y-auto pr-1">
                    {/* Editorial Header */}
                    <div className="space-y-1 border-b border-border/60 pb-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                          <span
                            className={cn(
                              "inline-block h-3 w-3 rounded-full border",
                              current.player === "B"
                                ? "bg-slate-900 border-slate-600"
                                : "bg-white border-slate-400"
                            )}
                          />
                          <span>
                            {current.player === "B"
                              ? t("coach:review-black-to-play", undefined, "Black to play")
                              : t("coach:review-white-to-play", undefined, "White to play")}
                          </span>
                          <span className="text-xs font-normal text-muted-foreground">
                            · {t("coach:move-number", { move: current.move_number }, "Move {move}")}
                          </span>
                        </div>
                        <span className="text-[11px] tabular-nums text-muted-foreground">
                          {index + 1} / {problems.length}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span>
                          {t(
                            "coach:review-difficulty-loss",
                            {
                              difficulty: DIFFICULTY_META[current.difficulty]
                                ? t(DIFFICULTY_META[current.difficulty].key, undefined, DIFFICULTY_META[current.difficulty].fallback)
                                : current.difficulty,
                              loss: current.points_lost,
                            },
                            "{difficulty} · Game −{loss} pts"
                          )}
                        </span>
                        <span>·</span>
                        {(() => {
                          const status = formatReviewStatus(current);
                          return (
                            <span
                              className={cn(
                                "inline-flex items-center rounded border px-1.5 py-0 text-[10px] font-medium",
                                status.tone
                              )}
                            >
                              {status.label}
                            </span>
                          );
                        })()}
                      </div>
                    </div>

                    {/* Prompt */}
                    <p className="text-[13px] leading-relaxed text-foreground/90">
                      {verdict ? (
                        <ReviewTextWithCoords
                          text={t(
                            "coach:review-verdict-summary",
                            { played: current.played || "—", best: current.best || "—" },
                            "Played {played}; engine top choice is {best}."
                          )}
                          activeCoord={hoverCoord}
                          onHoverCoord={setHoverCoord}
                        />
                      ) : (
                        t("coach:review-click-prompt", undefined, "Click the best move on the board to the left.")
                      )}
                    </p>

                    {/* Hint Callout (Editorial left-border style) */}
                    {showHint && !verdict && current.played && (
                      <div className="flex items-start gap-2 rounded-lg border-l-2 border-amber-500 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-950 dark:bg-amber-500/12 dark:text-amber-100">
                        <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                        <div>
                          {t("coach:review-hint-prefix", undefined, "In the game you played the red dashed move ")}
                          <ReviewCoordPill coord={current.played} active={hoverCoord === current.played.toUpperCase()} onHover={setHoverCoord} />
                          {t("coach:review-hint-suffix", { loss: current.points_lost }, " (−{loss} pts). Avoid it and find a better move.")}
                        </div>
                      </div>
                    )}

                    {/* Verdict Callout (Editorial left-border style) */}
                    {verdict && (
                      <div
                        className={cn(
                          "rounded-lg border-l-2 px-3 py-2.5 space-y-1.5 text-xs leading-relaxed",
                          verdict === "exact"
                            ? "border-emerald-500 bg-emerald-500/8"
                            : verdict === "close"
                              ? "border-amber-500 bg-amber-500/8"
                              : "border-rose-500 bg-rose-500/8"
                        )}
                      >
                        <div
                          className={cn(
                            "flex items-center gap-1.5 font-semibold",
                            verdict === "exact"
                              ? "text-emerald-700 dark:text-emerald-300"
                              : verdict === "close"
                                ? "text-amber-800 dark:text-amber-300"
                                : "text-rose-700 dark:text-rose-300"
                          )}
                        >
                          {verdict === "exact" ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5" />
                          )}
                          {verdict === "exact"
                            ? t("coach:review-verdict-exact", undefined, "Correct!")
                            : verdict === "close"
                              ? t("coach:review-verdict-close", undefined, "Very close!")
                              : guess
                                ? t("coach:review-verdict-miss", undefined, "Not quite")
                                : t("coach:review-verdict-revealed", undefined, "Answer Revealed")}
                        </div>
                        <div className="flex flex-wrap items-center gap-1 text-foreground/90">
                          <span>{t("coach:review-best-move-label", undefined, "Best move: ")}</span>
                          {current.best ? (
                            <ReviewCoordPill
                              coord={current.best}
                              active={hoverCoord === current.best.toUpperCase()}
                              onHover={setHoverCoord}
                            />
                          ) : (
                            <span className="font-mono font-semibold">—</span>
                          )}
                          {guess && verdict !== "exact" && (
                            <span className="ml-2 text-muted-foreground">
                              <ReviewTextWithCoords
                                text={t("coach:review-your-guess", { guess }, "You clicked {guess}")}
                                activeCoord={hoverCoord}
                                onHoverCoord={setHoverCoord}
                              />
                            </span>
                          )}
                        </div>
                        {current.pv && current.pv.length > 1 && (
                          <div className="flex flex-wrap items-center gap-1 text-[11px] text-muted-foreground">
                            <ReviewTextWithCoords
                              text={t("coach:review-pv-label", { pv: current.pv.slice(0, 6).join(" → ") }, "Reference line: {pv}")}
                              activeCoord={hoverCoord}
                              onHoverCoord={setHoverCoord}
                            />
                          </div>
                        )}
                        <div className="pt-0.5 text-[10px] text-muted-foreground">
                          {t("coach:review-board-legend", undefined, "Blue circle 1 = engine top choice; dashed red = game move")}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Unified Bottom Action Bar — mirrors PuzzleBankView */}
                  <div className="space-y-2 border-t border-border/60 pt-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {!verdict && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1 text-xs"
                            onClick={() => setShowHint((v) => !v)}
                            disabled={!current.played}
                          >
                            <Lightbulb className="h-3.5 w-3.5" />
                            {showHint
                              ? t("coach:review-hide-hint", undefined, "Hide Hint")
                              : `${t("coach:review-show-hint", undefined, "Show Game Move")} (H)`}
                          </Button>
                          <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" onClick={revealAnswer}>
                            <Eye className="h-3.5 w-3.5" />
                            {t("coach:review-reveal-answer", undefined, "Reveal Answer")}
                          </Button>
                        </>
                      )}
                      {verdict && (
                        <Button size="sm" variant="outline" className="h-7 gap-1 text-xs" onClick={retryCurrent}>
                          <RotateCcw className="h-3.5 w-3.5" />
                          {t("coach:review-try-again", undefined, "Try Again")} (R)
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 gap-1 text-xs"
                        onClick={() => void loadCurrentToBoard()}
                        title={t(
                          "coach:review-load-to-board-tip",
                          undefined,
                          "Restore this game on the main board right before this move and continue playing"
                        )}
                      >
                        <Swords className="h-3.5 w-3.5" />
                        {t("coach:review-load-to-board", undefined, "Play on Board")}
                      </Button>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        onClick={() => void deleteCurrent()}
                        title={t("coach:review-delete-title", undefined, "Remove this problem")}
                        className="ml-auto h-7 w-7 text-muted-foreground hover:text-red-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 gap-1 text-xs"
                        onClick={() => goTo(index - 1)}
                        disabled={index === 0}
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        {t("coach:review-prev", undefined, "Previous")}
                      </Button>
                      <Button
                        size="sm"
                        variant={verdict === "exact" ? "default" : "ghost"}
                        className="h-7 gap-1 text-xs"
                        onClick={() => goTo(index + 1)}
                        disabled={index >= problems.length - 1}
                      >
                        {t("coach:review-next", undefined, "Next")}
                        <ChevronRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

const REVIEW_COORD_RE = /\b([A-HJ-T](?:1[0-9]|[1-9]))\b/g;

function ReviewCoordPill({
  coord,
  active,
  onHover,
}: {
  coord: string;
  active: boolean;
  onHover: (coord: string | null) => void;
}) {
  const upper = coord.toUpperCase();
  return (
    <span
      onMouseEnter={() => onHover(upper)}
      onMouseLeave={() => onHover(null)}
      className={cn(
        "mx-0.5 inline-flex items-center rounded border px-1 py-0 font-mono text-[11px] font-semibold transition-colors cursor-pointer",
        active
          ? "border-amber-500/70 bg-amber-500/20 text-amber-600 dark:text-amber-300"
          : "border-border/80 bg-secondary/70 text-foreground hover:border-amber-500/60 hover:bg-amber-500/15 hover:text-amber-600 dark:hover:text-amber-300"
      )}
    >
      {upper}
    </span>
  );
}

function ReviewTextWithCoords({
  text,
  activeCoord,
  onHoverCoord,
}: {
  text: string;
  activeCoord: string | null;
  onHoverCoord: (coord: string | null) => void;
}) {
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  REVIEW_COORD_RE.lastIndex = 0;
  while ((match = REVIEW_COORD_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const coord = match[1].toUpperCase();
    parts.push(
      <ReviewCoordPill
        key={`${match.index}-${coord}`}
        coord={coord}
        active={activeCoord === coord}
        onHover={onHoverCoord}
      />
    );
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return <>{parts}</>;
}
