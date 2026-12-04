import { useEffect, useState } from "react";
import {
  ArrowRight,
  BarChart3,
  Bookmark,
  BookmarkCheck,
  BookOpen,
  CheckCircle2,
  Clapperboard,
  Crosshair,
  Eye,
  Lightbulb,
  Loader2,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Target,
  X,
  XCircle,
} from "lucide-react";

import { CoachTextWithCoords, CoordChip } from "@/components/coach/CoachTextWithCoords";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { navigateBoard } from "@/lib/boardNavigation";
import { cn } from "@/lib/utils";
import {
  INTERVIEW_REASONS,
  useCoachStore,
  type InterviewReasonId,
  type InterviewSideFilter,
} from "@/stores/coachStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

const SIDE_OPTIONS: { id: InterviewSideFilter; labelKey: string; fallback: string }[] = [
  { id: "student", labelKey: "coach:interview-side-student", fallback: "My side" },
  { id: "B", labelKey: "coach:interview-side-black", fallback: "Black" },
  { id: "W", labelKey: "coach:interview-side-white", fallback: "White" },
  { id: "both", labelKey: "coach:interview-side-both", fallback: "Both" },
];

const SUMMARY_INTENT_META: Record<string, { key: string; fallback: string }> = {
  save_or_capture: { key: "coach:intent-save-or-capture", fallback: "Save / Capture" },
  connect_or_cut: { key: "coach:intent-connect-or-cut", fallback: "Connect / Cut" },
  life_and_weak_groups: { key: "coach:intent-life-weak", fallback: "Life & Weak Groups" },
  territory: { key: "coach:intent-territory", fallback: "Territory & Big Moves" },
};

