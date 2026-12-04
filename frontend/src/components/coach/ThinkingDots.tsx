import { cn } from "@/lib/utils";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

/**
 * Three low-amplitude dots for the coach's "thinking" state.
 *
 * The label stays visible to assistive tech; the dots are decorative. Keeping the
 * animation CSS-only avoids a React timer for something this small.
 */
export function ThinkingDots({ label, className }: { label?: string; className?: string }) {
  const t = useKaTrainStore((s) => s.t);
  const displayLabel = label ?? t("coach:thinking", undefined, "Thinking");
  return (
    <span role="status" aria-live="polite" className={cn("inline-flex items-center gap-1.5", className)}>
      <span>{displayLabel}</span>
      <span aria-hidden="true" className="inline-flex items-end gap-0.5">
        <span className="coach-thinking-dot h-1 w-1 rounded-full bg-current" />
        <span className="coach-thinking-dot h-1 w-1 rounded-full bg-current" />
        <span className="coach-thinking-dot h-1 w-1 rounded-full bg-current" />
      </span>
    </span>
  );
}
