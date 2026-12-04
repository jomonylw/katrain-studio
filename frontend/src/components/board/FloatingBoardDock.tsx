import {
  Check,
  ChevronFirst,
  ChevronLast,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Compass,
  GitBranchPlus,
  MoreHorizontal,
  Pause,
  Play,
  SkipForward,
  Sparkles,
  StepBack,
  StepForward,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { navigateBoard } from "@/lib/boardNavigation";
import type { MoveFeedbackMode } from "@/lib/moveFeedback";
import { cn } from "@/lib/utils";
import { useFeedbackStore } from "@/stores/feedbackStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

export function FloatingBoardDock() {
  const gameState = useKaTrainStore((s) => s.gameState);
  const graph = useKaTrainStore((s) => s.graph);
  const config = useKaTrainStore((s) => s.config);
  const showCoordinates = useKaTrainStore((s) => s.showCoordinates);
  const showMoveNumbers = useKaTrainStore((s) => s.showMoveNumbers);
  const rpc = useKaTrainStore((s) => s.rpc);
  const toggleCoordinates = useKaTrainStore((s) => s.toggleCoordinates);
  const toggleMoveNumbers = useKaTrainStore((s) => s.toggleMoveNumbers);
  const t = useKaTrainStore((s) => s.t);
  const feedbackMode = useFeedbackStore((s) => s.mode);
  const feedbackSound = useFeedbackStore((s) => s.soundEnabled);
  const setFeedbackMode = useFeedbackStore((s) => s.setMode);
  const setFeedbackSound = useFeedbackStore((s) => s.setSoundEnabled);

  if (!gameState) return null;

  const totalMoves = Math.max(
    gameState.move_number,
    graph?.points?.length ? graph.points[graph.points.length - 1].move_number : 0
  );
  const soundOn = config.timer?.sound !== false;
  const mistakes = gameState.mistakes;
  const hasPrevMistake = Boolean(mistakes?.has_prev);
  const hasNextMistake = Boolean(mistakes?.has_next);
  const mistakeTotal = mistakes?.total ?? 0;
  const mistakeCurrent = mistakes?.current ?? null;
  const mistakeThreshold = mistakes?.threshold ?? 3;

  const toggleSound = () => {
    void rpc("update_config", {
      updates: { timer: { ...(config.timer || {}), sound: !soundOn } },
      restart_engine: false,
    });
  };

  return (
    <div className="@container flex w-full items-center justify-center px-3 pb-2.5 pt-1 select-none">
      <div className="flex w-fit max-w-full flex-nowrap items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden rounded-2xl border border-border bg-card/88 px-2 py-1.5 shadow-lg backdrop-blur-md">
        {/* Move navigation */}
        <div className="flex shrink-0 items-center gap-0.5 border-r border-border pr-1.5">
          <DockTip label={t("ui:first-move", undefined, "Jump to start")}>
            <Button variant="ghost" size="icon-sm" onClick={() => void navigateBoard({ action: "start" })}>
              <ChevronFirst className="h-3.5 w-3.5" />
            </Button>
          </DockTip>
          <DockTip label={t("ui:back-10", undefined, "Back 10 moves")}>
            <Button
              variant="ghost"
              size="icon-sm"
              className="hidden @[540px]:inline-flex"
              onClick={() => void navigateBoard({ action: "prev", steps: 10 })}
            >
              <ChevronsLeft className="h-3.5 w-3.5" />
            </Button>
          </DockTip>
          <DockTip label={t("ui:prev-move", undefined, "Previous move")}>
            <Button variant="ghost" size="icon-sm" onClick={() => void navigateBoard({ action: "prev", steps: 1 })}>
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
          </DockTip>

          <span
            className="min-w-[46px] @[700px]:min-w-[54px] whitespace-nowrap px-1 text-center text-xs font-semibold tabular-nums text-foreground"
            title={
              totalMoves > 0
                ? t("ui:move-progress", { move: gameState.move_number, total: totalMoves }, `Move ${gameState.move_number} / ${totalMoves}`)
                : t("ui:game-start", undefined, "Start")
            }
          >
            #{gameState.move_number}
            {totalMoves > 0 && (
              <span className="font-normal text-muted-foreground">/{totalMoves}</span>
            )}
          </span>

          <DockTip label={t("ui:next-move", undefined, "Next move")}>
            <Button variant="ghost" size="icon-sm" onClick={() => void navigateBoard({ action: "next", steps: 1 })}>
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </DockTip>
          <DockTip label={t("ui:forward-10", undefined, "Forward 10 moves")}>
            <Button
              variant="ghost"
              size="icon-sm"
              className="hidden @[540px]:inline-flex"
              onClick={() => void navigateBoard({ action: "next", steps: 10 })}
            >
              <ChevronsRight className="h-3.5 w-3.5" />
            </Button>
          </DockTip>
          <DockTip label={t("ui:last-move", undefined, "Jump to end")}>
            <Button variant="ghost" size="icon-sm" onClick={() => void navigateBoard({ action: "end" })}>
              <ChevronLast className="h-3.5 w-3.5" />
            </Button>
          </DockTip>
        </div>

        {/* Play & AI shortcuts */}
        <div className="flex shrink-0 items-center gap-1 px-0.5 @[700px]:px-1">
          <DockTip
            label={
              gameState.game_paused
                ? t("ui:game-resume-tip", undefined, "Resume game & AI moves")
                : t("ui:game-pause-tip", undefined, "Pause game (pauses clock & AI moves)")
            }
          >
            <Button
              variant={gameState.game_paused ? "secondary" : "ghost"}
              size="sm"
              disabled={Boolean(gameState.end_result)}
              className={cn(
                "shrink-0 whitespace-nowrap px-2",
                gameState.game_paused &&
                  "bg-amber-500/15 text-amber-700 hover:bg-amber-500/25 dark:text-amber-300 ring-1 ring-amber-500/40"
              )}
              onClick={() => void rpc("set_game_paused", { paused: !gameState.game_paused })}
            >
              {gameState.game_paused ? (
                <Play className="h-3.5 w-3.5" />
              ) : (
                <Pause className="h-3.5 w-3.5" />
              )}
              <span className={cn(!gameState.game_paused && "hidden @[700px]:inline")}>
                {gameState.game_paused
                  ? t("ui:game-resume", undefined, "Resume")
                  : t("ui:game-pause", undefined, "Pause")}
              </span>
            </Button>
          </DockTip>

          <DockTip label={`${t("pass-button-text", undefined, "Pass")} (P)`}>
            <Button
              variant="ghost"
              size="sm"
              disabled={Boolean(gameState.game_paused)}
              className="shrink-0 whitespace-nowrap px-2"
              onClick={() => rpc("pass")}
            >
              <SkipForward className="h-3.5 w-3.5" />
              <span className="hidden @[700px]:inline">{t("pass-button-text", undefined, "Pass")}</span>
            </Button>
          </DockTip>

          <DockTip label={`${t("analysis:aimove", undefined, "Force AI move")} (Enter)`}>
            <Button
              variant="default"
              size="sm"
              disabled={Boolean(gameState.game_paused)}
              className="shrink-0 whitespace-nowrap px-2.5"
              onClick={() => rpc("ai_move")}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{t("player:ai", undefined, "AI")}</span>
            </Button>
          </DockTip>

          <div className="flex items-center gap-0.5 rounded-lg bg-secondary/40 px-1 py-0.5">
            <DockTip
              label={
                hasPrevMistake
                  ? `${t("ui:prev-mistake", undefined, "Previous mistake")} (Shift+N) · ≥ ${mistakeThreshold}`
                  : `${t("ui:prev-mistake", undefined, "Previous mistake")} · 暂无（≥ ${mistakeThreshold} 目）`
              }
            >
              <span className="inline-flex">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={!hasPrevMistake}
                  className={cn(!hasPrevMistake && "opacity-35 cursor-not-allowed")}
                  onClick={() => void navigateBoard({ action: "mistake", direction: "undo" })}
                >
                  <StepBack className={cn("h-3.5 w-3.5", hasPrevMistake ? "text-amber-400" : "text-muted-foreground")} />
                </Button>
              </span>
            </DockTip>

            <span
              className={cn(
                "min-w-[26px] px-0.5 text-center text-[11px] font-medium tabular-nums",
                mistakeTotal > 0 ? "text-amber-500 dark:text-amber-400" : "text-muted-foreground/55"
              )}
              title={`失误统计（联动疑问手阈值 ≥ ${mistakeThreshold} 目）`}
            >
              {mistakeCurrent !== null ? `${mistakeCurrent}/${mistakeTotal}` : mistakeTotal}
            </span>

            <DockTip
              label={
                hasNextMistake
                  ? `${t("ui:next-mistake", undefined, "Next mistake")} (N) · ≥ ${mistakeThreshold}`
                  : `${t("ui:next-mistake", undefined, "Next mistake")} · 暂无（≥ ${mistakeThreshold} 目）`
              }
            >
              <span className="inline-flex">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={!hasNextMistake}
                  className={cn(!hasNextMistake && "opacity-35 cursor-not-allowed")}
                  onClick={() => void navigateBoard({ action: "mistake", direction: "redo" })}
                >
                  <StepForward className={cn("h-3.5 w-3.5", hasNextMistake ? "text-amber-400" : "text-muted-foreground")} />
                </Button>
              </span>
            </DockTip>
          </div>

          <DockTip label={`${t("ui:insert-mode", undefined, "Insert mode")} (I)`}>
            <Button
              variant={gameState.insert_mode ? "default" : "ghost"}
              size="icon-sm"
              className={cn("hidden @[700px]:inline-flex", gameState.insert_mode && "ring-2 ring-amber-400/60")}
              onClick={() => rpc("insert_mode", { mode: "toggle" })}
            >
              <GitBranchPlus className="h-3.5 w-3.5" />
            </Button>
          </DockTip>
        </div>

        {/* View helpers (expanded on wide board pane) */}
        <div className="hidden @[700px]:flex shrink-0 items-center gap-0.5 border-l border-border pl-1.5">
          <DockTip label={`${t("ui:coordinates", undefined, "Coordinates")} (K)`}>
            <Button
              variant={showCoordinates ? "secondary" : "ghost"}
              size="icon-sm"
              onClick={toggleCoordinates}
            >
              <Compass className="h-3.5 w-3.5" />
            </Button>
          </DockTip>
          <DockTip label={`${t("ui:move-numbers", undefined, "Move numbers")} (M)`}>
            <Button
              variant={showMoveNumbers ? "secondary" : "ghost"}
              size="sm"
              className="px-2 font-mono text-[11px]"
              onClick={toggleMoveNumbers}
            >
              #
            </Button>
          </DockTip>
          <DockTip
            label={
              soundOn
                ? t("ui:sound-on-tip", undefined, "Stone sound: On (click to mute)")
                : t("ui:sound-off-tip", undefined, "Stone sound: Muted (click to unmute)")
            }
          >
            <Button
              variant={soundOn ? "ghost" : "secondary"}
              size="icon-sm"
              onClick={toggleSound}
              className={cn(!soundOn && "text-muted-foreground")}
            >
              {soundOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            </Button>
          </DockTip>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant={feedbackMode !== "off" ? "secondary" : "ghost"}
                size="icon-sm"
                title={t("ui:feedback-mode-tip", undefined, "Instant move feedback")}
                className={cn(
                  feedbackMode === "positive" && "text-amber-600 dark:text-amber-400",
                  feedbackMode === "coach" && "text-sky-600 dark:text-sky-400"
                )}
              >
                <Zap className="h-3.5 w-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" side="top" className="w-52">
              <div className="px-2 py-1.5 text-[11px] font-medium text-muted-foreground">
                {t("ui:feedback-mode-label", undefined, "Instant Move Feedback")}
              </div>
              {(
                [
                  { id: "off", label: t("ui:feedback-mode-off", undefined, "Quiet (Off)") },
                  { id: "positive", label: t("ui:feedback-mode-positive", undefined, "Joyful (Praise Only)") },
                  { id: "coach", label: t("ui:feedback-mode-coach", undefined, "Coach (Good & Blunder)") },
                ] as { id: MoveFeedbackMode; label: string }[]
              ).map((item) => (
                <DropdownMenuItem key={item.id} onClick={() => setFeedbackMode(item.id)}>
                  <span className="flex-1">{item.label}</span>
                  {feedbackMode === item.id && <Check className="h-3.5 w-3.5 text-primary" />}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setFeedbackSound(!feedbackSound)}>
                <span className="flex-1">{t("ui:feedback-sound-label", undefined, "Feedback chimes")}</span>
                {feedbackSound && <Check className="h-3.5 w-3.5 text-primary" />}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Compact overflow menu on narrow board pane */}
        <div className="flex @[700px]:hidden shrink-0 items-center border-l border-border pl-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant={gameState.insert_mode ? "secondary" : "ghost"}
                size="icon-sm"
                className="relative"
                title={t("ui:more", undefined, "More")}
              >
                <MoreHorizontal className="h-3.5 w-3.5" />
                {gameState.insert_mode && (
                  <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-amber-400" />
                )}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" side="top" className="w-52">
              <DropdownMenuItem onClick={() => rpc("insert_mode", { mode: "toggle" })}>
                <GitBranchPlus className="h-3.5 w-3.5" />
                <span className="flex-1">{t("ui:insert-mode", undefined, "Insert mode")}</span>
                {gameState.insert_mode ? (
                  <Check className="h-3.5 w-3.5 text-primary" />
                ) : (
                  <kbd className="text-[10px] text-muted-foreground">I</kbd>
                )}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <div className="px-2 py-1 text-[11px] font-medium text-muted-foreground">
                {t("ui:feedback-mode-label", undefined, "Instant Move Feedback")}
              </div>
              {(
                [
                  { id: "off", label: t("ui:feedback-mode-off", undefined, "Quiet (Off)") },
                  { id: "positive", label: t("ui:feedback-mode-positive", undefined, "Joyful (Praise Only)") },
                  { id: "coach", label: t("ui:feedback-mode-coach", undefined, "Coach (Good & Blunder)") },
                ] as { id: MoveFeedbackMode; label: string }[]
              ).map((item) => (
                <DropdownMenuItem key={item.id} onClick={() => setFeedbackMode(item.id)}>
                  <Zap
                    className={cn(
                      "h-3.5 w-3.5",
                      item.id === "positive" && "text-amber-500",
                      item.id === "coach" && "text-sky-500",
                      item.id === "off" && "text-muted-foreground"
                    )}
                  />
                  <span className="flex-1">{item.label}</span>
                  {feedbackMode === item.id && <Check className="h-3.5 w-3.5 text-primary" />}
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem onClick={() => setFeedbackSound(!feedbackSound)}>
                <span className="w-3.5" />
                <span className="flex-1">{t("ui:feedback-sound-label", undefined, "Feedback chimes")}</span>
                {feedbackSound && <Check className="h-3.5 w-3.5 text-primary" />}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={toggleCoordinates}>
                <Compass className="h-3.5 w-3.5" />
                <span className="flex-1">{t("ui:coordinates", undefined, "Coordinates")}</span>
                {showCoordinates ? (
                  <Check className="h-3.5 w-3.5 text-primary" />
                ) : (
                  <kbd className="text-[10px] text-muted-foreground">K</kbd>
                )}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={toggleMoveNumbers}>
                <span className="inline-flex w-3.5 justify-center font-mono text-xs font-semibold">#</span>
                <span className="flex-1">{t("ui:move-numbers", undefined, "Move numbers")}</span>
                {showMoveNumbers ? (
                  <Check className="h-3.5 w-3.5 text-primary" />
                ) : (
                  <kbd className="text-[10px] text-muted-foreground">M</kbd>
                )}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={toggleSound}>
                {soundOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5 text-muted-foreground" />}
                <span className="flex-1">
                  {soundOn
                    ? t("ui:sound-on-short", undefined, "Stone sound")
                    : t("ui:sound-off-short", undefined, "Stone sound (muted)")}
                </span>
                {soundOn && <Check className="h-3.5 w-3.5 text-primary" />}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </div>
  );
}

function DockTip({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
