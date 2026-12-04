import { useEffect } from "react";
import {
  Clapperboard,
  CornerDownLeft,
  HelpCircle,
  Sparkles,
  X,
} from "lucide-react";

import { navigateBoard } from "@/lib/boardNavigation";
import { cn } from "@/lib/utils";
import { useCoachStore } from "@/stores/coachStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";
import type { MoveTreeNode } from "@/types/katrain";

/** Small menu shown for double-click / right-click on a board point. */
export function AskPointMenu() {
  const menu = useCoachStore((s) => s.askMenu);
  const coachEnabled = useSettingsStore((s) => s.coach.mode !== "off");
  const closeMenu = useCoachStore((s) => s.closeAskMenu);
  const askPoint = useCoachStore((s) => s.askPoint);
  const startDemo = useCoachStore((s) => s.startDemo);
  const explainPlayedMove = useCoachStore((s) => s.explainPlayedMove);
  const gameState = useKaTrainStore((s) => s.gameState);
  const moveTree = useKaTrainStore((s) => s.moveTree);
  const nodeId = gameState?.current_node_id ?? null;
  const t = useKaTrainStore((s) => s.t);

  useEffect(() => {
    if (!coachEnabled && menu) closeMenu();
  }, [coachEnabled, menu, closeMenu]);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.("[data-ask-menu]")) return;
      closeMenu();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [menu, closeMenu]);

  if (!menu || !coachEnabled) return null;
  const occupied = Boolean(gameState?.stones?.some((s) => s.x === menu.coords[0] && s.y === menu.coords[1]));
  const playedNode = occupied ? findPlayedNode(moveTree?.nodes, menu.coords) : null;
  const left = Math.min(menu.x, window.innerWidth - 215);
  const top = Math.min(menu.y, window.innerHeight - 205);

  const item = "flex w-full items-center gap-2 px-2.5 py-2 text-left text-[11px] transition-colors hover:bg-accent";
  const nextColor =
    gameState?.next_player === "W"
      ? t("coach:color-white", undefined, "White")
      : t("coach:color-black", undefined, "Black");
  const header = playedNode
    ? t(
        "coach:ask-menu-header",
        {
          coord: menu.gtp,
          move: playedNode.depth,
          color:
            playedNode.move?.player === "B"
              ? t("coach:color-black", undefined, "Black")
              : t("coach:color-white", undefined, "White"),
        },
        "{coord} · Move {move} · {color}"
      )
    : t("coach:ask-menu-empty-header", { coord: menu.gtp, color: nextColor }, "{coord} · {color} to play");

  return (
    <div
      data-ask-menu
      style={{ left, top }}
      className={cn(
        "fixed z-50 w-52 overflow-hidden rounded-xl border border-border bg-card py-1 shadow-lg",
        "animate-in fade-in zoom-in-95"
      )}
    >
      <div className="px-2.5 pb-1 pt-0.5 font-mono text-[10px] text-muted-foreground">{header}</div>

      {playedNode ? (
        <>
          <button
            type="button"
            className={item}
            onClick={() => {
              closeMenu();
              void explainPlayedMove(playedNode.id, "review");
            }}
          >
            <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
            {t("ui:review-played-move", undefined, "Review this move")}
          </button>
          {playedNode.id !== nodeId && (
            <button
              type="button"
              className={item}
              onClick={() => {
                closeMenu();
                void navigateBoard({ action: "node", node_id: playedNode.id });
              }}
            >
              <CornerDownLeft className="h-3.5 w-3.5 text-muted-foreground" />
              {t("ui:go-to-move", undefined, "Go to this move")}
            </button>
          )}
        </>
      ) : (
        <>
          <button
            type="button"
            className={item}
            onClick={() => {
              closeMenu();
              void askPoint(menu.gtp, nodeId);
            }}
          >
            <HelpCircle className="h-3.5 w-3.5 text-primary" />
            {t("ui:how-is-move", undefined, "How is playing here?")}
          </button>
          <button
            type="button"
            className={item}
            onClick={() => {
              closeMenu();
              void startDemo(menu.gtp, nodeId);
            }}
          >
            <Clapperboard className="h-3.5 w-3.5 text-emerald-400" />
            {t("coach:coord-demo-here", undefined, "Demo playing here")}
          </button>
        </>
      )}

      <button type="button" className={cn(item, "text-muted-foreground")} onClick={closeMenu}>
        <X className="h-3.5 w-3.5" />
        {t("ui:cancel", undefined, "Cancel")}
      </button>
    </div>
  );
}

function findPlayedNode(nodes: MoveTreeNode[] | undefined, coords: [number, number]): MoveTreeNode | null {
  if (!nodes?.length) return null;
  return (
    nodes
      .filter(
        (node) =>
          node.is_active_path &&
          node.move?.coords?.[0] === coords[0] &&
          node.move.coords[1] === coords[1]
      )
      .sort((a, b) => b.depth - a.depth)[0] ?? null
  );
}
