/**
 * Status banner severity.
 *
 * The backend used to send only a raw numeric `level`, and the UI compared it with `>= 1`
 * to decide "is this an error". KataGo's informational statuses use STATUS_INFO = 1.1, so
 * "KataGo engine ready." was rendered in alarm red and never went away. The backend now
 * sends a semantic `kind`; this module is the single place that turns it into styling.
 */

export type StatusKind = "info" | "teaching" | "error";

export interface StatusStyle {
  tone: StatusKind;
  /** Milliseconds before the banner hides itself; null means it stays until dismissed. */
  autoDismissMs: number | null;
  /** Tailwind classes for the banner container. */
  container: string;
  icon: string;
}

const STYLES: Record<StatusKind, StatusStyle> = {
  info: {
    tone: "info",
    autoDismissMs: 3000,
    container: "border-border bg-card text-muted-foreground",
    icon: "text-muted-foreground",
  },
  teaching: {
    tone: "teaching",
    autoDismissMs: 4000,
    container: "border-amber-500/40 bg-amber-500/10 text-amber-300",
    icon: "text-amber-400",
  },
  error: {
    tone: "error",
    autoDismissMs: null,
    container: "border-red-500/40 bg-red-500/10 text-red-300",
    icon: "text-red-400",
  },
};

/** Map a backend status level onto a kind, for old messages that predate the `kind` field. */
export function kindFromLevel(level: number): StatusKind {
  if (level >= 1000) return "error";
  if (level >= 2) return "teaching";
  return "info";
}

export function statusStyle(kind: StatusKind | undefined | null, level?: number): StatusStyle {
  const resolved = kind ?? (level != null ? kindFromLevel(level) : "info");
  return STYLES[resolved] ?? STYLES.info;
}
