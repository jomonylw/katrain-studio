import { useEffect, useRef, useState } from "react";

import { EvalChart } from "@/components/sidebar/EvalChart";
import { MatchClock } from "@/components/sidebar/MatchClock";
import { MoveInspectorTabs } from "@/components/sidebar/MoveInspectorTabs";
import { MoveTreeCanvas } from "@/components/sidebar/MoveTreeCanvas";
import { PlayerCards } from "@/components/sidebar/PlayerCards";
import { cn } from "@/lib/utils";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

const STORAGE_KEY = "katrain_sidebar_width";
const DEFAULT_WIDTH = 370;
const MIN_WIDTH = 320;
const MAX_WIDTH = 520;

function readSavedWidth(): number {
  try {
    const raw = Number(localStorage.getItem(STORAGE_KEY));
    if (Number.isFinite(raw) && raw >= MIN_WIDTH && raw <= MAX_WIDTH) return raw;
  } catch {
    // ignore storage errors
  }
  return DEFAULT_WIDTH;
}

export function RightSidebar() {
  const t = useKaTrainStore((s) => s.t);
  const [width, setWidth] = useState<number>(readSavedWidth);
  const [dragging, setDragging] = useState(false);
  const startRef = useRef<{ x: number; width: number } | null>(null);

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: MouseEvent) => {
      if (!startRef.current) return;
      const delta = startRef.current.x - e.clientX;
      const maxAllowed = Math.min(MAX_WIDTH, Math.floor(window.innerWidth * 0.5));
      const next = Math.max(MIN_WIDTH, Math.min(maxAllowed, Math.round(startRef.current.width + delta)));
      setWidth(next);
    };
    const onUp = () => {
      setDragging(false);
      startRef.current = null;
      document.body.style.cursor = "";
    };
    document.body.style.cursor = "col-resize";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      document.body.style.cursor = "";
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [dragging]);

  useEffect(() => {
    if (dragging) return;
    try {
      localStorage.setItem(STORAGE_KEY, String(width));
    } catch {
      // ignore storage errors
    }
  }, [width, dragging]);

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    startRef.current = { x: e.clientX, width };
    setDragging(true);
  };

  return (
    <aside
      style={{ width }}
      className="relative flex h-full shrink-0 flex-col gap-2.5 border-l border-border bg-background/70 p-2.5 overflow-hidden select-none"
    >
      {/* Draggable resize handle on the left edge (double-click to reset) */}
      <div
        role="separator"
        aria-orientation="vertical"
        title={t("ui:resize-sidebar-tip", undefined, "Drag to resize sidebar (double-click to reset)")}
        onMouseDown={startResize}
        onDoubleClick={() => setWidth(DEFAULT_WIDTH)}
        className={cn(
          "absolute inset-y-0 -left-1 z-20 w-2 cursor-col-resize transition-colors",
          dragging ? "bg-primary/45" : "hover:bg-primary/25"
        )}
      />
      <PlayerCards />
      <MatchClock />
      <MoveTreeCanvas />
      <EvalChart />
      <MoveInspectorTabs />
    </aside>
  );
}
