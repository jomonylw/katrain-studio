/** Mirror of `katrain/core/coach_rules.py::thresholds` so the UI can show real numbers. */

import { useKaTrainStore } from "@/stores/useKaTrainStore";

export interface CoachThresholds {
  /** Points lost before the coach speaks. */
  speak: number;
  /** Points lost before the coach draws a marker. */
  marker: number;
}

/**
 * Same formula as the backend: sensitivity 0..1 maps speak to 10..6 points, and the
 * endgame is more lenient by 2 points. Keeping this in one place stops the settings screen
 * from advertising numbers the backend does not use.
 */
export function coachThresholds(sensitivity: number, stage: "opening" | "midgame" | "endgame" = "midgame"): CoachThresholds {
  const s = Math.max(0, Math.min(1, Number.isFinite(sensitivity) ? sensitivity : 0.5));
  let speak = 10 - 4 * s;
  let marker = Math.max(1.5, speak / 2.6);
  if (stage === "endgame") {
    speak += 2;
    marker += 0.5;
  }
  return { speak: Math.round(speak * 100) / 100, marker: Math.round(marker * 100) / 100 };
}

/** One line per coach mode, describing what the mode actually does at this sensitivity. */
export function coachModeSummary(mode: string, sensitivity: number): string {
  const { speak, marker } = coachThresholds(sensitivity);
  const t = useKaTrainStore.getState().t;
  switch (mode) {
    case "off":
      return t("coach:mode-summary-off", undefined, "No model calls and no board markers.");
    case "mark_only":
      return t(
        "coach:mode-summary-mark-only",
        { marker },
        "Mark on board when loss ≥ {marker} pts; coach stays silent."
      );
    case "ask_first":
      return t(
        "coach:mode-summary-ask-first",
        { speak },
        "Ask first when loss ≥ {speak} pts, then explain after you answer."
      );
    case "instant":
      return t(
        "coach:mode-summary-instant",
        { marker },
        "Explain immediately when loss ≥ {marker} pts without asking first."
      );
    default:
      return "";
  }
}
