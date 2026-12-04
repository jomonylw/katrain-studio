import { useEffect } from "react";
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useCoachStore } from "@/stores/coachStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

const STEP_MS = 1100;

/** Read-only PV player: lives in Play mode as an overlay, never touches the tree. */
export function DemoPlayer() {
  const demo = useCoachStore((s) => s.demo);
  const step = useCoachStore((s) => s.demoStep);
  const toggle = useCoachStore((s) => s.demoToggle);
  const stop = useCoachStore((s) => s.demoStop);
  const t = useKaTrainStore((s) => s.t);
  const playing = demo?.playing ?? false;
  const total = demo?.steps.length ?? 0;

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      const current = useCoachStore.getState().demo;
      if (!current || !current.playing) return;
      if (current.index >= current.steps.length - 1) {
        useCoachStore.setState({ demo: { ...current, playing: false } });
        return;
      }
      useCoachStore.getState().demoStep(1);
    }, STEP_MS);
    return () => clearInterval(timer);
  }, [playing]);

  if (!demo) return null;
  const current = demo.steps[demo.index];
  const done = demo.index >= total - 1;

  return (
    <div className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-border bg-card/95 px-3 py-2 shadow-xl backdrop-blur">
      <span className="text-[11px] text-muted-foreground tabular-nums">
        {demo.index + 1}/{total}
      </span>
      <span className="font-mono text-xs font-semibold text-foreground">{current?.move}</span>
      <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] text-muted-foreground">
        {current?.player === "B"
          ? t("coach:color-black", undefined, "Black")
          : t("coach:color-white", undefined, "White")}
      </span>

      <div className="mx-1 flex items-center gap-0.5">
        <Button size="icon-sm" variant="ghost" onClick={() => step(-1)} disabled={demo.index === 0}>
          <ChevronLeft className="h-3.5 w-3.5" />
        </Button>
        <Button size="icon-sm" variant="secondary" onClick={toggle}>
          {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
        </Button>
        <Button size="icon-sm" variant="ghost" onClick={() => step(1)} disabled={done}>
          <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>

      {demo.winrate != null && (
        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300 tabular-nums">
          {(demo.winrate * 100).toFixed(1)}%
        </span>
      )}
      {demo.score != null && (
        <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-300 tabular-nums">
          {demo.score.toFixed(1)}
        </span>
      )}

      {done && (
        <Button
          size="sm"
          variant="default"
          className="h-7 gap-1 px-2 text-[11px]"
          onClick={() => {
            const alreadyBeforeMove = Boolean(demo.returnNodeId);
            stop(false);
            if (!alreadyBeforeMove) {
              void useKaTrainStore.getState().rpc("undo", { n_times: 1 });
            }
          }}
        >
          <RotateCcw className="h-3 w-3" />
          {t("coach:replay-move", undefined, "Replay")}
        </Button>
      )}
      <Button size="icon-sm" variant="ghost" onClick={() => stop(true)}>
        <X className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}