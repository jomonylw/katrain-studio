import { useEffect, useState } from "react";
import { Bot, Clock, Cpu, GraduationCap, Palette, Settings, Share2, Sparkles, UserRound } from "lucide-react";

import { CoachSettings } from "@/components/coach/CoachSettings";
import { PersonaSettings } from "@/components/coach/PersonaSettings";
import { EVAL_PALETTE_COLORBLIND, EVAL_PALETTE_NORMAL } from "@/components/board/boardThemes";
import { BOARD_THEMES } from "@/components/board/boardThemes";
import { ArchiveBackupControls } from "@/components/modals/ArchiveBackupControls";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { LANGUAGE_NAMES } from "@/lib/i18n";
import type { MoveFeedbackMode } from "@/lib/moveFeedback";
import { cn } from "@/lib/utils";
import { useFeedbackStore } from "@/stores/feedbackStore";
import { type SettingsTabId, useKaTrainStore } from "@/stores/useKaTrainStore";
import type { BoardThemeId, KaTrainConfig } from "@/types/katrain";

const TABS: { id: SettingsTabId; labelKey: string; fallback: string; icon: React.ReactNode }[] = [
  { id: "general", labelKey: "ui:general", fallback: "General", icon: <Settings className="h-3.5 w-3.5" /> },
  { id: "engine", labelKey: "ui:engine-tab", fallback: "Engine", icon: <Cpu className="h-3.5 w-3.5" /> },
  { id: "ai", labelKey: "ui:ai-strategies", fallback: "AI Strategies", icon: <Bot className="h-3.5 w-3.5" /> },
  { id: "coach", labelKey: "ui:coach-tab", fallback: "AI Coach", icon: <Sparkles className="h-3.5 w-3.5" /> },
  { id: "persona", labelKey: "ui:coach-persona", fallback: "Coach Persona", icon: <UserRound className="h-3.5 w-3.5" /> },
  { id: "teacher", labelKey: "ui:teaching-tab", fallback: "Teaching", icon: <GraduationCap className="h-3.5 w-3.5" /> },
  { id: "timer", labelKey: "ui:timer-tab", fallback: "Timer", icon: <Clock className="h-3.5 w-3.5" /> },
  { id: "contribute", labelKey: "ui:contribute-tab", fallback: "Contribute", icon: <Share2 className="h-3.5 w-3.5" /> },
  { id: "appearance", labelKey: "ui:appearance", fallback: "Appearance", icon: <Palette className="h-3.5 w-3.5" /> },
];

