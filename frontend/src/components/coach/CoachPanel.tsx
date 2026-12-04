import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Clapperboard,
  Crosshair,
  Eye,
  EyeOff,
  Lightbulb,
  Loader2,
  MessageCircleQuestion,
  Play,
  Power,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldQuestion,
  Sparkles,
  ThumbsUp,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";

import { CoachTextWithCoords, CoordChip } from "@/components/coach/CoachTextWithCoords";
import { InterviewView } from "@/components/coach/InterviewView";
import { PersonaIcon } from "@/components/coach/PersonaIcon";
import { ThinkingDots } from "@/components/coach/ThinkingDots";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { PERSONA_PRESETS, personaDisplayName } from "@/lib/coachPersonas";
import { navigateBoard } from "@/lib/boardNavigation";
import { coachModeSummary } from "@/lib/coachThresholds";
import { cn, gtpToCoords } from "@/lib/utils";
import { useCoachStore } from "@/stores/coachStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

type CoachMode = "off" | "mark_only" | "ask_first" | "instant";

const QUICK_MODES: { id: Exclude<CoachMode, "off">; labelKey: string; fallback: string; icon: typeof Crosshair }[] = [
  { id: "mark_only", labelKey: "coach:mode-mark-only", fallback: "Mark Only", icon: Crosshair },
  { id: "ask_first", labelKey: "coach:mode-ask-first", fallback: "Ask First", icon: MessageCircleQuestion },
  { id: "instant", labelKey: "coach:mode-instant", fallback: "Instant", icon: Zap },
];