export function InterviewView() {
  const t = useKaTrainStore((s) => s.t);
  const interview = useCoachStore((s) => s.interview);
  const guessMode = useCoachStore((s) => s.guessMode);
  const selectSide = useCoachStore((s) => s.selectInterviewSide);
  const scanGame = useCoachStore((s) => s.scanInterviewGame);
  const stopScan = useCoachStore((s) => s.stopInterviewScan);
  const reloadAfterScan = useCoachStore((s) => s.reloadInterviewAfterScan);
  const goToItem = useCoachStore((s) => s.goToInterviewItem);
  const setReason = useCoachStore((s) => s.setInterviewReason);
  const startRetry = useCoachStore((s) => s.startInterviewRetry);
  const explainItem = useCoachStore((s) => s.explainInterviewItem);
  const toggleSaveProblem = useCoachStore((s) => s.toggleInterviewSaveProblem);
  const saveProblems = useCoachStore((s) => s.saveInterviewProblems);
  const finishInterview = useCoachStore((s) => s.finishInterview);
  const closeInterview = useCoachStore((s) => s.closeInterview);
  const restartInterview = useCoachStore((s) => s.restartInterview);
  const startDemo = useCoachStore((s) => s.startDemo);
  const openPracticeStudio = useCoachStore((s) => s.openPracticeStudio);
  const openModal = useKaTrainStore((s) => s.openModal);
  const engineStatus = useKaTrainStore((s) => s.engineStatus);

  const [noteDraft, setNoteDraft] = useState("");
  const [peakQueries, setPeakQueries] = useState(0);

  useEffect(() => {
    setNoteDraft("");
  }, [interview?.currentIndex]);

  useEffect(() => {
    if (!interview?.scanning) {
      setPeakQueries(0);
      return;
    }
    if (engineStatus.queries_remaining > peakQueries) {
      setPeakQueries(engineStatus.queries_remaining);
    }
  }, [interview?.scanning, engineStatus.queries_remaining, peakQueries]);

  useEffect(() => {
    if (!interview?.scanning) return;
    const elapsed = Date.now() - (interview.scanStartedAt ?? 0);
    if (engineStatus.queries_remaining === 0 && engineStatus.status !== "busy") {
      // Wait briefly if scan just kicked off so backend has time to enqueue queries.
      const waitMs = peakQueries > 0 || elapsed >= 1200 ? 350 : 1200 - elapsed;
      const timer = setTimeout(() => {
        const latest = useKaTrainStore.getState().engineStatus;
        if (latest.queries_remaining === 0 && latest.status !== "busy") {
          void reloadAfterScan();
        }
      }, waitMs);
      return () => clearTimeout(timer);
    }
  }, [interview?.scanning, interview?.scanStartedAt, engineStatus.queries_remaining, engineStatus.status, peakQueries, reloadAfterScan]);

  if (!interview) return null;

  const total = interview.items.length;
  const isSummary = total > 0 && interview.currentIndex >= total;
  const current = !isSummary && total > 0 ? interview.items[interview.currentIndex] : null;
  const checkedToSave = interview.items.filter((it) => it.saveToProblems && !it.savedProblem).length;

  const reasonCounts = (() => {
    const map = new Map<InterviewReasonId, number>();
    for (const it of interview.items) {
      if (it.reason) map.set(it.reason, (map.get(it.reason) ?? 0) + 1);
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  })();

  return (
    <div className="flex flex-1 min-h-0 flex-col gap-2">
      {/* Header bar */}
      <div className="flex shrink-0 items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/8 px-2.5 py-1.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Sparkles className="h-3.5 w-3.5 text-primary" />
          <span>{t("coach:interview-title", undefined, "Review Interview")}</span>
          {total > 0 && (
            <span className="text-[10px] font-normal text-muted-foreground tabular-nums">
              {isSummary ? t("coach:interview-summary-tab", undefined, "Summary") : `${interview.currentIndex + 1} / ${total}`}
            </span>
          )}
        </div>
        <div className="flex items-center gap-0.5">
          <Button
            size="icon-sm"
            variant="ghost"
            onClick={() => void restartInterview()}
            title={t("coach:interview-restart-title", undefined, "Restart interview for this game")}
          >
            <RotateCcw className="h-3 w-3" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            onClick={closeInterview}
            title={t("coach:interview-close-title", undefined, "Collapse (keeps progress and summary for this game)")}
          >
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {/* Side filter + step pills */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-0.5 rounded-md border border-border bg-secondary/35 p-0.5">
          {SIDE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => void selectSide(opt.id)}
              className={cn(
                "rounded px-1.5 py-0.5 text-[10px] transition-colors cursor-pointer",
                interview.sideFilter === opt.id
                  ? "bg-primary text-primary-foreground font-semibold"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {t(opt.labelKey, undefined, opt.fallback)}
            </button>
          ))}
        </div>

        {total > 0 && (
          <div className="flex items-center gap-1">
            {interview.items.map((it, idx) => {
              const active = idx === interview.currentIndex;
              const done = it.phase === "explained";
              return (
                <button
                  key={it.nodeId}
                  type="button"
                  onClick={() => void goToItem(idx, it.phase !== "diagnose")}
                  title={t("coach:interview-step-tooltip", { move: it.moveNumber, loss: it.pointsLost.toFixed(1) }, "Move {move} (−{loss} pts)")}
                  className={cn(
                    "h-5 min-w-5 rounded-full px-1 text-[10px] font-semibold tabular-nums transition-colors cursor-pointer",
                    active
                      ? "bg-primary text-primary-foreground"
                      : done
                        ? "bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30"
                        : "bg-secondary text-muted-foreground hover:bg-accent"
                  )}
                >
                  {idx + 1}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => void finishInterview()}
              className={cn(
                "rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors cursor-pointer",
                isSummary
                  ? "bg-primary text-primary-foreground"
                  : "bg-secondary text-muted-foreground hover:bg-accent"
              )}
            >
              {t("coach:interview-summary-tab", undefined, "Summary")}
            </button>
          </div>
        )}
      </div>

      {/* Warm Highlight Moment (Best Move) strip */}
      {interview.highlightMove && !isSummary && (
        <div className="flex shrink-0 items-center justify-between gap-2 rounded-r-lg border border-emerald-500/25 border-l-2 border-l-emerald-500 bg-emerald-500/[0.06] px-2.5 py-1.5 text-[11px]">
          <div className="flex min-w-0 items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
            <span className="truncate text-foreground/90">
              <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                {t("coach:interview-highlight-label", undefined, "Highlight:")}
              </span>{" "}
              {t(
                "coach:interview-highlight-text",
                { move: interview.highlightMove.moveNumber, coord: interview.highlightMove.move },
                "Move {move} ({coord}) — crisp top choice!"
              )}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void navigateBoard({ action: "node", node_id: interview.highlightMove!.nodeId })}
            className="shrink-0 text-[10.5px] font-medium text-emerald-700 hover:underline dark:text-emerald-300 cursor-pointer"
          >
            {t("coach:interview-highlight-view", undefined, "View →")}
          </button>
        </div>
      )}

      {/* Empty state: scanning progress or no analyzed mistakes */}
      {total === 0 && interview.scanning && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-primary/30 bg-card p-4 text-center">
          <Loader2 className="h-5 w-5 animate-spin text-primary" />
          <div className="text-xs font-semibold text-foreground">
            {t("coach:interview-scanning-title", undefined, "Scanning full game…")}
          </div>
          <div className="text-[11px] text-muted-foreground tabular-nums">
            {engineStatus.queries_remaining > 0
              ? t(
                  "coach:interview-scanning-remaining",
                  { count: engineStatus.queries_remaining },
                  "{count} analysis tasks remaining; interview will start automatically when done"
                )
              : t("coach:interview-scanning-submitting", undefined, "Submitting full-game analysis to KataGo…")}
          </div>
          {peakQueries > 0 && (
            <div className="w-full max-w-[220px] space-y-1">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full bg-primary transition-all duration-300"
                  style={{
                    width: `${Math.max(
                      6,
                      Math.min(100, Math.round(((peakQueries - engineStatus.queries_remaining) / peakQueries) * 100))
                    )}%`,
                  }}
                />
              </div>
              <div className="text-[10px] text-muted-foreground tabular-nums">
                {Math.max(0, peakQueries - engineStatus.queries_remaining)} / {peakQueries}
              </div>
            </div>
          )}
          <Button size="sm" variant="outline" onClick={() => void stopScan()}>
            {t("coach:interview-stop-scan", undefined, "Stop scan & load results")}
          </Button>
        </div>
      )}

      {total === 0 && !interview.scanning && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-secondary/20 p-4 text-center">
          <div className="text-xs font-medium text-foreground">
            {interview.scanCompleted
              ? t("coach:interview-empty-scanned", undefined, "Scan complete — no major mistakes found")
              : t("coach:interview-empty-title", undefined, "No key mistakes to review yet")}
          </div>
          <div className="text-[11px] leading-relaxed text-muted-foreground">
            {interview.allMistakes.length === 0
              ? interview.scanCompleted
                ? t(
                    "coach:interview-empty-clean-game",
                    undefined,
                    "This game has few moves or both sides played solidly, with no moves exceeding the mistake threshold."
                  )
                : t(
                    "coach:interview-empty-need-scan",
                    undefined,
                    "If this game was just imported or not yet analyzed, click Quick Scan below to start the review interview automatically."
                  )
              : t(
                  "coach:interview-empty-side-filter",
                  undefined,
                  "No major mistakes for the selected side. Switch to \"Both\" above to inspect all turning points."
                )}
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button size="sm" variant="default" onClick={() => void scanGame(100)}>
              <Sparkles className="h-3.5 w-3.5" />
              {t("coach:interview-quick-scan", undefined, "Quick Scan & Review")}
            </Button>
            <Button size="sm" variant="outline" onClick={() => openModal("reanalyze")}>
              {t("coach:interview-custom-depth", undefined, "Custom Depth (F2)")}
            </Button>
            <Button size="sm" variant="ghost" onClick={closeInterview}>
              {t("coach:interview-back-to-coach", undefined, "Back to Coach")}
            </Button>
          </div>
        </div>
      )}

      {/* Per-turning-point guided flow */}
      {current && (
        <div className="flex-1 min-h-0 space-y-2.5 overflow-y-auto pr-0.5">
          <div className="rounded-xl border border-border bg-card p-3 space-y-2.5">
            {/* Move header + Before/After board toggle */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <span
                  className={cn(
                    "h-2.5 w-2.5 rounded-full border",
                    current.player === "B" ? "bg-slate-900 border-white/30" : "bg-white border-slate-400"
                  )}
                />
                <span>{t("coach:move-number", { move: current.moveNumber }, "Move {move}")}</span>
                <span className="rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] font-medium text-red-400 tabular-nums">
                  {t("coach:points-lost-short", { loss: current.pointsLost.toFixed(1) }, "−{loss} pts")}
                </span>
              </div>

              {current.parentNodeId && (
                <div className="flex items-center gap-0.5 rounded-md border border-border bg-secondary/40 p-0.5 text-[10px]">
                  <button
                    type="button"
                    onClick={() => void goToItem(interview.currentIndex, true)}
                    className={cn(
                      "rounded px-1.5 py-0.5 cursor-pointer",
                      interview.viewingBefore ? "bg-card text-foreground font-medium shadow-2xs" : "text-muted-foreground"
                    )}
                  >
                    {t("coach:interview-before-move", undefined, "Before")}
                  </button>
                  <button
                    type="button"
                    onClick={() => void goToItem(interview.currentIndex, false)}
                    className={cn(
                      "rounded px-1.5 py-0.5 cursor-pointer",
                      !interview.viewingBefore ? "bg-card text-foreground font-medium shadow-2xs" : "text-muted-foreground"
                    )}
                  >
                    {t("coach:interview-after-move", undefined, "After")}
                  </button>
                </div>
              )}
            </div>

            {/* Phase 1: Diagnose thinking (no spoiler!) */}
            {current.phase === "diagnose" && (
              <div className="space-y-2.5">
                <div className="text-xs leading-relaxed text-foreground">
                  {t("coach:interview-diagnose-prefix", undefined, "When you played ")}
                  {current.played ? (
                    <CoordChip coord={current.played} clickable={false} />
                  ) : (
                    t("coach:interview-diagnose-this-move", undefined, "this move")
                  )}
                  {t("coach:interview-diagnose-suffix", undefined, ", what were you mainly thinking?")}
                </div>

                <div className="grid grid-cols-1 gap-1.5">
                  {INTERVIEW_REASONS.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => void setReason(interview.currentIndex, r.id, noteDraft)}
                      className="rounded-lg border border-border bg-secondary/30 px-2.5 py-2 text-left transition-colors hover:border-primary/50 hover:bg-accent/60 cursor-pointer"
                    >
                      <div className="text-xs font-medium text-foreground">
                        {t(`coach:reason-${r.id}-label`, undefined, r.label)}
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        {t(`coach:reason-${r.id}-hint`, undefined, r.hint)}
                      </div>
                    </button>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!noteDraft.trim()) return;
                    void setReason(interview.currentIndex, "custom", noteDraft);
                  }}
                  className="flex items-center gap-1.5"
                >
                  <Input
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder={t(
                      "coach:interview-note-placeholder",
                      undefined,
                      "Write your own thought (Enter to submit, or pick an option above)"
                    )}
                    className="h-7 flex-1 text-[11px]"
                  />
                  <Button
                    type="submit"
                    size="icon-sm"
                    variant={noteDraft.trim() ? "default" : "outline"}
                    disabled={!noteDraft.trim()}
                    title={t("coach:interview-submit-note", undefined, "Submit my thought")}
                    className="h-7 w-7 shrink-0"
                  >
                    <Send className="h-3 w-3" />
                  </Button>
                </form>
              </div>
            )}

            {/* Phase 2: Optional retry on the board before revealing */}
            {current.phase === "retry" && (
              <div className="space-y-2.5">
                <div className="rounded-lg bg-secondary/40 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                  {t("coach:interview-your-thought", undefined, "Your thought: ")}
                  <span className="font-medium text-foreground">
                    {current.reason
                      ? t(
                          `coach:reason-${current.reason}-label`,
                          undefined,
                          INTERVIEW_REASONS.find((r) => r.id === current.reason)?.label ?? ""
                        )
                      : ""}
                  </span>
                  {current.note && <span className="ml-1">({current.note})</span>}
                </div>

                <div className="text-xs leading-relaxed text-foreground">
                  {t(
                    "coach:interview-retry-prompt",
                    { move: current.moveNumber },
                    "Board rewound to before move {move}. Want to try finding a better move on the board?"
                  )}
                </div>

                {guessMode && (
                  <div className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-2.5 py-1.5 text-[11px] text-sky-400">
                    {t("coach:interview-guess-hint", undefined, "Click the better intersection directly on the board (Esc to cancel)")}
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5">
                  <Button
                    size="sm"
                    variant={guessMode ? "secondary" : "default"}
                    onClick={() => void startRetry(interview.currentIndex)}
                    className="flex-1"
                  >
                    <Crosshair className="h-3.5 w-3.5" />
                    {guessMode
                      ? t("coach:interview-waiting-board-click", undefined, "Waiting for board click…")
                      : t("coach:interview-retry-on-board", undefined, "Retry on Board")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void explainItem(interview.currentIndex)}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    {t("coach:interview-skip-to-explain", undefined, "Show Explanation")}
                  </Button>
                </div>
              </div>
            )}

            {/* Phase 3: Tailored explanation + demo + save to problems */}
            {current.phase === "explained" && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  {current.reason && (
                    <span className="rounded-md bg-secondary px-1.5 py-0.5 text-muted-foreground">
                      {t("coach:interview-reason-tag", undefined, "Thought: ")}
                      {t(
                        `coach:reason-${current.reason}-label`,
                        undefined,
                        INTERVIEW_REASONS.find((r) => r.id === current.reason)?.label ?? ""
                      )}
                    </span>
                  )}
                  {current.played && (
                    <span className="inline-flex items-center gap-0.5 rounded-md bg-secondary px-1.5 py-0.5 text-muted-foreground">
                      {t("coach:interview-played-label", undefined, "Played")}{" "}
                      <CoordChip coord={current.played} clickable={false} className="mx-0 border-0 bg-transparent px-0.5" />
                    </span>
                  )}
                  {current.best && (
                    <span className="inline-flex items-center gap-0.5 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-emerald-400">
                      {t("coach:interview-best-label", undefined, "Best")}{" "}
                      <CoordChip coord={current.best} clickable={false} className="mx-0 border-0 bg-transparent px-0.5 text-emerald-400" />
                    </span>
                  )}
                </div>

                {current.guess && (
                  <div
                    className={cn(
                      "flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-medium",
                      current.guessVerdict === "exact"
                        ? "bg-emerald-500/15 text-emerald-400"
                        : current.guessVerdict === "close"
                          ? "bg-amber-500/15 text-amber-400"
                          : "bg-red-500/15 text-red-400"
                    )}
                  >
                    {current.guessVerdict === "exact" ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>
                      {t("coach:interview-guess-prefix", undefined, "Your retry ")}
                      <span className="font-mono">{current.guess}</span>
                      {t("coach:interview-guess-sep", undefined, ": ")}
                      {current.guessVerdict === "exact"
                        ? t("coach:interview-guess-exact", undefined, "Spot on! Matches the engine's top choice.")
                        : current.guessVerdict === "close"
                          ? t("coach:interview-guess-close", undefined, "Very close — much better than the game move.")
                          : t("coach:interview-guess-miss", undefined, "Not quite the vital point — see the coach's breakdown.")}
                    </span>
                  </div>
                )}

                {current.loading ? (
                  <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                    <span>{t("coach:interview-explaining", undefined, "Coach is breaking down this move based on your thinking…")}</span>
                  </div>
                ) : (
                  <div className="text-xs leading-relaxed text-foreground">
                    <CoachTextWithCoords text={current.explanation || ""} nodeId={current.nodeId} />
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2">
                  {current.best && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void startDemo(current.best || undefined, current.parentNodeId ?? current.nodeId)}
                    >
                      <Clapperboard className="h-3.5 w-3.5" />
                      {t("coach:interview-demo-variation", undefined, "Show Variation")}
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant={current.saveToProblems ? "secondary" : "outline"}
                    onClick={() => toggleSaveProblem(interview.currentIndex)}
                    disabled={current.savedProblem}
                    className={cn(current.saveToProblems && "border-primary/40 text-primary")}
                  >
                    {current.savedProblem || current.saveToProblems ? (
                      <BookmarkCheck className="h-3.5 w-3.5" />
                    ) : (
                      <Bookmark className="h-3.5 w-3.5" />
                    )}
                    {current.savedProblem
                      ? t("coach:interview-problem-saved", undefined, "Saved to Problems")
                      : current.saveToProblems
                        ? t("coach:interview-problem-queued", undefined, "Queued for Problems")
                        : t("coach:interview-problem-save", undefined, "Save to Problems")}
                  </Button>
                  <Button
                    size="sm"
                    variant="default"
                    className="ml-auto"
                    onClick={() => {
                      if (interview.currentIndex < total - 1) {
                        void goToItem(interview.currentIndex + 1, false);
                      } else {
                        void finishInterview();
                      }
                    }}
                  >
                    {interview.currentIndex < total - 1
                      ? t("coach:interview-next-item", undefined, "Next Turning Point")
                      : t("coach:interview-view-summary", undefined, "View Summary")}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Quick jump list of all turning points */}
          <div className="space-y-1">
            {interview.items.map((it, idx) => (
              <button
                key={it.nodeId}
                type="button"
                onClick={() => void goToItem(idx, it.phase !== "diagnose")}
                className={cn(
                  "flex w-full items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-[11px] transition-colors cursor-pointer",
                  idx === interview.currentIndex
                    ? "border-primary/50 bg-primary/10 text-foreground"
                    : "border-border/60 bg-secondary/20 text-muted-foreground hover:bg-accent/50"
                )}
              >
                <span className="truncate">
                  {t(
                    "coach:interview-list-item",
                    {
                      index: idx + 1,
                      move: it.moveNumber,
                      player:
                        it.player === "B"
                          ? t("coach:player-black-short", undefined, "B")
                          : t("coach:player-white-short", undefined, "W"),
                      coord: it.played ?? "",
                    },
                    "{index}. Move {move} ({player} {coord})"
                  )}
                </span>
                <span className="shrink-0 tabular-nums text-[10px]">
                  {it.phase === "explained"
                    ? t("coach:interview-status-explained", undefined, "Explained")
                    : t("coach:points-lost-short", { loss: it.pointsLost.toFixed(1) }, "−{loss} pts")}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Summary View */}
      {isSummary && (() => {
        const totalLoss = interview.items.reduce((sum, it) => sum + it.pointsLost, 0);
        const explainedCount = interview.items.filter((it) => it.phase === "explained").length;
        const retriedItems = interview.items.filter((it) => it.guess !== null);
        const exactRetries = retriedItems.filter((it) => it.guessVerdict === "exact").length;
        const recIntent = interview.recommendedIntent || "save_or_capture";
        const recIntentMeta = SUMMARY_INTENT_META[recIntent] || SUMMARY_INTENT_META.save_or_capture;
        const recIntentLabel = t(recIntentMeta.key, undefined, recIntentMeta.fallback);

        return (
          <div className="flex-1 min-h-0 space-y-2.5 overflow-y-auto pr-0.5">
            <div className="rounded-xl border border-border bg-card p-3 space-y-3">
              {/* Editorial Header */}
              <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  <span>{t("coach:interview-summary-title", undefined, "Game Review Summary")}</span>
                </div>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  className="h-6 w-6 text-muted-foreground hover:text-foreground"
                  disabled={interview.summaryLoading}
                  onClick={() => void finishInterview(true)}
                  title={t("coach:interview-summary-regenerate", undefined, "Regenerate summary")}
                >
                  <RefreshCw className={cn("h-3 w-3", interview.summaryLoading && "animate-spin")} />
                </Button>
              </div>

              {/* 3 Compact Metric Tiles */}
              <div className="grid grid-cols-3 gap-1.5 text-center">
                <div className="rounded-lg border border-border/60 bg-secondary/35 px-2 py-1.5">
                  <div className="text-[10px] text-muted-foreground">
                    {t("coach:summary-metric-points", undefined, "Turning Points")}
                  </div>
                  <div className="text-xs font-semibold text-foreground tabular-nums">
                    {explainedCount}/{total}
                  </div>
                </div>
                <div className="rounded-lg border border-border/60 bg-secondary/35 px-2 py-1.5">
                  <div className="text-[10px] text-muted-foreground">
                    {t("coach:summary-metric-loss", undefined, "Total Loss")}
                  </div>
                  <div className="text-xs font-semibold text-rose-600 dark:text-rose-400 tabular-nums">
                    −{totalLoss.toFixed(1)}
                  </div>
                </div>
                <div className="rounded-lg border border-border/60 bg-secondary/35 px-2 py-1.5">
                  <div className="text-[10px] text-muted-foreground">
                    {t("coach:summary-metric-retries", undefined, "Retry Hits")}
                  </div>
                  <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {retriedItems.length > 0 ? `${exactRetries}/${retriedItems.length}` : "—"}
                  </div>
                </div>
              </div>

              {reasonCounts.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {reasonCounts.map(([id, count]) => (
                    <span
                      key={id}
                      className="rounded-md border border-border/60 bg-secondary/50 px-1.5 py-0.5 text-[10px] font-medium text-foreground/90"
                    >
                      {t(
                        `coach:reason-${id}-label`,
                        undefined,
                        INTERVIEW_REASONS.find((r) => r.id === id)?.label ?? id
                      )}{" "}
                      ×{count}
                    </span>
                  ))}
                </div>
              )}

              {/* Structured AI Editorial Summary (Bright Spot / Single Habit / If-Then Rule) */}
              {interview.summaryLoading ? (
                <div className="flex items-center gap-2 rounded-lg border-l-2 border-primary bg-primary/8 px-3 py-2.5 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                  <span>{t("coach:interview-summary-loading", undefined, "Coach is distilling an action rule for your next game…")}</span>
                </div>
              ) : (
                <div className="space-y-2">
                  {interview.summaryBrightSpot && (
                    <div className="rounded-lg border-l-2 border-emerald-500 bg-emerald-500/8 px-2.5 py-2 text-xs leading-relaxed">
                      <div className="mb-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                        {t("coach:summary-bright-spot", undefined, "Bright Spot")}
                      </div>
                      <div className="text-foreground/90">
                        <CoachTextWithCoords text={interview.summaryBrightSpot} clickable={false} />
                      </div>
                    </div>
                  )}

                  {interview.summaryRootCause && (
                    <div className="rounded-lg border-l-2 border-amber-500 bg-amber-500/8 px-2.5 py-2 text-xs leading-relaxed">
                      <div className="mb-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                        {t("coach:summary-root-cause", undefined, "Focus Habit")}
                      </div>
                      <div className="text-foreground/90">
                        <CoachTextWithCoords text={interview.summaryRootCause} clickable={false} />
                      </div>
                    </div>
                  )}

                  {interview.actionRule && (
                    <div className="rounded-lg border border-primary/30 border-l-2 border-l-primary bg-primary/8 px-2.5 py-2 text-xs leading-relaxed">
                      <div className="mb-0.5 flex items-center gap-1 text-[10px] font-semibold text-primary">
                        <Lightbulb className="h-3 w-3" />
                        <span>{t("coach:summary-if-then-rule", undefined, "Next-Game If-Then Rule")}</span>
                      </div>
                      <div className="font-medium text-foreground">
                        <CoachTextWithCoords text={interview.actionRule} clickable={false} />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Turning Points Quick Checklist (click to revisit, bookmark to toggle problem saving) */}
              <div className="space-y-1 border-t border-border/60 pt-2">
                <div className="text-[10px] font-medium text-muted-foreground">
                  {t("coach:summary-turning-points", undefined, "Turning Points (bookmark to save into Problem Book)")}
                </div>
                {interview.items.map((it, idx) => (
                  <div
                    key={it.nodeId}
                    className="flex items-center gap-1.5 rounded-lg border border-border/60 bg-secondary/20 px-2 py-1 text-[11px] hover:bg-accent/40 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => void goToItem(idx, it.phase !== "diagnose")}
                      className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <span className="truncate text-foreground/90">
                        #{it.moveNumber} {it.player === "B" ? "●" : "○"} {it.played || "—"}
                        {it.best ? ` → ${it.best}` : ""}
                      </span>
                      <span className="shrink-0 text-[10px] text-rose-600 dark:text-rose-400 tabular-nums">
                        −{it.pointsLost.toFixed(1)}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={it.savedProblem}
                      onClick={() => toggleSaveProblem(idx)}
                      title={
                        it.savedProblem
                          ? t("coach:interview-problem-saved", undefined, "Saved to Problems")
                          : it.saveToProblems
                            ? t("coach:interview-problem-queued", undefined, "Queued for Problems")
                            : t("coach:interview-problem-save", undefined, "Save to Problems")
                      }
                      className={cn(
                        "flex h-5 w-5 shrink-0 items-center justify-center rounded transition-colors cursor-pointer",
                        it.savedProblem
                          ? "text-emerald-600 dark:text-emerald-400 cursor-default"
                          : it.saveToProblems
                            ? "text-primary hover:bg-primary/15"
                            : "text-muted-foreground/60 hover:text-foreground"
                      )}
                    >
                      {it.savedProblem || it.saveToProblems ? (
                        <BookmarkCheck className="h-3.5 w-3.5" />
                      ) : (
                        <Bookmark className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                ))}
              </div>

              {/* Dual-Track Practice Actions */}
              <div className="space-y-1.5 border-t border-border/60 pt-2">
                <div className="flex flex-wrap gap-1.5">
                  {checkedToSave === 0 && interview.savedCount > 0 ? (
                    <Button
                      size="sm"
                      variant="default"
                      className="h-7 flex-1 text-xs"
                      onClick={() => {
                        closeInterview();
                        openPracticeStudio({ tab: "mistakes" });
                      }}
                    >
                      <Target className="h-3.5 w-3.5" />
                      {t(
                        "coach:interview-practice-saved",
                        { count: interview.savedCount },
                        "Practice {count} saved problem(s)"
                      )}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="default"
                      className="h-7 flex-1 text-xs"
                      disabled={checkedToSave === 0 || interview.savingProblems}
                      onClick={() => void saveProblems()}
                    >
                      {interview.savingProblems ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Target className="h-3.5 w-3.5" />
                      )}
                      {checkedToSave > 0
                        ? t("coach:interview-save-checked", { count: checkedToSave }, "Save {count} selected to Problems")
                        : t("coach:interview-no-problems-to-save", undefined, "No problems selected")}
                    </Button>
                  )}

                  <Button
                    size="sm"
                    variant="secondary"
                    className="h-7 flex-1 text-xs"
                    onClick={() => {
                      closeInterview();
                      openPracticeStudio({ tab: "bank", intent: recIntent });
                    }}
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    {t("coach:summary-drill-intent", { intent: recIntentLabel }, "Drill: {intent}")}
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-[11px]"
                    onClick={() => {
                      closeInterview();
                      openModal("coach-profile");
                    }}
                  >
                    <BarChart3 className="h-3.5 w-3.5" />
                    {t("coach:interview-profile-report", undefined, "Profile / Report")}
                  </Button>
                  <Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]" onClick={() => void goToItem(0, false)}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t("coach:interview-revisit", undefined, "Revisit")}
                  </Button>
                  <Button size="sm" variant="ghost" className="ml-auto h-7 px-2 text-[11px]" onClick={closeInterview}>
                    {t("coach:interview-collapse", undefined, "Collapse (Keep Progress)")}
                  </Button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