export function SettingsDialog() {
  const activeModal = useKaTrainStore((s) => s.activeModal);
  const settingsTab = useKaTrainStore((s) => s.settingsTab);
  const openModal = useKaTrainStore((s) => s.openModal);
  const closeModal = useKaTrainStore((s) => s.closeModal);
  const feedbackMode = useFeedbackStore((s) => s.mode);
  const feedbackSound = useFeedbackStore((s) => s.soundEnabled);
  const setFeedbackMode = useFeedbackStore((s) => s.setMode);
  const setFeedbackSound = useFeedbackStore((s) => s.setSoundEnabled);
  const config = useKaTrainStore((s) => s.config);
  const theme = useKaTrainStore((s) => s.theme);
  const setTheme = useKaTrainStore((s) => s.setTheme);
  const boardTheme = useKaTrainStore((s) => s.boardTheme);
  const setBoardTheme = useKaTrainStore((s) => s.setBoardTheme);
  const setLanguage = useKaTrainStore((s) => s.setLanguage);
  const rpc = useKaTrainStore((s) => s.rpc);
  const t = useKaTrainStore((s) => s.t);

  const [draft, setDraft] = useState<KaTrainConfig>({});
  const [selectedAi, setSelectedAi] = useState("ai:scoreloss");

  useEffect(() => {
    if (activeModal === "settings") {
      setDraft(JSON.parse(JSON.stringify(config || {})));
    }
  }, [activeModal, config]);

  const setVal = (section: string, key: string, value: unknown) => {
    setDraft((prev) => ({
      ...prev,
      [section]: { ...(prev[section] || {}), [key]: value },
    }));
  };

  const setAiVal = (strategy: string, key: string, value: unknown) => {
    setDraft((prev) => ({
      ...prev,
      ai: {
        ...(prev.ai || {}),
        [strategy]: { ...((prev.ai?.[strategy] as Record<string, unknown>) || {}), [key]: value },
      },
    }));
  };

  const handleSave = async (restartEngine = false) => {
    await rpc("update_config", { updates: draft, restart_engine: restartEngine });
    closeModal();
  };

  const gen = draft.general || {};
  const eng = draft.engine || {};
  const timer = draft.timer || {};
  const trainer = draft.trainer || {};
  const contrib = draft.contribute || {};
  const aiMap = (draft.ai || {}) as Record<string, Record<string, unknown>>;
  const aiKeys = Object.keys(aiMap);

  return (
    <Dialog open={activeModal === "settings"} onOpenChange={(o) => !o && closeModal()}>
      <DialogContent className="max-w-3xl h-[580px] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="px-5 py-3.5">
          <DialogTitle>{t("ui:settings", undefined, "Settings")}</DialogTitle>
        </DialogHeader>

        <div className="flex flex-1 min-h-0">
          {/* Left Navigation */}
          <nav className="w-44 shrink-0 border-r border-border bg-secondary/25 p-2 space-y-1">
            {TABS.map((tb) => (
              <button
                key={tb.id}
                type="button"
                onClick={() => openModal("settings", tb.id)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs transition cursor-pointer",
                  settingsTab === tb.id
                    ? "bg-primary text-primary-foreground font-semibold"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground"
                )}
              >
                {tb.icon}
                <span>{t(tb.labelKey, undefined, tb.fallback)}</span>
              </button>
            ))}
          </nav>

          {/* Right Form Content */}
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {settingsTab === "general" && (
              <div className="space-y-3">
                <Field label={t("menu:lang", undefined, "Language")}>
                  <Select
                    value={String(gen.lang || "en")}
                    onValueChange={(lang) => {
                      setVal("general", "lang", lang);
                      // Apply immediately so the whole UI switches without saving.
                      void setLanguage(lang);
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {LANGUAGE_NAMES.map((l) => (
                        <SelectItem key={l.code} value={l.code}>
                          {l.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label={t("ui:sgf-load-dir", undefined, "SGF load directory")}>
                  <Input value={String(gen.sgf_load || "")} onChange={(e) => setVal("general", "sgf_load", e.target.value)} />
                </Field>
                <Field label={t("ui:sgf-save-dir", undefined, "SGF save directory")}>
                  <Input value={String(gen.sgf_save || "")} onChange={(e) => setVal("general", "sgf_save", e.target.value)} />
                </Field>
                <Field label={t("general:anim_pv_time", undefined, "Time between moves when animating a sequence")}>
                  <Input
                    type="number"
                    step="0.1"
                    value={String(gen.anim_pv_time ?? 0.5)}
                    onChange={(e) => setVal("general", "anim_pv_time", parseFloat(e.target.value) || 0.5)}
                  />
                </Field>
                <ToggleRow
                  label={t("load sgf fast analysis", undefined, "Use fast analysis")}
                  checked={Boolean(gen.load_fast_analysis)}
                  onChange={(v) => setVal("general", "load_fast_analysis", v)}
                />
                <ToggleRow
                  label={t("load sgf rewind", undefined, "Rewind to start")}
                  checked={Boolean(gen.load_sgf_rewind)}
                  onChange={(v) => setVal("general", "load_sgf_rewind", v)}
                />
                <div className="rounded-xl border border-border bg-secondary/20 p-3 space-y-2.5">
                  <Field label={t("ui:feedback-mode-label", undefined, "Instant Move Feedback")}>
                    <Select
                      value={feedbackMode}
                      onValueChange={(v) => setFeedbackMode(v as MoveFeedbackMode)}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="off">
                          {t("ui:feedback-mode-off", undefined, "Quiet (Off)")}
                        </SelectItem>
                        <SelectItem value="positive">
                          {t("ui:feedback-mode-positive", undefined, "Joyful (Praise Only)")}
                        </SelectItem>
                        <SelectItem value="coach">
                          {t("ui:feedback-mode-coach", undefined, "Coach (Good & Blunder)")}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <ToggleRow
                    label={t("ui:feedback-sound-label", undefined, "Feedback chimes")}
                    checked={feedbackSound}
                    onChange={setFeedbackSound}
                  />
                </div>
                <ArchiveBackupControls variant="card" />
              </div>
            )}

            {settingsTab === "engine" && (
              <div className="space-y-3">
                <Field label={t("ui:backend-mode", undefined, "Backend mode")}>
                  <Select value={String(eng.backend || "local")} onValueChange={(v) => setVal("engine", "backend", v)}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="local">{t("ui:local-katago", undefined, "Local KataGo")}</SelectItem>
                      <SelectItem value="remote">{t("ui:remote-engine", undefined, "Remote WebSocket engine")}</SelectItem>
                      <SelectItem value="custom">{t("ui:custom-command", undefined, "Custom command")}</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label={t("ui:katago-path", undefined, "KataGo executable path")}>
                  <Input value={String(eng.katago || "")} onChange={(e) => setVal("engine", "katago", e.target.value)} placeholder="Auto-detect from PATH or bundled" />
                </Field>
                <Field label={t("ui:model-path", undefined, "Model path (.bin.gz)")}>
                  <Input value={String(eng.model || "")} onChange={(e) => setVal("engine", "model", e.target.value)} />
                </Field>
                <Field label={t("ui:humanlike-model-path", undefined, "Human-like model path (optional)")}>
                  <Input value={String(eng.humanlike_model || "")} onChange={(e) => setVal("engine", "humanlike_model", e.target.value)} />
                </Field>
                <Field label={t("ui:analysis-config", undefined, "Analysis config (.cfg)")}>
                  <Input value={String(eng.config || "")} onChange={(e) => setVal("engine", "config", e.target.value)} />
                </Field>
                <Field label={t("ui:remote-url", undefined, "Remote URL (ws:// or wss://)")}>
                  <Input value={String(eng.remote_url || "")} onChange={(e) => setVal("engine", "remote_url", e.target.value)} />
                </Field>
                <div className="grid grid-cols-3 gap-3">
                  <Field label={t("ui:max-visits", undefined, "Max visits")}>
                    <Input type="number" value={String(eng.max_visits ?? 500)} onChange={(e) => setVal("engine", "max_visits", parseInt(e.target.value, 10) || 500)} />
                  </Field>
                  <Field label={t("ui:fast-visits", undefined, "Fast visits")}>
                    <Input type="number" value={String(eng.fast_visits ?? 25)} onChange={(e) => setVal("engine", "fast_visits", parseInt(e.target.value, 10) || 25)} />
                  </Field>
                  <Field label={t("ui:max-time", undefined, "Max time (s)")}>
                    <Input type="number" step="0.5" value={String(eng.max_time ?? 8.0)} onChange={(e) => setVal("engine", "max_time", parseFloat(e.target.value) || 8)} />
                  </Field>
                </div>
              </div>
            )}


            {settingsTab === "ai" && (
              <div className="space-y-3">
                <div className="rounded-lg border border-border bg-secondary/25 px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
                  {t("ui:ai-advanced-hint", undefined, "Most users should choose AI strength in the player card or New Game dialog. This page is for advanced strategy parameters.")}
                </div>
                <Field label={t("ui:select-ai-strategy", undefined, "Select AI strategy")}>
                  <Select value={selectedAi} onValueChange={setSelectedAi}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {aiKeys.map((k) => (
                        <SelectItem key={k} value={k}>
                          {k}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <div className="rounded-xl border border-border bg-secondary/25 p-3 space-y-2.5">
                  {Object.entries(aiMap[selectedAi] || {}).length === 0 ? (
                    <div className="text-xs text-muted-foreground">
                      {t("ui:no-parameters", { name: selectedAi }, `No configurable parameters for ${selectedAi}.`)}
                    </div>
                  ) : (
                    Object.entries(aiMap[selectedAi] || {}).map(([k, v]) => (
                      <Field key={k} label={k}>
                        {typeof v === "boolean" ? (
                          <Switch checked={v} onCheckedChange={(nv) => setAiVal(selectedAi, k, nv)} />
                        ) : (
                          <Input
                            type="number"
                            step="0.05"
                            value={String(v)}
                            onChange={(e) => setAiVal(selectedAi, k, parseFloat(e.target.value) || 0)}
                          />
                        )}
                      </Field>
                    ))
                  )}
                </div>
              </div>
            )}

            {settingsTab === "teacher" && (() => {
              const colorblind = String(trainer.theme || "theme:normal") === "theme:red-green-colourblind";
              const palette = colorblind ? EVAL_PALETTE_COLORBLIND : EVAL_PALETTE_NORMAL;
              const defaultThresholds = [12, 6, 3, 1.5, 0.5, 0];
              const defaultShowDots = [true, true, true, true, true, true];
              const defaultSaveFeedback = [true, true, true, true, false, false];
              const defaultUndoPrompts = [1, 1, 0.5, 0, 0, 0];
              const evalThresholds = (Array.isArray(trainer.eval_thresholds) ? trainer.eval_thresholds : defaultThresholds) as number[];
              const showDots = (Array.isArray(trainer.show_dots) ? trainer.show_dots : defaultShowDots) as boolean[];
              const saveFeedback = (Array.isArray(trainer.save_feedback) ? trainer.save_feedback : defaultSaveFeedback) as boolean[];
              const undoPrompts = (Array.isArray(trainer.num_undo_prompts) ? trainer.num_undo_prompts : defaultUndoPrompts) as number[];
              const gradeLabels = [
                { name: t("ui:grade-catastrophic", undefined, "Blunder++"), desc: t("ui:grade-catastrophic-desc", undefined, "Severe loss") },
                { name: t("ui:grade-blunder", undefined, "Blunder"), desc: t("ui:grade-blunder-desc", undefined, "Major mistake") },
                { name: t("ui:grade-mistake", undefined, "Mistake"), desc: t("ui:grade-mistake-desc", undefined, "Moderate loss") },
                { name: t("ui:grade-inaccuracy", undefined, "Inaccuracy"), desc: t("ui:grade-inaccuracy-desc", undefined, "Slight loss") },
                { name: t("ui:grade-minor", undefined, "Minor"), desc: t("ui:grade-minor-desc", undefined, "Tiny gap") },
                { name: t("ui:grade-good", undefined, "Good"), desc: t("ui:grade-good-desc", undefined, "Near best") },
              ];

              const updateArrayVal = <T,>(key: string, base: T[], idx: number, val: T) => {
                const next = [...base];
                next[idx] = val;
                setVal("trainer", key, next);
              };

              return (
                <div className="space-y-4">
                  {/* 6-level evaluation dot palette, meaning & settings */}
                  <div className="rounded-xl border border-border bg-secondary/20 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-foreground">
                          {t("ui:eval-dots-title", undefined, "Evaluation Dot Colors & Thresholds")}
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          {t("ui:eval-dots-desc", undefined, "Color shows points lost; dot size reflects whether the opponent punished it")}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2 text-[10px]"
                        onClick={() => {
                          setVal("trainer", "eval_thresholds", defaultThresholds);
                          setVal("trainer", "show_dots", defaultShowDots);
                          setVal("trainer", "save_feedback", defaultSaveFeedback);
                          setVal("trainer", "num_undo_prompts", defaultUndoPrompts);
                        }}
                      >
                        {t("ui:reset-defaults", undefined, "Reset defaults")}
                      </Button>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-[11px]">
                        <thead>
                          <tr className="border-b border-border/70 text-[10px] text-muted-foreground">
                            <th className="py-1.5 text-left font-medium">{t("ui:eval-col-grade", undefined, "Grade / Color")}</th>
                            <th className="py-1.5 text-center font-medium">{t("ui:eval-col-loss", undefined, "Loss ≥")}</th>
                            <th className="py-1.5 text-center font-medium">{t("ui:eval-col-show", undefined, "Show Dots")}</th>
                            <th className="py-1.5 text-center font-medium">{t("ui:eval-col-sgf", undefined, "Save SGF")}</th>
                            <th
                              className="py-1.5 text-center font-medium"
                              title={t("ui:eval-col-undo-tip", undefined, "Auto-undo probability or count in teaching mode (0=never, 0.5=50%, 1=always)")}
                            >
                              {t("ui:eval-col-undo", undefined, "Teach Undo")}
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/40">
                          {gradeLabels.map((grade, idx) => (
                            <tr key={grade.name}>
                              <td className="py-1.5 pr-2">
                                <div className="flex items-center gap-2">
                                  <span
                                    className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/30 shadow-2xs"
                                    style={{ backgroundColor: palette[idx] }}
                                  />
                                  <div className="leading-tight">
                                    <div className="font-medium text-foreground">{grade.name}</div>
                                    <div className="text-[9px] text-muted-foreground">{grade.desc}</div>
                                  </div>
                                </div>
                              </td>
                              <td className="py-1.5 text-center">
                                {idx === gradeLabels.length - 1 ? (
                                  <span className="font-mono text-[11px] text-muted-foreground">0</span>
                                ) : (
                                  <Input
                                    type="number"
                                    step="0.5"
                                    min="0"
                                    value={String(evalThresholds[idx] ?? defaultThresholds[idx])}
                                    onChange={(e) =>
                                      updateArrayVal(
                                        "eval_thresholds",
                                        evalThresholds,
                                        idx,
                                        Math.max(0, parseFloat(e.target.value) || 0)
                                      )
                                    }
                                    className="mx-auto h-7 w-16 text-center font-mono text-[11px]"
                                  />
                                )}
                              </td>
                              <td className="py-1.5 text-center">
                                <div className="flex justify-center">
                                  <Switch
                                    checked={showDots[idx] !== false}
                                    onCheckedChange={(v) => updateArrayVal("show_dots", showDots, idx, v)}
                                  />
                                </div>
                              </td>
                              <td className="py-1.5 text-center">
                                <div className="flex justify-center">
                                  <Switch
                                    checked={Boolean(saveFeedback[idx])}
                                    onCheckedChange={(v) => updateArrayVal("save_feedback", saveFeedback, idx, v)}
                                  />
                                </div>
                              </td>
                              <td className="py-1.5 text-center">
                                <Input
                                  type="number"
                                  step="0.5"
                                  min="0"
                                  max="5"
                                  value={String(undoPrompts[idx] ?? defaultUndoPrompts[idx])}
                                  onChange={(e) =>
                                    updateArrayVal(
                                      "num_undo_prompts",
                                      undoPrompts,
                                      idx,
                                      Math.max(0, parseFloat(e.target.value) || 0)
                                    )
                                  }
                                  className="mx-auto h-7 w-14 text-center font-mono text-[11px]"
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <Field label={t("theme", undefined, "Evaluation color theme")}>
                    <Select
                      value={String(trainer.theme || "theme:normal")}
                      onValueChange={(v) => setVal("trainer", "theme", v)}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="theme:normal">{t("theme:normal", undefined, "Standard (Purple → Red → Orange → Yellow → Green)")}</SelectItem>
                        <SelectItem value="theme:red-green-colourblind">
                          {t("theme:red-green-colourblind", undefined, "Colorblind-friendly (Pink → Red → Orange → Yellow → Cyan → Blue)")}
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>

                  <Field label={t("ui:eval-show-last", undefined, "Show good/minor dots only for last N moves (0 = all)")}>
                    <Input
                      type="number"
                      min="0"
                      value={String(trainer.eval_on_show_last ?? 3)}
                      onChange={(e) => setVal("trainer", "eval_on_show_last", Math.max(0, parseInt(e.target.value, 10) || 0))}
                    />
                  </Field>

                  <ToggleRow
                    label={t("show ai dots", undefined, "Show dots/SGF comments for AI players")}
                    checked={Boolean(trainer.eval_show_ai)}
                    onChange={(v) => setVal("trainer", "eval_show_ai", v)}
                  />
                  <ToggleRow
                    label={t("ui:lock-ai", undefined, "Lock AI moves during teaching")}
                    checked={Boolean(trainer.lock_ai)}
                    onChange={(v) => setVal("trainer", "lock_ai", v)}
                  />
                  <ToggleRow
                    label={t("show move numbers", undefined, "Show move numbers on the board")}
                    checked={Boolean(trainer.show_move_numbers)}
                    onChange={(v) => setVal("trainer", "show_move_numbers", v)}
                  />
                  <ToggleRow
                    label={t("cache analysis to sgf", undefined, "Cache analysis in SGF")}
                    checked={Boolean(trainer.save_analysis)}
                    onChange={(v) => setVal("trainer", "save_analysis", v)}
                  />
                </div>
              );
            })()}

            {settingsTab === "timer" && (
              <div className="space-y-3">
                <Field label={t("main time", undefined, "Main time (min.)")}>
                  <Input
                    type="number"
                    value={String(timer.main_time ?? 0)}
                    onChange={(e) => setVal("timer", "main_time", parseInt(e.target.value, 10) || 0)}
                  />
                </Field>
                <Field label={t("byoyomi length", undefined, "Time per byo-yomi period (s)")}>
                  <Input
                    type="number"
                    value={String(timer.byo_length ?? 30)}
                    onChange={(e) => setVal("timer", "byo_length", parseInt(e.target.value, 10) || 30)}
                  />
                </Field>
                <Field label={t("byoyomi periods", undefined, "Number of periods")}>
                  <Input
                    type="number"
                    value={String(timer.byo_periods ?? 5)}
                    onChange={(e) => setVal("timer", "byo_periods", parseInt(e.target.value, 10) || 5)}
                  />
                </Field>
                <ToggleRow
                  label={t("ui:enable-sounds", undefined, "Enable stone & countdown sounds")}
                  checked={Boolean(timer.sound ?? true)}
                  onChange={(v) => setVal("timer", "sound", v)}
                />
              </div>
            )}


            {settingsTab === "contribute" && (
              <div className="space-y-3">
                <Field label={t("contribute:username", undefined, "Username")}>
                  <Input value={String(contrib.username || "")} onChange={(e) => setVal("contribute", "username", e.target.value)} />
                </Field>
                <Field label={t("contribute:password", undefined, "Password")}>
                  <Input type="password" value={String(contrib.password || "")} onChange={(e) => setVal("contribute", "password", e.target.value)} />
                </Field>
                <Field label={t("contribute:maxgames", undefined, "Simultaneous Games")}>
                  <Input
                    type="number"
                    value={String(contrib.maxgames ?? 6)}
                    onChange={(e) => setVal("contribute", "maxgames", parseInt(e.target.value, 10) || 6)}
                  />
                </Field>
                <Button
                  variant="outline"
                  onClick={async () => {
                    await handleSave(false);
                    await rpc("katago_contribute");
                  }}
                >
                  {t("ui:start-contributing", undefined, "Start contributing games")}
                </Button>
              </div>
            )}

            {settingsTab === "coach" && <CoachSettings />}

            {settingsTab === "persona" && <PersonaSettings />}

            {settingsTab === "appearance" && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="text-xs font-medium text-muted-foreground">{t("ui:ui-theme", undefined, "UI Theme")}</div>
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant={theme === "obsidian" ? "default" : "outline"} onClick={() => setTheme("obsidian")}>
                      {t("ui:theme-obsidian", undefined, "Obsidian Studio (Dark)")}
                    </Button>
                    <Button variant={theme === "hinoki" ? "default" : "outline"} onClick={() => setTheme("hinoki")}>
                      {t("ui:theme-hinoki", undefined, "Warm Hinoki (Light)")}
                    </Button>
                  </div>
                </div>
                <div className="space-y-2">
                  <div className="text-xs font-medium text-muted-foreground">{t("ui:board-surface", undefined, "Board Surface")}</div>
                  <div className="grid grid-cols-2 gap-2">
                    {(Object.keys(BOARD_THEMES) as BoardThemeId[]).map((id) => (
                      <Button
                        key={id}
                        variant={boardTheme === id ? "default" : "outline"}
                        onClick={() => setBoardTheme(id)}
                        className="justify-start gap-2"
                      >
                        <span className="h-3.5 w-3.5 rounded-full border border-black/30" style={{ background: BOARD_THEMES[id].bgGradient[0] }} />
                        <span>{t(`ui:board-theme-${id}`, undefined, BOARD_THEMES[id].name)}</span>
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3 bg-card">
          <Button variant="ghost" onClick={closeModal}>
            {t("ui:cancel", undefined, "Cancel")}
          </Button>
          {settingsTab === "engine" && (
            <Button variant="outline" onClick={() => handleSave(true)}>
              {t("ui:save-restart-engine", undefined, "Save & Restart Engine")}
            </Button>
          )}
          <Button variant="default" onClick={() => handleSave(false)}>
            {t("ui:save-settings", undefined, "Save Settings")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <label className="text-xs font-medium text-muted-foreground">{label}</label>
      {children}
    </div>
  );
}

function ToggleRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/25 px-3 py-2">
      <span className="text-xs">{label}</span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

