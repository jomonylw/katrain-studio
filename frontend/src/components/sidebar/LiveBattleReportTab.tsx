import { useEffect, useState } from "react";
import { Activity, AlertTriangle, ArrowRight, BarChart3, ExternalLink, MapPin } from "lucide-react";

import { Button } from "@/components/ui/button";
import { navigateBoard } from "@/lib/boardNavigation";
import { cn } from "@/lib/utils";
import { useKaTrainStore } from "@/stores/useKaTrainStore";
import type { GameReportData, StoneColor } from "@/types/katrain";

type BreakdownFocus = "black" | "white" | "dead" | "lead";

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
}

export function LiveBattleReportTab({ active }: { active: boolean }) {
  const gameState = useKaTrainStore((s) => s.gameState);
  const analysis = useKaTrainStore((s) => s.analysis);
  const rpc = useKaTrainStore((s) => s.rpc);
  const openModal = useKaTrainStore((s) => s.openModal);
  const setScoreHighlight = useKaTrainStore((s) => s.setScoreHighlight);
  const t = useKaTrainStore((s) => s.t);

  const [report, setReport] = useState<GameReportData | null>(null);
  const [breakdown, setBreakdown] = useState<ScoreBreakdownData | null>(null);
  const [hoverFocus, setHoverFocus] = useState<BreakdownFocus | null>(null);
  const [pinnedFocus, setPinnedFocus] = useState<BreakdownFocus | null>(null);

  const players = report?.players || gameState?.players;
  const defaultHumanSide: StoneColor =
    players?.W?.is_human && !players?.B?.is_human ? "W" : "B";
  const [mistakeSide, setMistakeSide] = useState<StoneColor>(defaultHumanSide);
  const gameId = gameState?.game_id ?? null;

  // Reset side selector to the human player whenever a new game starts or players swap
  useEffect(() => {
    setMistakeSide(defaultHumanSide);
  }, [gameId, defaultHumanSide]);

  const nodeId = gameState?.current_node_id ?? null;
  const moveNumber = gameState?.move_number ?? 0;
  const hasOwnership = Boolean(analysis?.ownership && analysis.ownership.length > 0);
  const analysisScore = analysis?.score ?? null;
  const pointsLost = analysis?.points_lost ?? null;

  // Debounced live fetch only while this tab is visible
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void rpc<GameReportData>("get_game_report", { up_to_current: true })
        .then((res) => {
          if (!cancelled) setReport(res || null);
        })
        .catch(() => {
          if (!cancelled) setReport(null);
        });

      if (hasOwnership && nodeId) {
        void rpc<ScoreBreakdownData>("score_breakdown", { node_id: nodeId })
          .then((res) => {
            if (!cancelled) setBreakdown(res?.ok ? res : null);
          })
          .catch(() => {
            if (!cancelled) setBreakdown(null);
          });
      } else {
        setBreakdown(null);
      }
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [active, nodeId, moveNumber, hasOwnership, analysisScore, pointsLost, rpc]);

  // Push hover / pinned focus to GoBoardCanvas; clear cleanly when leaving tab
  const activeFocus = hoverFocus ?? pinnedFocus;
  useEffect(() => {
    if (!active || !breakdown || !activeFocus) {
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
  }, [active, breakdown, activeFocus, setScoreHighlight]);

  // Clear pin when switching away
  useEffect(() => {
    if (!active) {
      setHoverFocus(null);
      setPinnedFocus(null);
    }
  }, [active]);

  useEffect(() => {
    return () => setScoreHighlight(null);
  }, [setScoreHighlight]);

  const togglePin = (focus: BreakdownFocus) => {
    setPinnedFocus((cur) => (cur === focus ? null : focus));
  };

  const bStats = report?.sum_stats?.B || {};
  const wStats = report?.sum_stats?.W || {};
  const bMoves = report?.total_moves?.B ?? 0;
  const wMoves = report?.total_moves?.W ?? 0;
  const hasStats = bMoves > 0 || wMoves > 0;

  const metrics = [
    {
      key: "top1",
      label: t("stat:aitopmove", undefined, "AI Top Move"),
      b: bStats.ai_top_move,
      w: wStats.ai_top_move,
      fmt: (v: number) => `${(v * 100).toFixed(0)}%`,
      pct: (v: number) => Math.min(100, Math.max(0, v * 100)),
      bBar: "bg-slate-400 dark:bg-slate-300",
      wBar: "bg-sky-500 dark:bg-sky-400",
    },
    {
      key: "top5",
      label: t("stat:aitop5", undefined, "AI Top 5"),
      b: bStats.ai_top5_move,
      w: wStats.ai_top5_move,
      fmt: (v: number) => `${(v * 100).toFixed(0)}%`,
      pct: (v: number) => Math.min(100, Math.max(0, v * 100)),
      bBar: "bg-slate-400/80 dark:bg-slate-300/80",
      wBar: "bg-sky-500/80 dark:bg-sky-400/80",
    },
    {
      key: "loss",
      label: t("stat:meanpointloss", undefined, "Mean Point Loss"),
      b: bStats.mean_ptloss,
      w: wStats.mean_ptloss,
      fmt: (v: number) => v.toFixed(2),
      pct: (v: number) => Math.min(100, Math.max(0, (v / 5) * 100)),
      bBar: "bg-amber-500/85",
      wBar: "bg-amber-500/85",
    },
    {
      key: "acc",
      label: t("stat:accuracy", undefined, "Accuracy"),
      b: bStats.accuracy,
      w: wStats.accuracy,
      fmt: (v: number) => v.toFixed(1),
      pct: (v: number) => Math.min(100, Math.max(0, v)),
      bBar: "bg-emerald-500/85",
      wBar: "bg-emerald-500/85",
    },
  ];

  // Summarize mistake severity buckets from histogram (thresholds e.g. [12, 6, 3, 1.5, 0.5, 0])
  const thresholds = report?.thresholds || [12, 6, 3, 1.5, 0.5, 0];
  const hist = report?.histogram || [];
  let bBlunders = 0;
  let wBlunders = 0;
  let bInacc = 0;
  let wInacc = 0;
  hist.forEach((row, idx) => {
    const evalCls = thresholds.length - 1 - idx;
    const thr = thresholds[evalCls] ?? 0;
    if (thr >= 3) {
      bBlunders += row.B || 0;
      wBlunders += row.W || 0;
    } else if (thr >= 1.5) {
      bInacc += row.B || 0;
      wInacc += row.W || 0;
    }
  });

  return (
    <div className="h-full overflow-y-auto pr-0.5 space-y-2.5 text-[11px]">
      {/* Section 1: Real-time Move Quality (Up to Current Move) */}
      <div className="rounded-lg border border-border/75 bg-secondary/25 p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-1.5">
          <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
            <Activity className="h-3.5 w-3.5 text-primary" />
            <span>{t("ui:live-report-quality", undefined, "Move Quality")}</span>
          </span>
          <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">
            {moveNumber > 0
              ? t("ui:live-report-upto", { move: moveNumber }, "Up to move {move}")
              : t("ui:live-report-start", undefined, "Opening")}
          </span>
        </div>

        {!hasStats ? (
          <div className="py-3 text-center text-[10.5px] text-muted-foreground">
            {t("ui:live-report-no-stats", undefined, "Play or step into analyzed moves to view real-time accuracy.")}
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between text-[10.5px] font-medium px-0.5">
              <span className="inline-flex items-center gap-1 text-foreground">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-slate-900 border border-slate-500" />
                <span>{t("ui:black", undefined, "Black")}</span>
                <span className="text-[10px] text-muted-foreground tabular-nums">({bMoves})</span>
              </span>
              <span className="inline-flex items-center gap-1 text-foreground">
                <span className="text-[10px] text-muted-foreground tabular-nums">({wMoves})</span>
                <span>{t("ui:white", undefined, "White")}</span>
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-white border border-slate-400" />
              </span>
            </div>

            <div className="space-y-1.5 tabular-nums">
              {metrics.map((m) => (
                <div key={m.key} className="space-y-0.5">
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-[10.5px]">
                    <span className="font-semibold text-foreground">
                      {m.b !== undefined && Number.isFinite(m.b) ? m.fmt(m.b) : "—"}
                    </span>
                    <span className="text-[10px] text-muted-foreground text-center">{m.label}</span>
                    <span className="font-semibold text-foreground text-right">
                      {m.w !== undefined && Number.isFinite(m.w) ? m.fmt(m.w) : "—"}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden flex justify-end">
                      <div
                        className={cn("h-full rounded-full transition-all duration-300", m.bBar)}
                        style={{ width: `${m.b !== undefined && Number.isFinite(m.b) ? m.pct(m.b) : 0}%` }}
                      />
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                      <div
                        className={cn("h-full rounded-full transition-all duration-300", m.wBar)}
                        style={{ width: `${m.w !== undefined && Number.isFinite(m.w) ? m.pct(m.w) : 0}%` }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {(bBlunders > 0 || wBlunders > 0 || bInacc > 0 || wInacc > 0) && (
              <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-1.5 text-[10px] tabular-nums text-muted-foreground">
                <div className="flex items-center gap-1.5">
                  <span className="text-rose-500 dark:text-rose-400">
                    {t("ui:live-report-blunders", { n: bBlunders }, "{n} mistakes")}
                  </span>
                  <span>·</span>
                  <span className="text-amber-600 dark:text-amber-400">
                    {t("ui:live-report-inacc", { n: bInacc }, "{n} slight")}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-amber-600 dark:text-amber-400">
                    {t("ui:live-report-inacc", { n: wInacc }, "{n} slight")}
                  </span>
                  <span>·</span>
                  <span className="text-rose-500 dark:text-rose-400">
                    {t("ui:live-report-blunders", { n: wBlunders }, "{n} mistakes")}
                  </span>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Section 2: Real-time Score Breakdown & Territory Ownership (Hover / Pin Board Highlight) */}
      <div className="rounded-lg border border-border/75 bg-secondary/25 p-2.5 space-y-1.5">
        <div className="flex items-center justify-between gap-1.5">
          <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
            <MapPin className="h-3.5 w-3.5 text-primary" />
            <span>{t("ui:live-report-territory", undefined, "Live Score & Territory")}</span>
          </span>
          {pinnedFocus && (
            <button
              type="button"
              onClick={() => setPinnedFocus(null)}
              className="text-[10px] text-primary hover:underline cursor-pointer"
            >
              {t("ui:live-report-unpin", undefined, "Unpin")}
            </button>
          )}
        </div>

        {!breakdown ? (
          <div className="py-3 text-center text-[10.5px] text-muted-foreground">
            {t("ui:live-report-waiting-ownership", undefined, "Waiting for KataGo territory ownership analysis…")}
          </div>
        ) : (
          <>
            <div className="space-y-0.5 tabular-nums text-[10.5px]">
              {/* Black Row */}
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
                <span className="leading-snug flex items-center gap-1.5 min-w-0">
                  <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-slate-900 border border-slate-500" />
                  <span className="truncate">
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
                </span>
                <span className="font-semibold text-foreground flex items-center gap-1 shrink-0">
                  {breakdown.black_total}
                  {pinnedFocus === "black" && <span className="inline-block h-1.5 w-1.5 rounded-full bg-primary" />}
                </span>
              </button>

              {/* White Row */}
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
                <span className="leading-snug flex items-center gap-1.5 min-w-0">
                  <span className="inline-block h-2 w-2 shrink-0 rounded-full bg-white border border-slate-400" />
                  <span className="truncate">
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
                </span>
                <span className="font-semibold text-foreground flex items-center gap-1 shrink-0">
                  {breakdown.white_total}
                  {pinnedFocus === "white" && <span className="inline-block h-1.5 w-1.5 rounded-full bg-primary" />}
                </span>
              </button>
            </div>

            {/* Lead + Dead Stones + Undecided Dame */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-border/60 pt-1.5 text-[10.5px]">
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

            <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] tabular-nums text-muted-foreground">
              <span>
                {t("ui:live-report-dame", { dame: breakdown.dame }, "Unsettled / Dame: {dame}")}
              </span>
              <span>
                {t(
                  "ui:live-report-engine-score",
                  {
                    score: `${breakdown.engine_score >= 0 ? "B" : "W"}+${Math.abs(breakdown.engine_score).toFixed(1)}`,
                  },
                  "AI Eval: {score}"
                )}
              </span>
            </div>

            <div className="text-[10px] leading-snug text-muted-foreground/80">
              {t(
                "ui:score-breakdown-hover-hint",
                undefined,
                "Hover items above to highlight territory & dead stones on the board; click to pin."
              )}
            </div>
          </>
        )}
      </div>

      {/* Section 3: Top 5 Biggest Mistakes (Black / White toggle, defaults to human side) */}
      <div className="rounded-lg border border-border/75 bg-secondary/25 p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-1.5">
          <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
            <span>{t("ui:live-report-top-mistakes", undefined, "Top 5 Mistakes")}</span>
          </span>
          <div className="inline-flex items-center rounded-md border border-border/60 bg-card/70 p-0.5 text-[10px]">
            {(["B", "W"] as const).map((side) => (
              <button
                key={side}
                type="button"
                onClick={() => setMistakeSide(side)}
                className={cn(
                  "inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition-colors cursor-pointer",
                  mistakeSide === side
                    ? "bg-secondary font-semibold text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <span
                  className={cn(
                    "inline-block h-2 w-2 rounded-full border",
                    side === "B" ? "bg-slate-900 border-slate-500" : "bg-white border-slate-400"
                  )}
                />
                <span>{side === "B" ? t("ui:black", undefined, "Black") : t("ui:white", undefined, "White")}</span>
              </button>
            ))}
          </div>
        </div>

        {(() => {
          const topMistakes = (report?.mistakes || [])
            .filter((mk) => mk.player === mistakeSide)
            .slice(0, 5);
          if (topMistakes.length === 0) {
            return (
              <div className="py-2 text-center text-[10.5px] text-muted-foreground">
                {t("ui:live-report-no-side-mistakes", undefined, "No major mistakes recorded so far.")}
              </div>
            );
          }
          return (
            <div className="space-y-1">
              {topMistakes.map((mk) => {
                const isCurrentMove = mk.node_id === nodeId;
                return (
                  <button
                    key={mk.node_id}
                    type="button"
                    onClick={() => void navigateBoard({ action: "node", node_id: mk.node_id })}
                    className={cn(
                      "w-full flex items-center justify-between gap-2 rounded-md border px-2 py-1 text-[10.5px] tabular-nums transition-colors cursor-pointer",
                      isCurrentMove
                        ? "border-primary/50 bg-primary/10 text-foreground"
                        : "border-border/60 bg-card/70 hover:bg-accent/60 text-foreground/90"
                    )}
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span className="shrink-0 rounded bg-secondary px-1 py-0.2 font-mono text-[10px] text-muted-foreground">
                        #{mk.move_number}
                      </span>
                      <span className="font-mono font-semibold">{mk.move}</span>
                      {mk.best_move && (
                        <span className="inline-flex items-center gap-0.5 font-mono text-muted-foreground">
                          <ArrowRight className="h-2.5 w-2.5 opacity-60" />
                          <span className="text-emerald-600 dark:text-emerald-400">{mk.best_move}</span>
                        </span>
                      )}
                    </span>
                    <span
                      className={cn(
                        "shrink-0 font-bold",
                        mk.points_lost >= 6 ? "text-red-500 dark:text-red-400" : "text-amber-600 dark:text-amber-400"
                      )}
                    >
                      −{mk.points_lost.toFixed(1)}
                    </span>
                  </button>
                );
              })}
            </div>
          );
        })()}
      </div>

      {/* Section 4: Open Full Game Report Dialog */}
      <Button
        size="sm"
        variant="outline"
        className="h-7 w-full justify-center gap-1.5 text-[11px]"
        onClick={() => openModal("report")}
      >
        <BarChart3 className="h-3.5 w-3.5 text-primary" />
        <span>{t("ui:live-report-open-full", undefined, "Open Full Game Report")}</span>
        <ExternalLink className="h-3 w-3 opacity-60" />
      </Button>
    </div>
  );
}
