import { Fragment, useEffect, useState } from "react";
import { Clapperboard, CornerDownLeft, Eye, HelpCircle, Sparkles } from "lucide-react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { navigateBoard } from "@/lib/boardNavigation";
import { cn, gtpToCoords } from "@/lib/utils";
import { useCoachStore } from "@/stores/coachStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";
import type { MoveTreeNode } from "@/types/katrain";

/**
 * Match standalone GTP Go coordinates (e.g. R12, Q4, A19), skipping 'I'.
 * Boundary checks are done explicitly without regex lookbehind for maximum WebKit compatibility.
 */
const COORD_TOKEN_RE = /[A-HJ-Za-hj-z](?:1[0-9]|2[0-5]|[1-9])/g;
const ASCII_ALNUM_RE = /[A-Za-z0-9]/;

export interface CoordSegment {
  type: "text" | "coord";
  value: string;
}

export function splitCoords(text: string, boardSize: [number, number] = [19, 19]): CoordSegment[] {
  if (!text) return [];
  const [szx, szy] = boardSize;
  const out: CoordSegment[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(COORD_TOKEN_RE)) {
    const raw = match[0];
    const index = match.index ?? 0;
    const prevChar = index > 0 ? text[index - 1] : "";
    const nextChar = index + raw.length < text.length ? text[index + raw.length] : "";
    if ((prevChar && ASCII_ALNUM_RE.test(prevChar)) || (nextChar && ASCII_ALNUM_RE.test(nextChar))) {
      continue;
    }

    const upper = raw.toUpperCase();
    const coords = gtpToCoords(upper);
    const inBounds = coords !== null && coords[0] >= 0 && coords[0] < szx && coords[1] >= 0 && coords[1] < szy;
    if (!inBounds) continue;

    if (index > lastIndex) {
      out.push({ type: "text", value: text.slice(lastIndex, index) });
    }
    out.push({ type: "coord", value: upper });
    lastIndex = index + raw.length;
  }

  if (lastIndex < text.length) {
    out.push({ type: "text", value: text.slice(lastIndex) });
  }
  return out;
}

function findPlayedNode(nodes: MoveTreeNode[] | undefined, coords: [number, number]): MoveTreeNode | null {
  if (!nodes) return null;
  let match: MoveTreeNode | null = null;
  for (const node of nodes) {
    const mc = node.move?.coords;
    if (mc && mc[0] === coords[0] && mc[1] === coords[1]) {
      if (!match || node.depth > match.depth) match = node;
    }
  }
  return match;
}

interface CoordChipProps {
  coord: string;
  nodeId?: string | null;
  clickable?: boolean;
  className?: string;
}

