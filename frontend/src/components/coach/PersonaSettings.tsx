import { useState } from "react";
import { Copy, FileText, Loader2, Trash2 } from "lucide-react";

import { chatCompletion, type LlmConfig } from "@/api/llmClient";
import { PersonaIcon } from "@/components/coach/PersonaIcon";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import type { CoachPersona, Level, Verbosity } from "@/lib/coachPersonas";
import { PERSONA_PRESETS, personaById, personaDisplayName, VOICE_PROMPT_MAX_LEN } from "@/lib/coachPersonas";
import { buildCoachMessages } from "@/lib/coachPrompt";
import { SAMPLE_EVIDENCE } from "@/lib/coachSample";
import { validateCoachReply } from "@/lib/coachValidate";
import { cn } from "@/lib/utils";
import { coachLang } from "@/stores/coachStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

const VERBOSITY_OPTIONS: { id: Verbosity; key: string; fallback: string }[] = [
  { id: "terse", key: "coach:verbosity-terse", fallback: "Terse" },
  { id: "normal", key: "coach:verbosity-normal", fallback: "Normal" },
  { id: "detailed", key: "coach:verbosity-detailed", fallback: "Detailed" },
];

const LEVEL_OPTIONS: { id: Level; key: string; fallback: string }[] = [
  { id: "none", key: "coach:level-none", fallback: "None" },
  { id: "low", key: "coach:level-low", fallback: "Low" },
  { id: "high", key: "coach:level-high", fallback: "High" },
];

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="text-[11px] font-medium text-muted-foreground">{label}</div>
      {children}
    </div>
  );
}

