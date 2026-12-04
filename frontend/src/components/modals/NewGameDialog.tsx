import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { AI_HUMAN_RANK_STEPS, AI_RANK_STEPS, PRO_ERA_PRESETS } from "@/lib/aiStrength";
import { playerPayload, type PlayerRole } from "@/lib/playerTypes";
import { cn } from "@/lib/utils";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

const RULESETS = [
  { id: "japanese", labelKey: "japanese", fallback: "Japanese", defaultKomi: "6.5" },
  { id: "chinese", labelKey: "chinese", fallback: "Chinese", defaultKomi: "7.5" },
  { id: "korean", labelKey: "korean", fallback: "Korean", defaultKomi: "6.5" },
  { id: "aga", labelKey: "aga", fallback: "AGA", defaultKomi: "7.5" },
  { id: "tromp-taylor", labelKey: "tromp-taylor", fallback: "Tromp-Taylor", defaultKomi: "7.5" },
  { id: "new zealand", labelKey: "new zealand", fallback: "New Zealand", defaultKomi: "7" },
];

const PRIMARY_AI_MODES = [
  { id: "ai:human", labelKey: "ai:human", fallback: "Human-like" },
  { id: "ai:default", labelKey: "ui:ai-strongest", fallback: "Strongest (KataGo)" },
  { id: "ai:p:rank", labelKey: "ui:ai-calibrated", fallback: "Calibrated" },
  { id: "ai:pro", labelKey: "ai:pro", fallback: "Historical Pro" },
] as const;

function defaultKomiForRules(rulesId: string): string {
  return RULESETS.find((r) => r.id === rulesId)?.defaultKomi ?? "6.5";
}

