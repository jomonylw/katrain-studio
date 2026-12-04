import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

export function ReAnalyzeDialog() {
  const activeModal = useKaTrainStore((s) => s.activeModal);
  const closeModal = useKaTrainStore((s) => s.closeModal);
  const config = useKaTrainStore((s) => s.config);
  const rpc = useKaTrainStore((s) => s.rpc);
  const t = useKaTrainStore((s) => s.t);

  const [visits, setVisits] = useState(String(config.engine?.max_visits ?? 500));
  const [mistakesOnly, setMistakesOnly] = useState(false);

  useEffect(() => {
    if (activeModal === "reanalyze") {
      setVisits(String(config.engine?.max_visits ?? 500));
    }
  }, [activeModal, config.engine?.max_visits]);

  const handleRun = async () => {
    const targetVisits = Math.max(1, parseInt(visits, 10) || 500);
    await rpc("analyze_extra", {
      mode: "game",
      visits: targetVisits,
      mistakes_only: mistakesOnly,
    });
    useKaTrainStore.getState().setStatusToast({
      message: t(
        "ui:reanalyze-started",
        { visits: targetVisits },
        `Full-game analysis started (${targetVisits} visits/move). Track progress in the top-right engine indicator.`
      ),
      level: 1,
      kind: "info",
      ts: Date.now(),
    });
    closeModal();
  };

  return (
    <Dialog open={activeModal === "reanalyze"} onOpenChange={(o) => !o && closeModal()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("analysis:game", undefined, "Re-analyze Game")}</DialogTitle>
          <DialogDescription>{t("ui:reanalyze-desc", undefined, "Run deep KataGo analysis across moves in the game tree.")}</DialogDescription>
        </DialogHeader>
        <div className="mt-4 space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              {t("ui:visits-per-move", undefined, "Visits per move")}
            </label>
            <Input type="number" min="1" value={visits} onChange={(e) => setVisits(e.target.value)} />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs">{t("ui:mistakes-only", undefined, "Mistakes only")}</span>
            <Switch checked={mistakesOnly} onCheckedChange={setMistakesOnly} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={closeModal}>
              {t("ui:cancel", undefined, "Cancel")}
            </Button>
            <Button variant="default" onClick={handleRun}>
              {t("ui:start-analysis", undefined, "Start analysis")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
