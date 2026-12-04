import { useEffect, useState } from "react";

import { Calculator, Flag, Flame, Pause, Play, RotateCcw, Sparkles, Star, Undo2, X, Zap } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatGameResult } from "@/lib/formatGameResult";
import { cn, formatSeconds } from "@/lib/utils";
import { useCoachStore } from "@/stores/coachStore";
import { useFeedbackStore } from "@/stores/feedbackStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

interface ScoreBreakdownData {
  ok: boolean;
  rules: "area" | "territory";
  komi: number;
  black_territory: number;
  white_territory: number;
  black_captures: number;
  white_captures: number;
  dead_white: number;
  dead_black: number;
  alive_black: number;
  alive_white: number;
  dame: number;
  black_total: number;
  white_total: number;
  diff: number;
  engine_score: number;
  black_territory_pts?: [number, number][];
  white_territory_pts?: [number, number][];
  dead_white_pts?: [number, number][];
  dead_black_pts?: [number, number][];
  error?: string;
}

type BreakdownFocus = "black" | "white" | "dead" | "lead";

export function MatchClock() {
  const timerState = useKaTrainStore((s) => s.timerState);
  const config = useKaTrainStore((s) => s.config);
  const rpc = useKaTrainStore((s) => s.rpc);
  const t = useKaTrainStore((s) => s.t);
  const feedbackStats = useFeedbackStore((s) => s.stats);
  const feedbackMode = useFeedbackStore((s) => s.mode);
  const endResult = useKaTrainStore((s) => s.gameState?.end_result ?? null);
  const moveNumber = useKaTrainStore((s) => s.gameState?.move_number ?? 0);
  const ownershipOn = useKaTrainStore((s) => s.overlays.ownership);
  const setOverlay = useKaTrainStore((s) => s.setOverlay);
  const setScoreHighlight = useKaTrainStore((s) => s.setScoreHighlight);
  const coachEnabled = useSettingsStore((s) => s.coach.mode !== "off");
  const startInterview = useCoachStore((s) => s.startInterview);
  const [resignOpen, setResignOpen] = useState(false);
  const [restartOpen, setRestartOpen] = useState(false);
  const [breakdown, setBreakdown] = useState<ScoreBreakdownData | null>(null);
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const [prevOwnership, setPrevOwnership] = useState<boolean | null>(null);
  const [hoverFocus, setHoverFocus] = useState<BreakdownFocus | null>(null);
  const [pinnedFocus, setPinnedFocus] = useState<BreakdownFocus | null>(null);

  const activeFocus = hoverFocus ?? pinnedFocus;

  useEffect(() => {
    if (!breakdownOpen || !breakdown || !activeFocus) {
      setScoreHighlight(null);
      return;
    }
    setScoreHighlight({
      focus: activeFocus,
      leader: breakdown.diff > 0 ? "B" : breakdown.diff < 0 ? "W" : "draw",
      blackTerritory: breakdown.black_territory_pts ?? [],
      whiteTerritory: breakdown.white_territory_pts ?? [],
      deadWhite: breakdown.dead_white_pts ?? [],
      deadBlack: breakdown.dead_black_pts ?? [],
    });
  }, [breakdownOpen, breakdown, activeFocus, setScoreHighlight]);

  useEffect(() => {
    if (!endResult) {
      setBreakdownOpen(false);
      setHoverFocus(null);
      setPinnedFocus(null);
      setScoreHighlight(null);
    }
  }, [endResult, setScoreHighlight]);

  useEffect(() => () => setScoreHighlight(null), [setScoreHighlight]);

  const toggleBreakdown = async () => {
    if (breakdownOpen) {
      setBreakdownOpen(false);
      setHoverFocus(null);
      setPinnedFocus(null);
      setScoreHighlight(null);
      if (prevOwnership !== null) {
        setOverlay("ownership", prevOwnership);
        setPrevOwnership(null);
      }
      return;
    }
    try {
      const res = await rpc<ScoreBreakdownData>("score_breakdown", {});
      if (res?.ok) {
        setBreakdown(res);
        setPrevOwnership(ownershipOn);
        setOverlay("ownership", true);
        setBreakdownOpen(true);
      }
    } catch {
      /* ignore when no analysis */
    }
  };

  const togglePin = (focus: BreakdownFocus) => {
    setPinnedFocus((cur) => (cur === focus ? null : focus));
  };

  const byoLen = Number(config.timer?.byo_length ?? 30);
  const byoPeriodsTotal = Number(config.timer?.byo_periods ?? 5);
  const paused = timerState?.paused ?? true;
  const inByo = timerState?.in_byo_yomi ?? true;
  const timeVal = inByo ? (timerState?.byo_time_remaining ?? byoLen) : (timerState?.main_time_remaining ?? 0);
  const periodsRem = timerState?.periods_remaining ?? byoPeriodsTotal;
  const isLow = inByo && timeVal <= 5.5 && periodsRem > 0;
  const pct = inByo ? Math.min(100, (timeVal / Math.max(1, byoLen)) * 100) : 100;

  return (
    <div className="space-y-2">
      <div className="relative overflow-hidden rounded-xl border border-border bg-card px-2.5 py-1.5">
        <div className="flex items-center justify-between gap-2">
          {/* Left: Compact play/pause + monospace clock + byo-yomi dots */}
          <div className="flex items-center gap-2 min-w-0">
            <Button
              variant={paused ? "ghost" : "secondary"}
              size="icon-sm"
              className="h-6 w-6 shrink-0"
              onClick={() => rpc("set_timer_paused", { paused: !paused })}
              title={paused ? t("ui:resume-clock", undefined, "Resume clock") : t("ui:pause-clock", undefined, "Pause clock")}
            >
              {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3 text-emerald-400" />}
            </Button>
            <span
              className={cn(
                "text-sm font-bold tracking-tight tabular-nums font-mono",
                periodsRem === 0
                  ? "text-red-500"
                  : isLow
                    ? "text-amber-400"
                    : paused
                      ? "text-muted-foreground"
                      : "text-emerald-400"
              )}
            >
              {formatSeconds(timeVal)}
            </span>
            {inByo && (
              <div className="flex items-center gap-0.5" title={`${periodsRem} / ${byoPeriodsTotal}`}>
                {byoPeriodsTotal <= 5 ? (
                  Array.from({ length: byoPeriodsTotal }).map((_, i) => (
                    <span
                      key={i}
                      className={cn(
                        "h-1.5 w-1.5 rounded-full transition-colors",
                        i < periodsRem ? (paused ? "bg-muted-foreground/50" : "bg-emerald-400") : "bg-secondary"
                      )}
                    />
                  ))
                ) : (
                  <span className="text-[10px] text-muted-foreground tabular-nums">×{periodsRem}</span>
                )}
              </div>
            )}
          </div>

          {/* Right: Compact Undo, Resign & Restart actions */}
          <div className="flex items-center gap-0.5 shrink-0">
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-1.5 text-[11px]"
              title={`${t("undo-button-text", undefined, "Undo")} (⌘Z)`}
              onClick={() => rpc("undo", { n_times: "smart" })}
            >
              <Undo2 className="h-3 w-3" />
              <span>{t("undo-button-text", undefined, "Undo")}</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-red-400"
              disabled={Boolean(endResult)}
              onClick={() => setResignOpen(true)}
            >
              <Flag className="h-3 w-3 text-red-400/80" />
              <span>{t("resign", undefined, "Resign")}</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
              disabled={moveNumber === 0 && !endResult}
              title={t("ui:rematch-tip", undefined, "Start a new game with the current board size, rules, and AI strength")}
              onClick={() => setRestartOpen(true)}
            >
              <RotateCcw className="h-3 w-3" />
              <span>{t("ui:restart-short", undefined, "Restart")}</span>
            </Button>
          </div>
        </div>

        {/* Hairline bottom progress bar (only prominent while clock is running) */}
        <div className="absolute inset-x-0 bottom-0 h-[2px] bg-secondary/40">
          <div
            className={cn(
              "h-full transition-all duration-200",
              paused ? "bg-muted-foreground/25" : isLow ? "bg-amber-400" : "bg-emerald-500/80"
            )}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {endResult && (
        <div className="rounded-xl border border-primary/35 bg-card px-2.5 py-2 space-y-2 text-[11px] shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-semibold text-foreground">
              <Flag className="h-3.5 w-3.5 text-primary" />
              <span>{t("ui:game-over", undefined, "Game over")}</span>
            </span>
            <span
              title={endResult}
              className="rounded-md border border-border bg-secondary px-2 py-0.5 text-[11px] font-bold text-foreground tabular-nums"
            >
              {formatGameResult(endResult, t)}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="default"
              className="h-6 flex-1 px-2 text-[10px]"
              title={t("ui:rematch-tip", undefined, "Start a new game with the current board size, rules, and AI strength")}
              onClick={() => rpc("new_game", {})}
            >
              <RotateCcw className="h-3 w-3" />
              {t("ui:rematch", undefined, "Rematch")}
            </Button>
            {coachEnabled && (
              <Button
                size="sm"
                variant="secondary"
                className="h-6 flex-1 px-2 text-[10px]"
                onClick={() => void startInterview()}
              >
                <Sparkles className="h-3 w-3" />
                {t("ui:coach-interview", undefined, "Review Interview")}
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-[10px] text-muted-foreground hover:text-foreground"
              title={t("ui:continue-game", undefined, "Continue game")}
              onClick={() => rpc("continue_game")}
            >
              {t("ui:continue-short", undefined, "Continue")}
            </Button>
          </div>

          <Button
            size="sm"
            variant={breakdownOpen ? "secondary" : "outline"}
            className="h-6 w-full justify-center gap-1.5 text-[10.5px]"
            onClick={() => void toggleBreakdown()}
          >
            <Calculator className="h-3 w-3 text-primary" />
            <span>
              {breakdownOpen
                ? t("ui:score-breakdown-hide", undefined, "Hide Score Breakdown")
                : t("ui:score-breakdown-btn", undefined, "Explain Score & Territory")}
            </span>
          </Button>

          {breakdownOpen && breakdown && (
            <div className="space-y-1.5 rounded-lg border border-border/75 bg-secondary/35 p-2.5 text-[11px]">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-foreground">
                  {t("ui:score-breakdown-title", undefined, "Score Breakdown")}
                </span>
                <button
                  type="button"
                  onClick={() => void toggleBreakdown()}
                  className="text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>

              <div className="space-y-0.5 tabular-nums text-[10.5px]">
                <button
                  type="button"
                  onMouseEnter={() => setHoverFocus("black")}
                  onMouseLeave={() => setHoverFocus((prev) => (prev === "black" ? null : prev))}
                  onClick={() => togglePin("black")}
                  className={cn(
                    "w-full flex items-center justify-between gap-2 rounded-md px-1.5 py-1 -mx-1.5 text-left transition-colors cursor-pointer",
                    activeFocus === "black"
                      ? "bg-primary/12 text-foreground ring-1 ring-primary/35"
                      : "hover:bg-muted/70 text-foreground/90"
                  )}
                >
                  <span className="leading-snug">
                    ●{" "}
                    {breakdown.rules === "area"
                      ? t(
                          "ui:score-black-area",
                          { stones: breakdown.alive_black, terr: breakdown.black_territory },
                          "Black: {stones} stones + {terr} territory"
                        )
                      : (() => {
                          const parts: string[] = [
                            breakdown.dead_white > 0
                              ? t(
                                  "ui:score-part-terr-dead",
                                  {
                                    terr: breakdown.black_territory + breakdown.dead_white,
                                    empty: breakdown.black_territory,
                                    dead: breakdown.dead_white,
                                  },
                                  "{terr} terr ({empty} empty + {dead} dead)"
                                )
                              : t("ui:score-part-terr", { terr: breakdown.black_territory }, "{terr} terr"),
                          ];
                          if (breakdown.black_captures > 0) {
                            parts.push(t("ui:score-part-cap", { n: breakdown.black_captures }, "{n} cap"));
                          }
                          if (breakdown.dead_white > 0) {
                            parts.push(t("ui:score-part-dead", { n: breakdown.dead_white }, "{n} dead"));
                          }
                          return `${t("ui:score-side-black", undefined, "Black: ")}${parts.join(" + ")}`;
                        })()}
                  </span>
                  <span className="font-semibold text-foreground flex items-center gap-1 shrink-0">
                    {breakdown.black_total}
                    {pinnedFocus === "black" && <span className="inline-block h-1.5 w-1.5 rounded-full bg-primary" />}
                  </span>
                </button>

                <button
                  type="button"
                  onMouseEnter={() => setHoverFocus("white")}
                  onMouseLeave={() => setHoverFocus((prev) => (prev === "white" ? null : prev))}
                  onClick={() => togglePin("white")}
                  className={cn(
                    "w-full flex items-center justify-between gap-2 rounded-md px-1.5 py-1 -mx-1.5 text-left transition-colors cursor-pointer",
                    activeFocus === "white"
                      ? "bg-primary/12 text-foreground ring-1 ring-primary/35"
                      : "hover:bg-muted/70 text-foreground/90"
                  )}
                >
                  <span className="leading-snug">
                    ○{" "}
                    {breakdown.rules === "area"
                      ? t(
                          "ui:score-white-area",
                          { stones: breakdown.alive_white, terr: breakdown.white_territory, komi: breakdown.komi },
                          "White: {stones} stones + {terr} terr + {komi} komi"
                        )
                      : (() => {
                          const parts: string[] = [
                            breakdown.dead_black > 0
                              ? t(
                                  "ui:score-part-terr-dead",
                                  {
                                    terr: breakdown.white_territory + breakdown.dead_black,
                                    empty: breakdown.white_territory,
                                    dead: breakdown.dead_black,
                                  },
                                  "{terr} terr ({empty} empty + {dead} dead)"
                                )
                              : t("ui:score-part-terr", { terr: breakdown.white_territory }, "{terr} terr"),
                          ];
                          if (breakdown.white_captures > 0) {
                            parts.push(t("ui:score-part-cap", { n: breakdown.white_captures }, "{n} cap"));
                          }
                          if (breakdown.dead_black > 0) {
                            parts.push(t("ui:score-part-dead", { n: breakdown.dead_black }, "{n} dead"));
                          }
                          if (breakdown.komi !== 0) {
                            parts.push(t("ui:score-part-komi", { komi: breakdown.komi }, "{komi} komi"));
                          }
                          return `${t("ui:score-side-white", undefined, "White: ")}${parts.join(" + ")}`;
                        })()}
                  </span>
                  <span className="font-semibold text-foreground flex items-center gap-1 shrink-0">
                    {breakdown.white_total}
                    {pinnedFocus === "white" && <span className="inline-block h-1.5 w-1.5 rounded-full bg-primary" />}
                  </span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-1.5 border-t border-border/60 pt-1.5 text-[10.5px]">
                <button
                  type="button"
                  onMouseEnter={() => setHoverFocus("lead")}
                  onMouseLeave={() => setHoverFocus((prev) => (prev === "lead" ? null : prev))}
                  onClick={() => togglePin("lead")}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 -ml-1.5 font-medium text-primary transition-colors cursor-pointer",
                    activeFocus === "lead"
                      ? "bg-primary/15 ring-1 ring-primary/40"
                      : "hover:bg-primary/10"
                  )}
                >
                  <span>
                    {breakdown.diff > 0
                      ? t("ui:score-lead-black", { pts: Math.abs(breakdown.diff).toFixed(1) }, "Black leads by {pts} pts")
                      : breakdown.diff < 0
                        ? t("ui:score-lead-white", { pts: Math.abs(breakdown.diff).toFixed(1) }, "White leads by {pts} pts")
                        : t("ui:result-draw", undefined, "Draw")}
                  </span>
                  {pinnedFocus === "lead" && <span className="inline-block h-1.5 w-1.5 rounded-full bg-primary" />}
                </button>
                {(breakdown.dead_black > 0 || breakdown.dead_white > 0) && (
                  <button
                    type="button"
                    onMouseEnter={() => setHoverFocus("dead")}
                    onMouseLeave={() => setHoverFocus((prev) => (prev === "dead" ? null : prev))}
                    onClick={() => togglePin("dead")}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 -mr-1.5 text-[10px] tabular-nums transition-colors cursor-pointer",
                      activeFocus === "dead"
                        ? "bg-red-500/15 text-red-600 dark:text-red-400 ring-1 ring-red-500/40 font-medium"
                        : "text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                    )}
                  >
                    <span>
                      {t("ui:score-dead-note", { dead: breakdown.dead_black + breakdown.dead_white }, "{dead} dead stones")}
                    </span>
                    {pinnedFocus === "dead" && <span className="inline-block h-1.5 w-1.5 rounded-full bg-red-500" />}
                  </button>
                )}
              </div>
              {/* <div className="text-[10px] leading-relaxed text-muted-foreground">
                {t(
                  "ui:score-breakdown-hover-hint",
                  undefined,
                  "Hover items above to highlight territory & dead stones on the board; click to pin."
                )}
              </div> */}
            </div>
          )}

          {feedbackMode !== "off" &&
            (feedbackStats.bestCount > 0 ||
              feedbackStats.brilliantCount > 0 ||
              feedbackStats.divineCount > 0 ||
              feedbackStats.maxStreak >= 3) && (
              <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 px-2.5 py-1.5 text-[10.5px] leading-relaxed text-foreground/90">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 tabular-nums">
                  <span className="font-semibold text-foreground">
                    {t("ui:feedback-summary-title", undefined, "Game Feel:")}
                  </span>
                  {feedbackStats.bestCount > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-amber-700 dark:text-amber-300">
                      <Star className="h-3 w-3 fill-current" />
                      {t("ui:feedback-summary-best", { n: feedbackStats.bestCount }, `${feedbackStats.bestCount} Best`)}
                    </span>
                  )}
                  {feedbackStats.brilliantCount > 0 && (
                    <span className="inline-flex items-center gap-0.5 text-cyan-700 dark:text-cyan-300 font-medium">
                      <Sparkles className="h-3 w-3" />
                      {t("ui:feedback-summary-brilliant", { n: feedbackStats.brilliantCount }, `${feedbackStats.brilliantCount} Brilliant`)}
                    </span>
                  )}
                  {feedbackStats.maxStreak >= 3 && (
                    <span className="inline-flex items-center gap-0.5 text-orange-700 dark:text-orange-300">
                      <Flame className="h-3 w-3" />
                      {t("ui:feedback-summary-streak", { n: feedbackStats.maxStreak }, `Max ${feedbackStats.maxStreak} Streak`)}
                    </span>
                  )}
                </div>
                {feedbackStats.divineMoves.length > 0 && (
                  <div className="mt-1 inline-flex items-center gap-1 font-semibold text-purple-700 dark:text-purple-300">
                    <Zap className="h-3 w-3 fill-current" />
                    {t(
                      "ui:feedback-summary-divine",
                      {
                        moves: feedbackStats.divineMoves.map((m) => `#${m.moveNumber} ${m.gtp}`).join(" · "),
                      },
                      `Divine Move: ${feedbackStats.divineMoves.map((m) => `#${m.moveNumber} ${m.gtp}`).join(" · ")}`
                    )}
                  </div>
                )}
              </div>
            )}
        </div>
      )}

      <Dialog open={resignOpen} onOpenChange={setResignOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("ui:resign-title", undefined, "Confirm resignation")}</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            {t(
              "ui:resign-message",
              undefined,
              "Resign this game? Black resigns means White wins; White resigns means Black wins."
            )}
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setResignOpen(false)}>
              {t("ui:resign-cancel", undefined, "Keep playing")}
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setResignOpen(false);
                rpc("resign");
              }}
            >
              {t("ui:resign-confirm", undefined, "Resign")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={restartOpen} onOpenChange={setRestartOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{t("ui:restart-title", undefined, "Confirm restart")}</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            {t(
              "ui:restart-message",
              undefined,
              "Start a new game with the current board size, rules, and player settings? The current game progress will be cleared."
            )}
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setRestartOpen(false)}>
              {t("ui:resign-cancel", undefined, "Keep playing")}
            </Button>
            <Button
              variant="default"
              onClick={() => {
                setRestartOpen(false);
                rpc("new_game", {});
              }}
            >
              {t("ui:restart-confirm", undefined, "Restart")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