export function CoordChip({ coord, nodeId, clickable = true, className }: CoordChipProps) {
  const highlightedCoord = useKaTrainStore((s) => s.highlightedCoord);
  const setHighlightedCoord = useKaTrainStore((s) => s.setHighlightedCoord);
  const gameState = useKaTrainStore((s) => s.gameState);
  const moveTree = useKaTrainStore((s) => s.moveTree);
  const t = useKaTrainStore((s) => s.t);
  const currentNodeId = gameState?.current_node_id ?? null;

  const liveCard = useCoachStore((s) => s.card);
  const pinnedCard = useCoachStore((s) => s.pinnedCard);
  const history = useCoachStore((s) => s.history);
  const askPoint = useCoachStore((s) => s.askPoint);
  const whyMove = useCoachStore((s) => s.whyMove);
  const explainPlayedMove = useCoachStore((s) => s.explainPlayedMove);
  const explainContinuation = useCoachStore((s) => s.explainContinuation);
  const revealCard = useCoachStore((s) => s.revealCard);
  const startDemo = useCoachStore((s) => s.startDemo);
  const showBoardPv = useCoachStore((s) => s.showBoardPv);
  const busy = useCoachStore((s) => s.busy);

  const [open, setOpen] = useState(false);

  const upper = coord.toUpperCase();
  const active = highlightedCoord === upper || open;

  useEffect(() => {
    return () => {
      if (useKaTrainStore.getState().highlightedCoord === upper) {
        useKaTrainStore.getState().setHighlightedCoord(null);
      }
    };
  }, [upper]);

  const handleEnter = () => setHighlightedCoord(upper);
  const handleLeave = () => {
    if (!open && useKaTrainStore.getState().highlightedCoord === upper) {
      setHighlightedCoord(null);
    }
  };

  if (!clickable) {
    return (
      <span
        onMouseEnter={handleEnter}
        onMouseLeave={handleLeave}
        title={t("coach:coord-hover-highlight", undefined, "Hover to highlight this coordinate on the board")}
        className={cn(
          "mx-0.5 inline-flex items-center rounded border px-1 py-0 font-mono text-[0.92em] font-semibold transition-colors",
          active
            ? "border-sky-500/60 bg-sky-500/15 text-sky-600 dark:text-sky-300"
            : "border-border/80 bg-secondary/70 text-foreground/90 hover:border-sky-500/50 hover:bg-sky-500/12 hover:text-sky-600 dark:hover:text-sky-300",
          className
        )}
      >
        {upper}
      </span>
    );
  }

  // Classify this coordinate's role in the current board & evidence context
  const targetNodeId = nodeId ?? currentNodeId;
  const activeCard =
    (targetNodeId && history[targetNodeId]) ||
    (liveCard && liveCard.nodeId === targetNodeId ? liveCard : null) ||
    pinnedCard ||
    liveCard;
  const evidence = activeCard?.evidence ?? null;
  const pt = gtpToCoords(upper);
  const occupied = Boolean(pt && gameState?.stones?.some((s) => s.x === pt[0] && s.y === pt[1]));
  const playedNode = occupied && pt ? findPlayedNode(moveTree?.nodes, pt) : null;
  // Strictly match parent-turn best move (`evidence.best.move`) so next-turn `continuation.move`
  // is never misclassified as `isBest` on opponent-blunder cards.
  const cont = evidence?.continuation ?? null;
  const isBest = Boolean(
    !occupied &&
      evidence?.best?.move?.toUpperCase() === upper &&
      cont?.move?.toUpperCase() !== upper
  );
  const isContinuation = Boolean(
    !occupied &&
      !isBest &&
      (cont?.move?.toUpperCase() === upper || cont?.pv?.some((m) => m.toUpperCase() === upper))
  );
  const parentNodeId =
    (targetNodeId ? moveTree?.nodes?.find((n) => n.id === targetNodeId)?.parent_id : null) ?? null;

  const roleLabel = isBest
    ? t("coach:coord-role-best", undefined, "Recommended best move")
    : isContinuation
      ? t("coach:coord-role-continuation", undefined, "Follow-up move")
      : playedNode
        ? t(
            "coach:coord-role-played",
            {
              move: playedNode.depth,
              color:
                playedNode.move?.player === "B"
                  ? t("coach:color-black", undefined, "Black")
                  : t("coach:color-white", undefined, "White"),
            },
            "Move {move} ({color})"
          )
        : occupied
          ? t("coach:coord-role-stone", undefined, "Stone on board")
          : t("coach:coord-role-empty", undefined, "Empty intersection");

  const itemCls =
    "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[11px] text-foreground transition-colors hover:bg-accent cursor-pointer disabled:opacity-50";

  const runAndClose = (fn: () => void) => {
    setOpen(false);
    setHighlightedCoord(null);
    fn();
  };

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        setHighlightedCoord(nextOpen ? upper : null);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          onMouseEnter={handleEnter}
          onMouseLeave={handleLeave}
          onFocus={handleEnter}
          onBlur={handleLeave}
          onClick={(e) => e.stopPropagation()}
          title={t("coach:coord-hover-click-tip", undefined, "Hover to highlight on board · Click to inspect or ask")}
          className={cn(
            "mx-0.5 inline-flex items-center rounded border px-1 py-0 font-mono text-[0.92em] font-semibold leading-snug transition-colors cursor-pointer",
            active
              ? "border-sky-500/60 bg-sky-500/15 text-sky-600 dark:text-sky-300"
              : "border-border/80 bg-secondary/70 text-foreground/90 hover:border-sky-500/50 hover:bg-sky-500/12 hover:text-sky-600 dark:hover:text-sky-300",
            className
          )}
        >
          {upper}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        side="top"
        sideOffset={6}
        className="w-52 p-1.5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-2 pb-1 pt-0.5 text-[10px] text-muted-foreground">
          <span className="font-mono font-semibold text-foreground">{upper}</span>
          <span className="mx-1">·</span>
          <span>{roleLabel}</span>
        </div>

        {/* 1. Recommended best move */}
        {isBest && (
          <div className="space-y-0.5">
            <button
              type="button"
              className={itemCls}
              onClick={() => runAndClose(() => void startDemo(upper, parentNodeId ?? targetNodeId))}
            >
              <Clapperboard className="h-3.5 w-3.5 text-sky-400" />
              {t("coach:demo-variation", undefined, "Demo this variation")}
            </button>
            <button
              type="button"
              className={itemCls}
              disabled={busy}
              onClick={() =>
                runAndClose(() => {
                  if (activeCard?.evidence) void revealCard(targetNodeId);
                  else void whyMove(upper, parentNodeId ?? targetNodeId);
                })
              }
            >
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
              {t("coach:coord-why-better", undefined, "Why is this better?")}
            </button>
          </div>
        )}

        {/* 2. Opponent's / next player's continuation move */}
        {isContinuation && (
          <div className="space-y-0.5">
            {cont?.pv && cont.pv.length > 0 && (
              <button
                type="button"
                className={itemCls}
                onClick={() =>
                  runAndClose(() => {
                    const nextPlayer: "B" | "W" = evidence?.moment.player === "B" ? "W" : "B";
                    showBoardPv({
                      nodeId: targetNodeId,
                      pv: cont.pv,
                      startPlayer: nextPlayer,
                      kind: "continuation",
                      label: t(
                        "coach:continuation-pv-label",
                        {
                          color:
                            nextPlayer === "B"
                              ? t("coach:color-black", undefined, "Black")
                              : t("coach:color-white", undefined, "White"),
                        },
                        "{color}'s follow-up sequence"
                      ),
                    });
                  })
                }
              >
                <Eye className="h-3.5 w-3.5 text-amber-400" />
                {t("coach:coord-show-continuation-pv", undefined, "Show follow-up on board")}
              </button>
            )}
            <button
              type="button"
              className={itemCls}
              onClick={() => runAndClose(() => void startDemo(upper, targetNodeId))}
            >
              <Clapperboard className="h-3.5 w-3.5 text-sky-400" />
              {t("coach:coord-demo-continuation", undefined, "Step through follow-up variation")}
            </button>
            <button
              type="button"
              className={itemCls}
              disabled={busy}
              onClick={() => runAndClose(() => void explainContinuation(targetNodeId))}
            >
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
              {t("coach:coord-explain-continuation", undefined, "Explain this follow-up intent")}
            </button>
          </div>
        )}

        {/* 3. Already-played stone on the board */}
        {occupied && (
          <div className="space-y-0.5">
            {playedNode ? (
              <>
                <button
                  type="button"
                  className={itemCls}
                  disabled={busy}
                  onClick={() => runAndClose(() => void explainPlayedMove(playedNode.id, "review"))}
                >
                  <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
                  {t("ui:review-played-move", undefined, "Review this move")}
                </button>
                {playedNode.id !== currentNodeId && (
                  <button
                    type="button"
                    className={itemCls}
                    onClick={() => runAndClose(() => void navigateBoard({ action: "node", node_id: playedNode.id }))}
                  >
                    <CornerDownLeft className="h-3.5 w-3.5 text-muted-foreground" />
                    {t("coach:coord-jump-to-move", undefined, "Jump to this move")}
                  </button>
                )}
              </>
            ) : (
              <div className="px-2 py-1 text-[10px] text-muted-foreground">
                {t("coach:coord-stone-occupied", undefined, "Stone already on board (check position on board)")}
              </div>
            )}
          </div>
        )}

        {/* 4. Other empty intersection */}
        {!occupied && !isBest && !isContinuation && (
          <div className="space-y-0.5">
            <button
              type="button"
              className={itemCls}
              disabled={busy}
              onClick={() => runAndClose(() => void askPoint(upper, targetNodeId))}
            >
              <HelpCircle className="h-3.5 w-3.5 text-sky-400" />
              {t("ui:how-is-move", undefined, "How is playing here?")}
            </button>
            <button
              type="button"
              className={itemCls}
              onClick={() => runAndClose(() => void startDemo(upper, targetNodeId))}
            >
              <Clapperboard className="h-3.5 w-3.5 text-emerald-400" />
              {t("coach:coord-demo-here", undefined, "Demo playing here")}
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

interface CoachTextWithCoordsProps {
  text: string;
  nodeId?: string | null;
  clickable?: boolean;
}

export function CoachTextWithCoords({ text, nodeId, clickable = true }: CoachTextWithCoordsProps) {
  const boardSize = useKaTrainStore((s) => s.gameState?.board_size ?? ([19, 19] as [number, number]));
  const segments = splitCoords(text, boardSize);

  return (
    <>
      {segments.map((seg, idx) =>
        seg.type === "coord" ? (
          <CoordChip key={`${seg.value}-${idx}`} coord={seg.value} nodeId={nodeId} clickable={clickable} />
        ) : (
          <Fragment key={idx}>{seg.value}</Fragment>
        )
      )}
    </>
  );
}
