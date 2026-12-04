import { useEffect, useState } from "react";
import { AlertCircle, Info, X } from "lucide-react";

import { statusStyle } from "@/lib/statusKind";
import { cn } from "@/lib/utils";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

/**
 * Global status banner.
 *
 * It used to live inside the coach panel and coloured anything with `level >= 1` red, so
 * KataGo's informational "engine ready" message showed up as a permanent red alarm under
 * the coach card. It is now global, typed, and self-dismissing unless it is an error.
 */
function localizeStatusMessage(
  message: string,
  t: (key: string, vars?: Record<string, string | number>, fallback?: string) => string
): { text: string; isIllegalMove: boolean } {
  const m = message.match(/^Illegal Move:\s*(.+)$/i);
  if (!m) return { text: message, isIllegalMove: false };
  const reason = m[1].trim();
  const low = reason.toLowerCase();
  if (low === "suicide") {
    return {
      text: t("ui:illegal-move-suicide", undefined, "Illegal move: suicide (no liberties)"),
      isIllegalMove: true,
    };
  }
  if (low === "single stone suicide") {
    return {
      text: t("ui:illegal-move-single-suicide", undefined, "Illegal move: single-stone suicide"),
      isIllegalMove: true,
    };
  }
  if (low === "ko") {
    return {
      text: t("ui:illegal-move-ko", undefined, "Illegal move: Ko (cannot recapture immediately)"),
      isIllegalMove: true,
    };
  }
  if (low === "space occupied") {
    return {
      text: t("ui:illegal-move-occupied", undefined, "Illegal move: intersection is already occupied"),
      isIllegalMove: true,
    };
  }
  if (low.includes("outside of board")) {
    return {
      text: t("ui:illegal-move-outside", undefined, "Illegal move: outside board coordinates"),
      isIllegalMove: true,
    };
  }
  return {
    text: t("ui:illegal-move-generic", { reason }, "Illegal move: {reason}"),
    isIllegalMove: true,
  };
}

export function StatusBanner() {
  const statusToast = useKaTrainStore((s) => s.statusToast);
  const setStatusToast = useKaTrainStore((s) => s.setStatusToast);
  const t = useKaTrainStore((s) => s.t);
  const style = statusStyle(statusToast?.kind, statusToast?.level);
  const localized = statusToast?.message ? localizeStatusMessage(statusToast.message, t) : null;
  const dismissMs = localized?.isIllegalMove ? 3500 : style.autoDismissMs;

  useEffect(() => {
    if (!statusToast || dismissMs == null) return;
    const timer = setTimeout(() => setStatusToast(null), dismissMs);
    return () => clearTimeout(timer);
  }, [statusToast, dismissMs, setStatusToast]);

  if (!localized) return null;
  const isError = style.tone === "error";

  return (
    <div
      className={cn(
        "fixed bottom-3 left-3 z-40 flex max-w-md items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] shadow-lg backdrop-blur-md",
        style.container
      )}
    >
      {isError ? <AlertCircle className={cn("h-3.5 w-3.5 shrink-0", style.icon)} /> : <Info className={cn("h-3.5 w-3.5 shrink-0", style.icon)} />}
      <span className="min-w-0 truncate">{localized.text}</span>
      <button
        type="button"
        onClick={() => setStatusToast(null)}
        className="ml-1 shrink-0 rounded p-0.5 opacity-60 transition hover:opacity-100"
        title={t("ui:close", undefined, "Close")}
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}
