import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

export function TsumegoDialog() {
  const activeModal = useKaTrainStore((s) => s.activeModal);
  const closeModal = useKaTrainStore((s) => s.closeModal);
  const rpc = useKaTrainStore((s) => s.rpc);
  const t = useKaTrainStore((s) => s.t);

  const [ko, setKo] = useState(false);
  const [margin, setMargin] = useState("3");

  const handleRun = async () => {
    await rpc("tsumego_frame", { ko, margin: parseInt(margin, 10) || 3 });
    closeModal();
  };

  return (
    <Dialog open={activeModal === "tsumego"} onOpenChange={(o) => !o && closeModal()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t("analysis:tsumegoframe", undefined, "Tsumego Frame")}</DialogTitle>
          <DialogDescription>
            {t("ui:tsumego-desc", undefined, "Fill the rest of the board to isolate local life-and-death analysis.")}
          </DialogDescription>
        </DialogHeader>
        <div className="mt-4 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs">{t("tsumego:ko", undefined, "Allow ko in the frame")}</span>
            <Switch checked={ko} onCheckedChange={setKo} />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">
              {t("tsumego:walldistance", undefined, "Distance from stones")}
            </label>
            <Input type="number" min="1" max="8" value={margin} onChange={(e) => setMargin(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={closeModal}>
              {t("ui:cancel", undefined, "Cancel")}
            </Button>
            <Button variant="default" onClick={handleRun}>
              {t("ui:apply-frame", undefined, "Apply frame")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
