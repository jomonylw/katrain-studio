import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, Loader2, Play, RefreshCw, Square, Wifi } from "lucide-react";

import { listModels, testConnection } from "@/api/llmClient";
import { ModelPicker } from "@/components/coach/ModelPicker";
import { PersonaIcon } from "@/components/coach/PersonaIcon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { PERSONA_PRESETS, personaDisplayName } from "@/lib/coachPersonas";
import { coachModeSummary } from "@/lib/coachThresholds";
import { detectSpeechBackend, listSpeechVoices, speak, stopSpeaking, type SpeechBackend, type SpeechVoiceInfo } from "@/lib/speech";
import { cn } from "@/lib/utils";
import { useCoachStore } from "@/stores/coachStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

const PRESETS: { id: string; name: string; nameKey?: string; baseUrl: string; quick: string; deep: string }[] = [
  { id: "deepseek", name: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", quick: "deepseek-chat", deep: "deepseek-chat" },
  { id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1", quick: "gpt-4o-mini", deep: "gpt-4o" },
  { id: "ollama", name: "Ollama (Local)", nameKey: "coach:preset-ollama", baseUrl: "http://127.0.0.1:11434/v1", quick: "qwen2.5:7b", deep: "qwen2.5:14b" },
  { id: "custom", name: "Custom / Compatible API", nameKey: "coach:preset-custom", baseUrl: "", quick: "", deep: "" },
];

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between">
        <label className="text-xs font-medium text-muted-foreground">{label}</label>
        {hint && <span className="text-[10px] text-muted-foreground/70">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

export function CoachSettings() {
  const llm = useSettingsStore((s) => s.llm);
  const coach = useSettingsStore((s) => s.coach);
  const personas = useSettingsStore((s) => s.personas);
  const setLlm = useSettingsStore((s) => s.setLlm);
  const setCoach = useSettingsStore((s) => s.setCoach);
  const setModels = useSettingsStore((s) => s.setModels);
  const models = useSettingsStore((s) => s.models);
  const modelLimit = models.find((m) => m.id === llm.modelQuick)?.maxOutputTokens;
  const lastTest = useSettingsStore((s) => s.lastTest);
  const setLastTest = useSettingsStore((s) => s.setLastTest);
  const tokensUsed = useCoachStore((s) => s.tokensUsed);
  const spoken = useCoachStore((s) => s.spoken);
  const t = useKaTrainStore((s) => s.t);

  const [busy, setBusy] = useState<"test" | "models" | "voices" | null>(null);
  const [advancedLlmOpen, setAdvancedLlmOpen] = useState(false);
  const [speechBackend, setSpeechBackend] = useState<SpeechBackend>("none");
  const [voices, setVoices] = useState<SpeechVoiceInfo[]>([]);
  const allPersonas = [...PERSONA_PRESETS, ...personas];

  const uiLang = useKaTrainStore((s) => s.lang);
  const effectiveLang = coach.language === "auto" ? uiLang : coach.language;
  const isChineseCoach = effectiveLang === "cn" || effectiveLang === "tw" || effectiveLang === "zh";
  const chineseVoices = voices.filter((v) => v.locale?.startsWith("zh"));
  const otherVoices = voices.filter((v) => !v.locale?.startsWith("zh"));
  const selectedVoice = voices.find((v) => v.name === coach.voiceName);
  const nonChineseWarning = Boolean(
    coach.voiceEnabled &&
      coach.voiceName &&
      selectedVoice &&
      !selectedVoice.locale?.startsWith("zh") &&
      isChineseCoach
  );
  const speechError = useCoachStore((s) => s.speechError);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const backend = await detectSpeechBackend();
      const list = await listSpeechVoices();
      if (!alive) return;
      setSpeechBackend(backend);
      setVoices(list);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const refreshVoices = async () => {
    setBusy("voices");
    try {
      setSpeechBackend(await detectSpeechBackend());
      setVoices(await listSpeechVoices());
    } finally {
      setBusy(null);
    }
  };

  const previewVoice = async () => {
    await speak(
      t("coach:voice-preview-sample", undefined, "Hello, I am your Go coach. This move lost 9.4 points; the best move is R12."),
      {
        voice: coach.voiceName || undefined,
        rate: coach.voiceRate,
        lang: coach.language === "tw" ? "zh-TW" : "zh-CN",
      }
    );
  };

  const applyPreset = (id: string) => {
    const preset = PRESETS.find((p) => p.id === id);
    if (!preset) return;
    setLlm({
      preset: id,
      baseUrl: preset.baseUrl || llm.baseUrl,
      modelQuick: preset.quick || llm.modelQuick,
      modelDeep: preset.deep || llm.modelDeep,
    });
  };

  const runTest = async () => {
    setBusy("test");
    const result = await testConnection({
      baseUrl: llm.baseUrl,
      apiKey: llm.apiKey,
      model: llm.modelQuick,
      temperature: llm.temperature,
      maxTokens: llm.maxTokensQuick,
      timeoutS: llm.timeoutS,
      stream: false,
      reasoningEffort: llm.reasoningEffort || undefined,
    });
    setLastTest(result);
    setBusy(null);
  };

  const runModels = async () => {
    setBusy("models");
    try {
      const list = await listModels({
        baseUrl: llm.baseUrl,
        apiKey: llm.apiKey,
        model: llm.modelQuick,
        temperature: 0,
        maxTokens: 0,
        timeoutS: llm.timeoutS,
        stream: false,
      });
      setModels(list);
    } catch {
      setModels([]);
    }
    setBusy(null);
  };

  return (
    <div className="space-y-5">
      <section className="space-y-3">
        <div className="text-xs font-semibold text-foreground">{t("coach:model-service", undefined, "Model service")}</div>
        <Row label={t("coach:service-preset", undefined, "Service preset")}>
          <div className="grid grid-cols-2 gap-2">
            {PRESETS.map((p) => (
              <Button
                key={p.id}
                size="sm"
                variant={llm.preset === p.id ? "default" : "outline"}
                onClick={() => applyPreset(p.id)}
                className="justify-start"
              >
                {p.nameKey ? t(p.nameKey, undefined, p.name) : p.name}
              </Button>
            ))}
          </div>
        </Row>
        <Row label="Base URL" hint={t("coach:base-url-hint", undefined, "Must end with /v1")}>
          <Input
            value={llm.baseUrl}
            spellCheck={false}
            onChange={(e) => setLlm({ baseUrl: e.target.value, preset: "custom" })}
            placeholder="http://127.0.0.1:8080/v1"
          />
        </Row>
        <Row label="API Key" hint={t("coach:api-key-hint", undefined, "Stored locally only")}>
          <Input
            type="password"
            value={llm.apiKey}
            spellCheck={false}
            onChange={(e) => setLlm({ apiKey: e.target.value })}
            placeholder="sk-..."
          />
        </Row>
      </section>

      <section className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <Row
            label={t("coach:model-quick", undefined, "Quick model")}
            hint={t("coach:model-quick-hint", undefined, "Briefs / spot checks")}
          >
            <ModelPicker
              value={llm.modelQuick}
              onChange={(modelQuick) => setLlm({ modelQuick })}
              onRefresh={runModels}
              busy={busy === "models"}
            />
          </Row>
          <Row
            label={t("coach:model-deep", undefined, "Deep model")}
            hint={t("coach:model-deep-hint", undefined, "Reviews / Q&A")}
          >
            <ModelPicker
              value={llm.modelDeep}
              onChange={(modelDeep) => setLlm({ modelDeep })}
              onRefresh={runModels}
              busy={busy === "models"}
            />
          </Row>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={runTest} disabled={busy !== null}>
            {busy === "test" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wifi className="h-3.5 w-3.5" />}
            {t("coach:test-connection", undefined, "Test connection")}
          </Button>
          <Button size="sm" variant="outline" onClick={runModels} disabled={busy !== null}>
            {busy === "models" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            {t("coach:fetch-models", undefined, "Fetch models")}
          </Button>
          {lastTest && (
            <span className={lastTest.ok ? "text-[11px] text-emerald-400" : "text-[11px] text-red-400"}>
              {lastTest.ok
                ? t(
                    "coach:test-ok",
                    { latency: lastTest.latencyMs ?? 0, count: lastTest.modelCount ?? 0 },
                    "Connected · {latency}ms · {count} models"
                  )
                : t("coach:test-failed", { detail: lastTest.detail ?? "" }, "Failed: {detail}")}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setAdvancedLlmOpen((v) => !v)}
          className="flex w-full items-center justify-between rounded-lg border border-border/70 bg-secondary/20 px-3 py-1.5 text-[11px] font-medium text-muted-foreground hover:bg-accent/50 hover:text-foreground cursor-pointer"
        >
          <span>
            {t(
              "coach:advanced-model-params",
              undefined,
              "Advanced model parameters (temperature / reasoning / max_tokens / timeout)"
            )}
          </span>
          {advancedLlmOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </button>

        {advancedLlmOpen && (
          <div className="space-y-3 rounded-xl border border-border/70 bg-secondary/15 p-3">
            <div className="grid grid-cols-2 gap-3">
              <Row label={t("coach:temperature", undefined, "Temperature")}>
                <Input
                  type="number"
                  step="0.1"
                  min="0"
                  max="2"
                  value={llm.temperature}
                  onChange={(e) => setLlm({ temperature: Number(e.target.value) })}
                />
              </Row>
              <Row
                label={t("coach:reasoning-effort", undefined, "Reasoning effort")}
                hint={t("coach:reasoning-effort-hint", undefined, "Reasoning models think before answering")}
              >
                <Select value={llm.reasoningEffort || "default"} onValueChange={(v) => setLlm({ reasoningEffort: v === "default" ? "" : v })}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="default">{t("coach:default", undefined, "Default")}</SelectItem>
                    <SelectItem value="low">low</SelectItem>
                    <SelectItem value="medium">medium</SelectItem>
                    <SelectItem value="high">high</SelectItem>
                  </SelectContent>
                </Select>
              </Row>
              <Row
                label={t("coach:max-tokens-quick", undefined, "Quick max_tokens")}
                hint={t("coach:max-tokens-quick-hint", undefined, "0 = model limit")}
              >
                <Input
                  type="number"
                  min="0"
                  step="500"
                  value={llm.maxTokensQuick}
                  onChange={(e) => setLlm({ maxTokensQuick: Number(e.target.value) })}
                />
              </Row>
              <Row
                label={t("coach:max-tokens-deep", undefined, "Deep max_tokens")}
                hint={t("coach:model-deep-hint", undefined, "Reviews / Q&A")}
              >
                <Input
                  type="number"
                  min="0"
                  step="500"
                  value={llm.maxTokensDeep}
                  onChange={(e) => setLlm({ maxTokensDeep: Number(e.target.value) })}
                />
              </Row>
              <Row label={t("coach:timeout-seconds", undefined, "Timeout (s)")}>
                <Input type="number" value={llm.timeoutS} onChange={(e) => setLlm({ timeoutS: Number(e.target.value) })} />
              </Row>
            </div>

            {modelLimit && (
              <div className="text-[10px] text-muted-foreground">
                {t(
                  "coach:model-limit-note",
                  { limit: modelLimit.toLocaleString() },
                  "Model reports a {limit}-token output cap; effective value is clamped automatically."
                )}
              </div>
            )}

            <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/25 px-3 py-2">
              <span className="text-xs">{t("coach:stream-output", undefined, "Streaming output (token by token)")}</span>
              <Switch checked={llm.stream} onCheckedChange={(v) => setLlm({ stream: v })} />
            </div>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="text-xs font-semibold text-foreground">{t("ui:coach-voice", undefined, "Coach voice")}</div>
          <span className="text-[10px] text-muted-foreground">
            {speechBackend === "native"
              ? t("ui:voice-native", undefined, "System speech engine (offline)")
              : speechBackend === "web"
                ? t("ui:voice-web", undefined, "Browser voice (Web Speech)")
                : t("ui:voice-unavailable", undefined, "Unavailable")}
          </span>
        </div>

        <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/25 px-3 py-2">
          <span className="text-xs">{t("ui:voice-enabled", undefined, "Read coach replies aloud")}</span>
          <Switch checked={coach.voiceEnabled} onCheckedChange={(v) => setCoach({ voiceEnabled: v })} />
        </div>

        <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/25 px-3 py-2">
          <span className={cn("text-xs", !coach.voiceEnabled && "text-muted-foreground")}>
            {t("ui:voice-auto", undefined, "Speak new cards automatically")}
          </span>
          <Switch
            checked={coach.voiceAutoSpeak}
            disabled={!coach.voiceEnabled}
            onCheckedChange={(v) => setCoach({ voiceAutoSpeak: v })}
          />
        </div>

        <Row
          label={t("ui:voice-name", undefined, "Voice")}
          hint={coach.voiceName || t("ui:voice-system-default", undefined, "System default")}
        >
          <div className="flex gap-2">
            <Select
              value={coach.voiceName || "default"}
              disabled={!coach.voiceEnabled || voices.length === 0}
              onValueChange={(v) => setCoach({ voiceName: v === "default" ? "" : v })}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="default">{t("coach:voice-system-default", undefined, "System default")}</SelectItem>
                {chineseVoices.length > 0 && (
                  <SelectItem value="__chinese_header__" disabled className="opacity-60">
                    {t("coach:voices-chinese-recommended", undefined, "Chinese voices (recommended)")}
                  </SelectItem>
                )}
                {chineseVoices.map((voice) => (
                  <SelectItem key={`${voice.name}-${voice.locale}`} value={voice.name}>
                    {voice.name} · {voice.locale}
                  </SelectItem>
                ))}
                {otherVoices.length > 0 && (
                  <SelectItem value="__other_header__" disabled className="opacity-60">
                    {t("coach:voices-other", undefined, "Other voices")}
                  </SelectItem>
                )}
                {otherVoices.map((voice) => (
                  <SelectItem key={`${voice.name}-${voice.locale}`} value={voice.name}>
                    {voice.name} · {voice.locale}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              size="icon-sm"
              variant="outline"
              onClick={() => void refreshVoices()}
              disabled={busy !== null}
              title={t("coach:refresh-voices", undefined, "Reload voice list")}
            >
              {busy === "voices" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            </Button>
          </div>
        </Row>

        <Row
          label={t("coach:voice-rate", undefined, "Speech rate")}
          hint={t("coach:voice-rate-unit", { rate: coach.voiceRate }, "{rate} wpm")}
        >
          <Slider
            value={[coach.voiceRate]}
            min={100}
            max={300}
            step={10}
            disabled={!coach.voiceEnabled}
            onValueChange={([value]) => setCoach({ voiceRate: value })}
          />
        </Row>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => void previewVoice()} disabled={!coach.voiceEnabled}>
            <Play className="h-3.5 w-3.5" />
            {t("coach:preview-voice", undefined, "Preview voice")}
          </Button>
          <Button size="sm" variant="outline" onClick={() => void stopSpeaking()}>
            <Square className="h-3.5 w-3.5" />
            {t("coach:stop-speaking", undefined, "Stop")}
          </Button>
          {nonChineseWarning && (
            <span className="text-[10px] text-amber-400/80">
              {t("coach:non-chinese-voice-warning", undefined, "This voice is not Chinese; Chinese speech may sound unnatural.")}
            </span>
          )}
          {speechError && <span className="text-[10px] text-red-400">{speechError}</span>}
          {voices.length === 0 && speechBackend !== "none" && (
            <span className="text-[10px] text-amber-400/80">
              {t("coach:no-voices-found", undefined, "No voices loaded; click refresh to retry.")}
            </span>
          )}
        </div>
      </section>

      <section className="space-y-3">
        <div className="text-xs font-semibold text-foreground">{t("coach:behavior-section", undefined, "Coach behavior")}</div>
        <Row label={t("coach:mode-label", undefined, "Mode")}>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["off", "coach:mode-off", "Off"],
                ["mark_only", "coach:mode-mark-only", "Mark only"],
                ["ask_first", "coach:mode-ask-first", "Brief first"],
                ["instant", "coach:mode-instant", "Instant comment"],
              ] as const
            ).map(([id, labelKey, fallback]) => (
              <Button key={id} size="sm" variant={coach.mode === id ? "default" : "outline"} onClick={() => setCoach({ mode: id })}>
                {t(labelKey, undefined, fallback)}
              </Button>
            ))}
          </div>
        </Row>
        <div className="rounded-lg border border-border bg-secondary/25 px-3 py-2 text-[10px] leading-relaxed text-muted-foreground">
          <div className="text-[10px] font-semibold text-foreground">
            {t("coach:mode-thresholds-title", undefined, "Effective thresholds for current mode")}
          </div>
          <div>{coachModeSummary(coach.mode, coach.sensitivity)}</div>
          <div className="mt-1 space-y-0.5">
            {(
              [
                ["mark_only", "coach:mode-mark-only", "Mark only"],
                ["ask_first", "coach:mode-ask-first", "Brief first"],
                ["instant", "coach:mode-instant", "Instant comment"],
              ] as const
            ).map(([id, labelKey, fallback]) => (
              <div key={id} className={cn(coach.mode === id && "text-primary")}>
                {t(
                  "coach:mode-threshold-row",
                  { label: t(labelKey, undefined, fallback), summary: coachModeSummary(id, coach.sensitivity) },
                  "{label}: {summary}"
                )}
              </div>
            ))}
          </div>
        </div>

        <Row
          label={t("coach:ai-continue-shortcut", undefined, "AI continue shortcut")}
          hint={t("coach:ai-continue-shortcut-hint", undefined, "Active only while waiting for your confirmation after a comment")}
        >
          <Select
            value={coach.aiContinueShortcut}
            onValueChange={(v) => setCoach({ aiContinueShortcut: v as "space" | "ctrl_enter" | "off" })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="space">{t("coach:shortcut-space", undefined, "Space (when waiting)")}</SelectItem>
              <SelectItem value="ctrl_enter">Ctrl + Enter</SelectItem>
              <SelectItem value="off">{t("coach:mode-off", undefined, "Off")}</SelectItem>
            </SelectContent>
          </Select>
        </Row>

        <Row
          label={t("coach:sensitivity", undefined, "Sensitivity")}
          hint={t("coach:sensitivity-hint", { pct: Math.round(coach.sensitivity * 100) }, "{pct}% · higher = more talkative")}
        >
          <Slider value={[coach.sensitivity]} min={0} max={1} step={0.05} onValueChange={([v]) => setCoach({ sensitivity: v })} />
        </Row>

        <Row
          label={t("ui:student-color", undefined, "My colour")}
          hint={t("coach:student-color-hint", undefined, 'Controls whether the coach says "you" or "opponent"')}
        >
          <Select
            value={coach.studentColor}
            onValueChange={(v) => setCoach({ studentColor: v as "auto" | "B" | "W" })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="auto">
                {t("ui:student-color-auto", undefined, "Auto (the human side when playing an AI)")}
              </SelectItem>
              <SelectItem value="B">{t("ui:student-black", undefined, "I play Black")}</SelectItem>
              <SelectItem value="W">{t("ui:student-white", undefined, "I play White")}</SelectItem>
            </SelectContent>
          </Select>
        </Row>

        <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/25 px-3 py-2">
          <div className="min-w-0">
            <div className="text-xs">{t("ui:praise-enabled", undefined, "Praise good moves")}</div>
            <div className="text-[10px] text-muted-foreground">
              {t(
                "coach:praise-enabled-hint",
                undefined,
                "Explain what was good when winrate jumps 15% or you find the top engine move"
              )}
            </div>
          </div>
          <Switch checked={coach.praiseEnabled} onCheckedChange={(v) => setCoach({ praiseEnabled: v })} />
        </div>

        <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/25 px-3 py-2">
          <div className="min-w-0">
            <div className="text-xs">{t("ui:comment-on-opponent", undefined, "Auto-comment on opponent moves")}</div>
            <div className="text-[10px] text-muted-foreground">
              {t(
                "coach:comment-on-opponent-hint",
                undefined,
                "When off, opponent blunders and threats only place a quiet marker; click to view when needed"
              )}
            </div>
          </div>
          <Switch checked={coach.commentOnOpponent} onCheckedChange={(v) => setCoach({ commentOnOpponent: v })} />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Row label={t("coach:max-per-game", undefined, "Max comments per game")}>
            <Input type="number" min="0" max="20" value={coach.maxPerGame} onChange={(e) => setCoach({ maxPerGame: Number(e.target.value) })} />
          </Row>
          <Row
            label={t("coach:max-chars", undefined, "Comment length limit")}
            hint={t("coach:max-chars-hint", undefined, "60 matches the old one-liner")}
          >
            <Input
              type="number"
              min="40"
              max="600"
              step="20"
              value={coach.maxChars}
              onChange={(e) => setCoach({ maxChars: Number(e.target.value) })}
            />
          </Row>
          <Row
            label={t("ui:praise-quota", undefined, "Praise budget")}
            hint={t("coach:praise-quota-hint", undefined, "Counted separately from mistake budget")}
          >
            <Input
              type="number"
              min="0"
              max="20"
              value={coach.maxPraisePerGame}
              disabled={!coach.praiseEnabled}
              onChange={(e) => setCoach({ maxPraisePerGame: Number(e.target.value) })}
            />
          </Row>
        </div>

        <Row label={t("coach:daily-token-budget", undefined, "Daily token budget")}>
          <Input
            type="number"
            min="0"
            step="1000"
            value={llm.dailyTokenBudget}
            onChange={(e) => setLlm({ dailyTokenBudget: Number(e.target.value) })}
          />
        </Row>

        <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/25 px-3 py-2">
          <span className="text-xs">{t("coach:hover-explain", undefined, "Ask coach on candidate hover")}</span>
          <Switch checked={coach.hoverExplain} onCheckedChange={(v) => setCoach({ hoverExplain: v })} />
        </div>

        <Row
          label={t("coach:persona", undefined, "Persona")}
          hint={t("coach:persona-hint", undefined, "Affects tone & length, not facts")}
        >
          <div className="grid grid-cols-3 gap-2">
            {allPersonas.map((p) => (
              <Button key={p.id} size="sm" variant={coach.personaId === p.id ? "default" : "outline"} onClick={() => setCoach({ personaId: p.id })}>
                <PersonaIcon name={p.icon} className="mr-1 text-muted-foreground" size={12} />
                {personaDisplayName(p, t)}
              </Button>
            ))}
          </div>
        </Row>

        <div className="text-[11px] text-muted-foreground">
          {t("coach:usage-summary", { spoken, tokens: tokensUsed }, "Spoken {spoken} times this game · {tokens} tokens used")}
        </div>
      </section>
    </div>
  );
}