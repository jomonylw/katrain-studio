import { AlertTriangle, RotateCcw, Settings } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

export function EngineRecoveryDialog() {
  const activeModal = useKaTrainStore((s) => s.activeModal);
  const engineRecovery = useKaTrainStore((s) => s.engineRecovery);
  const closeModal = useKaTrainStore((s) => s.closeModal);
  const openModal = useKaTrainStore((s) => s.openModal);
  const rpc = useKaTrainStore((s) => s.rpc);
  const t = useKaTrainStore((s) => s.t);

  return (
    <Dialog open={activeModal === "engine-recovery"} onOpenChange={(o) => !o && closeModal()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-amber-400">
            <AlertTriangle className="h-4 w-4" />
            <span>
              {t("ui:engine-issue", { type: engineRecovery?.engine_type || "local" }, "KataGo engine issue")}
            </span>
          </DialogTitle>
          <DialogDescription>
            {t("ui:engine-issue-desc", undefined, "The analysis engine reported an error or could not be started.")}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 space-y-4">
          <div className="max-h-40 overflow-y-auto rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200 whitespace-pre-wrap">
            {engineRecovery?.message || t("ui:unknown-engine-error", undefined, "Unknown engine error.")}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => openModal("settings", "engine")}>
              <Settings className="h-3.5 w-3.5" />
              <span>{t("engine settings", undefined, "Engine Settings")}</span>
            </Button>
            <Button
              variant="default"
              onClick={async () => {
                await rpc("restart_engine");
                closeModal();
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>{t("engine recovery: retry", undefined, "Retry")}</span>
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