export function CoachPanel() {
  const t = useKaTrainStore((s) => s.t);
  const liveCard = useCoachStore((s) => s.card);
  const pinnedCard = useCoachStore((s) => s.pinnedCard);
  const history = useCoachStore((s) => s.history);
  const coachHold = useCoachStore((s) => s.coachHold);
  const releaseCoachHold = useCoachStore((s) => s.releaseCoachHold);
  const currentNodeId = useKaTrainStore((s) => s.gameState?.current_node_id ?? null);
  /**
   * Show the card that belongs to the move currently on the board.
   *
   * Deriving this instead of relying on the store's single `card` slot makes navigation
   * restore independent of effect ordering: if the live card is for another move, fall back
   * to the saved one for this node, and otherwise show nothing rather than a stale verdict.
   */
  const isUserAskedLiveCard = Boolean(
    liveCard &&
      (liveCard.streaming ||
        liveCard.reason === "asked-point" ||
        liveCard.reason === "why-move" ||
        liveCard.reason === "why-played" ||
        liveCard.reason === "why-not-played" ||
        liveCard.reason === "threat" ||
        Boolean(liveCard.question))
  );
  const nodeCard =
    liveCard && (liveCard.nodeId === currentNodeId || isUserAskedLiveCard)
      ? liveCard
      : currentNodeId
        ? (history[currentNodeId] ?? null)
        : null;
  const card = pinnedCard ?? nodeCard;
  const pinnedAway = Boolean(pinnedCard && pinnedCard.nodeId && pinnedCard.nodeId !== currentNodeId);
  const recentCards = useMemo(() => {
    const byNode = new Map<string, NonNullable<typeof liveCard>>();
    const add = (candidate: typeof liveCard) => {
      if (!candidate || candidate.streaming || candidate.pending) return;
      if (!candidate.nodeId || candidate.nodeId === card?.nodeId) return;
      byNode.set(candidate.nodeId, candidate);
    };
    Object.values(history).forEach(add);
    add(liveCard);
    add(nodeCard);
    add(pinnedCard);
    return [...byNode.values()].sort((a, b) => b.moveNumber - a.moveNumber).slice(0, 4);
  }, [history, liveCard, nodeCard, pinnedCard, card?.nodeId]);
  const busy = useCoachStore((s) => s.busy);
  const dismiss = useCoachStore((s) => s.dismiss);
  const spoken = useCoachStore((s) => s.spoken);
  const lastVerdict = useCoachStore((s) => s.lastVerdict);
  // How many moves in this game already have a saved verdict you can flip back to.
  const savedCount = useCoachStore((s) => Object.keys(s.history).length);
  const muted = useCoachStore((s) => s.muted);
  const liveSocratic = useCoachStore((s) => s.socratic);
  const socraticByNode = useCoachStore((s) => s.socraticByNode);
  const socratic =
    liveSocratic && liveSocratic.nodeId === currentNodeId
      ? liveSocratic
      : currentNodeId
        ? (socraticByNode[currentNodeId] ?? null)
        : null;
  const guessMode = useCoachStore((s) => s.guessMode);
  const lastThreatMove = useCoachStore((s) => s.lastThreatMove);
  const socraticHint = useCoachStore((s) => s.socraticHint);
  const socraticReveal = useCoachStore((s) => s.socraticReveal);
  const socraticRewind = useCoachStore((s) => s.socraticRewind);
  const revealCard = useCoachStore((s) => s.revealCard);
  const explainContinuation = useCoachStore((s) => s.explainContinuation);
  const exitGuess = useCoachStore((s) => s.exitGuess);
  const askThreat = useCoachStore((s) => s.askThreat);
  const askQuestion = useCoachStore((s) => s.askQuestion);
  const speakCard = useCoachStore((s) => s.speakCard);
  const stopSpeech = useCoachStore((s) => s.stopSpeech);
  const voiceEnabled = useSettingsStore((s) => s.coach.voiceEnabled);
  const voiceAutoSpeak = useSettingsStore((s) => s.coach.voiceAutoSpeak);
  const speaking = useCoachStore((s) => s.speaking);
  const llmApiKey = useSettingsStore((s) => s.llm.apiKey);
  const dailyTokenBudget = useSettingsStore((s) => s.llm.dailyTokenBudget);
  const tokensUsed = useCoachStore((s) => s.tokensUsed);
  const pendingMoves = useCoachStore((s) => s.pendingMoves);
  const coachMode = useSettingsStore((s) => s.coach.mode);
  const aiContinueShortcut = useSettingsStore((s) => s.coach.aiContinueShortcut);
  const configuredStudentColor = useSettingsStore((s) => s.coach.studentColor);
  const coachSensitivity = useSettingsStore((s) => s.coach.sensitivity);
  const commentOnOpponent = useSettingsStore((s) => s.coach.commentOnOpponent);
  const setCoach = useSettingsStore((s) => s.setCoach);
  const abortCurrent = useCoachStore((s) => s.abortCurrent);
  const activity = useCoachStore((s) => s.activity);
  const personaId = useSettingsStore((s) => s.coach.personaId);
  const setPersona = useSettingsStore((s) => s.setPersona);
  const customPersonas = useSettingsStore((s) => s.personas);
  const persona = useSettingsStore((s) => s.persona());
  const gameState = useKaTrainStore((s) => s.gameState);
  const moveTree = useKaTrainStore((s) => s.moveTree);
  const [draft, setDraft] = useState("");
  const [pendingMove, setPendingMove] = useState<string | null>(null);
  const [lastActiveMode, setLastActiveMode] = useState<Exclude<CoachMode, "off">>(
    coachMode === "off" ? "ask_first" : coachMode
  );
  const shortcutLabel =
    aiContinueShortcut === "space" ? "Space" : aiContinueShortcut === "ctrl_enter" ? "Ctrl+Enter" : "";
  const rpc = useKaTrainStore((s) => s.rpc);
  const selectingRoi = useKaTrainStore((s) => s.selectingRoi);
  const demo = useCoachStore((s) => s.demo);
  const boardPvOverride = useCoachStore((s) => s.boardPvOverride);
  const showBoardPv = useCoachStore((s) => s.showBoardPv);
  const clearBoardPv = useCoachStore((s) => s.clearBoardPv);
  const lossHeatmap = useCoachStore((s) => s.lossHeatmap);
  const previewLossHeatmap = useCoachStore((s) => s.previewLossHeatmap);
  const toggleLossHeatmap = useCoachStore((s) => s.toggleLossHeatmap);
  const setLossHeatmapMode = useCoachStore((s) => s.setLossHeatmapMode);
  const clearLossHeatmap = useCoachStore((s) => s.clearLossHeatmap);
  const setUnsettledHighlight = useCoachStore((s) => s.setUnsettledHighlight);
  const setShapeHighlight = useCoachStore((s) => s.setShapeHighlight);
  const interviewOpen = useCoachStore((s) => Boolean(s.interview && s.interviewOpen));
  const allPersonas = [...PERSONA_PRESETS, ...customPersonas];

  const activityLabel = (() => {
    if (activity?.phase === "tool") {
      const arg = activity.arg || "";
      switch (activity.toolName) {
        case "analyze_virtual_line":
          return arg
            ? t("coach:act-virtual-line", { move: arg }, "Reading {move}")
            : t("coach:act-virtual-line-generic", undefined, "Reading variation");
        case "inspect_move_tactics":
          return arg
            ? t("coach:act-tactics", { move: arg }, "Inspecting {move}")
            : t("coach:act-tactics-generic", undefined, "Inspecting tactics");
        case "show_variation_on_board":
          return t("coach:act-demo", undefined, "Preparing board demo");
        case "get_game_summary":
          return t("coach:act-game-summary", undefined, "Reviewing game flow");
        case "get_student_profile":
          return t("coach:act-profile", undefined, "Checking your profile");
        case "propose_jump_to_move":
          return arg
            ? t("coach:act-jump", { move: arg }, "Locating move #{move}")
            : t("coach:act-game-summary", undefined, "Reviewing game flow");
        default:
          return t("coach:thinking", undefined, "Thinking");
      }
    }
    if (activity?.phase === "synthesizing") {
      return t("coach:act-synthesizing", undefined, "Writing reply");
    }
    return card?.streaming && card.say
      ? t("coach:explaining", undefined, "Explaining")
      : t("coach:thinking", undefined, "Thinking");
  })();

  useEffect(() => {
    if (coachMode !== "off") setLastActiveMode(coachMode);
  }, [coachMode]);

  const switchMode = (mode: CoachMode) => {
    if (mode === coachMode) return;
    abortCurrent();
    void stopSpeech();
    if (mode !== "off") setLastActiveMode(mode);
    setCoach({ mode });
  };

  const autoSpeak = voiceEnabled && voiceAutoSpeak;
  const renderQuickBar = () => (
    <div className="flex shrink-0 items-center gap-1 rounded-lg border border-border bg-secondary/25 p-1">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            size="icon-sm"
            variant={coachMode === "off" ? "destructive" : "ghost"}
            aria-label={
              coachMode === "off"
                ? t("coach:enable-coach", undefined, "Enable Coach")
                : t("coach:disable-coach", undefined, "Disable Coach")
            }
            onClick={() => switchMode(coachMode === "off" ? lastActiveMode : "off")}
          >
            <Power className="h-3.5 w-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          {coachMode === "off"
            ? t("coach:enable-coach", undefined, "Enable Coach")
            : t("coach:disable-coach", undefined, "Disable Coach")}
        </TooltipContent>
      </Tooltip>
      <div className="flex min-w-0 flex-1 items-center gap-0.5">
        {QUICK_MODES.map(({ id, labelKey, fallback, icon: Icon }) => {
          const label = t(labelKey, undefined, fallback);
          return (
            <Tooltip key={id}>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant={coachMode === id ? "default" : "ghost"}
                  aria-pressed={coachMode === id}
                  onClick={() => switchMode(id)}
                  className={cn("h-7 min-w-0 flex-1 px-1.5 text-[10px]", coachMode === id && "font-semibold")}
                >
                  <Icon className="h-3 w-3 shrink-0" />
                  <span className="truncate">{label}</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                <div className="font-medium">{label}</div>
                <div className="text-[10px] text-muted-foreground">{coachModeSummary(id, coachSensitivity)}</div>
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="flex shrink-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-[10px] text-muted-foreground">
            <Volume2 className="h-3.5 w-3.5" />
            <Switch
              checked={autoSpeak}
              aria-label={t("coach:auto-speak", undefined, "Auto-speak")}
              onCheckedChange={(value) =>
                setCoach(value ? { voiceEnabled: true, voiceAutoSpeak: true } : { voiceAutoSpeak: false })
              }
            />
          </span>
        </TooltipTrigger>
        <TooltipContent>
          <div className="font-medium">{t("coach:auto-speak", undefined, "Auto-speak")}</div>
          <div className="text-[10px] text-muted-foreground">
            {t(
              "coach:auto-speak-desc",
              undefined,
              "Automatically read new coach cards aloud; manual playback still works."
            )}
          </div>
        </TooltipContent>
      </Tooltip>
    </div>
  );

  const enabled = coachMode !== "off";
  const needsKey = !llmApiKey;
  /**
   * The coach silently returns early in a few situations, which is indistinguishable from
   * "nothing to say". Say which one it is, so an empty panel is never a mystery.
   */
  const blockedReason = !enabled
    ? t(
        "coach:blocked-off",
        undefined,
        "Coach mode: Off (choose another mode in Settings - AI Coach to enable commentary)."
      )
    : muted
      ? t("coach:blocked-muted", undefined, "Muted for this game: new moves will not be evaluated.")
      : tokensUsed > dailyTokenBudget
        ? t(
            "coach:blocked-budget",
            { used: tokensUsed, budget: dailyTokenBudget },
            "Daily token budget reached ({used}/{budget}), coach paused; raise the budget in Settings."
          )
        : null;
  const lastIsAi = gameState?.last_move ? gameState.players[gameState.last_player]?.is_ai : false;
  const threatAvailable = Boolean(lastIsAi && (gameState?.move_number ?? 0) - lastThreatMove >= 3);

  // "Play it for me" must only offer a move for the side currently to move (`next_player`),
  // never the opponent's best move from the previous turn.
  const nextPlayableMove =
    card && gameState
      ? card.player === gameState.next_player
        ? card.bestMove
        : (card.evidence?.continuation?.move ?? null)
      : null;
  const canOfferPlay = Boolean(
    nextPlayableMove &&
      gameState &&
      !gameState.insert_mode &&
      !selectingRoi &&
      !demo &&
      !busy &&
      gameState.players[gameState.next_player]?.is_human
  );

  const confirmPlay = () => {
    if (!pendingMove) return;
    const coords = gtpToCoords(pendingMove);
    setPendingMove(null);
    if (coords) void rpc("play", { coords });
  };

  if (!enabled) {
    return (
      <div className="flex flex-1 min-h-0 flex-col items-center justify-center gap-3 px-4 py-8 text-center">
        <Sparkles className="h-6 w-6 text-muted-foreground" />
        <div className="text-xs text-muted-foreground">{t("coach:off-title", undefined, "AI Coach is off")}</div>
        <Button size="sm" variant="default" onClick={() => switchMode(lastActiveMode)}>
          <Power className="h-3.5 w-3.5" />
          {t("coach:enable-ai-coach", undefined, "Enable AI Coach")}
        </Button>
        <div className="text-[10px] text-muted-foreground/70">
          {t(
            "coach:off-desc",
            undefined,
            "When off, AI plays automatically and coach buttons/shortcuts are disabled."
          )}
        </div>
      </div>
    );
  }

  if (interviewOpen) {
    return <InterviewView />;
  }

  const lost = card?.pointsLost ?? null;

  const submitQuestion = () => {
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    void askQuestion(text);
  };

  const markerOnly = Boolean(card && card.severity === "marker" && !card.say);

  /**
   * A marker card is produced for very different reasons. Saying "教练先不开口" for all of
   * them was the reason the three coach modes looked identical: in practice every node was
   * judged before the engine finished, so every mode produced this same sentence.
   */
  const markerText = (() => {
    if (!card) return "";
    const lostText =
      lost != null
        ? t("coach:points-lost-short", { loss: Math.abs(lost).toFixed(1) }, "−{loss} pts")
        : t("coach:questionable", undefined, "questionable");
    const cert = card.evidence?.moment?.certainty;
    switch (card.reason) {
      case "analysis-incomplete": {
        const visits = cert?.visits;
        const minVisits = cert?.min_visits;
        const progress =
          visits != null && minVisits
            ? t("coach:marker-visits-progress", { visits, minVisits }, " ({visits}/{minVisits} visits)")
            : "";
        return card.pending
          ? t("coach:marker-analyzing", { progress }, "Engine is still analyzing this move…{progress}")
          : t(
              "coach:marker-incomplete",
              { progress },
              "Engine didn't finish analyzing in time{progress}; you can view the answer now."
            );
      }
      case "low-certainty": {
        // This one is final: enough visits, but the estimate is too noisy. Waiting is pointless.
        const err = cert?.st_wr_error;
        const errMax = cert?.st_wr_error_max;
        return err != null && errMax != null
          ? t(
              "coach:marker-low-certainty-err",
              { err: err.toFixed(2), errMax: errMax.toFixed(2) },
              "Engine is uncertain: error {err} > {errMax}, marked for now."
            )
          : t("coach:marker-low-certainty", { lost: lostText }, "Engine is uncertain ({lost}), marked for now.");
      }
      case "mode-mark-only":
        return t(
          "coach:marker-mode-mark-only",
          { lost: lostText },
          "Mark-only mode: this move is noteworthy ({lost}), coach stays silent."
        );
      case "good-move":
        // No spinner, no lecture: the move matched the engine's own choice.
        return card.bestMove
          ? t(
              "coach:marker-good-move-with-best",
              { move: card.bestMove },
              "Good move: matches engine's top choice {move}."
            )
          : t("coach:marker-good-move", undefined, "Good move: matches engine's top choice.");
      case "marker-range": {
        const threshold = card.evidence?.context?.thresholds?.speak;
        return threshold != null
          ? t(
              "coach:marker-range-with-threshold",
              { lost: lostText, threshold },
              "Loss {lost}, below speaking threshold ({threshold} pts)."
            )
          : t("coach:marker-range", { lost: lostText }, "Loss {lost}, below speaking threshold.");
      }
      case "budget-exhausted":
        return t(
          "coach:marker-budget-exhausted",
          { lost: lostText },
          "Speaking limit reached for this game; marked only ({lost})."
        );
      case "throttled-consecutive":
        return t("coach:marker-throttled", { lost: lostText }, "Just commented on a move; marked only ({lost}).");
      default:
        return t("coach:marker-default", { lost: lostText }, "This move is noteworthy ({lost}).");
    }
  })();
  // Only spin while another evaluation is actually scheduled.
  const markerPending = Boolean(card?.pending);

  // Tone decides the colour and icon: praise must never look like a mistake.
  const tone = card?.tone ?? "neutral";
  const TONE_STYLE: Record<string, { border: string; chip: string; icon: typeof ThumbsUp | null }> = {
    praise: { border: "border-emerald-500/40", chip: "bg-emerald-500/15 text-emerald-300", icon: ThumbsUp },
    blunder: { border: "border-border", chip: "bg-red-500/15 text-red-300", icon: AlertTriangle },
    threat: { border: "border-amber-500/40", chip: "bg-amber-500/15 text-amber-300", icon: ShieldAlert },
    opportunity: { border: "border-sky-500/40", chip: "bg-sky-500/15 text-sky-300", icon: Sparkles },
    neutral: { border: "border-border", chip: "bg-secondary text-muted-foreground", icon: null },
  };
  const toneStyle = TONE_STYLE[tone] ?? TONE_STYLE.neutral;
  const ToneIcon = toneStyle.icon;
  const resolvedStudentColor =
    configuredStudentColor !== "auto" ? configuredStudentColor : (card?.evidence?.student?.color ?? null);
  const sideLabel = card
    ? resolvedStudentColor
      ? card.player === resolvedStudentColor
        ? t("coach:side-you", undefined, "You")
        : t("coach:side-opponent", undefined, "Opponent")
      : card.evidence?.moment.by === "student"
        ? t("coach:side-you", undefined, "You")
        : card.evidence?.moment.by === "opponent"
          ? t("coach:side-opponent", undefined, "Opponent")
          : ""
    : "";
  const continuationAvailable = Boolean(card?.evidence?.continuation?.move || card?.evidence?.best?.move);
  const continuationLabel =
    card?.evidence?.moment.by === "student"
      ? t("coach:continuation-opponent-next", undefined, "How will the opponent respond?")
      : card?.evidence?.moment.by === "opponent"
        ? t("coach:continuation-you-next", undefined, "How should I respond next?")
        : t("coach:continuation-next", undefined, "See what comes next");

  return (
    <div className="flex flex-1 min-h-0 flex-col gap-2">
      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="flex min-w-0 items-center gap-1 rounded px-1 hover:bg-accent">
              <PersonaIcon name={persona.icon} className="text-primary" size={12} />
              <span className="truncate">
                {personaDisplayName(persona, t)}
                {card
                  ? ` · ${t(
                      "coach:move-header",
                      {
                        move: card.moveNumber,
                        color:
                          card.player === "B"
                            ? t("coach:color-black", undefined, "Black")
                            : t("coach:color-white", undefined, "White"),
                      },
                      "Move {move} · {color}"
                    )}${sideLabel ? ` · ${sideLabel}` : ""}`
                  : ""}
                {savedCount > 0
                  ? ` · ${t("coach:saved-count-short", { count: savedCount }, "{count} saved")}`
                  : ""}
              </span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-48">
            <div className="px-2 py-1 text-[10px] text-muted-foreground">
              {t("coach:switch-persona-temp", undefined, "Switch persona (temporary)")}
            </div>
            {allPersonas.map((item) => (
              <DropdownMenuItem key={item.id} onClick={() => setPersona(item.id)}>
                <PersonaIcon
                  name={item.icon}
                  className={cn("mr-1.5", item.id === personaId ? "text-primary" : "text-muted-foreground")}
                  size={13}
                />
                {personaDisplayName(item, t)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-pressed={commentOnOpponent}
              onClick={() => setCoach({ commentOnOpponent: !commentOnOpponent })}
              className={cn(
                "inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] leading-none transition-colors cursor-pointer",
                commentOnOpponent
                  ? "border-primary/45 bg-primary/12 text-primary font-medium"
                  : "border-border/70 bg-secondary/40 text-muted-foreground hover:bg-accent hover:text-foreground"
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full transition-colors",
                  commentOnOpponent ? "bg-primary" : "bg-muted-foreground/45"
                )}
              />
              <span>{t("coach:opponent-quick-toggle", undefined, "Opponent")}</span>
            </button>
          </TooltipTrigger>
          <TooltipContent side="left">
            {commentOnOpponent
              ? t("coach:opponent-quick-on", undefined, "Auto-commenting on opponent moves (click to mark only)")
              : t("coach:opponent-quick-off", undefined, "Opponent moves: mark only (click to enable auto-comment)")}
          </TooltipContent>
        </Tooltip>
      </div>

      {renderQuickBar()}

      {pinnedAway && pinnedCard?.nodeId && (
        <div className="shrink-0 rounded-lg border border-border bg-secondary/40 px-2 py-1 text-[10px]">
          <button
            type="button"
            onClick={() => void navigateBoard({ action: "node", node_id: pinnedCard.nodeId })}
            className="flex items-center gap-1 font-medium text-primary hover:underline cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            {t("coach:return-to-move-num", { move: pinnedCard.moveNumber }, "Back to this move (Move {move})")}
          </button>
        </div>
      )}

      {needsKey && (
        <div className="shrink-0 rounded-lg border border-amber-500/50 bg-amber-500/10 px-2 py-1 text-[10px] text-foreground/90">
          {t(
            "coach:needs-api-key",
            undefined,
            "API key not configured: showing markers and template hints only. Add your key in Settings - AI Coach for full commentary."
          )}
        </div>
      )}

      {pendingMoves > 0 && (
        <div className="shrink-0 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-[10px] text-sky-300">
          {t(
            "coach:pending-moves-notice",
            { count: pendingMoves },
            "Coach has {count} move(s) queued; results will be archived in order without overwriting."
          )}
        </div>
      )}

      {blockedReason && (
        <div className="shrink-0 rounded-lg border border-amber-500/50 bg-amber-500/10 px-2 py-1 text-[10px] text-foreground/90">
          {blockedReason}
        </div>
      )}

      {!card && (
        <div className="flex flex-1 flex-col items-center justify-center gap-1 px-4 py-6 text-center text-[11px] text-muted-foreground">
          {busy && !muted && (
            <div className="relative mb-1 flex h-8 w-8 items-center justify-center">
              <span className="coach-thinking-glow absolute inset-0 rounded-full bg-primary/20" />
              <PersonaIcon name={persona.icon} className="relative text-primary" size={15} />
            </div>
          )}
          <div>
            {muted
              ? t("coach:empty-muted", undefined, "Muted for this game; keeping board markers only.")
              : busy
                ? t("coach:empty-analyzing", undefined, "Analyzing this move…")
                : t("coach:empty-watching", undefined, "Coach is watching, nothing to say yet.")}
          </div>
          {lastVerdict && !busy && !muted && (
            <div className="text-[10px] text-muted-foreground/80">
              {lastVerdict.pointsLost != null
                ? t(
                    "coach:last-verdict-below-threshold",
                    { move: lastVerdict.moveNumber, points: Math.abs(lastVerdict.pointsLost).toFixed(1) },
                    "Checked Move {move}: -{points} pts, below speaking threshold"
                  )
                : t("coach:last-verdict-checked", { move: lastVerdict.moveNumber }, "Checked Move {move}")}
            </div>
          )}
          <div className="text-[10px] text-muted-foreground/70">
            {t("coach:spoken-count", { count: spoken }, "Spoken {count} time(s) this game")}
          </div>
          {savedCount > 0 && (
            <div className="text-[10px] text-muted-foreground/70">
              {t(
                "coach:saved-count-hint",
                { count: savedCount },
                "{count} review(s) saved this game — navigate back to any move to view"
              )}
            </div>
          )}
        </div>
      )}

      {markerOnly && card && card.reason === "good-move" && (
        // A good move needs no "show answer" affordance: there is nothing to reveal.
        <div className="rounded-xl border border-emerald-500/40 bg-card p-3 text-xs">
          <div className="flex items-center gap-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300 w-fit">
            <ThumbsUp className="h-3 w-3" />
            {t("coach:tone-praise", undefined, "Good Move")}
          </div>
          <div className="mt-1.5 leading-relaxed text-muted-foreground">
            <CoachTextWithCoords text={markerText} nodeId={card.nodeId} />
          </div>
        </div>
      )}

      {markerOnly && card && card.reason !== "good-move" && (
        <div className="rounded-xl border border-border bg-card p-3 text-xs text-muted-foreground">
          <CoachTextWithCoords text={markerText} nodeId={card.nodeId} />
          <div className="mt-2 flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={busy || !card.evidence}
              onClick={() => void revealCard(card.nodeId)}
            >
              {t("coach:show-answer", undefined, "Show Answer")}
            </Button>
            <Button size="sm" variant="ghost" onClick={dismiss}>
              {t("coach:ignore", undefined, "Ignore")}
            </Button>
            {markerPending && <Loader2 className="ml-auto h-3.5 w-3.5 animate-spin self-center" />}
          </div>
        </div>
      )}

      {card && !markerOnly && (
        <div className={cn("shrink-0 rounded-xl border bg-card p-3 space-y-2 min-w-0 overflow-x-hidden", toneStyle.border)}>
          {(() => {
            const intent = card.evidence?.consequences?.intent ?? null;
            const intentLabel =
              intent?.id === "save_or_capture"
                ? t("coach:intent-save-capture", undefined, "Save / Capture")
                : intent?.id === "life_and_weak_groups"
                  ? t("coach:intent-life-weak", undefined, "Life / Weak Group")
                  : intent?.id === "connect_or_cut"
                    ? t("coach:intent-connect-cut", undefined, "Connect / Cut")
                    : intent?.id === "territory"
                      ? t("coach:intent-territory", undefined, "Territory")
                      : null;
            const heatmapDelta = card.evidence?.ownership_delta ?? null;
            const fullHeatmapPayload =
              heatmapDelta && heatmapDelta.length > 0
                ? {
                    delta: heatmapDelta,
                    before: card.evidence?.ownership_before ?? null,
                    after: card.evidence?.ownership_after ?? null,
                    best: card.evidence?.ownership_best ?? null,
                    vsBest: card.evidence?.ownership_vs_best ?? null,
                    focusRegion: null,
                  }
                : null;
            const isOpponentMove = card.evidence?.moment.by === "opponent";
            const studentDelta = lost != null ? (isOpponentMove ? lost : -lost) : null;
            const deltaText =
              studentDelta == null
                ? null
                : studentDelta > 0
                  ? `+${studentDelta.toFixed(1)}`
                  : studentDelta < 0
                    ? `-${Math.abs(studentDelta).toFixed(1)}`
                    : "0.0";
            const toneTextColor =
              tone === "praise"
                ? "text-emerald-700 dark:text-emerald-300"
                : tone === "threat"
                  ? "text-amber-700 dark:text-amber-300"
                  : tone === "opportunity"
                    ? "text-sky-700 dark:text-sky-300"
                    : "text-rose-700 dark:text-rose-300";
            const hasHeader = Boolean(ToneIcon || intentLabel || deltaText);
            if (!hasHeader) return null;
            const handleIntentEnter = () => {
              if (!intent) return;
              if (intent.id === "territory") {
                if (fullHeatmapPayload) previewLossHeatmap(card.nodeId, fullHeatmapPayload);
                else if (intent.stones?.length) {
                  setShapeHighlight({
                    nodeId: card.nodeId,
                    playedStones: intent.stones,
                    recommendedStones: [],
                    isBadPlayed: false,
                  });
                }
                return;
              }
              if (intent.stones?.length) {
                setUnsettledHighlight({
                  nodeId: card.nodeId,
                  stones: intent.stones,
                  isStudent: intent.id === "save_or_capture" || !isOpponentMove,
                });
              }
            };
            const handleIntentLeave = () => {
              if (intent?.id === "territory") {
                previewLossHeatmap(card.nodeId, null);
                setShapeHighlight(null);
              } else {
                setUnsettledHighlight(null);
              }
            };
            return (
              <div className="flex items-center justify-between gap-2 border-b border-border/50 pb-1.5 text-[11px]">
                <div className="flex min-w-0 items-center gap-1.5">
                  {ToneIcon && (
                    <span className={cn("inline-flex shrink-0 items-center gap-1 font-semibold", toneTextColor)}>
                      <ToneIcon className="h-3.5 w-3.5" />
                      {tone === "praise"
                        ? t("coach:tone-praise", undefined, "Good Move")
                        : tone === "threat"
                          ? t("coach:tone-threat", undefined, "Opponent Threat")
                          : tone === "opportunity"
                            ? t("coach:tone-opportunity", undefined, "Opponent Mistake")
                            : t("coach:tone-blunder", undefined, "Mistake")}
                    </span>
                  )}
                  {ToneIcon && intentLabel && <span className="text-muted-foreground/50">·</span>}
                  {intentLabel && (
                    <span
                      onMouseEnter={handleIntentEnter}
                      onMouseLeave={handleIntentLeave}
                      className={cn(
                        "truncate font-medium text-foreground/90 transition-colors",
                        (intent?.stones?.length || (intent?.id === "territory" && fullHeatmapPayload)) &&
                          "cursor-pointer underline decoration-dotted decoration-muted-foreground/60 underline-offset-4 hover:text-primary hover:decoration-primary"
                      )}
                    >
                      {intentLabel}
                    </span>
                  )}
                  {tone !== "praise" && intent && intent.id !== "territory" && (
                    <button
                      type="button"
                      onClick={() => useCoachStore.getState().openPracticeStudio({ tab: "bank", intent: intent.id })}
                      className="shrink-0 text-[10px] text-muted-foreground hover:text-primary transition-colors"
                      title={`打开「${intentLabel}」专项题库`}
                    >
                      练同类题 →
                    </button>
                  )}
                </div>
                {deltaText && studentDelta != null && (
                  <button
                    type="button"
                    onMouseEnter={() => fullHeatmapPayload && previewLossHeatmap(card.nodeId, fullHeatmapPayload)}
                    onMouseLeave={() => fullHeatmapPayload && previewLossHeatmap(card.nodeId, null)}
                    onClick={() => fullHeatmapPayload && toggleLossHeatmap(card.nodeId, fullHeatmapPayload)}
                    className={cn(
                      "shrink-0 font-semibold tabular-nums transition-colors",
                      studentDelta >= 0
                        ? "text-emerald-700 dark:text-emerald-300"
                        : "text-rose-700 dark:text-rose-300",
                      fullHeatmapPayload &&
                        "cursor-pointer underline decoration-dotted decoration-current/50 underline-offset-4 hover:opacity-80"
                    )}
                  >
                    {t("coach:points-badge", { delta: deltaText }, "{delta} pts")}
                  </button>
                )}
              </div>
            );
          })()}
          <div className="text-sm leading-relaxed text-foreground">
            {card.say ? (
              <>
                <CoachTextWithCoords text={card.say} nodeId={card.nodeId} />
                {card.streaming && (
                  <ThinkingDots label={activityLabel} className="mt-1.5 text-xs text-amber-700 dark:text-amber-300" />
                )}
              </>
            ) : busy || card.streaming ? (
              <ThinkingDots label={activityLabel} className="text-xs text-amber-700 dark:text-amber-300" />
            ) : (
              ""
            )}
          </div>

          {card.question && (
            <div className="text-[10px] text-muted-foreground">
              {t("coach:question-prefix", undefined, "Q: ")}
              <CoachTextWithCoords text={card.question} nodeId={card.nodeId} />
            </div>
          )}
          {(card.chat || []).length > 0 && (
            <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-lg border border-border/60 bg-secondary/30 p-2">
              <div className="flex items-center justify-between px-0.5 text-[10px] font-medium text-muted-foreground">
                <span>{t("coach:move-chat-history", undefined, "Move Q&A History")}</span>
                <span className="tabular-nums">
                  {t("coach:count-items", { count: (card.chat || []).length }, "{count} items")}
                </span>
              </div>
              {(card.chat || []).map((turn, idx) => (
                <div
                  key={`${idx}-${turn.role}-${turn.text.slice(0, 16)}`}
                  className={cn(
                    "rounded-md px-1.5 py-1 text-[11px] leading-relaxed",
                    turn.role === "user" ? "bg-secondary/60 text-foreground/85" : "bg-card/70 text-foreground/90"
                  )}
                >
                  <span className={cn("font-medium", turn.role === "user" ? "text-muted-foreground" : "text-primary")}>
                    {turn.role === "user"
                      ? t("coach:chat-role-user", undefined, "You: ")
                      : t("coach:chat-role-coach", undefined, "Coach: ")}
                  </span>
                  <CoachTextWithCoords text={turn.text} nodeId={card.nodeId} />
                </div>
              ))}
            </div>
          )}

          {continuationAvailable && (() => {
            const contPlan = card.evidence?.continuation ?? card.evidence?.best ?? null;
            const contPv = contPlan?.pv ?? [];
            const nextPlayer: "B" | "W" = card.evidence?.moment.player === "B" ? "W" : "B";
            const showingContPv = Boolean(
              boardPvOverride &&
                boardPvOverride.kind === "continuation" &&
                (boardPvOverride.nodeId === null || boardPvOverride.nodeId === card.nodeId)
            );
            return (
              <div className="space-y-1.5 border-t border-border/60 pt-2 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    className="min-w-0 flex-1 basis-[130px] justify-start text-[11px]"
                    disabled={card.followUpLoading}
                    onClick={() => void explainContinuation(card.nodeId)}
                    title={t(
                      "coach:explain-continuation-title",
                      undefined,
                      "Generate follow-up commentary and highlight the sequence on the board"
                    )}
                  >
                    {card.followUpLoading ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="truncate">
                      {card.followUpLoading ? t("coach:analyzing-short", undefined, "Analyzing…") : continuationLabel}
                    </span>
                  </Button>

                  {contPv.length > 0 && (
                    <Button
                      size="sm"
                      variant={showingContPv ? "default" : "outline"}
                      className="shrink-0 px-2 text-[11px]"
                      onClick={() => {
                        if (showingContPv) {
                          clearBoardPv();
                        } else {
                          showBoardPv({
                            nodeId: card.nodeId,
                            pv: contPv,
                            startPlayer: nextPlayer,
                            kind: "continuation",
                            label: t(
                              "coach:continuation-pv-label",
                              {
                                color:
                                  nextPlayer === "B"
                                    ? t("coach:color-black", undefined, "Black")
                                    : t("coach:color-white", undefined, "White"),
                              },
                              "{color}'s follow-up sequence"
                            ),
                          });
                        }
                      }}
                      title={
                        showingContPv
                          ? t("coach:hide-pv-title", undefined, "Hide follow-up sequence on board")
                          : t("coach:show-pv-title", undefined, "Overlay follow-up sequence on board")
                      }
                    >
                      {showingContPv ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      <span>
                        {showingContPv
                          ? t("coach:hide-pv", undefined, "Hide PV")
                          : t("coach:show-pv", undefined, "Show PV")}
                      </span>
                    </Button>
                  )}

                  {contPlan?.move && (() => {
                    const demoLabel =
                      card.tone === "threat"
                        ? t("coach:demo-btn-threat", undefined, "See threat")
                        : card.tone === "opportunity"
                          ? t("coach:demo-btn-opportunity", undefined, "See punish")
                          : card.tone === "blunder"
                            ? t("coach:demo-btn-blunder", undefined, "Demo line")
                            : t("coach:demo-btn-default", undefined, "Step demo");
                    return (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 gap-1 px-2 text-[11px]"
                        onClick={() => void useCoachStore.getState().startDemo(contPlan.move, card.nodeId)}
                        title={t("coach:demo-continuation-title", undefined, "Step-by-step demo of the follow-up sequence")}
                      >
                        <Clapperboard className="h-3.5 w-3.5" />
                        <span>{demoLabel}</span>
                      </Button>
                    );
                  })()}
                </div>

                {showingContPv && contPv.length > 0 && (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-300">
                    <span className="truncate font-mono">
                      {t(
                        "coach:board-pv-banner",
                        { label: boardPvOverride?.label ?? "", pv: contPv.slice(0, 6).join(" → ") },
                        "On board — {label}: {pv}"
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={clearBoardPv}
                      className="shrink-0 text-amber-300/80 hover:text-amber-200 cursor-pointer"
                    >
                      {t("coach:hide-short", undefined, "Hide")}
                    </button>
                  </div>
                )}

                {card.followUpError && (
                  <div className="text-[10px] text-red-400">{card.followUpError}</div>
                )}
              </div>
            );
          })()}
          {card.ask && (
            <div className="text-xs text-primary/90">
              <CoachTextWithCoords text={card.ask} nodeId={card.nodeId} />
            </div>
          )}
          {guessMode && socratic?.nodeId === card.nodeId && (
            <div className="rounded-lg bg-cyan-500/10 px-2 py-1 text-[10px] text-cyan-300">
              {t("coach:guess-mode-banner", undefined, "Guess mode: click your preferred move on the board (Esc to exit)")}
            </div>
          )}

          {(() => {
            const regions = (card.evidence?.consequences?.territory_shift?.regions || []).slice(0, 2);
            const heatmapDelta = card.evidence?.ownership_delta ?? null;
            const hasHeatmap = Boolean(heatmapDelta && heatmapDelta.length > 0);
            const baseHeatmap = hasHeatmap
              ? {
                  delta: heatmapDelta as number[],
                  before: card.evidence?.ownership_before ?? null,
                  after: card.evidence?.ownership_after ?? null,
                  best: card.evidence?.ownership_best ?? null,
                  vsBest: card.evidence?.ownership_vs_best ?? null,
                  focusRegion: null,
                }
              : null;
            const heatmapOpen = Boolean(lossHeatmap?.pinned && lossHeatmap.nodeId === card.nodeId);

            const tactics = card.evidence?.tactics;
            const isOpponent = card.evidence?.moment.by === "opponent";
            const playedT = tactics?.played;
            const targetT = isOpponent ? tactics?.continuation : tactics?.recommended;
            const playedReal = playedT && playedT.shape !== "other" ? playedT : null;
            const targetReal = targetT && targetT.shape !== "other" ? targetT : null;
            const hasShape = Boolean(playedReal || targetReal);
            const isBadPlayed = playedReal?.shape === "empty_triangle" || playedReal?.shape === "self_atari";
            const sameShape = Boolean(playedReal && targetReal && playedReal.shape === targetReal.shape);
            const shapeLabel =
              playedReal && targetReal && !sameShape
                ? `${playedReal.shape_text} → ${targetReal.shape_text}`
                : (playedReal?.shape_text ?? targetReal?.shape_text ?? "");
            const shapeAskText =
              playedReal && targetReal && !sameShape
                ? t(
                    "coach:ask-shape-compare",
                    { played: playedReal.shape_text, recommended: targetReal.shape_text },
                    "Please explain in plain language the pros/cons and usage of {played} vs {recommended} here."
                  )
                : t(
                    "coach:ask-shape-single",
                    { shape: playedReal?.shape_text ?? targetReal?.shape_text ?? "" },
                    "Please explain in plain language what the {shape} shape means and when to use or avoid it."
                  );
            const playedStones = playedReal?.shape_stones ?? [];
            const targetStones = targetReal?.shape_stones ?? [];

            const topUnsettled = (card.evidence?.consequences?.unsettled_groups || [])[0] ?? null;
            const showBest = Boolean(card.bestMove && card.bestMove !== card.evidence?.moment.played);
            const traces = card.toolTrace || [];

            const hasAnyFact = regions.length > 0 || hasHeatmap || hasShape || Boolean(topUnsettled) || showBest || traces.length > 0;
            if (!hasAnyFact) return null;

            return (
              <div className="space-y-1.5 pt-0.5">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg bg-secondary/30 px-2.5 py-1.5 text-[11px]">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    {regions.length > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <span className="text-[10px] text-muted-foreground">
                          {t("coach:fact-territory", undefined, "Area")}
                        </span>
                        {regions.map((reg, idx) => {
                          const focusRegion =
                            reg.area && reg.quadrant ? { area: reg.area, quadrant: reg.quadrant } : null;
                          const regPayload = baseHeatmap ? { ...baseHeatmap, focusRegion } : null;
                          const regionPinned = Boolean(
                            lossHeatmap?.pinned &&
                              lossHeatmap.nodeId === card.nodeId &&
                              lossHeatmap.focusRegion?.area === focusRegion?.area &&
                              lossHeatmap.focusRegion?.quadrant === focusRegion?.quadrant &&
                              focusRegion !== null
                          );
                          return (
                            <span key={`${reg.region_text}-${reg.delta}`} className="inline-flex items-center gap-1">
                              {idx > 0 && <span className="text-muted-foreground/40">·</span>}
                              <button
                                type="button"
                                onMouseEnter={() => regPayload && previewLossHeatmap(card.nodeId, regPayload)}
                                onMouseLeave={() => regPayload && previewLossHeatmap(card.nodeId, null)}
                                onClick={() => regPayload && toggleLossHeatmap(card.nodeId, regPayload)}
                                className={cn(
                                  "font-medium tabular-nums transition-colors cursor-pointer underline decoration-dotted underline-offset-4",
                                  reg.delta < 0
                                    ? "text-rose-700 decoration-rose-500/50 hover:text-rose-600 dark:text-rose-300"
                                    : "text-emerald-700 decoration-emerald-500/50 hover:text-emerald-600 dark:text-emerald-300",
                                  regionPinned && "decoration-solid font-semibold"
                                )}
                              >
                                {reg.region_text} {reg.delta > 0 ? `+${reg.delta.toFixed(1)}` : reg.delta.toFixed(1)}
                              </button>
                            </span>
                          );
                        })}
                      </span>
                    )}

                    {hasShape && (
                      <span className="inline-flex items-center gap-1">
                        <span className="text-[10px] text-muted-foreground">
                          {t("coach:fact-shape", undefined, "Shape")}
                        </span>
                        <button
                          type="button"
                          onMouseEnter={() =>
                            (playedStones.length > 0 || targetStones.length > 0) &&
                            setShapeHighlight({
                              nodeId: card.nodeId,
                              playedStones,
                              recommendedStones: sameShape ? [] : targetStones,
                              isBadPlayed: Boolean(isBadPlayed),
                            })
                          }
                          onMouseLeave={() => setShapeHighlight(null)}
                          onClick={() => void askQuestion(shapeAskText)}
                          className={cn(
                            "font-medium transition-colors cursor-pointer underline decoration-dotted underline-offset-4",
                            isBadPlayed
                              ? "text-amber-700 decoration-amber-600/50 hover:text-amber-600 dark:text-amber-300"
                              : "text-foreground/90 decoration-muted-foreground/60 hover:text-primary hover:decoration-primary"
                          )}
                        >
                          {shapeLabel}
                        </button>
                      </span>
                    )}

                    {topUnsettled && (() => {
                      const studentColor = card.evidence?.student?.color;
                      const isStudentGroup = Boolean(studentColor && topUnsettled.color === studentColor);
                      const askText = isStudentGroup
                        ? t(
                            "coach:ask-unsettled-own",
                            { region: topUnsettled.region_text, anchor: topUnsettled.anchor },
                            "My group around {anchor} in the {region} looks unsettled—how should I stabilize or live with it?"
                          )
                        : t(
                            "coach:ask-unsettled-opp",
                            { region: topUnsettled.region_text, anchor: topUnsettled.anchor },
                            "The opponent's group around {anchor} in the {region} looks unsettled—how should I attack or pressure it?"
                          );
                      return (
                        <span className="inline-flex items-center gap-1">
                          <span className="text-[10px] text-muted-foreground">
                            {t("coach:fact-unsettled", undefined, "Unsettled")}
                          </span>
                          <button
                            type="button"
                            onMouseEnter={() =>
                              topUnsettled.stones?.length &&
                              setUnsettledHighlight({
                                nodeId: card.nodeId,
                                stones: topUnsettled.stones,
                                isStudent: isStudentGroup,
                              })
                            }
                            onMouseLeave={() => setUnsettledHighlight(null)}
                            onClick={() => void askQuestion(askText)}
                            className={cn(
                              "font-medium transition-colors cursor-pointer underline decoration-dotted underline-offset-4",
                              isStudentGroup
                                ? "text-amber-700 decoration-amber-600/50 hover:text-amber-600 dark:text-amber-300"
                                : "text-sky-700 decoration-sky-600/50 hover:text-sky-600 dark:text-sky-300"
                            )}
                          >
                            {topUnsettled.anchor}
                          </button>
                        </span>
                      );
                    })()}

                    {showBest && card.bestMove && (
                      <span className="inline-flex items-center gap-0.5">
                        <span className="text-[10px] text-muted-foreground">
                          {t("coach:best-label", undefined, "Best")}
                        </span>
                        <CoordChip coord={card.bestMove} nodeId={card.nodeId} className="mx-0 border-0 bg-transparent px-0.5" />
                      </span>
                    )}
                  </div>

                  {baseHeatmap && (
                    <button
                      type="button"
                      onClick={() => toggleLossHeatmap(card.nodeId, baseHeatmap)}
                      className={cn(
                        "shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition-colors cursor-pointer",
                        heatmapOpen
                          ? "border-primary/50 bg-primary/15 text-primary"
                          : "border-border/80 bg-background/70 text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {t("coach:heatmap-compare", undefined, "Before / After")}
                    </button>
                  )}
                </div>

                {traces.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-0.5 text-[10px] text-muted-foreground">
                    {traces.map((trace, idx) => {
                      const ok = trace.endsWith(":ok");
                      const m = trace.match(/^([a-z_]+)(?:\(([^)]+)\))?:(.+)$/);
                      const toolName = m?.[1] ?? "";
                      const arg = (m?.[2] ?? "").toUpperCase();
                      let label = trace;
                      if (toolName === "analyze_virtual_line") {
                        label = ok
                          ? t("coach:tool-verified", { move: arg }, "Verified {move}")
                          : t("coach:tool-failed", { move: arg }, "Could not verify {move}");
                      } else if (toolName === "inspect_move_tactics") {
                        label = ok
                          ? t("coach:tool-tactics-ok", { move: arg }, "Inspected {move}")
                          : t("coach:tool-failed", { move: arg }, "Could not verify {move}");
                      } else if (toolName === "show_variation_on_board") {
                        label = ok
                          ? t("coach:tool-demo-ok", { move: arg }, "Board demo: {move}")
                          : t("coach:tool-demo-failed", undefined, "Demo unavailable");
                      } else if (toolName === "get_game_summary") {
                        label = t("coach:tool-game-summary", undefined, "Game summary");
                      } else if (toolName === "get_student_profile") {
                        label = t("coach:tool-student-profile", undefined, "Student profile");
                      } else if (toolName === "propose_jump_to_move") {
                        label = t("coach:tool-jump-proposed", { move: arg }, "Move #{move}");
                      }
                      return (
                        <span key={`${trace}-${idx}`} className={cn(!ok && "text-amber-700 dark:text-amber-300")}>
                          {idx > 0 ? "· " : ""}
                          {label}
                        </span>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          {lossHeatmap?.pinned && lossHeatmap.nodeId === card.nodeId && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-secondary/40 px-2 py-1 text-[10px]">
              <div className="inline-flex flex-wrap items-center gap-0.5 rounded-md bg-background/70 p-0.5">
                {(
                  [
                    { id: "before" as const, label: t("coach:heatmap-before", undefined, "Before"), enabled: Boolean(lossHeatmap.before?.length) },
                    { id: "after" as const, label: t("coach:heatmap-after", undefined, "After"), enabled: Boolean(lossHeatmap.after?.length) },
                    { id: "delta" as const, label: t("coach:heatmap-delta", undefined, "Shift"), enabled: true },
                    ...(lossHeatmap.best?.length
                      ? [
                          { id: "best" as const, label: t("coach:heatmap-best", undefined, "If Best"), enabled: true },
                          { id: "vs_best" as const, label: t("coach:heatmap-vs-best", undefined, "vs Best"), enabled: Boolean(lossHeatmap.vsBest?.length) },
                        ]
                      : []),
                  ]
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={!item.enabled}
                    onMouseEnter={() => item.enabled && setLossHeatmapMode(item.id)}
                    onClick={() => setLossHeatmapMode(item.id)}
                    className={cn(
                      "rounded px-1.5 py-0.5 font-medium transition-colors",
                      lossHeatmap.mode === item.id
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground",
                      !item.enabled && "cursor-not-allowed opacity-40"
                    )}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 text-muted-foreground">
                {(lossHeatmap.mode === "delta" || lossHeatmap.mode === "vs_best") && (
                  <>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-xs bg-red-500/70" />
                      {t("coach:heatmap-loss", undefined, "Lost")}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-xs bg-emerald-500/70" />
                      {t("coach:heatmap-gain", undefined, "Gained")}
                    </span>
                  </>
                )}
                <button
                  type="button"
                  onClick={clearLossHeatmap}
                  className="rounded px-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                  aria-label={t("ui:close", undefined, "Close")}
                >
                  ×
                </button>
              </div>
            </div>
          )}

          {card.proposedJumps && card.proposedJumps.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {card.proposedJumps.map((jump) => (
                <button
                  key={`${jump.node_id}-${jump.move_number}`}
                  type="button"
                  onClick={() => void navigateBoard({ action: "node", node_id: jump.node_id })}
                  className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 px-2 py-1 text-[11px] font-medium text-primary transition-colors hover:bg-primary/20"
                >
                  <span>
                    {t(
                      "coach:tool-jump-button",
                      { move: jump.move_number, coord: jump.move ? ` ${jump.move}` : "" },
                      "Jump to move #{move}{coord}"
                    )}
                  </span>
                  {jump.reason && (
                    <span className="text-[10px] font-normal text-muted-foreground">· {jump.reason}</span>
                  )}
                </button>
              ))}
            </div>
          )}

          {card.refs.length > 0 && (
            <div className="text-[10px] text-muted-foreground">
              {t("coach:refs-prefix", undefined, "Refs: ")}
              <CoachTextWithCoords text={card.refs.join(" ")} nodeId={card.nodeId} />
            </div>
          )}
          {card.error && (
            <div className="flex items-center gap-1 text-[11px] text-red-400">
              <AlertCircle className="h-3 w-3" /> {card.error}
            </div>
          )}

          {socratic && socratic.nodeId === card.nodeId && socratic.phase !== "rewind" && (
            <div className="flex flex-wrap gap-1.5 border-t border-border pt-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => socraticHint(card.nodeId)}
                disabled={busy || socratic.hintsUsed > 2}
              >
                <Lightbulb className="h-3.5 w-3.5" />
                {t("coach:socratic-hint", { used: socratic.hintsUsed, total: 2 }, "Hint ({used}/{total})")}
              </Button>
              <Button size="sm" variant="outline" onClick={() => void socraticReveal(card.nodeId)} disabled={busy}>
                <MessageCircleQuestion className="h-3.5 w-3.5" />
                {t("coach:show-answer", undefined, "Show Answer")}
              </Button>
              <Button size="sm" variant="ghost" onClick={exitGuess} disabled={!guessMode}>
                {t("coach:exit-guess", undefined, "Exit Guess")}
              </Button>
            </div>
          )}
          {socratic && socratic.nodeId === card.nodeId && socratic.phase === "rewind" && (
            <div className="flex flex-wrap gap-1.5 border-t border-border pt-2">
              <Button size="sm" variant="default" onClick={() => socraticRewind(card.nodeId)}>
                <RotateCcw className="h-3.5 w-3.5" />
                {t("coach:replay-this-move", undefined, "Replay This Move")}
              </Button>
            </div>
          )}

          <div className="flex flex-wrap gap-1.5 pt-1">
            {(() => {
              const isNextPlayerCard =
                card.reason === "threat" || card.reason === "asked-point" || card.reason === "why-move";
              const parentNodeId =
                (!isNextPlayerCard && card.nodeId
                  ? moveTree?.nodes?.find((n) => n.id === card.nodeId)?.parent_id
                  : null) ?? null;
              const demoNodeId = parentNodeId ?? card.nodeId;
              return (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    void useCoachStore
                      .getState()
                      .startDemo(card.bestMove || undefined, demoNodeId, parentNodeId ? card.nodeId : null)
                  }
                >
                  <Clapperboard className="h-3.5 w-3.5" />
                  {parentNodeId
                    ? t("coach:demo-correct-play", undefined, "Demo Correct Play")
                    : t("coach:demo-variation", undefined, "Demo this variation")}
                </Button>
              );
            })()}
            {card.pv.length > 0 && (
              <Button
                size="sm"
                variant="secondary"
                disabled={busy || !card.evidence}
                onClick={() => void revealCard(card.nodeId)}
              >
                <MessageCircleQuestion className="h-3.5 w-3.5" />
                {t("coach:why-better", undefined, "Why Better")}
              </Button>
            )}
            {canOfferPlay && nextPlayableMove && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => setPendingMove(pendingMove === nextPlayableMove ? null : nextPlayableMove)}
              >
                <Play className="h-3.5 w-3.5" />
                {t("coach:play-for-me", undefined, "Play for Me")}
              </Button>
            )}
            {threatAvailable && (
              <Button size="sm" variant="outline" onClick={() => void askThreat(card.nodeId)}>
                <ShieldQuestion className="h-3.5 w-3.5" />
                {t("coach:whats-the-threat", undefined, "What's the Threat?")}
              </Button>
            )}
            {voiceEnabled && (
              <Button
                size="sm"
                variant={speaking ? "default" : "outline"}
                onClick={() => (speaking ? void stopSpeech() : void speakCard())}
                disabled={!card.say}
                title={
                  speaking
                    ? t("coach:stop-speaking-title", undefined, "Stop reading aloud")
                    : t("coach:speak-card-title", undefined, "Read this aloud")
                }
              >
                {speaking ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                {speaking
                  ? t("coach:stop-speaking", undefined, "Stop")
                  : t("coach:speak-card", undefined, "Speak")}
              </Button>
            )}
          </div>
        </div>
      )}
      {recentCards.length > 0 && (
        <div className="shrink-0 space-y-1.5">
          <div className="flex items-center justify-between px-0.5 text-[10px] font-semibold text-muted-foreground">
            <span>{t("coach:recent-reviews", undefined, "Recent Reviews")}</span>
            <span>{t("coach:count-items", { count: recentCards.length }, "{count} items")}</span>
          </div>
          {recentCards.map((item) => {
            const isCurrent = item.nodeId === currentNodeId;
            const summary =
              item.say ||
              item.ask ||
              (item.severity === "marker"
                ? t("coach:marker-summary-hint", undefined, "Marked — click to see why")
                : "");
            const toneLabel =
              item.tone === "praise"
                ? t("coach:tone-praise", undefined, "Good Move")
                : item.tone === "blunder"
                  ? t("coach:tone-blunder", undefined, "Mistake")
                  : item.tone === "threat"
                    ? t("coach:tone-threat", undefined, "Threat")
                    : item.tone === "opportunity"
                      ? t("coach:tone-opportunity", undefined, "Opportunity")
                      : t("coach:tone-neutral", undefined, "Review");
            const jumpToCard = () => {
              const liveNodes = moveTree?.nodes ?? [];
              const liveGraphPoints = useKaTrainStore.getState().graph?.points ?? [];
              const exists = Boolean(item.nodeId && liveNodes.some((n) => n.id === item.nodeId));
              const targetNodeId = exists
                ? item.nodeId
                : (liveGraphPoints.find((p) => p.move_number === item.moveNumber)?.node_id ??
                  liveNodes.find((n) => n.is_main_branch && n.depth === item.moveNumber)?.id ??
                  liveNodes.find((n) => n.depth === item.moveNumber)?.id ??
                  item.nodeId);
              if (!targetNodeId) return;
              void navigateBoard({ action: "node", node_id: targetNodeId }).then(() => {
                useCoachStore.getState().syncNode(targetNodeId);
              });
            };
            return (
              <button
                key={`${item.nodeId}-${item.id}`}
                type="button"
                onClick={jumpToCard}
                className="w-full cursor-pointer rounded-lg border border-border bg-secondary/20 px-2.5 py-2 text-left transition-colors hover:bg-accent/60"
              >
                <div className="flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                  <span className="font-medium text-foreground/90">
                    {t(
                      "coach:move-header",
                      {
                        move: item.moveNumber,
                        color:
                          item.player === "B"
                            ? t("coach:color-black", undefined, "Black")
                            : t("coach:color-white", undefined, "White"),
                      },
                      "Move {move} · {color}"
                    )}
                    {isCurrent ? ` · ${t("coach:current-board", undefined, "Current board")}` : ""}
                  </span>
                  <span className="shrink-0">
                    {item.pointsLost != null
                      ? t("coach:points-value", { points: item.pointsLost.toFixed(1) }, "{points} pts")
                      : toneLabel}
                  </span>
                </div>
                {summary && <div className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-foreground/80">{summary}</div>}
              </button>
            );
          })}
        </div>
      )}



      {pendingMove && (
        <div className="flex shrink-0 items-center justify-between gap-2 rounded-lg border border-primary/40 bg-primary/10 px-2.5 py-1.5 text-[11px]">
          <span>
            {t("coach:confirm-play-prefix", undefined, "Play at ")}
            <span className="font-mono font-semibold text-foreground">{pendingMove}</span>
            {t("coach:confirm-play-suffix", undefined, "?")}
          </span>
          <span className="flex gap-1">
            <Button size="sm" variant="default" className="h-6 px-2 text-[10px]" onClick={confirmPlay}>
              {t("coach:confirm-play", undefined, "Confirm Move")}
            </Button>
            <Button size="sm" variant="ghost" className="h-6 px-2 text-[10px]" onClick={() => setPendingMove(null)}>
              {t("coach:cancel", undefined, "Cancel")}
            </Button>
          </span>
        </div>
      )}

      <div className="relative mt-auto flex shrink-0 items-center pb-1 pl-6.5 pr-0.5 pt-0.5">
        <span className="pointer-events-none absolute left-0.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded-md border border-primary/30 bg-primary/10 text-[10px] font-semibold text-primary/90">
          @
        </span>
        <Input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submitQuestion();
            }
          }}
          placeholder={t("coach:ask-input-placeholder", undefined, "Ask coach… (can check variations with tools)")}
          className="h-8 text-xs"
          disabled={busy}
        />
        <Button size="icon-sm" variant="secondary" className="ml-1.5" onClick={submitQuestion} disabled={busy || !draft.trim()}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
        </Button>
      </div>
    </div>
  );
}