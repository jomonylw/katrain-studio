import { useEffect, useState } from "react";
import { Bot, ChevronDown, ChevronRight, GraduationCap, Loader2, Play, Sparkles, User } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  AI_HUMAN_RANK_STEPS,
  AI_RANK_STEPS,
  PRO_ERA_PRESETS,
  aiStrengthLabel,
  humanIndexToStrength,
  humanStrengthToIndex,
  indexToStrength,
  strengthToIndex,
} from "@/lib/aiStrength";
import { playerPayload, type PlayerRole } from "@/lib/playerTypes";
import { cn } from "@/lib/utils";
import { useCoachStore } from "@/stores/coachStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";
import type { PlayerInfo, StoneColor } from "@/types/katrain";

const AI_STRATEGIES = [
  "ai:default",
  "ai:scoreloss",
  "ai:simple",
  "ai:jigo",
  "ai:handicap",
  "ai:antimirror",
  "ai:policy",
  "ai:p:rank",
  "ai:p:weighted",
  "ai:p:pick",
  "ai:p:local",
  "ai:p:tenuki",
  "ai:p:influence",
  "ai:p:territory",
  "ai:human",
  "ai:pro",
];

export function PlayerCards() {
  const gameState = useKaTrainStore((s) => s.gameState);
  const engineStatus = useKaTrainStore((s) => s.engineStatus);
  const config = useKaTrainStore((s) => s.config);
  const rpc = useKaTrainStore((s) => s.rpc);
  const t = useKaTrainStore((s) => s.t);
  const [proYearDraft, setProYearDraft] = useState<number | null>(null);
  const aiAutoMove = useSettingsStore((s) => s.aiAutoMove);
  const setAiAutoMove = useSettingsStore((s) => s.setAiAutoMove);
  const coachEnabled = useSettingsStore((s) => s.coach.mode !== "off");
  const aiContinueShortcut = useSettingsStore((s) => s.coach.aiContinueShortcut);
  const coachHold = useCoachStore((s) => s.coachHold);
  const releaseCoachHold = useCoachStore((s) => s.releaseCoachHold);
  const [draftStrength, setDraftStrength] = useState<Record<StoneColor, number | null | undefined>>({ B: undefined, W: undefined });
  const [roleDraft, setRoleDraft] = useState<Record<StoneColor, PlayerRole | undefined>>({ B: undefined, W: undefined });
  const [lastAiSubtype, setLastAiSubtype] = useState<Record<StoneColor, string>>({
    B: "ai:default",
    W: "ai:default",
  });
  const [advancedOpen, setAdvancedOpen] = useState<Record<StoneColor, boolean>>({ B: false, W: false });

  // Drop a local draft only once the backend reports the same value. Clearing it
  // right after the RPC used to snap the thumb back to the far left because the
  // state snapshot had not arrived yet.
  useEffect(() => {
    setDraftStrength((prev) => {
      let next = prev;
      for (const color of ["B", "W"] as const) {
        if (prev[color] !== undefined && gameState?.players[color]?.ai_strength === prev[color]) {
          if (next === prev) next = { ...prev };
          next[color] = undefined;
        }
      }
      return next;
    });
  }, [gameState?.players.B?.ai_strength, gameState?.players.W?.ai_strength, draftStrength.B, draftStrength.W]);

  // Keep the role buttons instant while the backend round-trip is in flight.
  useEffect(() => {
    setRoleDraft((prev) => {
      let next = prev;
      for (const color of ["B", "W"] as const) {
        const player = gameState?.players[color];
        const actual: PlayerRole | undefined = player ? (player.is_ai ? "ai" : "human") : undefined;
        if (actual && prev[color] !== undefined && prev[color] === actual) {
          if (next === prev) next = { ...prev };
          next[color] = undefined;
        }
      }
      return next;
    });
  }, [gameState?.players.B?.is_ai, gameState?.players.W?.is_ai, roleDraft.B, roleDraft.W]);

  // Remember the last AI style per side so Human -> AI restores it instead of
  // falling back to KataGo every time.
  useEffect(() => {
    setLastAiSubtype((prev) => {
      let next = prev;
      for (const color of ["B", "W"] as const) {
        const player = gameState?.players[color];
        if (
          player?.is_ai &&
          player.player_subtype.startsWith("ai:") &&
          prev[color] !== player.player_subtype
        ) {
          if (next === prev) next = { ...prev };
          next[color] = player.player_subtype;
        }
      }
      return next;
    });
  }, [
    gameState?.players.B?.is_ai,
    gameState?.players.B?.player_subtype,
    gameState?.players.W?.is_ai,
    gameState?.players.W?.player_subtype,
  ]);

  if (!gameState) return null;

  /**
   * Switch a side to human / teaching.
   *
   * Note that "teaching" is a *human* sub-state, so it deliberately keeps player_type as
   * human. The previous implementation sent the literal "game:teaching" (the backend
   * constant is "game:teach"), which the backend stored without complaint while
   * `being_taught` stayed False — the button looked completely dead.
   */
  const setAiStrength = async (bw: StoneColor, strength: number | null): Promise<boolean> => {
    const fail = (message: string) =>
      useKaTrainStore.setState({ statusToast: { message, level: 3, ts: Date.now() } });
    try {
      const res = await rpc<{ error?: string }>("set_ai_strength", { player: bw, strength });
      if (res?.error) {
        fail(t("ui:setting-failed", { error: res.error }, `Failed: ${res.error}`));
        return false;
      }
      setLastAiSubtype((prev) => ({ ...prev, [bw]: strength === null ? "ai:default" : "ai:p:rank" }));
      return true;
    } catch (err) {
      fail(t("ui:setting-failed", { error: (err as Error).message }, `Failed: ${(err as Error).message}`));
      return false;
    }
  };

  const setPlayer = async (bw: StoneColor, kind: PlayerRole, aiSubtype = lastAiSubtype[bw]): Promise<boolean> => {
    const payload = playerPayload(kind, aiSubtype);
    const fail = (message: string) =>
      useKaTrainStore.setState({ statusToast: { message, level: 3, ts: Date.now() } });
    try {
      const res = await rpc<{ error?: string; allowed?: string[] }>("set_player", { player: bw, ...payload });
      if (res?.error) {
        fail(
          t(
            "ui:setting-failed",
            { error: `${res.error}${res.allowed ? ` (${res.allowed.join(", ")})` : ""}` },
            `Failed: ${res.error}`
          )
        );
        return false;
      }
      if (kind === "ai") setLastAiSubtype((prev) => ({ ...prev, [bw]: aiSubtype }));
      return true;
    } catch (err) {
      fail(t("ui:setting-failed", { error: (err as Error).message }, `Failed: ${(err as Error).message}`));
      return false;
    }
  };

  const switchRole = async (bw: StoneColor, role: PlayerRole) => {
    setRoleDraft((prev) => ({ ...prev, [bw]: role }));
    const ok = await setPlayer(bw, role);
    if (!ok) setRoleDraft((prev) => ({ ...prev, [bw]: undefined }));
  };

  const setAiStrategy = async (bw: StoneColor, strategy: string) => {
    const previous = lastAiSubtype[bw];
    setLastAiSubtype((prev) => ({ ...prev, [bw]: strategy }));
    if (strategy === "ai:default") {
      const ok = await setAiStrength(bw, null);
      if (!ok) setLastAiSubtype((prev) => ({ ...prev, [bw]: previous }));
      return;
    }
    const ok = await setPlayer(bw, "ai", strategy);
    if (!ok) setLastAiSubtype((prev) => ({ ...prev, [bw]: previous }));
  };

  const renderCard = (bw: StoneColor) => {
    const info: PlayerInfo = gameState.players[bw];
    const active = gameState.next_player === bw && !gameState.end_result;
    // Backend `prisoners[color]` counts captured stones OF `color`, so captures BY `bw` is `prisoners[opponent]`.
    const opp: StoneColor = bw === "B" ? "W" : "B";
    const captures = gameState.prisoners[opp] ?? 0;
    const shownRole: PlayerRole = roleDraft[bw] ?? (info.is_ai ? "ai" : "human");
    const shownAiSubtype = info.is_ai ? info.player_subtype : lastAiSubtype[bw];
    const shownStrength =
      draftStrength[bw] === undefined
        ? info.ai_strength ??
          (info.is_ai &&
          (info.player_subtype === "ai:p:rank" || info.player_subtype === "ai:human") &&
          info.calculated_rank != null
            ? 1 - info.calculated_rank
            : null)
        : draftStrength[bw];
    const shownIndex = shownAiSubtype === "ai:human" ? humanStrengthToIndex(shownStrength) : strengthToIndex(shownStrength);
    const isHumanSlider = shownRole === "ai" && shownAiSubtype === "ai:human";
    const isCalibratedSlider = shownRole === "ai" && shownAiSubtype === "ai:p:rank";
    const isStrongestMode = shownRole === "ai" && shownAiSubtype === "ai:default";
    const legacyTeaching = info.being_taught && shownRole === "human";

    const subtitle = shownRole === "ai"
      ? t(shownAiSubtype, undefined, shownAiSubtype.replace("ai:", ""))
      : t("player:human", undefined, "Human");

    const waiting = coachEnabled && coachHold.active && coachHold.phase === "waiting_user" && coachHold.player === bw;
    const isAiThinking =
      active &&
      !waiting &&
      !gameState.game_paused &&
      Boolean(info.is_ai) &&
      (engineStatus.status === "busy" || engineStatus.status === "starting" || engineStatus.queries_remaining > 0);

    return (
      <div
        key={bw}
        className={cn(
          "flex min-w-0 flex-1 flex-col rounded-xl border transition-all",
          isAiThinking
            ? "ai-thinking-card bg-amber-500/[0.06]"
            : waiting
              ? "overflow-hidden border-amber-500/70 bg-amber-500/8 shadow-xs ring-1 ring-amber-500/30"
              : active
                ? "overflow-hidden border-primary/70 bg-primary/8 shadow-xs ring-1 ring-primary/30"
                : "overflow-hidden border-border bg-card hover:bg-accent/50"
        )}
      >
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="flex w-full min-w-0 items-center gap-2.5 p-2.5 text-left cursor-pointer"
            >
            <span
              className={cn(
                "h-6 w-6 shrink-0 rounded-full border shadow-inner",
                bw === "B"
                  ? "bg-gradient-to-br from-slate-700 to-slate-950 border-white/15"
                  : "bg-gradient-to-br from-white to-slate-300 border-slate-400"
              )}
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-1">
                <span className="truncate text-xs font-semibold text-foreground">
                  {info.name ||
                    (bw === "B" ? t("ui:black", undefined, "Black") : t("ui:white", undefined, "White"))}
                </span>
                {info.rank_label && (
                  <Badge variant="default" className="shrink-0 tabular-nums">
                    {info.rank_label}
                  </Badge>
                )}
              </div>
              <div className="mt-0.5 flex items-center justify-between text-[11px] text-muted-foreground">
                <span className="flex items-center gap-1 truncate">
                  {shownRole === "ai" ? (
                    <Bot className="h-3 w-3 text-sky-400 shrink-0" />
                  ) : legacyTeaching ? (
                    <GraduationCap className="h-3 w-3 text-amber-400 shrink-0" />
                  ) : (
                    <User className="h-3 w-3 shrink-0" />
                  )}
                  <span className="truncate">{subtitle}</span>
                </span>
                <span
                  title={t("ui:captures-tooltip", { count: captures }, "Captures: {count}")}
                  className="tabular-nums font-medium"
                >
                  +{captures}
                </span>
              </div>
            </div>
          </button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-64 p-2.5 space-y-2">
          <div className="text-xs font-semibold px-1">
            {bw === "B" ? t("ui:black-player", undefined, "Black player") : t("ui:white-player", undefined, "White player")}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => void switchRole(bw, "human")}
              aria-pressed={shownRole === "human"}
              className={cn(
                "rounded-lg border px-2 py-1.5 text-xs cursor-pointer",
                shownRole === "human" ? "border-primary bg-primary/15 font-medium" : "border-border hover:bg-accent"
              )}
            >
              {t("player:human", undefined, "Human")}
            </button>
            <button
              type="button"
              onClick={() => void switchRole(bw, "ai")}
              aria-pressed={shownRole === "ai"}
              className={cn(
                "flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs cursor-pointer",
                shownRole === "ai" ? "border-primary bg-primary/15 font-medium" : "border-border hover:bg-accent"
              )}
            >
              <Bot className="h-3 w-3" />
              {t("player:ai", undefined, "AI")}
            </button>
          </div>
          <div className="text-[10px] leading-relaxed text-muted-foreground">
            {shownRole === "ai"
              ? t("ui:ai-role-hint", undefined, "AI game: adjust strength and style below.")
              : legacyTeaching
                ? t("ui:legacy-teaching-hint", undefined, "This game is still in legacy teaching mode; choose Human to leave it.")
                : t("ui:human-hint", undefined, "Normal game: bad moves are kept.")}
          </div>
          {shownRole === "ai" && (
            <>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground px-1 pt-1">
                {t("ui:ai-strength", undefined, "AI strength")}
              </div>
              {isHumanSlider ? (
                <div className="rounded-lg border border-border bg-secondary/25 p-2 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-muted-foreground">
                      {t("ai:human", undefined, "Human-like")}
                    </span>
                    <span className="text-[11px] font-medium">
                      {aiStrengthLabel(shownStrength ?? 15, t)}
                    </span>
                  </div>
                  <Slider
                    value={[shownIndex]}
                    min={0}
                    max={AI_HUMAN_RANK_STEPS.length - 1}
                    step={1}
                    onValueChange={([index]) => {
                      setDraftStrength((prev) => ({ ...prev, [bw]: humanIndexToStrength(index) }));
                    }}
                    onValueCommit={([index]) => {
                      const next = humanIndexToStrength(index);
                      void setAiStrength(bw, next).then((ok) => {
                        if (!ok) setDraftStrength((prev) => ({ ...prev, [bw]: undefined }));
                      });
                    }}
                    aria-label={t("ui:ai-strength", undefined, "AI strength")}
                  />
                  <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                    <span>{t(AI_HUMAN_RANK_STEPS[0].key, undefined, AI_HUMAN_RANK_STEPS[0].fallback)}</span>
                    <span>
                      {t(
                        AI_HUMAN_RANK_STEPS[AI_HUMAN_RANK_STEPS.length - 1].key,
                        undefined,
                        AI_HUMAN_RANK_STEPS[AI_HUMAN_RANK_STEPS.length - 1].fallback
                      )}
                    </span>
                  </div>
                  <div className="text-[10px] leading-relaxed text-muted-foreground">
                    {t(
                      "ui:ai-human-strength-hint",
                      undefined,
                      "Trained on real human games (20k–9d). The coach still uses full KataGo analysis."
                    )}
                  </div>
                </div>
              ) : isCalibratedSlider ? (
                <div className="rounded-lg border border-border bg-secondary/25 p-2 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-muted-foreground">
                      {t("ui:ai-calibrated", undefined, "Calibrated")}
                    </span>
                    <span className="text-[11px] font-medium">
                      {aiStrengthLabel(shownStrength !== null ? Math.max(-2, shownStrength) : 15, t)}
                    </span>
                  </div>
                  <Slider
                    value={[shownIndex]}
                    min={0}
                    max={AI_RANK_STEPS.length - 1}
                    step={1}
                    onValueChange={([index]) => {
                      setDraftStrength((prev) => ({ ...prev, [bw]: indexToStrength(index) }));
                    }}
                    onValueCommit={([index]) => {
                      const next = indexToStrength(index);
                      void setAiStrength(bw, next).then((ok) => {
                        if (!ok) setDraftStrength((prev) => ({ ...prev, [bw]: undefined }));
                      });
                    }}
                    aria-label={t("ui:ai-strength", undefined, "AI strength")}
                  />
                  <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                    <span>{t(AI_RANK_STEPS[0].key, undefined, AI_RANK_STEPS[0].fallback)}</span>
                    <span>
                      {t(
                        AI_RANK_STEPS[AI_RANK_STEPS.length - 1].key,
                        undefined,
                        AI_RANK_STEPS[AI_RANK_STEPS.length - 1].fallback
                      )}
                    </span>
                  </div>
                  <div className="text-[10px] leading-relaxed text-muted-foreground">
                    {t(
                      "ui:ai-strength-hint",
                      undefined,
                      "Approximate calibrated strength. The coach still uses full KataGo analysis."
                    )}
                  </div>
                </div>
              ) : isStrongestMode ? (
                <div className="rounded-lg border border-border bg-secondary/25 p-2 space-y-2">
                  <div className="text-[11px] font-medium">
                    {t("ui:ai-strongest", undefined, "Strongest (KataGo)")}
                  </div>
                  <div className="text-[10px] leading-relaxed text-muted-foreground">
                    {t(
                      "ui:ai-strongest-desc",
                      undefined,
                      "Full-strength KataGo engine without human-style weakening."
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void setAiStrategy(bw, "ai:human")}
                    className="w-full rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground cursor-pointer hover:bg-accent hover:text-foreground"
                  >
                    {t("ui:ai-use-human", undefined, "Switch to Human-like (20k–9d)")}
                  </button>
                </div>
              ) : shownAiSubtype === "ai:pro" ? (() => {
                const rawProYear = (config?.ai as Record<string, Record<string, unknown>> | undefined)?.["ai:pro"]?.pro_year;
                const activeYear = proYearDraft ?? (typeof rawProYear === "number" ? Math.round(rawProYear) : 1914);
                const selectEra = async (year: number) => {
                  setProYearDraft(year);
                  try {
                    const res = (await rpc("update_config", {
                      updates: { ai: { "ai:pro": { pro_year: year } } },
                      restart_engine: false,
                    })) as { config?: Record<string, unknown> } | undefined;
                    if (res?.config) {
                      useKaTrainStore.setState({ config: res.config as typeof config });
                    }
                  } finally {
                    setProYearDraft(null);
                  }
                };
                return (
                  <div className="rounded-lg border border-border bg-secondary/25 p-2 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium">{t("ai:pro", undefined, "Historical Pro")}</span>
                      <span className="tabular-nums text-muted-foreground">{activeYear}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      {PRO_ERA_PRESETS.map((era) => {
                        const isSelected = activeYear === era.year;
                        return (
                          <button
                            key={era.year}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => void selectEra(era.year)}
                            className={cn(
                              "rounded-md border px-2 py-1 text-[10.5px] font-medium transition-colors cursor-pointer",
                              isSelected
                                ? "border-primary bg-primary/15 text-foreground"
                                : "border-border text-muted-foreground hover:bg-accent hover:text-foreground"
                            )}
                          >
                            {t(era.key, undefined, era.fallback)}
                          </button>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() => void setAiStrategy(bw, "ai:human")}
                      className="w-full rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground cursor-pointer hover:bg-accent hover:text-foreground"
                    >
                      {t("ui:ai-use-rank", undefined, "Use calibrated rank")}
                    </button>
                  </div>
                );
              })() : (
                <div className="rounded-lg border border-border bg-secondary/25 p-2 space-y-2">
                  <div className="text-[11px] font-medium">
                    {t(
                      "ui:ai-current-style",
                      { name: t(shownAiSubtype, undefined, shownAiSubtype.replace("ai:", "")) },
                      `Current style: ${shownAiSubtype}`
                    )}
                  </div>
                  <div className="text-[10px] leading-relaxed text-muted-foreground">
                    {t(
                      "ui:ai-style-inactive",
                      undefined,
                      "This style defines the strength; the calibrated rank slider does not apply."
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void setAiStrategy(bw, "ai:p:rank")}
                    className="w-full rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground cursor-pointer hover:bg-accent hover:text-foreground"
                  >
                    {t("ui:ai-use-rank", undefined, "Use calibrated rank")}
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={() => setAdvancedOpen((prev) => ({ ...prev, [bw]: !prev[bw] }))}
                className="flex w-full items-center justify-between px-1 pt-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground cursor-pointer"
                aria-expanded={advancedOpen[bw]}
              >
                <span>{t("ui:ai-advanced-style", undefined, "Advanced AI style")}</span>
                {advancedOpen[bw] ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              </button>
              {advancedOpen[bw] && (
                <div className="max-h-44 overflow-y-auto grid grid-cols-2 gap-1 pr-0.5">
                  {AI_STRATEGIES.map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => void setAiStrategy(bw, st)}
                      className={cn(
                        "truncate rounded-md border px-2 py-1 text-left text-[11px] cursor-pointer",
                        shownRole === "ai" && shownAiSubtype === st
                          ? "border-primary bg-primary/15 text-primary font-medium"
                          : "border-border text-muted-foreground hover:bg-accent hover:text-foreground"
                      )}
                    >
                      {t(st, undefined, st.replace("ai:", ""))}
                    </button>
                  ))}
                </div>
              )}
              {coachEnabled && (
                <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-2">
                  <div className="min-w-0 leading-tight">
                    <div className="text-[11px] font-medium text-foreground">{t("ui:ai-auto-move", undefined, "Auto-play")}</div>
                    <div className="text-[10px] text-muted-foreground">
                      {aiAutoMove[bw]
                        ? t("ui:ai-auto-move-on", undefined, "Play right after coach")
                        : t("ui:ai-auto-move-off", undefined, "Wait for my confirmation")}
                    </div>
                  </div>
                  <Switch
                    checked={aiAutoMove[bw]}
                    onCheckedChange={(value) => void setAiAutoMove(bw, value)}
                    aria-label={t(
                      "ui:ai-auto-move-aria",
                      { player: bw === "B" ? t("ui:black", undefined, "Black") : t("ui:white", undefined, "White") },
                      `${bw === "B" ? "Black" : "White"} auto-play`
                    )}
                  />
                </div>
              )}
            </>
          )}
        </PopoverContent>
      </Popover>
    </div>
    );
  };

  const shortcutLabel =
    aiContinueShortcut === "space" ? "Space" : aiContinueShortcut === "ctrl_enter" ? "Ctrl+Enter" : "";
  const holdActive = coachEnabled && coachHold.active;
  const holdGenerating = holdActive && coachHold.phase === "generating";
  const holdWaiting = holdActive && coachHold.phase === "waiting_user";
  const holdColorLabel =
    coachHold.player === "B"
      ? t("coach:color-black", undefined, "Black")
      : t("coach:color-white", undefined, "White");

  return (
    <div className="space-y-1.5">
      <div className="flex gap-2">
        {renderCard("B")}
        {renderCard("W")}
      </div>

      {holdGenerating && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-2.5 py-1.5 text-[11px]">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={cn(
                "h-3 w-3 shrink-0 rounded-full border shadow-2xs",
                coachHold.player === "B" ? "border-white/20 bg-slate-900" : "border-slate-400/70 bg-white"
              )}
            />
            <Loader2 className="h-3 w-3 shrink-0 animate-spin text-primary" />
            <span className="truncate text-muted-foreground">
              {t(
                "ui:coach-explaining-side",
                { color: holdColorLabel },
                `Coach explaining · ${holdColorLabel} paused`
              )}
            </span>
          </div>
          <Button
            size="sm"
            variant="secondary"
            className="h-6 shrink-0 gap-1 border border-border px-2 text-[11px]"
            onClick={() => void releaseCoachHold("skip-generating", coachHold.nodeId)}
          >
            <Play className="h-3 w-3" />
            {t("ui:play-now", undefined, "Play now")}
          </Button>
        </div>
      )}

      {holdWaiting && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-primary/40 bg-card px-2.5 py-1.5 text-[11px] shadow-2xs">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={cn(
                "h-3 w-3 shrink-0 rounded-full border shadow-2xs",
                coachHold.player === "B" ? "border-white/20 bg-slate-900" : "border-slate-400/70 bg-white"
              )}
            />
            <Sparkles className="h-3 w-3 shrink-0 text-primary" />
            <span className="truncate font-medium text-foreground">
              {t(
                "ui:waiting-confirm-side",
                { color: holdColorLabel },
                `${holdColorLabel} waiting to continue`
              )}
            </span>
          </div>
          <Button
            size="sm"
            variant="default"
            disabled={coachHold.releasing}
            className="h-6 shrink-0 gap-1 px-2.5 text-[11px]"
            onClick={() => void releaseCoachHold("button", coachHold.nodeId)}
          >
            <Play className="h-3 w-3" />
            <span>{t("ui:continue-short", undefined, "Continue")}</span>
            {shortcutLabel && (
              <kbd className="ml-0.5 rounded bg-black/15 px-1 text-[9px] font-mono opacity-90">
                {shortcutLabel}
              </kbd>
            )}
          </Button>
        </div>
      )}
    </div>
  );
}
