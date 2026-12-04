import { useEffect, useState } from "react";
import { Minimize2 } from "lucide-react";

import { useKaTrainStore } from "@/stores/useKaTrainStore";

/**
 * Zen mode hides the toolbar that contains its own exit button, so the only way back used
 * to be remembering F12. This floating button is rendered above everything and gives every
 * zen level a visible exit.
 */
export function ZenExitHint() {
  const zen = useKaTrainStore((s) => s.zen);
  const setZen = useKaTrainStore((s) => s.setZen);
  const t = useKaTrainStore((s) => s.t);
  const [dimmed, setDimmed] = useState(false);

  useEffect(() => {
    setDimmed(false);
    const timer = setTimeout(() => setDimmed(true), 2500);
    return () => clearTimeout(timer);
  }, [zen]);

  if (zen === 0) return null;

  return (
    <button
      type="button"
      onClick={() => setZen(0)}
      title={t("ui:exit-zen-tooltip", undefined, "Exit Zen mode (F12 / Esc)")}
      className={[
        "fixed right-3 top-3 z-40 flex items-center gap-1.5 rounded-full border border-border bg-card/80 px-2.5 py-1",
        "text-[11px] text-muted-foreground shadow-lg backdrop-blur-md transition-opacity hover:bg-accent hover:text-foreground",
        dimmed ? "opacity-40 hover:opacity-100" : "opacity-100",
      ].join(" ")}
    >
      <Minimize2 className="h-3.5 w-3.5" />
      {t("ui:exit-zen", undefined, "Exit Zen · F12")}
    </button>
  );
}
