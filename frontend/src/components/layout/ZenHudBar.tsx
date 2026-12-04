import { useState } from "react";
import { Pause, Play, RotateCcw, SkipForward, Sparkles, Trophy, Undo2 } from "lucide-react";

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
import { useSettingsStore } from "@/stores/settingsStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

/** Minimalist tabletop HUD shown above the board in Zen / Focus mode. */
export function ZenHudBar() {
  const zen = useKaTrainStore((s) => s.zen);
  const setZen = useKaTrainStore((s) => s.setZen);
  const gameState = useKaTrainStore((s) => s.gameState);
  const engineStatus = useKaTrainStore((s) => s.engineStatus);
  const timerState = useKaTrainStore((s) => s.timerState);
  const config = useKaTrainStore((s) => s.config);
  const rpc = useKaTrainStore((s) => s.rpc);
  const t = useKaTrainStore((s) => s.t);
  const startInterview = useCoachStore((s) => s.startInterview);
  const coachEnabled = useSettingsStore((s) => s.coach.mode !== "off");
  const coachHold = useCoachStore((s) => s.coachHold);
  const [restartOpen, setRestartOpen] = useState(false);

  if (zen === 0 || !gameState) return null;

  const players = gameState.players;
  const prisoners = gameState.prisoners || { B: 0, W: 0 };
  const nextPlayer = gameState.next_player || "B";
  const moveNumber = gameState.move_number ?? 0;

  const byoLen = Number(config.timer?.byo_length ?? 30);
  const byoPeriodsTotal = Number(config.timer?.byo_periods ?? 5);
  const paused = timerState?.paused ?? true;
  const inByo = timerState?.in_byo_yomi ?? true;
  const timeVal = inByo ? (timerState?.byo_time_remaining ?? byoLen) : (timerState?.main_time_remaining ?? 0);
  const periodsRem = timerState?.periods_remaining ?? byoPeriodsTotal;
  const isLow = inByo && timeVal <= 5.5 && periodsRem > 0;

  const renderPlayer = (bw: "B" | "W") => {
    const info = players?.[bw];
    const isTurn = !gameState.end_result && nextPlayer === bw;
    const waiting = coachEnabled && coachHold.active && coachHold.phase === "waiting_user" && coachHold.player === bw;
    const isAiThinking =
      isTurn &&
      !waiting &&
      !gameState.game_paused &&
      Boolean(info?.is_ai) &&
      (engineStatus.status === "busy" || engineStatus.status === "starting" || engineStatus.queries_remaining > 0);
    const roleLabel = info?.is_ai
      ? info.strength_label || info.rank_label || t("player:ai", undefined, "AI")
      : info?.name && info.name !== bw
        ? info.name
        : t("player:human", undefined, "Human");
    const colorLabel = bw === "B" ? t("ui:black", undefined, "Black") : t("ui:white", undefined, "White");
    const cap = bw === "B" ? prisoners.W : prisoners.B;

    return (
      <div
        className={cn(
          "flex items-center gap-1.5 rounded-full border border-transparent px-2.5 py-0.5 transition-all",
          isAiThinking
            ? "ai-thinking-card bg-amber-500/10 text-foreground"
            : isTurn
              ? "bg-primary/14 ring-1 ring-primary/45 text-foreground"
              : "text-muted-foreground"
        )}
      >
        <span
          className={cn(
            "h-3 w-3 shrink-0 rounded-full border shadow-xs",
            bw === "B" ? "bg-slate-900 border-white/25" : "bg-white border-slate-400"
          )}
        />
        <span className="text-[11px] font-semibold">{colorLabel}</span>
        <span className="hidden sm:inline text-[10px] opacity-75 max-w-[84px] truncate">{roleLabel}</span>
        <span className="text-[10px] font-mono tabular-nums opacity-70">+{cap}</span>
      </div>
    );
  };

  return (
    <div className="pointer-events-none flex flex-col items-center gap-1.5 px-3 pt-2.5 pb-0.5 select-none">
      <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-border/80 bg-card/82 px-2 py-1 shadow-md backdrop-blur-md">
        {renderPlayer("B")}

        {/* Center clock + move counter */}
        <div className="flex items-center gap-1.5 border-x border-border/60 px-2.5">
          <button
            type="button"
            onClick={() => rpc("set_timer_paused", { paused: !paused })}
            title={paused ? t("ui:resume-clock", undefined, "Resume clock") : t("ui:pause-clock", undefined, "Pause clock")}
            className="flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground transition-colors cursor-pointer"
          >
            {paused ? <Play className="h-2.5 w-2.5" /> : <Pause className="h-2.5 w-2.5 text-emerald-500" />}
          </button>
          <span
            className={cn(
              "font-mono text-xs font-bold tabular-nums",
              periodsRem === 0
                ? "text-red-500"
                : isLow
                  ? "text-amber-500"
                  : paused
                    ? "text-muted-foreground"
                    : "text-emerald-500"
            )}
          >
            {formatSeconds(timeVal)}
          </span>
          {inByo && byoPeriodsTotal > 0 && byoPeriodsTotal <= 8 && (
            <div className="hidden sm:flex items-center gap-0.5">
              {Array.from({ length: byoPeriodsTotal }).map((_, i) => (
                <span
                  key={i}
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    i < periodsRem ? "bg-amber-400/90" : "bg-muted-foreground/25"
                  )}
                />
              ))}
            </div>
          )}
          <span className="text-[10px] font-medium tabular-nums text-muted-foreground/80">
            #{moveNumber}
          </span>
        </div>

        {renderPlayer("W")}

        {/* Subtle Undo + Pass + Restart micro-buttons */}
        <div className="flex items-center gap-0.5 border-l border-border/60 pl-1.5">
          <button
            type="button"
            onClick={() => rpc("undo", { n_times: "smart" })}
            title={`${t("ui:undo", undefined, "Undo")} (Ctrl/Cmd+Z)`}
            className="flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground/65 hover:bg-accent hover:text-foreground transition-colors cursor-pointer"
          >
            <Undo2 className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => rpc("pass")}
            title={`${t("pass-button-text", undefined, "Pass")} (P)`}
            className="flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground/65 hover:bg-accent hover:text-foreground transition-colors cursor-pointer"
          >
            <SkipForward className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={() => (moveNumber > 0 ? setRestartOpen(true) : rpc("new_game", {}))}
            title={t("ui:restart-short", undefined, "Restart")}
            className="flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground/65 hover:bg-accent hover:text-foreground transition-colors cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        </div>
      </div>

      {gameState.end_result && (
        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 rounded-full border border-primary/40 bg-card/92 px-3 py-1 shadow-lg backdrop-blur-md">
          <span title={gameState.end_result} className="inline-flex items-center gap-1 text-[11px] font-semibold text-foreground">
            <Trophy className="h-3 w-3 text-amber-500" />
            {formatGameResult(gameState.end_result, t)}
          </span>
          <span className="h-3 w-px bg-border/70" />
          <button
            type="button"
            onClick={() => {
              setZen(0);
              setTimeout(() => void startInterview(), 80);
            }}
            className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-0.5 text-[11px] font-medium text-primary-foreground hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Sparkles className="h-3 w-3" />
            {t("ui:zen-exit-review", undefined, "Exit & Review")}
          </button>
          <button
            type="button"
            onClick={() => rpc("new_game", {})}
            className="rounded-full border border-border bg-secondary/60 px-2.5 py-0.5 text-[11px] text-foreground hover:bg-accent transition-colors cursor-pointer"
          >
            {t("ui:restart-short", undefined, "Restart")}
          </button>
          <button
            type="button"
            onClick={() => rpc("continue_game")}
            className="rounded-full px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground transition-colors cursor-pointer"
          >
            {t("ui:continue-game", undefined, "Continue")}
          </button>
        </div>
      )}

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
