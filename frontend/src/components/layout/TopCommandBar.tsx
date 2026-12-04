import {
  Activity,
  BookOpen,
  ChevronDown,
  Command,
  Flame,
  Grid2x2,
  History,
  Layers,
  Loader2,
  Maximize2,
  Menu,
  Pause,
  Play,
  Sparkles,
  Target,
  Wind,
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
import { cn } from "@/lib/utils";
import { useCoachStore } from "@/stores/coachStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";
import type { OverlaysState } from "@/types/katrain";

export function TopCommandBar() {
  const connected = useKaTrainStore((s) => s.connected);
  const gameState = useKaTrainStore((s) => s.gameState);
  const engineStatus = useKaTrainStore((s) => s.engineStatus);
  const overlays = useKaTrainStore((s) => s.overlays);
  const toggleOverlay = useKaTrainStore((s) => s.toggleOverlay);
  const setSelectingRoi = useKaTrainStore((s) => s.setSelectingRoi);
  const setDrawerOpen = useKaTrainStore((s) => s.setDrawerOpen);
  const openModal = useKaTrainStore((s) => s.openModal);
  const cycleZen = useKaTrainStore((s) => s.cycleZen);
  const rpc = useKaTrainStore((s) => s.rpc);
  const t = useKaTrainStore((s) => s.t);
  const coachMode = useSettingsStore((s) => s.coach.mode);
  const setCoach = useSettingsStore((s) => s.setCoach);
  const coachModel = useSettingsStore((s) => s.llm.modelQuick);
  const coachBusy = useCoachStore((s) => s.busy);
  const unreviewedHistoryCount = useCoachStore((s) => s.unreviewedHistoryCount);
  const shortModel = (coachModel || t("ui:not-configured", undefined, "Not configured")).split("/").pop() || "AI";

  const fileName = gameState?.sgf_filename
    ? gameState.sgf_filename.split(/[\\/]/).pop()
    : t("menu:newgame", undefined, "Untitled Game");

  const overlayButtons: { key: keyof OverlaysState; label: string; shortcut: string; icon: React.ReactNode }[] = [
    { key: "showChildren", label: t("ui:next", undefined, "Next"), shortcut: "Q", icon: <Layers className="h-3.5 w-3.5" /> },
    { key: "eval", label: t("ui:eval", undefined, "Eval"), shortcut: "W", icon: <Activity className="h-3.5 w-3.5" /> },
    { key: "hints", label: t("ui:hints", undefined, "Hints"), shortcut: "E", icon: <Target className="h-3.5 w-3.5" /> },
    { key: "policy", label: t("ui:policy", undefined, "Policy"), shortcut: "R", icon: <Flame className="h-3.5 w-3.5" /> },
    { key: "ownership", label: t("ui:territory", undefined, "Area"), shortcut: "T", icon: <Grid2x2 className="h-3.5 w-3.5" /> },
    { key: "liberties", label: t("ui:liberties", undefined, "Liberties"), shortcut: "Y", icon: <Wind className="h-3.5 w-3.5" /> },
  ];

  const statusColor =
    !connected || engineStatus.status === "down"
      ? "bg-red-500"
      : engineStatus.status === "starting"
        ? "bg-amber-400 animate-pulse"
        : engineStatus.status === "pondering"
          ? "bg-amber-400 animate-pulse"
          : engineStatus.status === "busy"
            ? "bg-orange-400 animate-pulse"
            : "bg-emerald-500";

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border bg-card/90 px-3 backdrop-blur-md select-none">
      {/* Left: Menu + Title */}
      <div className="flex items-center gap-1.5 min-w-0 shrink">
        <Button variant="ghost" size="icon-sm" className="shrink-0" onClick={() => setDrawerOpen(true)} title="Menu">
          <Menu className="h-4 w-4" />
        </Button>
        <div className="flex items-center gap-1.5 min-w-0">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-primary/15 border border-primary/30 text-primary font-bold text-xs">
            K
          </div>
          <span className="hidden md:inline truncate max-w-[100px] lg:max-w-[130px] xl:max-w-[160px] text-xs font-semibold text-foreground">
            {fileName}
          </span>
          {gameState && (
            <span className="hidden 2xl:inline-block shrink-0 whitespace-nowrap text-[11px] text-muted-foreground tabular-nums">
              {gameState.board_size[0]}×{gameState.board_size[1]} · {gameState.komi}
            </span>
          )}
        </div>
        <Button
          variant="outline"
          size="sm"
          className="hidden 2xl:inline-flex shrink-0 h-7 gap-1.5 px-2 text-[11px] text-muted-foreground"
          onClick={() => openModal("command")}
        >
          <Command className="h-3 w-3" />
          <span>K</span>
        </Button>
      </div>

      {/* Center: AI Overlays + Analysis Menu */}
      <div className="flex shrink-0 items-center gap-0.5 sm:gap-1 rounded-xl border border-border bg-secondary/50 p-1">
        {overlayButtons.map((btn) => {
          const active = overlays[btn.key];
          return (
            <Tooltip key={btn.key}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => toggleOverlay(btn.key)}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-[11px] font-medium transition-all cursor-pointer",
                    active
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground"
                  )}
                >
                  {btn.icon}
                  <span className="hidden xl:inline">{btn.label}</span>
                </button>
              </TooltipTrigger>
              <TooltipContent>
                {btn.label} ({btn.shortcut})
              </TooltipContent>
            </Tooltip>
          );
        })}

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="h-6.5 shrink-0 whitespace-nowrap px-1.5 lg:px-2 text-[11px]">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              <span className="hidden lg:inline">{t("btn:Analyze", undefined, "Analyze")}</span>
              <ChevronDown className="h-3 w-3 opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="center" className="w-56">
            <DropdownMenuItem onClick={() => rpc("analyze_extra", { mode: "extra" })}>
              <span>{t("analysis:extra", undefined, "Deeper Analysis")}</span>
              <kbd className="text-[10px] text-muted-foreground">A</kbd>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => rpc("analyze_extra", { mode: "equalize" })}>
              <span>{t("analysis:equalize", undefined, "Equalize Visits")}</span>
              <kbd className="text-[10px] text-muted-foreground">S</kbd>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => rpc("analyze_extra", { mode: "sweep" })}>
              <span>{t("analysis:sweep", undefined, "Sweep All Moves")}</span>
              <kbd className="text-[10px] text-muted-foreground">D</kbd>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => rpc("analyze_extra", { mode: "alternative" })}>
              <span>{t("analysis:alternatives", undefined, "Find Alternatives")}</span>
              <kbd className="text-[10px] text-muted-foreground">F</kbd>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setSelectingRoi(true)}>
              <span>{t("analysis:region", undefined, "Select region of interest")}</span>
              <kbd className="text-[10px] text-muted-foreground">Shift+G</kbd>
            </DropdownMenuItem>
            {gameState?.region_of_interest && (
              <DropdownMenuItem onClick={() => rpc("select_roi", { region: null })}>
                <span>{t("ui:clear-region", undefined, "Clear region of interest")}</span>
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={() => rpc("reset_analysis")}>
              <span>{t("analysis:reset", undefined, "Reset analysis")}</span>
              <kbd className="text-[10px] text-muted-foreground">Ctrl+H</kbd>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => openModal("reanalyze")}>
              <span>{t("analysis:game", undefined, "Deeper full game analysis")}</span>
              <kbd className="text-[10px] text-muted-foreground">F2</kbd>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => openModal("report")}>
              <span>{t("analysis:report", undefined, "Performance Report")}</span>
              <kbd className="text-[10px] text-muted-foreground">F3</kbd>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => openModal("tsumego")}>
              <span>{t("analysis:tsumegoframe", undefined, "Tsumego frame")}</span>
              <kbd className="text-[10px] text-muted-foreground">F10</kbd>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => rpc("analyze_extra", { mode: "stop" })}>
              <span className="text-red-400">{t("ui:stop-analysis", undefined, "Stop analysis")}</span>
              <kbd className="text-[10px] text-muted-foreground">Esc</kbd>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>


      {/* Right: Engine Pill + History + Practice + Coach + Zen */}
      <div className="flex shrink-0 items-center gap-1 lg:gap-1.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              onClick={() => rpc("toggle_ponder")}
              className="h-7 shrink-0 whitespace-nowrap gap-1.5 px-2 lg:px-2.5 text-[11px]"
            >
              <span className={cn("h-2 w-2 rounded-full", statusColor)} />
              {engineStatus.pondering ? (
                <Pause className="h-3 w-3 text-amber-400" />
              ) : (
                <Play className="h-3 w-3 opacity-70" />
              )}
              <span className={cn("tabular-nums whitespace-nowrap", engineStatus.queries_remaining === 0 && "hidden lg:inline")}>
                {engineStatus.queries_remaining > 0
                  ? t("ui:queue-short", { n: engineStatus.queries_remaining }, `${engineStatus.queries_remaining}q`)
                  : engineStatus.status === "pondering"
                    ? t("ui:engine-ponder", undefined, "Ponder")
                    : engineStatus.status === "down"
                      ? t("ui:engine-offline", undefined, "Offline")
                      : engineStatus.status === "starting"
                        ? t("ui:engine-starting", undefined, "Starting")
                        : t("ui:engine-ready", undefined, "Ready")}
              </span>
            </Button>
          </TooltipTrigger>
          <TooltipContent className="space-y-1">
            <div>{t("analysis:continuous", undefined, "Toggle continuous analysis")}</div>
            <div className="space-y-0.5 border-t border-border/60 pt-1 text-[10px] text-muted-foreground">
              <div className="flex items-center gap-1.5">
                <span className={cn("h-1.5 w-1.5 rounded-full", statusColor)} />
                <span>
                  {t(
                    "ui:engine-main-status",
                    {
                      status:
                        engineStatus.status === "pondering"
                          ? t("ui:engine-ponder", undefined, "Ponder")
                          : engineStatus.status === "down"
                            ? t("ui:engine-offline", undefined, "Offline")
                            : engineStatus.status === "starting"
                              ? t("ui:engine-starting", undefined, "Starting")
                              : t("ui:engine-ready", undefined, "Ready"),
                    },
                    "KataGo engine: {status}"
                  )}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    engineStatus.human_model_loaded && engineStatus.status !== "down"
                      ? "bg-emerald-500"
                      : "bg-muted-foreground/50"
                  )}
                />
                <span>
                  {engineStatus.human_model_loaded && engineStatus.status !== "down"
                    ? t("ui:human-sl-loaded", undefined, "Human SL model active")
                    : t("ui:human-sl-not-loaded", undefined, "Human SL model not loaded")}
                </span>
              </div>
            </div>
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => openModal("game-history")}
              className="relative h-7 shrink-0 whitespace-nowrap gap-1.5 px-1.5 lg:px-2 text-[11px] text-foreground/85 hover:text-foreground"
            >
              <History className="h-3.5 w-3.5 text-primary/85" />
              <span className="hidden lg:inline">{t("ui:history-short", undefined, "History")}</span>
              {unreviewedHistoryCount > 0 && (
                <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500/20 px-1 text-[9px] font-semibold text-amber-500 tabular-nums">
                  {unreviewedHistoryCount > 9 ? "9+" : unreviewedHistoryCount}
                </span>
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {t("ui:history-tooltip", undefined, "Auto-saved game history & review (Ctrl+Shift+H)")}
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => useCoachStore.getState().openPracticeStudio({ tab: "bank" })}
              className="h-7 shrink-0 whitespace-nowrap gap-1.5 px-1.5 lg:px-2 text-[11px] text-foreground/85 hover:text-foreground"
            >
              <BookOpen className="h-3.5 w-3.5 text-primary/85" />
              <span className="hidden lg:inline">{t("ui:practice-studio", undefined, "Practice Studio")}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            {t("ui:practice-studio-tooltip", undefined, "Curated puzzles & mistake practice studio")}
          </TooltipContent>
        </Tooltip>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant={coachMode === "off" ? "ghost" : "outline"}
              size="sm"
              className={cn(
                "h-7 shrink-0 whitespace-nowrap gap-1.5 px-1.5 lg:px-2 text-[11px]",
                coachMode !== "off" && "border-primary/40 text-primary"
              )}
              title={t("ui:coach-tab", undefined, "AI Coach")}
            >
              {coachBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              <span className="hidden max-w-[110px] truncate xl:inline">{shortModel}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuItem onClick={() => setCoach({ mode: coachMode === "off" ? "ask_first" : "off" })}>
              {coachMode === "off"
                ? t("ui:enable-coach", undefined, "Enable AI Coach")
                : t("ui:disable-coach", undefined, "Disable AI Coach")}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => openModal("settings", "coach")}>
              {t("ui:coach-settings-ellipsis", undefined, "Coach Settings...")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <div className="px-2 py-1 text-[11px] leading-relaxed text-muted-foreground">
              <div className="truncate">{coachModel}</div>
              <div>
                {t(
                  "ui:coach-mode-label",
                  {
                    mode:
                      coachMode === "off"
                        ? t("coach:mode-off", undefined, "Off")
                        : coachMode === "mark_only"
                          ? t("coach:mode-mark-only", undefined, "Mark only")
                          : coachMode === "instant"
                            ? t("coach:mode-instant", undefined, "Instant comment")
                            : t("coach:mode-ask-first", undefined, "Brief first"),
                  },
                  `Mode: ${coachMode}`
                )}
              </div>
            </div>
          </DropdownMenuContent>
        </DropdownMenu>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon-sm" onClick={cycleZen}>
              <Maximize2 className="h-3.5 w-3.5" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{t("ui:zen-mode", undefined, "Zen mode")}</TooltipContent>
        </Tooltip>
      </div>
    </header>
  );
}

