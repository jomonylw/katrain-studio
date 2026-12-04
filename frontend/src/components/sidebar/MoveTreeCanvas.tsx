import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpCircle, ChevronDown, ChevronRight, Trash2 } from "lucide-react";

import { evalColor } from "@/components/board/boardThemes";
import { Button } from "@/components/ui/button";
import { navigateBoard } from "@/lib/boardNavigation";
import { cn } from "@/lib/utils";
import { useCoachStore } from "@/stores/coachStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";
import type { MoveTreeNode } from "@/types/katrain";

interface PositionedNode {
  node: MoveTreeNode;
  x: number;
  y: number;
}

export function MoveTreeCanvas() {
  const moveTree = useKaTrainStore((s) => s.moveTree);
  const rpc = useKaTrainStore((s) => s.rpc);
  const t = useKaTrainStore((s) => s.t);
  const interviewOpen = useCoachStore((s) => Boolean(s.interview && s.interviewOpen));
  const [collapsed, setCollapsed] = useState(false);
  const isCollapsed = collapsed || interviewOpen;
  const scrollRef = useRef<HTMLDivElement>(null);

  const layout = useMemo(() => {
    const nodes = moveTree?.nodes || [];
    if (!nodes.length || !moveTree?.root_id) {
      return { items: [] as PositionedNode[], byId: new Map<string, PositionedNode>(), maxX: 1, maxY: 1 };
    }
    const map = new Map<string, MoveTreeNode>(nodes.map((n) => [n.id, n]));
    const items: PositionedNode[] = [];
    const byId = new Map<string, PositionedNode>();
    let nextRow = 0;

    const place = (id: string, col: number, row: number) => {
      const node = map.get(id);
      if (!node) return;
      const p: PositionedNode = { node, x: col, y: row };
      items.push(p);
      byId.set(id, p);
      if (node.children_ids.length > 0) {
        place(node.children_ids[0], col + 1, row);
        for (let i = 1; i < node.children_ids.length; i++) {
          nextRow += 1;
          place(node.children_ids[i], col + 1, nextRow);
        }
      }
    };

    place(moveTree.root_id, 0, 0);
    const maxX = Math.max(1, ...items.map((i) => i.x));
    const maxY = Math.max(1, ...items.map((i) => i.y));
    return { items, byId, maxX, maxY };
  }, [moveTree]);

  const stepX = 24;
  const stepY = 22;
  const pad = 16;
  const svgW = Math.max(280, (layout.maxX + 1) * stepX + pad * 2);
  const svgH = Math.max(88, (layout.maxY + 1) * stepY + pad * 2);

  // Keep the active move node centered inside the scrollable move tree
  useEffect(() => {
    if (isCollapsed || !scrollRef.current || !moveTree?.current_node_id) return;
    const cur = layout.byId.get(moveTree.current_node_id);
    if (!cur) return;
    const el = scrollRef.current;
    const cx = pad + cur.x * stepX;
    const cy = pad + cur.y * stepY;
    const targetLeft = Math.max(0, cx - el.clientWidth * 0.65);
    const targetTop = Math.max(0, cy - el.clientHeight * 0.5);
    el.scrollTo({ left: targetLeft, top: targetTop, behavior: "smooth" });
  }, [moveTree?.current_node_id, isCollapsed, layout.byId]);

  return (
    <div className={cn("rounded-xl border border-border bg-card px-2.5", isCollapsed ? "py-1.5" : "py-2 space-y-1.5")}>
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          title={isCollapsed ? t("ui:expand-move-tree", undefined, "Expand move tree") : t("ui:collapse-move-tree", undefined, "Collapse move tree")}
          className="flex items-center gap-1 rounded px-0.5 text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
        >
          {isCollapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          <span>{t("ui:move-tree", undefined, "Move tree")}</span>
          {layout.items.length > 1 && (
            <span className="text-[10px] font-normal tabular-nums opacity-70">({layout.items.length - 1})</span>
          )}
        </button>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            className="h-5 w-5"
            title={t("Make Main Branch", undefined, "Make Main Branch")}
            onClick={() => rpc("make_main_branch")}
          >
            <ArrowUpCircle className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="h-5 w-5 text-red-400 hover:text-red-300"
            title={t("Delete Node", undefined, "Delete Node")}
            onClick={() => rpc("delete_node")}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>

      {!isCollapsed && (
      <div ref={scrollRef} className="h-24 w-full overflow-auto rounded-lg bg-secondary/35 border border-border/60">
        <svg width={svgW} height={svgH} className="block">
          {/* Connectors */}
          {layout.items.map(({ node, x, y }) => {
            if (!node.parent_id) return null;
            const parent = layout.byId.get(node.parent_id);
            if (!parent) return null;
            const x1 = pad + parent.x * stepX;
            const y1 = pad + parent.y * stepY;
            const x2 = pad + x * stepX;
            const y2 = pad + y * stepY;
            const onActive = node.is_active_path && parent.node.is_active_path;
            return (
              <path
                key={`e-${node.id}`}
                d={y1 === y2 ? `M ${x1} ${y1} L ${x2} ${y2}` : `M ${x1} ${y1} L ${x1 + stepX * 0.45} ${y2} L ${x2} ${y2}`}
                fill="none"
                stroke={onActive ? "#eab308" : "#64748b"}
                strokeWidth={onActive ? 2 : 1.2}
                strokeOpacity={onActive ? 0.95 : 0.45}
              />
            );
          })}

          {/* Nodes */}
          {layout.items.map(({ node, x, y }) => {
            const cx = pad + x * stepX;
            const cy = pad + y * stepY;
            const isCurrent = node.id === moveTree?.current_node_id;
            const isInsert = node.id === moveTree?.insert_node_id;
            const isBlack = node.move?.player === "B";
            const isPass = Boolean(node.move?.is_pass);
            const nodeTip =
              node.depth === 0
                ? t("ui:game-start", undefined, "Start")
                : `#${node.depth} · ${isBlack ? "B" : "W"} ${isPass ? "Pass" : node.move?.gtp || ""}`;
            return (
              <g
                key={node.id}
                onClick={() => void navigateBoard({ action: "node", node_id: node.id })}
                className="cursor-pointer"
              >
                <title>{nodeTip}</title>
                {isCurrent && (
                  <circle cx={cx} cy={cy} r={10} fill="none" stroke="#eab308" strokeWidth={2} />
                )}
                {isInsert && (
                  <circle cx={cx} cy={cy} r={10} fill="none" stroke="#22c55e" strokeWidth={2} strokeDasharray="2 2" />
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r={7}
                  fill={node.depth === 0 ? "#475569" : isBlack ? "#0f172a" : "#f8fafc"}
                  fillOpacity={isPass ? 0.65 : 1}
                  stroke={
                    node.eval_class !== null
                      ? evalColor(node.eval_class)
                      : isBlack
                        ? isPass
                          ? "rgba(255,255,255,0.68)"
                          : "rgba(255,255,255,0.35)"
                        : "#64748b"
                  }
                  strokeWidth={isPass ? 1.8 : 1.6}
                  strokeDasharray={isPass ? "2.4 1.8" : undefined}
                />
                {node.depth > 0 && (
                  <text
                    x={cx}
                    y={cy + 0.5}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize={7.5}
                    fontWeight={600}
                    fill={isBlack ? "#f8fafc" : "#0f172a"}
                  >
                    {node.depth}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
      )}
    </div>
  );
}