export function PersonaSettings() {
  const personas = useSettingsStore((s) => s.personas);
  const personaId = useSettingsStore((s) => s.coach.personaId);
  const setPersona = useSettingsStore((s) => s.setPersona);
  const upsertPersona = useSettingsStore((s) => s.upsertPersona);
  const llm = useSettingsStore((s) => s.llm);
  const persona = useSettingsStore((s) => s.persona());
  const t = useKaTrainStore((s) => s.t);

  const [busy, setBusy] = useState(false);
  const [samples, setSamples] = useState<string[]>([]);
  const all = [...PERSONA_PRESETS, ...personas];
  const custom = personas.find((p) => p.id === persona.id);
  const isPreset = !custom;

  const patch = (changes: Partial<CoachPersona>) => {
    upsertPersona({ ...persona, ...changes });
  };

  const shownAddress = isPreset
    ? t(`coach:persona-${persona.id}-address`, undefined, persona.address)
    : persona.address;
  const shownCatchphrase = isPreset
    ? t(`coach:persona-${persona.id}-catchphrase`, undefined, persona.catchphrase)
    : persona.catchphrase;
  const shownForbidden = isPreset
    ? t(`coach:persona-${persona.id}-forbidden`, undefined, persona.forbidden.join(", "))
    : persona.forbidden.join(", ");

  const copyToCustom = () => {
    upsertPersona({
      ...personaById(persona.id),
      id: `custom-${Date.now()}`,
      name: t("coach:custom-persona-name", { name: personaDisplayName(persona, t) }, "{name} (Custom)"),
      address: shownAddress,
      catchphrase: shownCatchphrase,
      forbidden: shownForbidden
        .split(/[,，]/)
        .map((item) => item.trim())
        .filter(Boolean),
    });
  };

  const removeCustom = () => {
    if (!custom) return;
    useSettingsStore.setState((s) => ({
      personas: s.personas.filter((p) => p.id !== custom.id),
      coach: { ...s.coach, personaId: PERSONA_PRESETS[0].id },
    }));
    void useSettingsStore.getState().save();
  };

  const listen = async () => {
    if (!llm.apiKey) return;
    setBusy(true);
    try {
      const config: LlmConfig = {
        baseUrl: llm.baseUrl,
        apiKey: llm.apiKey,
        model: llm.modelQuick,
        temperature: llm.temperature,
        maxTokens: Math.max(500, llm.maxTokensQuick),
        timeoutS: llm.timeoutS,
        stream: false,
        reasoningEffort: llm.reasoningEffort || undefined,
      };
      const activeLang = coachLang();
      const messages = buildCoachMessages({
        scene: "brief",
        evidence: SAMPLE_EVIDENCE as unknown as Record<string, unknown>,
        persona,
        lang: activeLang,
      });
      const results: string[] = [];
      for (let i = 0; i < 2; i += 1) {
        const out = await chatCompletion(config, messages, {});
        results.push(validateCoachReply(out.content, SAMPLE_EVIDENCE, activeLang, 60).say);
      }
      setSamples(results);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <div className="text-xs font-semibold text-foreground">{t("coach:persona-presets", undefined, "Persona presets")}</div>
        <div className="grid grid-cols-3 gap-2">
          {all.map((item) => (
            <Button
              key={item.id}
              size="sm"
              variant={item.id === personaId ? "default" : "outline"}
              onClick={() => setPersona(item.id)}
              className="justify-start gap-1"
            >
              <PersonaIcon name={item.icon} className={item.id === personaId ? "text-primary-foreground" : "text-muted-foreground"} size={13} />
              <span className="truncate text-[11px]">{personaDisplayName(item, t)}</span>
            </Button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={copyToCustom} disabled={!isPreset}>
            <Copy className="h-3.5 w-3.5" />
            {t("coach:copy-as-custom", undefined, "Copy as custom")}
          </Button>
          <Button size="sm" variant="ghost" onClick={removeCustom} disabled={isPreset}>
            <Trash2 className="h-3.5 w-3.5" />
            {t("coach:delete-custom", undefined, "Delete custom")}
          </Button>
          <Button size="sm" variant="outline" onClick={() => void listen()} disabled={busy || !llm.apiKey}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
            {t("coach:generate-comparison", undefined, "Generate 2 samples")}
          </Button>
        </div>
        {isPreset && (
          <div className="text-[10px] text-muted-foreground">
            {t("coach:preset-readonly-hint", undefined, 'Built-in presets are read-only; click "Copy as custom" to edit.')}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="text-xs font-semibold text-foreground">
          {t("coach:tone-and-verbosity-title", undefined, "Tone & verbosity (affects delivery, not facts)")}
        </div>

        {!isPreset && (
          <Field label={t("coach:persona-name", undefined, "人格名称")}>
            <Input
              value={persona.name}
              onChange={(e) => patch({ name: e.target.value })}
              placeholder={t("coach:persona-name-placeholder", undefined, "自定义教练名称")}
            />
          </Field>
        )}

        <Field label={t("coach:persona-address", undefined, "Form of address")}>
          <Input value={shownAddress} disabled={isPreset} onChange={(e) => patch({ address: e.target.value })} />
        </Field>

        <Field label={t("coach:persona-tone-label", { value: persona.tone.toFixed(2) }, "Strict / Gentle: {value}")}>
          <Slider
            value={[persona.tone]}
            min={0}
            max={1}
            step={0.05}
            disabled={isPreset}
            onValueChange={([value]) => patch({ tone: value })}
          />
        </Field>

        <Field label={t("coach:persona-verbosity", undefined, "Verbosity")}>
          <div className="flex gap-1">
            {VERBOSITY_OPTIONS.map((option) => (
              <Button
                key={option.id}
                size="sm"
                variant={persona.verbosity === option.id ? "default" : "outline"}
                disabled={isPreset}
                onClick={() => patch({ verbosity: option.id })}
              >
                {t(option.key, undefined, option.fallback)}
              </Button>
            ))}
          </div>
        </Field>

        <Field label={t("coach:persona-metaphor", undefined, "Metaphors")}>
          <div className="flex gap-1">
            {LEVEL_OPTIONS.map((option) => (
              <Button
                key={option.id}
                size="sm"
                variant={persona.metaphor === option.id ? "default" : "outline"}
                disabled={isPreset}
                onClick={() => patch({ metaphor: option.id })}
              >
                {t(option.key, undefined, option.fallback)}
              </Button>
            ))}
          </div>
        </Field>

        <Field label={t("coach:persona-jargon", undefined, "Go terminology")}>
          <div className="flex gap-1">
            {LEVEL_OPTIONS.map((option) => (
              <Button
                key={option.id}
                size="sm"
                variant={persona.jargon === option.id ? "default" : "outline"}
                disabled={isPreset}
                onClick={() => patch({ jargon: option.id })}
              >
                {t(option.key, undefined, option.fallback)}
              </Button>
            ))}
          </div>
        </Field>

        <div className="grid grid-cols-2 gap-2">
          <Field label={t("coach:persona-catchphrase", undefined, "Catchphrase")}>
            <Input value={shownCatchphrase} disabled={isPreset} onChange={(e) => patch({ catchphrase: e.target.value })} />
          </Field>
          <Field label={t("coach:persona-forbidden", undefined, "Forbidden words (comma-separated)")}>
            <Input
              value={shownForbidden}
              disabled={isPreset}
              onChange={(e) =>
                patch({
                  forbidden: e.target.value
                    .split(/[,，]/)
                    .map((item) => item.trim())
                    .filter(Boolean),
                })
              }
            />
          </Field>
        </div>

        <div className="flex flex-wrap gap-2">
          {(
            [
              ["questionFirst", "coach:persona-question-first", "End with a question"],
              ["encouragement", "coach:persona-encouragement", "Encouragement"],
              ["emojiOk", "coach:persona-emoji-ok", "Allow emoji"],
            ] as const
          ).map(([key, labelKey, fallback]) => (
            <Button
              key={key}
              size="sm"
              variant={persona[key] ? "default" : "outline"}
              disabled={isPreset}
              onClick={() => patch({ [key]: !persona[key] } as Partial<CoachPersona>)}
            >
              {t(labelKey, undefined, fallback)}
            </Button>
          ))}
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <label className="text-[11px] text-muted-foreground">
              {t("coach:persona-voice-prompt", undefined, "人格风格提示词（voicePrompt）")}
            </label>
            <span className="text-[10px] tabular-nums text-muted-foreground/80">
              {(persona.voicePrompt || "").length} / {VOICE_PROMPT_MAX_LEN}
            </span>
          </div>
          <textarea
            rows={4}
            maxLength={VOICE_PROMPT_MAX_LEN}
            disabled={isPreset}
            value={persona.voicePrompt || ""}
            onChange={(e) => patch({ voicePrompt: e.target.value })}
            placeholder={t(
              "coach:persona-voice-prompt-placeholder",
              undefined,
              "例如：像一位在棋馆边喝茶边看棋的老棋友，说话简短风趣，先直指棋形毛病再给出要点，不说官话套话。"
            )}
            className="w-full resize-y rounded-lg border border-border bg-background/80 px-2.5 py-2 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground/60 outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-65"
          />
          <div className="text-[10px] text-muted-foreground">
            {t(
              "coach:persona-voice-prompt-hint",
              undefined,
              "仅控制教练的说话人设、节奏与语气，不会覆盖 KataGo 的胜率/目数与坐标事实（主棋盘与练习室同步生效）。"
            )}
          </div>
        </div>
      </section>

      {(samples.length > 0 || busy) && (
        <section className="space-y-2">
          <div className="text-xs font-semibold text-foreground">
            {t(
              "coach:comparison-heading",
              undefined,
              "Two-sample comparison (same position, text only; voice is under AI Coach - Coach voice)"
            )}
          </div>
          {busy && <div className="text-[11px] text-muted-foreground">{t("coach:generating", undefined, "Generating…")}</div>}
          {samples.map((sample, idx) => (
            <div key={idx} className={cn("rounded-xl border border-border bg-card p-3 text-xs", idx === 0 && "border-primary/40")}>
              {sample}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}