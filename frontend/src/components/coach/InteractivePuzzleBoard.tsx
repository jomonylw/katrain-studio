import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { BOARD_THEMES, starPointCoords } from "@/components/board/boardThemes";
import type { BoardStone, StoneColor } from "@/lib/puzzleGoRules";
import { coordsToGtp, gtpToCoords } from "@/lib/utils";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

const COORD_LETTERS = "ABCDEFGHJKLMNOPQRSTUVWXYZ";

function drawStone(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  player: StoneColor,
  alpha = 1
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.shadowColor = "rgba(0, 0, 0, 0.38)";
  ctx.shadowBlur = Math.max(1.5, radius * 0.25);
  ctx.shadowOffsetX = radius * 0.07;
  ctx.shadowOffsetY = radius * 0.12;

  const grad = ctx.createRadialGradient(
    cx - radius * 0.32,
    cy - radius * 0.32,
    radius * 0.08,
    cx,
    cy,
    radius
  );
  if (player === "B") {
    grad.addColorStop(0, "#475569");
    grad.addColorStop(0.32, "#1e293b");
    grad.addColorStop(1, "#090d12");
  } else {
    grad.addColorStop(0, "#ffffff");
    grad.addColorStop(0.68, "#f1f5f9");
    grad.addColorStop(1, "#cbd5e1");
  }
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.shadowColor = "transparent";
  ctx.lineWidth = Math.max(0.6, radius * 0.04);
  ctx.strokeStyle = player === "B" ? "rgba(255,255,255,0.1)" : "rgba(15,23,42,0.18)";
  ctx.stroke();
  ctx.restore();
}

export interface PuzzleStepOverlay {
  move: string;
  player: StoneColor;
  index: number;
}

interface InteractivePuzzleBoardProps {
  boardSize: number;
  stones: BoardStone[];
  marks?: [number, number, string][];
  region: [number, number, number, number] | null;
  fullBoard: boolean;
  toPlay: StoneColor;
  disabled?: boolean;
  lastMove?: string | null;
  wrongMove?: string | null;
  hintRegion?: [number, number, number, number] | null;
  hintMove?: string | null;
  refuteSteps?: PuzzleStepOverlay[];
  highlightCoord?: string | null;
  onSelectPoint: (gtp: string) => void;
}

