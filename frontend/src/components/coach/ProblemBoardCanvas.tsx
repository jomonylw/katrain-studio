import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { BOARD_THEMES, starPointCoords } from "@/components/board/boardThemes";
import type { CoachProblem } from "@/lib/coachProfile";
import { coordsToGtp, gtpToCoords } from "@/lib/utils";
import { useKaTrainStore } from "@/stores/useKaTrainStore";

const COORD_LETTERS = "ABCDEFGHJKLMNOPQRSTUVWXYZ";

function drawStone(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  player: "B" | "W",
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

interface ProblemBoardCanvasProps {
  problem: CoachProblem;
  fullBoard: boolean;
  guess: string | null;
  verdict: "exact" | "close" | "miss" | null;
  showHint: boolean;
  highlightedCoord?: string | null;
  onSelectPoint: (gtp: string) => void;
}

export function ProblemBoardCanvas({
  problem,
  fullBoard,
  guess,
  verdict,
  showHint,
  highlightedCoord = null,
  onSelectPoint,
}: ProblemBoardCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hoverPos, setHoverPos] = useState<[number, number] | null>(null);
  const boardThemeId = useKaTrainStore((s) => s.boardTheme);

  const szx = problem.board_size?.[0] ?? 19;
  const szy = problem.board_size?.[1] ?? 19;

  // Compute cropped viewport [xmin, xmax, ymin, ymax] ensuring played, best & pv fit comfortably.
  const bounds = useMemo<[number, number, number, number]>(() => {
    if (fullBoard || szx <= 9) {
      return [0, szx - 1, 0, szy - 1];
    }
    let xmin = problem.region ? problem.region[0] : szx - 1;
    let xmax = problem.region ? problem.region[1] : 0;
    let ymin = problem.region ? problem.region[2] : szy - 1;
    let ymax = problem.region ? problem.region[3] : 0;

    const include = (gtp: string | null | undefined, pad = 2) => {
      const pt = gtp ? gtpToCoords(gtp) : null;
      if (!pt) return;
      xmin = Math.min(xmin, Math.max(0, pt[0] - pad));
      xmax = Math.max(xmax, Math.min(szx - 1, pt[0] + pad));
      ymin = Math.min(ymin, Math.max(0, pt[1] - pad));
      ymax = Math.max(ymax, Math.min(szy - 1, pt[1] + pad));
    };

    include(problem.played, 3);
    include(problem.best, 3);
    (problem.pv || []).slice(0, 4).forEach((m) => include(m, 2));

    if (xmin > xmax || ymin > ymax) {
      return [0, szx - 1, 0, szy - 1];
    }

    // Enforce at least a 9x9 window so local shape context feels natural.
    const expandAxis = (lo: number, hi: number, maxSz: number, minSpan = 8): [number, number] => {
      let a = lo;
      let b = hi;
      while (b - a < minSpan && (a > 0 || b < maxSz - 1)) {
        if (a > 0) a -= 1;
        if (b - a < minSpan && b < maxSz - 1) b += 1;
      }
      if (a <= 2) a = 0;
      if (b >= maxSz - 3) b = maxSz - 1;
      return [a, b];
    };

    const [x0, x1] = expandAxis(xmin, xmax, szx);
    const [y0, y1] = expandAxis(ymin, ymax, szy);
    return [x0, x1, y0, y1];
  }, [fullBoard, problem, szx, szy]);

  const [xmin, xmax, ymin, ymax] = bounds;
  const visX = xmax - xmin + 1;
  const visY = ymax - ymin + 1;

  const occupied = useMemo(() => {
    const set = new Set<string>();
    for (const s of problem.stones || []) {
      set.add(`${s.x},${s.y}`);
    }
    return set;
  }, [problem.stones]);

  const computeGeometry = useCallback(
    (width: number, height: number) => {
      const margin = 1.15;
      const totalX = visX - 1 + margin * 2;
      const totalY = visY - 1 + margin * 2;
      const padding = 6;
      const cell = Math.max(14, Math.min((width - padding * 2) / totalX, (height - padding * 2) / totalY));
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
      const vyFromTop = Math.round((clientY - rect.top - gridTop) / cell);
      const bx = xmin + vx;
      const by = ymax - vyFromTop;
      if (bx < xmin || bx > xmax || by < ymin || by > ymax) return null;
      return [bx, by];
    },
    [computeGeometry, xmin, xmax, ymin, ymax]
  );

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width <= 0 || height <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const theme = BOARD_THEMES[boardThemeId] || BOARD_THEMES.kaya;
    const isDarkBoard = boardThemeId === "slate";
    const { cell, boardW, boardH, originX, originY, gridLeft, gridTop } = computeGeometry(width, height);
    const stoneRadius = cell * 0.46;
    const toPx = (bx: number, by: number): [number, number] => [
      gridLeft + (bx - xmin) * cell,
      gridTop + (ymax - by) * cell,
    ];

    // Board surface
    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.35)";
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 5;
    const bgGrad = ctx.createLinearGradient(originX, originY, originX + boardW, originY + boardH);
    bgGrad.addColorStop(0, theme.bgGradient[0]);
    bgGrad.addColorStop(1, theme.bgGradient[1]);
    ctx.fillStyle = bgGrad;
    ctx.beginPath();
    ctx.roundRect(originX, originY, boardW, boardH, 10);
    ctx.fill();
    ctx.restore();

    // Border
    ctx.save();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = theme.borderColor;
    ctx.beginPath();
    ctx.roundRect(originX, originY, boardW, boardH, 10);
    ctx.stroke();
    ctx.restore();

    // Grid lines (extend slightly on cropped interior sides to signal continuation)
    const stubLeft = xmin > 0 ? cell * 0.32 : 0;
    const stubRight = xmax < szx - 1 ? cell * 0.32 : 0;
    const stubTop = ymax < szy - 1 ? cell * 0.32 : 0;
    const stubBottom = ymin > 0 ? cell * 0.32 : 0;

    ctx.save();
    ctx.strokeStyle = theme.lineColor;
    ctx.lineWidth = Math.max(0.8, cell * 0.032);
    for (let bx = xmin; bx <= xmax; bx++) {
      const [px] = toPx(bx, ymin);
      ctx.beginPath();
      ctx.moveTo(px, gridTop - stubTop);
      ctx.lineTo(px, gridTop + (visY - 1) * cell + stubBottom);
      ctx.stroke();
    }
    for (let by = ymin; by <= ymax; by++) {
      const [, py] = toPx(xmin, by);
      ctx.beginPath();
      ctx.moveTo(gridLeft - stubLeft, py);
      ctx.lineTo(gridLeft + (visX - 1) * cell + stubRight, py);
      ctx.stroke();
    }

    // Star points inside visible region
    ctx.fillStyle = theme.lineColor;
    for (const [sx, sy] of starPointCoords(szx, szy)) {
      if (sx < xmin || sx > xmax || sy < ymin || sy > ymax) continue;
      const [px, py] = toPx(sx, sy);
      ctx.beginPath();
      ctx.arc(px, py, Math.max(2, cell * 0.09), 0, Math.PI * 2);
      ctx.fill();
    }

    // Coordinates along bottom & left edges
    ctx.fillStyle = theme.coordColor;
    ctx.font = `600 ${Math.max(9, Math.round(cell * 0.3))}px Inter, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (let bx = xmin; bx <= xmax; bx++) {
      const [px] = toPx(bx, ymin);
      ctx.fillText(COORD_LETTERS[bx] ?? "", px, gridTop + (visY - 1) * cell + cell * 0.72);
    }
    for (let by = ymin; by <= ymax; by++) {
      const [, py] = toPx(xmin, by);
      ctx.fillText(String(by + 1), gridLeft - cell * 0.72, py);
    }
    ctx.restore();

    // Stones
    for (const s of problem.stones || []) {
      if (s.x < xmin || s.x > xmax || s.y < ymin || s.y > ymax) continue;
      const [px, py] = toPx(s.x, s.y);
      drawStone(ctx, px, py, stoneRadius, s.player, 1);
    }

    // Optional hint before answering: show where the original mistake was played (coral dashed ring)
    if (showHint && !verdict && problem.played) {
      const playedPt = gtpToCoords(problem.played);
      if (playedPt && playedPt[0] >= xmin && playedPt[0] <= xmax && playedPt[1] >= ymin && playedPt[1] <= ymax) {
        const [px, py] = toPx(playedPt[0], playedPt[1]);
        ctx.save();
        ctx.strokeStyle = "rgba(239, 68, 68, 0.75)";
        ctx.lineWidth = Math.max(1.6, cell * 0.065);
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(px, py, stoneRadius * 0.82, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Hover ghost stone while unanswered
    if (!verdict && hoverPos && !occupied.has(`${hoverPos[0]},${hoverPos[1]}`)) {
      const [px, py] = toPx(hoverPos[0], hoverPos[1]);
      drawStone(ctx, px, py, stoneRadius, problem.player, 0.48);
    }

    // Post-answer overlays: played mistake, user guess, and best PV sequence
    if (verdict) {
      // Original mistake marker
      if (problem.played) {
        const playedPt = gtpToCoords(problem.played);
        if (playedPt && playedPt[0] >= xmin && playedPt[0] <= xmax && playedPt[1] >= ymin && playedPt[1] <= ymax) {
          const [px, py] = toPx(playedPt[0], playedPt[1]);
          ctx.save();
          ctx.strokeStyle = "rgba(239, 68, 68, 0.8)";
          ctx.lineWidth = Math.max(1.5, cell * 0.06);
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.arc(px, py, stoneRadius * 0.78, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }

      // User's guess marker (if not exact)
      if (guess && verdict !== "exact") {
        const guessPt = gtpToCoords(guess);
        if (guessPt && guessPt[0] >= xmin && guessPt[0] <= xmax && guessPt[1] >= ymin && guessPt[1] <= ymax) {
          const [px, py] = toPx(guessPt[0], guessPt[1]);
          drawStone(ctx, px, py, stoneRadius, problem.player, 0.55);
          ctx.save();
          ctx.strokeStyle = verdict === "close" ? "#f59e0b" : "#ef4444";
          ctx.lineWidth = Math.max(2, cell * 0.08);
          ctx.beginPath();
          ctx.arc(px, py, stoneRadius * 1.05, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Best move + PV sequence
      const pvSeq = problem.pv && problem.pv.length > 0 ? problem.pv : problem.best ? [problem.best] : [];
      let curPlayer: "B" | "W" = problem.player;
      const seen = new Set<string>(occupied);
      pvSeq.slice(0, 6).forEach((gtp, idx) => {
        const pt = gtpToCoords(gtp);
        if (
          pt &&
          pt[0] >= xmin &&
          pt[0] <= xmax &&
          pt[1] >= ymin &&
          pt[1] <= ymax &&
          !seen.has(`${pt[0]},${pt[1]}`)
        ) {
          seen.add(`${pt[0]},${pt[1]}`);
          const [px, py] = toPx(pt[0], pt[1]);
          drawStone(ctx, px, py, stoneRadius, curPlayer, idx === 0 ? 0.94 : 0.72);
          ctx.fillStyle = curPlayer === "B" ? "#f8fafc" : "#0f172a";
          ctx.font = `700 ${Math.max(9, Math.round(cell * 0.34))}px Inter, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(String(idx + 1), px, py + 0.5);
          if (idx === 0) {
            ctx.save();
            ctx.strokeStyle = isDarkBoard ? "#38bdf8" : "#0284c7";
            ctx.lineWidth = Math.max(2, cell * 0.08);
            ctx.beginPath();
            ctx.arc(px, py, stoneRadius * 1.1, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        }
        curPlayer = curPlayer === "B" ? "W" : "B";
      });
    }

    // Hover-linked coordinate highlight from right-side text/chips
    if (highlightedCoord) {
      const hl = gtpToCoords(highlightedCoord);
      if (hl && hl[0] >= xmin && hl[0] <= xmax && hl[1] >= ymin && hl[1] <= ymax) {
        const [px, py] = toPx(hl[0], hl[1]);
        ctx.save();
        // Soft outer glow fill
        ctx.fillStyle = "rgba(245, 158, 11, 0.24)";
        ctx.beginPath();
        ctx.arc(px, py, stoneRadius * 1.32, 0, Math.PI * 2);
        ctx.fill();
        // Crisp high-contrast inner ring
        ctx.strokeStyle = "#f59e0b";
        ctx.lineWidth = Math.max(2.5, cell * 0.1);
        ctx.shadowColor = "rgba(245, 158, 11, 0.7)";
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(px, py, stoneRadius * 1.15, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }
  }, [boardThemeId, computeGeometry, guess, highlightedCoord, hoverPos, occupied, problem, showHint, szx, szy, verdict, visX, visY, xmin, xmax, ymin, ymax]);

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

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (verdict) return;
    const pt = clientToBoard(e.clientX, e.clientY);
    if (!pt) return;
    if (occupied.has(`${pt[0]},${pt[1]}`)) return;
    onSelectPoint(coordsToGtp(pt[0], pt[1]));
  };

  return (
    <div ref={containerRef} className="relative h-full w-full select-none">
      <canvas
        ref={canvasRef}
        onMouseMove={(e) => setHoverPos(clientToBoard(e.clientX, e.clientY))}
        onMouseLeave={() => setHoverPos(null)}
        onClick={handleClick}
        className={verdict ? "h-full w-full cursor-default" : "h-full w-full cursor-pointer"}
      />
      {hoverPos && !verdict && (
        <div className="pointer-events-none absolute bottom-1.5 right-2 rounded bg-card/80 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground border border-border">
          {coordsToGtp(hoverPos[0], hoverPos[1])}
        </div>
      )}
    </div>
  );
}