export function NewGameDialog() {
  const activeModal = useKaTrainStore((s) => s.activeModal);
  const closeModal = useKaTrainStore((s) => s.closeModal);
  const config = useKaTrainStore((s) => s.config);
  const gameState = useKaTrainStore((s) => s.gameState);
  const rpc = useKaTrainStore((s) => s.rpc);
  const t = useKaTrainStore((s) => s.t);

  const [size, setSize] = useState("19");
  const [komi, setKomi] = useState("6.5");
  const [handicap, setHandicap] = useState("0");
  const [rules, setRules] = useState("japanese");
  const [blackType, setBlackType] = useState<PlayerRole>("human");
  const [whiteType, setWhiteType] = useState<PlayerRole>("ai");
  const [blackSubtype, setBlackSubtype] = useState("ai:human");
  const [whiteSubtype, setWhiteSubtype] = useState("ai:human");
  const [blackStrength, setBlackStrength] = useState<number>(15);
  const [whiteStrength, setWhiteStrength] = useState<number>(15);
  const [proYear, setProYear] = useState<number>(1914);

  useEffect(() => {
    if (activeModal === "new-game") {
      setSize(String(config.game?.size ?? "19"));
      setKomi(String(config.game?.komi ?? "6.5"));
      setHandicap(String(config.game?.handicap ?? "0"));
      setRules(String(config.game?.rules ?? "japanese"));
      const rawProYear = (config?.ai as Record<string, Record<string, unknown>> | undefined)?.["ai:pro"]?.pro_year;
      setProYear(typeof rawProYear === "number" ? Math.round(rawProYear) : 1914);
      if (gameState) {
        const b = gameState.players.B;
        const w = gameState.players.W;
        setBlackType(b.is_ai ? "ai" : "human");
        setWhiteType(w.is_ai ? "ai" : "human");
        setBlackSubtype(b.is_ai && b.player_subtype.startsWith("ai:") ? b.player_subtype : "ai:human");
        setWhiteSubtype(w.is_ai && w.player_subtype.startsWith("ai:") ? w.player_subtype : "ai:human");
        setBlackStrength(typeof b.ai_strength === "number" ? b.ai_strength : 15);
        setWhiteStrength(typeof w.ai_strength === "number" ? w.ai_strength : 15);
      }
    }
  }, [activeModal, config.game, config?.ai, gameState]);

  const toPlayerPayload = (role: PlayerRole, bw: "B" | "W") => {
    const subtype = bw === "B" ? blackSubtype : whiteSubtype;
    const rawStrength = bw === "B" ? blackStrength : whiteStrength;
    const payload = playerPayload(role, subtype);
    if (role !== "ai") return payload;
    if (subtype === "ai:human") {
      return { ...payload, player_subtype: "ai:human", ai_strength: rawStrength };
    }
    if (subtype === "ai:p:rank") {
      return { ...payload, player_subtype: "ai:p:rank", ai_strength: Math.max(-2, rawStrength) };
    }
    return { ...payload, player_subtype: subtype, ai_strength: null };
  };

  const handleStart = async () => {
    const usesPro =
      (blackType === "ai" && blackSubtype === "ai:pro") ||
      (whiteType === "ai" && whiteSubtype === "ai:pro");
    if (usesPro) {
      const res = (await rpc("update_config", {
        updates: { ai: { "ai:pro": { pro_year: proYear } } },
        restart_engine: false,
      })) as { config?: Record<string, unknown> } | undefined;
      if (res?.config) {
        useKaTrainStore.setState({ config: res.config as typeof config });
      }
    }
    await rpc("new_game", {
      game: {
        size,
        komi: parseFloat(komi) || 6.5,
        handicap: parseInt(handicap, 10) || 0,
        rules,
      },
      players: {
        B: toPlayerPayload(blackType, "B"),
        W: toPlayerPayload(whiteType, "W"),
      },
    });
    closeModal();
  };

  return (
    <Dialog open={activeModal === "new-game"} onOpenChange={(o) => !o && closeModal()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("New Game title", undefined, "New Game")}</DialogTitle>
          <DialogDescription>{t("ui:new-game-desc", undefined, "Configure board size, ruleset, and player roles.")}</DialogDescription>
        </DialogHeader>

        <div className="mt-4 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            {(["B", "W"] as const).map((bw) => {
              const role = bw === "B" ? blackType : whiteType;
              const setRole = bw === "B" ? setBlackType : setWhiteType;
              const subtype = bw === "B" ? blackSubtype : whiteSubtype;
              const setSubtype = bw === "B" ? setBlackSubtype : setWhiteSubtype;
              const strength = bw === "B" ? blackStrength : whiteStrength;
              const setStrength = bw === "B" ? setBlackStrength : setWhiteStrength;
              const isCustomSubtype = !PRIMARY_AI_MODES.some((m) => m.id === subtype);
              const rankSteps = subtype === "ai:human" ? AI_HUMAN_RANK_STEPS : AI_RANK_STEPS;
              const effectiveStrength = subtype === "ai:p:rank" ? Math.max(-2, strength) : strength;

              return (
                <div key={bw} className="rounded-xl border border-border bg-secondary/35 p-2.5 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <span
                      className={cn(
                        "h-3.5 w-3.5 rounded-full border",
                        bw === "B" ? "bg-slate-900 border-white/25" : "bg-white border-slate-400"
                      )}
                    />
                    <span>{bw === "B" ? t("ui:black", undefined, "Black") : t("ui:white", undefined, "White")}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    {(["human", "ai"] as const).map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setRole(opt)}
                        className={cn(
                          "rounded-md py-1 text-[11px] cursor-pointer border",
                          role === opt
                            ? "border-primary bg-primary text-primary-foreground font-semibold"
                            : "border-border text-muted-foreground hover:bg-accent"
                        )}
                      >
                        {opt === "human" ? t("player:human", undefined, "Human") : t("player:ai", undefined, "AI")}
                      </button>
                    ))}
                  </div>
                  {role === "ai" && (
                    <div className="mt-1 space-y-1.5">
                      <Select value={subtype} onValueChange={setSubtype}>
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {PRIMARY_AI_MODES.map((m) => (
                            <SelectItem key={m.id} value={m.id}>
                              {t(m.labelKey, undefined, m.fallback)}
                            </SelectItem>
                          ))}
                          {isCustomSubtype && (
                            <SelectItem value={subtype}>
                              {t(subtype, undefined, subtype.replace("ai:", ""))}
                            </SelectItem>
                          )}
                        </SelectContent>
                      </Select>

                      {(subtype === "ai:human" || subtype === "ai:p:rank") && (
                        <Select
                          value={String(effectiveStrength)}
                          onValueChange={(value) => setStrength(Number(value))}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {rankSteps.map((step) => (
                              <SelectItem key={step.kyu} value={String(step.kyu)}>
                                {t(step.key, undefined, step.fallback)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}

                      {subtype === "ai:pro" && (
                        <Select
                          value={String(proYear)}
                          onValueChange={(value) => setProYear(Number(value))}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {PRO_ERA_PRESETS.map((era) => (
                              <SelectItem key={era.year} value={String(era.year)}>
                                {t(era.key, undefined, era.fallback)}
                              </SelectItem>
                            ))}
                            {!PRO_ERA_PRESETS.some((e) => e.year === proYear) && (
                              <SelectItem value={String(proYear)}>{proYear}</SelectItem>
                            )}
                          </SelectContent>
                        </Select>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-muted-foreground">
                {t("board size", undefined, "Board size")}
              </label>
              <span className="text-xs font-semibold tabular-nums text-foreground">
                {(() => {
                  const trimmed = size.trim();
                  if (/^\d+$/.test(trimmed)) return `${trimmed}×${trimmed}`;
                  return trimmed.replace(/[xX:]/, "×") || "19×19";
                })()}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {["9", "13", "19"].map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => setSize(sz)}
                  className={cn(
                    "rounded-lg border py-1.5 text-xs font-semibold cursor-pointer transition-colors",
                    size.trim() === sz ? "border-primary bg-primary/15 text-primary" : "border-border hover:bg-accent"
                  )}
                >
                  {sz}×{sz}
                </button>
              ))}
              <Input value={size} onChange={(e) => setSize(e.target.value)} placeholder="19x19" />
            </div>
            {(() => {
              const parsed = parseInt(size.trim(), 10);
              const sliderVal = Number.isFinite(parsed) ? Math.max(5, Math.min(19, parsed)) : 19;
              const ticks = [5, 9, 13, 19];
              return (
                <div className="rounded-lg border border-border/70 bg-secondary/25 px-3 pt-2.5 pb-1.5">
                  <Slider
                    min={5}
                    max={19}
                    step={1}
                    value={[sliderVal]}
                    onValueChange={([v]) => setSize(String(v))}
                    aria-label={t("board size", undefined, "Board size")}
                  />
                  <div className="relative mt-1.5 h-3.5 text-[10px] tabular-nums text-muted-foreground select-none">
                    {ticks.map((tk) => {
                      const pct = ((tk - 5) / (19 - 5)) * 100;
                      return (
                        <button
                          key={tk}
                          type="button"
                          onClick={() => setSize(String(tk))}
                          style={{
                            left: `${pct}%`,
                            transform:
                              tk === 5 ? "translateX(0%)" : tk === 19 ? "translateX(-100%)" : "translateX(-50%)",
                          }}
                          className={cn(
                            "absolute top-0 cursor-pointer transition-colors hover:text-foreground",
                            sliderVal === tk && "font-semibold text-primary"
                          )}
                        >
                          {tk}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">{t("komi", undefined, "Komi")}</label>
              <Input type="number" step="0.5" value={komi} onChange={(e) => setKomi(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">{t("handicap", undefined, "Handicap")}</label>
              <Input type="number" min="0" max="9" value={handicap} onChange={(e) => setHandicap(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">{t("ruleset", undefined, "Rules")}</label>
              <Select
                value={rules}
                onValueChange={(nextRules) => {
                  setRules(nextRules);
                  if ((parseInt(handicap, 10) || 0) === 0) {
                    setKomi(defaultKomiForRules(nextRules));
                  }
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RULESETS.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {t(r.labelKey, undefined, r.fallback)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={closeModal}>
              {t("ui:cancel", undefined, "Cancel")}
            </Button>
            <Button variant="default" onClick={handleStart}>
              {t("ui:start-game", undefined, "Start game")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