export function InteractivePuzzleBoard({
  boardSize,
  stones,
  marks = [],
  region,
  fullBoard,
  toPlay,
  disabled = false,
  lastMove = null,
  wrongMove = null,
  hintRegion = null,
  hintMove = null,
  refuteSteps = [],
  highlightCoord = null,
  onSelectPoint,
}: InteractivePuzzleBoardProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hoverPos, setHoverPos] = useState<[number, number] | null>(null);
  const boardThemeId = useKaTrainStore((s) => s.boardTheme);

  const bounds = useMemo<[number, number, number, number]>(() => {
    if (fullBoard || boardSize <= 9 || !region) {
      return [0, boardSize - 1, 0, boardSize - 1];
    }
    const expandAxis = (lo: number, hi: number, maxSz: number, minSpan = 8): [number, number] => {
      let a = Math.max(0, lo);
      let b = Math.min(maxSz - 1, hi);
      while (b - a < minSpan && (a > 0 || b < maxSz - 1)) {
        if (a > 0) a -= 1;
        if (b - a < minSpan && b < maxSz - 1) b += 1;
      }
      if (a <= 2) a = 0;
      if (b >= maxSz - 3) b = maxSz - 1;
      return [a, b];
    };
    const [x0, x1] = expandAxis(region[0], region[1], boardSize);
    const [y0, y1] = expandAxis(region[2], region[3], boardSize);
    return [x0, x1, y0, y1];
  }, [boardSize, fullBoard, region]);

  const [xmin, xmax, ymin, ymax] = bounds;
  const visX = xmax - xmin + 1;
  const visY = ymax - ymin + 1;

  const occupied = useMemo(() => {
    const set = new Set<string>();
    for (const s of stones) set.add(`${s.x},${s.y}`);
    return set;
  }, [stones]);

  const computeGeometry = useCallback(
    (width: number, height: number) => {
      const margin = 1.1;
      const totalX = visX - 1 + margin * 2;
      const totalY = visY - 1 + margin * 2;
      const padding = 6;
      const cell = Math.max(15, Math.min((width - padding * 2) / totalX, (height - padding * 2) / totalY));
      const boardW = totalX * cell;
      const boardH = totalY * cell;
      const originX = (width - boardW) / 2;
      const originY = (height - boardH) / 2;
      const gridLeft = originX + margin * cell;
      const gridTop = originY + margin * cell;
      return { cell, boardW, boardH, originX, originY, gridLeft, gridTop };
    },
    [visX, visY]
  );

  const clientToBoard = useCallback(
    (clientX: number, clientY: number): [number, number] | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const { cell, gridLeft, gridTop } = computeGeometry(rect.width, rect.height);
      const vx = Math.round((clientX - rect.left - gridLeft) / cell);
      const vy = Math.round((clientY - rect.top - gridTop) / cell);
      if (vx < 0 || vx >= visX || vy < 0 || vy >= visY) return null;
      const bx = xmin + vx;
      const by = ymax - vy;
      if (bx < 0 || bx >= boardSize || by < 0 || by >= boardSize) return null;
      return [bx, by];
    },
    [boardSize, computeGeometry, visX, visY, xmin, ymax]
  );

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const rect = container.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const theme = BOARD_THEMES[boardThemeId] || BOARD_THEMES.kaya;
    const { cell, boardW, boardH, originX, originY, gridLeft, gridTop } = computeGeometry(rect.width, rect.height);
    const stoneR = cell * 0.47;

    const b2c = (bx: number, by: number): [number, number] => [
      gridLeft + (bx - xmin) * cell,
      gridTop + (ymax - by) * cell,
    ];

    // Board wood surface
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.32)";
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 5;
    const bgGrad = ctx.createLinearGradient(originX, originY, originX + boardW, originY + boardH);
    bgGrad.addColorStop(0, theme.bgGradient[0]);
    bgGrad.addColorStop(1, theme.bgGradient[1]);
    ctx.fillStyle = bgGrad;
    ctx.beginPath();
    ctx.roundRect(originX, originY, boardW, boardH, 8);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = theme.borderColor;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.roundRect(originX, originY, boardW, boardH, 8);
    ctx.stroke();

    // Grid lines
    ctx.strokeStyle = theme.lineColor;
    ctx.lineWidth = 1;
    for (let x = xmin; x <= xmax; x++) {
      const [px] = b2c(x, ymin);
      const [, yTop] = b2c(x, ymax);
      const [, yBot] = b2c(x, ymin);
      ctx.beginPath();
      ctx.moveTo(px, yTop);
      ctx.lineTo(px, yBot);
      ctx.stroke();
    }
    for (let y = ymin; y <= ymax; y++) {
      const [xLeft, py] = b2c(xmin, y);
      const [xRight] = b2c(xmax, y);
      ctx.beginPath();
      ctx.moveTo(xLeft, py);
      ctx.lineTo(xRight, py);
      ctx.stroke();
    }

    // Star points
    ctx.fillStyle = theme.lineColor;
    for (const [sx, sy] of starPointCoords(boardSize, boardSize)) {
      if (sx < xmin || sx > xmax || sy < ymin || sy > ymax) continue;
      const [px, py] = b2c(sx, sy);
      ctx.beginPath();
      ctx.arc(px, py, Math.max(2.3, cell * 0.09), 0, Math.PI * 2);
      ctx.fill();
    }

    // Coordinates
    ctx.fillStyle = theme.coordColor;
    ctx.font = `600 ${Math.max(9, Math.min(11, Math.round(cell * 0.3)))}px ui-monospace, monospace`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let x = xmin; x <= xmax; x++) {
      const [px] = b2c(x, ymin);
      const label = COORD_LETTERS[x] || "";
      ctx.fillText(label, px, gridTop - cell * 0.62);
      ctx.fillText(label, px, gridTop + (visY - 1) * cell + cell * 0.62);
    }
    for (let y = ymin; y <= ymax; y++) {
      const [, py] = b2c(xmin, y);
      const label = String(y + 1);
      ctx.fillText(label, gridLeft - cell * 0.62, py);
      ctx.fillText(label, gridLeft + (visX - 1) * cell + cell * 0.62, py);
    }

    // Level 2 Hint: 3x3 dashed focus box
    if (hintRegion) {
      const [hx0, hx1, hy0, hy1] = hintRegion;
      const [lx, ty] = b2c(Math.max(xmin, hx0), Math.min(ymax, hy1));
      const [rx, by] = b2c(Math.min(xmax, hx1), Math.max(ymin, hy0));
      ctx.save();
      ctx.strokeStyle = "#f59e0b";
      ctx.fillStyle = "rgba(245, 158, 11, 0.12)";
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.roundRect(lx - cell * 0.45, ty - cell * 0.45, rx - lx + cell * 0.9, by - ty + cell * 0.9, 6);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Stones
    for (const s of stones) {
      if (s.x < xmin || s.x > xmax || s.y < ymin || s.y > ymax) continue;
      const [px, py] = b2c(s.x, s.y);
      drawStone(ctx, px, py, stoneR, s.player, 1);
    }

    // Target marks (numbered stones to capture/save, or empty-point ko/focus markers)
    for (const [mx, my, label] of marks) {
      if (mx < xmin || mx > xmax || my < ymin || my > ymax) continue;
      const st = stones.find((s) => s.x === mx && s.y === my);
      const [px, py] = b2c(mx, my);
      ctx.save();
      if (st) {
        ctx.strokeStyle = st.player === "B" ? "rgba(251, 191, 36, 0.95)" : "rgba(217, 119, 6, 0.95)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, py, stoneR * 0.52, 0, Math.PI * 2);
        ctx.stroke();
        if (label) {
          ctx.fillStyle = st.player === "B" ? "#fde68a" : "#92400e";
          ctx.font = `700 ${Math.max(9, Math.round(cell * 0.32))}px ui-sans-serif, system-ui, sans-serif`;
          ctx.fillText(label, px, py + 0.5);
        }
      } else {
        // Empty intersection mark (e.g. ko capture spot) — draw a crisp triangle marker
        const r = stoneR * 0.46;
        ctx.strokeStyle = "#d97706";
        ctx.fillStyle = "rgba(245, 158, 11, 0.18)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px, py - r);
        ctx.lineTo(px + r * 0.88, py + r * 0.72);
        ctx.lineTo(px - r * 0.88, py + r * 0.72);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    // Last played move marker
    if (lastMove) {
      const pt = gtpToCoords(lastMove);
      if (pt && pt[0] >= xmin && pt[0] <= xmax && pt[1] >= ymin && pt[1] <= ymax) {
        const st = stones.find((s) => s.x === pt[0] && s.y === pt[1]);
        if (st) {
          const [px, py] = b2c(pt[0], pt[1]);
          ctx.save();
          ctx.strokeStyle = st.player === "B" ? "#ffffff" : "#0f172a";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(px, py, stoneR * 0.38, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // Wrong move red cross marker
    if (wrongMove) {
      const pt = gtpToCoords(wrongMove);
      if (pt && pt[0] >= xmin && pt[0] <= xmax && pt[1] >= ymin && pt[1] <= ymax) {
        const [px, py] = b2c(pt[0], pt[1]);
        drawStone(ctx, px, py, stoneR, toPlay, 0.55);
        ctx.save();
        ctx.strokeStyle = "#ef4444";
        ctx.lineWidth = 2.4;
        const d = stoneR * 0.42;
        ctx.beginPath();
        ctx.moveTo(px - d, py - d);
        ctx.lineTo(px + d, py + d);
        ctx.moveTo(px + d, py - d);
        ctx.lineTo(px - d, py + d);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Level 3 Hint: Best move ring
    if (hintMove) {
      const pt = gtpToCoords(hintMove);
      if (pt && pt[0] >= xmin && pt[0] <= xmax && pt[1] >= ymin && pt[1] <= ymax) {
        const [px, py] = b2c(pt[0], pt[1]);
        ctx.save();
        ctx.fillStyle = "rgba(16, 185, 129, 0.25)";
        ctx.strokeStyle = "#10b981";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(px, py, stoneR * 0.58, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // KataGo refutation steps overlay
    for (const step of refuteSteps) {
      const pt = gtpToCoords(step.move);
      if (!pt || pt[0] < xmin || pt[0] > xmax || pt[1] < ymin || pt[1] > ymax) continue;
      const [px, py] = b2c(pt[0], pt[1]);
      drawStone(ctx, px, py, stoneR, step.player, 0.92);
      ctx.save();
      ctx.fillStyle = step.player === "B" ? "#ffffff" : "#0f172a";
      ctx.font = `700 ${Math.max(10, Math.round(cell * 0.36))}px ui-sans-serif, system-ui, sans-serif`;
      ctx.fillText(String(step.index + 1), px, py + 0.5);
      ctx.restore();
    }

    // Hovered coordinate highlight from LLM coach prose
    if (highlightCoord) {
      const pt = gtpToCoords(highlightCoord);
      if (pt && pt[0] >= xmin && pt[0] <= xmax && pt[1] >= ymin && pt[1] <= ymax) {
        const [px, py] = b2c(pt[0], pt[1]);
        ctx.save();
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(px, py, stoneR * 0.88, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Ghost stone on hover
    if (!disabled && hoverPos && !occupied.has(`${hoverPos[0]},${hoverPos[1]}`)) {
      const [px, py] = b2c(hoverPos[0], hoverPos[1]);
      drawStone(ctx, px, py, stoneR, toPlay, 0.4);
    }

    ctx.restore();
  }, [
    boardSize,
    boardThemeId,
    computeGeometry,
    disabled,
    highlightCoord,
    hintMove,
    hintRegion,
    hoverPos,
    lastMove,
    marks,
    occupied,
    refuteSteps,
    stones,
    toPlay,
    visX,
    visY,
    wrongMove,
    xmin,
    xmax,
    ymin,
    ymax,
  ]);

  useEffect(() => {
    draw();
  }, [draw]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => draw());
    ro.observe(el);
    return () => ro.disconnect();
  }, [draw]);

  return (
    <div ref={containerRef} className="relative h-full w-full select-none">
      <canvas
        ref={canvasRef}
        onMouseMove={(e) => setHoverPos(clientToBoard(e.clientX, e.clientY))}
        onMouseLeave={() => setHoverPos(null)}
        onClick={(e) => {
          if (disabled) return;
          const pt = clientToBoard(e.clientX, e.clientY);
          if (!pt) return;
          if (occupied.has(`${pt[0]},${pt[1]}`)) return;
          onSelectPoint(coordsToGtp(pt[0], pt[1]));
        }}
        className={disabled ? "h-full w-full cursor-default" : "h-full w-full cursor-pointer"}
      />
      {hoverPos && (
        <div className="pointer-events-none absolute bottom-2 right-2 rounded bg-card/85 px-1.5 py-0.5 text-[10px] font-mono text-muted-foreground border border-border">
          {coordsToGtp(hoverPos[0], hoverPos[1])}
        </div>
      )}
    </div>
  );
}
