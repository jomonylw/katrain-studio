import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

import { navigateBoard } from "@/lib/boardNavigation";
import { cn } from "@/lib/utils";
import { useCoachStore } from "@/stores/coachStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

export function EvalChart() {
  const graph = useKaTrainStore((s) => s.graph);
  const t = useKaTrainStore((s) => s.t);
  const interviewOpen = useCoachStore((s) => Boolean(s.interview && s.interviewOpen));
  const [showScore, setShowScore] = useState(true);
  const [showWinrate, setShowWinrate] = useState(true);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const isCollapsed = collapsed || interviewOpen;

  const chartBoxRef = useRef<HTMLDivElement>(null);
  const [measuredWidth, setMeasuredWidth] = useState(340);

  useEffect(() => {
    if (isCollapsed) return;
    const el = chartBoxRef.current;
    if (!el) return;
    const update = () => {
      const w = Math.floor(el.getBoundingClientRect().width);
      if (w > 60) setMeasuredWidth(w);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isCollapsed]);

  const points = graph?.points || [];
  const width = measuredWidth;
  const height = 96;
  const padX = 8;
  const padY = 10;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const maxIdx = Math.max(1, points.length - 1);
  const scoreVals = points.map((p) => p.score).filter((v): v is number => v !== null && v !== undefined);
  const maxAbsScore = Math.max(10, ...scoreVals.map((v) => Math.abs(v)));

  const toX = (idx: number) => padX + (idx / maxIdx) * plotW;
  const toScoreY = (score: number) => {
    const clamped = Math.max(-maxAbsScore, Math.min(maxAbsScore, score));
    return padY + (1 - (clamped + maxAbsScore) / (2 * maxAbsScore)) * plotH;
  };
  const toWinY = (wr: number) => {
    const clamped = Math.max(-50, Math.min(50, wr));
    return padY + (1 - (clamped + 50) / 100) * plotH;
  };

  const buildPath = (getter: (p: (typeof points)[0]) => number | null, yFn: (v: number) => number) => {
    let d = "";
    points.forEach((p, idx) => {
      const val = getter(p);
      if (val === null || val === undefined) return;
      const x = toX(idx).toFixed(1);
      const y = yFn(val).toFixed(1);
      d += d ? ` L ${x} ${y}` : `M ${x} ${y}`;
    });
    return d;
  };

  const scorePath = showScore ? buildPath((p) => p.score, toScoreY) : "";
  const winPath = showWinrate ? buildPath((p) => p.winrate, toWinY) : "";

  const currentIdx = Math.min(points.length - 1, Math.max(0, graph?.current_index ?? 0));
  const activePt = hoverIdx !== null ? points[hoverIdx] : points[currentIdx];

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!points.length) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const idx = Math.max(0, Math.min(points.length - 1, Math.round(((relX - padX) / plotW) * maxIdx)));
    const target = points[idx];
    if (target) void navigateBoard({ action: "node", node_id: target.node_id });
  };

  const handleSvgMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!points.length) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * width;
    const idx = Math.max(0, Math.min(points.length - 1, Math.round(((relX - padX) / plotW) * maxIdx)));
    setHoverIdx(idx);
  };

  return (
    <div className={cn("rounded-xl border border-border bg-card px-2.5", isCollapsed ? "py-1.5" : "py-2 space-y-1.5")}>
      <div className="flex items-center justify-between text-[11px]">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            title={isCollapsed ? t("ui:expand-chart", undefined, "Expand chart") : t("ui:collapse-chart", undefined, "Collapse chart")}
            className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
          >
            {isCollapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setShowScore((v) => !v)}
            className={cn(
              "rounded-md px-1.5 py-0.5 font-medium transition cursor-pointer",
              showScore ? "bg-sky-500/15 text-sky-400" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {t("ui:score", undefined, "Score")}
          </button>
          <button
            type="button"
            onClick={() => setShowWinrate((v) => !v)}
            className={cn(
              "rounded-md px-1.5 py-0.5 font-medium transition cursor-pointer",
              showWinrate ? "bg-emerald-500/15 text-emerald-400" : "text-muted-foreground hover:text-foreground"
            )}
          >
            {t("ui:winrate", undefined, "Win%")}
          </button>
        </div>

        {activePt && (
          <div className="flex items-center gap-2 text-[11px] tabular-nums text-muted-foreground">
            <span>#{activePt.move_number}</span>
            {activePt.score !== null && activePt.score !== undefined && (
              <span className="text-sky-400 font-medium">
                {activePt.score >= 0 ? `B+${activePt.score.toFixed(1)}` : `W+${Math.abs(activePt.score).toFixed(1)}`}
              </span>
            )}
            {activePt.winrate !== null && activePt.winrate !== undefined && (
              <span className="text-emerald-400 font-medium">{(50 + activePt.winrate).toFixed(0)}%</span>
            )}
          </div>
        )}
      </div>

      {!isCollapsed && (
      <div ref={chartBoxRef} className="w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="w-full h-24 cursor-crosshair overflow-visible block"
        onClick={handleSvgClick}
        onMouseMove={handleSvgMove}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {/* Centerline (0 / 50%) */}
        <line
          x1={padX}
          y1={height / 2}
          x2={width - padX}
          y2={height / 2}
          stroke="currentColor"
          strokeOpacity={0.14}
          strokeDasharray="3 3"
        />

        {/* Score path */}
        {scorePath && (
          <path d={scorePath} fill="none" stroke="#38bdf8" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" />
        )}

        {/* Winrate path */}
        {winPath && (
          <path d={winPath} fill="none" stroke="#22c55e" strokeWidth={1.5} strokeOpacity={0.85} strokeLinecap="round" strokeLinejoin="round" />
        )}

        {/* Current move marker line */}
        {points.length > 0 && (
          <line
            x1={toX(currentIdx)}
            y1={padY - 2}
            x2={toX(currentIdx)}
            y2={height - padY + 2}
            stroke="#eab308"
            strokeWidth={1.5}
            strokeOpacity={0.85}
          />
        )}

        {/* Hover line */}
        {hoverIdx !== null && (
          <line
            x1={toX(hoverIdx)}
            y1={padY - 2}
            x2={toX(hoverIdx)}
            y2={height - padY + 2}
            stroke="currentColor"
            strokeOpacity={0.3}
          />
        )}
      </svg>
      </div>
      )}
    </div>
  );
}
