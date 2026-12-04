import { useEffect, useState } from "react";
import { ArrowRight, Sparkles } from "lucide-react";

import { navigateBoard } from "@/lib/boardNavigation";
import { evalColor } from "@/components/board/boardThemes";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCoachStore } from "@/stores/coachStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";
import type { GameReportData } from "@/types/katrain";

export function GameReportDialog() {
  const activeModal = useKaTrainStore((s) => s.activeModal);
  const closeModal = useKaTrainStore((s) => s.closeModal);
  const config = useKaTrainStore((s) => s.config);
  const rpc = useKaTrainStore((s) => s.rpc);
  const t = useKaTrainStore((s) => s.t);
  const coachEnabled = useSettingsStore((s) => s.coach.mode !== "off");
  const colorblind = config?.trainer?.theme === "theme:red-green-colourblind";

  const [report, setReport] = useState<GameReportData | null>(null);

  useEffect(() => {
    if (activeModal === "report") {
      rpc<GameReportData>("get_game_report", {})
        .then(setReport)
        .catch(() => setReport(null));
    }
  }, [activeModal, rpc]);

  const bStats = report?.sum_stats?.B || {};
  const wStats = report?.sum_stats?.W || {};

  const metrics = [
    { label: t("stat:accuracy", undefined, "Accuracy"), b: bStats.accuracy, w: wStats.accuracy, fmt: (v: number) => v.toFixed(1), max: 100 },
    { label: t("stat:meanpointloss", undefined, "Mean Point Loss"), b: bStats.mean_ptloss, w: wStats.mean_ptloss, fmt: (v: number) => v.toFixed(2), max: 5 },
    { label: t("stat:aitopmove", undefined, "AI Top Move"), b: bStats.ai_top_move, w: wStats.ai_top_move, fmt: (v: number) => `${(v * 100).toFixed(1)}%`, max: 1 },
    { label: t("stat:aitop5", undefined, "AI Top 5"), b: bStats.ai_top5_move, w: wStats.ai_top5_move, fmt: (v: number) => `${(v * 100).toFixed(1)}%`, max: 1 },
  ];

  const thresholds = report?.thresholds || [12, 6, 3, 1.5, 0.5, 0];

  return (
    <Dialog open={activeModal === "report"} onOpenChange={(o) => !o && closeModal()}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{t("analysis:report", undefined, "Game Report")}</DialogTitle>
          <DialogDescription>{t("ui:game-report-desc", undefined, "Player accuracy, point loss distribution, and key mistakes.")}</DialogDescription>
        </DialogHeader>

        {!report ? (
          <div className="py-12 text-center text-xs text-muted-foreground">
            {t("ui:loading-report", undefined, "Loading report...")}
          </div>
        ) : (
          <div className="mt-3 flex-1 overflow-y-auto space-y-5 pr-1">
            <div className="space-y-2.5 rounded-xl border border-border bg-secondary/30 p-3">
              <div className="flex justify-between text-xs font-semibold px-1">
                <span>
                  {t("ui:black", undefined, "Black")} ({t("ui:moves-count", { n: report.total_moves.B }, `${report.total_moves.B} moves`)})
                </span>
                <span>
                  {t("ui:white", undefined, "White")} ({t("ui:moves-count", { n: report.total_moves.W }, `${report.total_moves.W} moves`)})
                </span>
              </div>
              {metrics.map((m) => (
                <div key={m.label} className="grid grid-cols-[1fr_140px_1fr] items-center gap-3 text-xs tabular-nums">
                  <div className="flex items-center justify-end gap-2">
                    <span className="font-semibold">{m.b !== undefined ? m.fmt(m.b) : "—"}</span>
                    <div className="h-2 w-24 rounded-full bg-secondary overflow-hidden flex justify-end">
                      <div
                        className="h-full bg-slate-300"
                        style={{ width: `${Math.min(100, ((m.b || 0) / m.max) * 100)}%` }}
                      />
                    </div>
                  </div>
                  <div className="text-center text-[11px] text-muted-foreground">{m.label}</div>
                  <div className="flex items-center gap-2">
                    <div className="h-2 w-24 rounded-full bg-secondary overflow-hidden">
                      <div
                        className="h-full bg-sky-400"
                        style={{ width: `${Math.min(100, ((m.w || 0) / m.max) * 100)}%` }}
                      />
                    </div>
                    <span className="font-semibold">{m.w !== undefined ? m.fmt(m.w) : "—"}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="space-y-1.5 rounded-xl border border-border bg-secondary/30 p-3">
              <div className="text-xs font-semibold mb-2">{t("ui:point-loss-breakdown", undefined, "Point loss breakdown")}</div>
              {report.histogram.map((row, idx) => {
                const evalCls = thresholds.length - 1 - idx;
                const thr = thresholds[evalCls];
                const col = evalColor(evalCls, colorblind);
                const maxCount = Math.max(1, report.total_moves.B, report.total_moves.W);
                return (
                  <div key={idx} className="grid grid-cols-[1fr_80px_1fr] items-center gap-3 text-xs tabular-nums">
                    <div className="flex items-center justify-end gap-2">
                      <span>{row.B}</span>
                      <div className="h-2.5 w-28 rounded bg-secondary overflow-hidden flex justify-end">
                        <div className="h-full" style={{ width: `${(row.B / maxCount) * 100}%`, background: col }} />
                      </div>
                    </div>
                    <div className="text-center text-[11px] font-medium" style={{ color: col }}>
                      {thr === 0 ? "≥ 0" : `≥ ${thr}`}
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="h-2.5 w-28 rounded bg-secondary overflow-hidden">
                        <div className="h-full" style={{ width: `${(row.W / maxCount) * 100}%`, background: col }} />
                      </div>
                      <span>{row.W}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold">{t("ui:biggest-mistakes", undefined, "Biggest mistakes (click to inspect)")}</div>
              {report.mistakes.length === 0 ? (
                <div className="text-xs text-muted-foreground">
                  {t("ui:no-mistakes", undefined, "No major mistakes recorded yet.")}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {report.mistakes.slice(0, 12).map((mk) => (
                    <button
                      key={mk.node_id}
                      type="button"
                      onClick={() => {
                        void navigateBoard({ action: "node", node_id: mk.node_id });
                        closeModal();
                      }}
                      className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2 text-xs hover:bg-accent cursor-pointer tabular-nums"
                    >
                      <span className="flex items-center gap-2">
                        <Badge variant={mk.player === "B" ? "secondary" : "info"}>
                          #{mk.move_number} {mk.player}
                        </Badge>
                        <span className="font-semibold">{mk.move}</span>
                        {mk.best_move && (
                          <span className="flex items-center gap-1 text-muted-foreground">
                            <ArrowRight className="h-3 w-3" />
                            {mk.best_move}
                          </span>
                        )}
                      </span>
                      <span className="font-bold text-red-400">-{mk.points_lost.toFixed(1)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-border mt-3">
          {coachEnabled && (
            <Button
              variant="secondary"
              onClick={() => {
                closeModal();
                void useCoachStore.getState().startInterview();
              }}
            >
              <Sparkles className="h-3.5 w-3.5" />
              {t("ui:enter-interview", undefined, "Start Review Interview")}
            </Button>
          )}
          <Button onClick={closeModal}>{t("ui:close", undefined, "Close")}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

