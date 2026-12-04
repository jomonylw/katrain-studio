import { useCallback, useEffect, useRef, useState } from "react";
import { Crown, Flame, Trophy, X, Zap } from "lucide-react";

import { BOARD_THEMES, evalColor, starPointCoords } from "@/components/board/boardThemes";
import { computeBoardLiberties, simulateMoveLiberties } from "@/lib/boardLiberties";
import { coordsToGtp, gtpToCoords } from "@/lib/utils";
import { navigateBoard } from "@/lib/boardNavigation";
import { setHoveredPoint } from "@/lib/hoverState";
import type { MoveFeedbackTier } from "@/lib/moveFeedback";
import { useCoachStore } from "@/stores/coachStore";
import { useFeedbackStore } from "@/stores/feedbackStore";
import { useSettingsStore } from "@/stores/settingsStore";
import { useKaTrainStore } from "@/stores/useKaTrainStore";
import type { CandidateMove } from "@/types/katrain";

const COORD_LETTERS = "ABCDEFGHJKLMNOPQRSTUVWXYZ";

function drawFivePointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number
) {
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number
) {
  ctx.beginPath();
  for (let i = 0; i < 8; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (Math.PI / 4) * i - Math.PI / 2;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawDiamond(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r * 0.72, cy);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r * 0.72, cy);
  ctx.closePath();
}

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

  // Soft stone shadow
  ctx.shadowColor = "rgba(0, 0, 0, 0.42)";
  ctx.shadowBlur = Math.max(2, radius * 0.28);
  ctx.shadowOffsetX = radius * 0.08;
  ctx.shadowOffsetY = radius * 0.14;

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

  // Subtle rim for definition
  ctx.shadowColor = "transparent";
  ctx.lineWidth = Math.max(0.6, radius * 0.04);
  ctx.strokeStyle = player === "B" ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.18)";
  ctx.stroke();

  ctx.restore();
}

interface HintTone {
  /** Base semantic RGB for flat translucent fills & rings (matches KaTrain Studio eval palette). */
  rgb: [number, number, number];
  /** Darker border stroke for filled discs. */
  stroke: string;
  /** High-contrast text color on solid/semi-solid disc fill. */
  textOnFill: string;
}

function hintTone(pointsLost: number, colorblind: boolean): HintTone {
  if (colorblind) {
    if (pointsLost <= 0.5) return { rgb: [59, 130, 246], stroke: "#1d4ed8", textOnFill: "#ffffff" };
    if (pointsLost <= 2.0) return { rgb: [234, 179, 8], stroke: "#a16207", textOnFill: "#1c1917" };
    if (pointsLost <= 5.0) return { rgb: [249, 115, 22], stroke: "#c2410c", textOnFill: "#ffffff" };
    return { rgb: [236, 72, 153], stroke: "#be185d", textOnFill: "#ffffff" };
  }
  if (pointsLost <= 0.5) return { rgb: [34, 197, 94], stroke: "#15803d", textOnFill: "#052e16" };
  if (pointsLost <= 2.0) return { rgb: [234, 179, 8], stroke: "#a16207", textOnFill: "#1c1917" };
  if (pointsLost <= 5.0) return { rgb: [249, 115, 22], stroke: "#c2410c", textOnFill: "#ffffff" };
  return { rgb: [239, 68, 68], stroke: "#b91c1c", textOnFill: "#ffffff" };
}

export function GoBoardCanvas() {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fxCanvasRef = useRef<HTMLCanvasElement>(null);
  const [hoverPos, setHoverPos] = useState<[number, number] | null>(null);
  const [roiDragStart, setRoiDragStart] = useState<[number, number] | null>(null);
  const [roiDragEnd, setRoiDragEnd] = useState<[number, number] | null>(null);

  const gameState = useKaTrainStore((s) => s.gameState);
  const analysis = useKaTrainStore((s) => s.analysis);
  const config = useKaTrainStore((s) => s.config);
  const boardThemeId = useKaTrainStore((s) => s.boardTheme);
  const showCoordinates = useKaTrainStore((s) => s.showCoordinates);
  const showMoveNumbers = useKaTrainStore((s) => s.showMoveNumbers);
  const selectingRoi = useKaTrainStore((s) => s.selectingRoi);
  const setSelectingRoi = useKaTrainStore((s) => s.setSelectingRoi);
  const overlays = useKaTrainStore((s) => s.overlays);
  const scoreHighlight = useKaTrainStore((s) => s.scoreHighlight);
  const hoveredCandidate = useKaTrainStore((s) => s.hoveredCandidate);
  const setHoveredCandidate = useKaTrainStore((s) => s.setHoveredCandidate);
  const highlightedCoord = useKaTrainStore((s) => s.highlightedCoord);
  const peekingHints = useKaTrainStore((s) => s.peekingHints);
  const rpc = useKaTrainStore((s) => s.rpc);
  const t = useKaTrainStore((s) => s.t);
  const liveCoachCard = useCoachStore((s) => s.card);
  const coachHistory = useCoachStore((s) => s.history);
  const zen = useKaTrainStore((s) => s.zen);
  const coachEnabled = useSettingsStore((s) => s.coach.mode !== "off") && zen === 0;
  const currentNodeId = gameState?.current_node_id ?? null;
  const coachCard =
    liveCoachCard && liveCoachCard.nodeId === currentNodeId
      ? liveCoachCard
      : currentNodeId
        ? (coachHistory[currentNodeId] ?? null)
        : null;
  const coachPv = coachEnabled ? (coachCard?.pv ?? null) : null;
  const coachMarkerCard = coachEnabled ? coachCard : null;
  const demo = useCoachStore((s) => s.demo);
  const activeBoardPuzzle = useCoachStore((s) => s.activeBoardPuzzle);
  const setActiveBoardPuzzle = useCoachStore((s) => s.setActiveBoardPuzzle);
  const demoToggle = useCoachStore((s) => s.demoToggle);
  const boardPvOverride = useCoachStore((s) => s.boardPvOverride);
  const lossHeatmap = useCoachStore((s) => s.lossHeatmap);
  const unsettledHighlight = useCoachStore((s) => s.unsettledHighlight);
  const shapeHighlight = useCoachStore((s) => s.shapeHighlight);
  const askPoint = useCoachStore((s) => s.askPoint);
  const guessMode = useCoachStore((s) => s.guessMode);
  const submitGuess = useCoachStore((s) => s.submitGuess);
  const openAskMenu = useCoachStore((s) => s.openAskMenu);
  const activeBurst = useFeedbackStore((s) => s.activeBurst);
  const pinnedBadge = useFeedbackStore((s) => s.pinnedBadge);
  const comboBanner = useFeedbackStore((s) => s.comboBanner);
  const unlockToast = useFeedbackStore((s) => s.unlockToast);
  const clearUnlockToast = useFeedbackStore((s) => s.clearUnlockToast);

  useEffect(() => {
    if (!unlockToast) return;
    const tid = window.setTimeout(() => clearUnlockToast(), 3400);
    return () => window.clearTimeout(tid);
  }, [unlockToast, clearUnlockToast]);

  const boardSize = gameState?.board_size ?? [19, 19];
  const szx = boardSize[0];
  const szy = boardSize[1];
  const visSzX = szx;
  const visSzY = szy;

  const computeGeometry = useCallback(
    (width: number, height: number) => {
      const marginSpaces = showCoordinates ? 1.25 : 0.72;
      const totalX = visSzX - 1 + marginSpaces * 2;
      const totalY = visSzY - 1 + marginSpaces * 2;
      const padding = 10;
      const cell = Math.max(10, Math.min((width - padding * 2) / totalX, (height - padding * 2) / totalY));
      const boardW = totalX * cell;
      const boardH = totalY * cell;
      const originX = (width - boardW) / 2;
      const originY = (height - boardH) / 2;
      const gridLeft = originX + marginSpaces * cell;
      const gridTop = originY + marginSpaces * cell;
      return { cell, boardW, boardH, originX, originY, gridLeft, gridTop };
    },
    [showCoordinates, visSzX, visSzY]
  );

  const clientToBoard = useCallback(
    (clientX: number, clientY: number): [number, number] | null => {
      const canvas = canvasRef.current;
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const { cell, gridLeft, gridTop } = computeGeometry(rect.width, rect.height);
      const vx = Math.round((x - gridLeft) / cell);
      const vyFromTop = Math.round((y - gridTop) / cell);
      const vy = visSzY - 1 - vyFromTop;
      if (vx < 0 || vx >= visSzX || vy < 0 || vy >= visSzY) return null;
      return [vx, vy];
    },
    [computeGeometry, visSzX, visSzY]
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
    const { cell, boardW, boardH, originX, originY, gridLeft, gridTop } = computeGeometry(width, height);
    const stoneRadius = cell * 0.48;
    const toPx = (bx: number, by: number): [number, number] => {
      return [gridLeft + bx * cell, gridTop + (visSzY - 1 - by) * cell];
    };

    // Board outer shadow + rounded surface
    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    const bgGrad = ctx.createLinearGradient(originX, originY, originX + boardW, originY + boardH);
    bgGrad.addColorStop(0, theme.bgGradient[0]);
    bgGrad.addColorStop(1, theme.bgGradient[1]);
    ctx.fillStyle = bgGrad;
    ctx.beginPath();
    ctx.roundRect(originX, originY, boardW, boardH, 10);
    ctx.fill();
    ctx.restore();

    // Subtle procedural wood grain lines
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(originX, originY, boardW, boardH, 10);
    ctx.clip();
    ctx.strokeStyle = theme.grainColor;
    ctx.lineWidth = 1.2;
    for (let i = 0; i < boardH; i += 5) {
      ctx.beginPath();
      ctx.moveTo(originX, originY + i);
      ctx.bezierCurveTo(
        originX + boardW * 0.33,
        originY + i + Math.sin(i * 0.05) * 3,
        originX + boardW * 0.66,
        originY + i - Math.cos(i * 0.04) * 3,
        originX + boardW,
        originY + i
      );
      ctx.stroke();
    }
    ctx.restore();

    // Board border / insert-mode highlight
    ctx.save();
    ctx.lineWidth = gameState?.insert_mode ? 3 : 1.5;
    ctx.strokeStyle = gameState?.insert_mode ? "#eab308" : theme.borderColor;
    ctx.beginPath();
    ctx.roundRect(originX, originY, boardW, boardH, 10);
    ctx.stroke();
    ctx.restore();

    // Grid lines
    ctx.save();
    ctx.strokeStyle = theme.lineColor;
    ctx.lineWidth = Math.max(0.8, cell * 0.032);
    for (let vx = 0; vx < visSzX; vx++) {
      const px = gridLeft + vx * cell;
      ctx.beginPath();
      ctx.moveTo(px, gridTop);
      ctx.lineTo(px, gridTop + (visSzY - 1) * cell);
      ctx.stroke();
    }
    for (let vy = 0; vy < visSzY; vy++) {
      const py = gridTop + vy * cell;
      ctx.beginPath();
      ctx.moveTo(gridLeft, py);
      ctx.lineTo(gridLeft + (visSzX - 1) * cell, py);
      ctx.stroke();
    }

    // Star points
    ctx.fillStyle = theme.lineColor;
    for (const [sx, sy] of starPointCoords(szx, szy)) {
      const [px, py] = toPx(sx, sy);
      ctx.beginPath();
      ctx.arc(px, py, Math.max(2.2, cell * 0.095), 0, Math.PI * 2);
      ctx.fill();
    }

    // Coordinates (all four sides, with subtle active-axis emphasis matching board surface)
    const highlightPt = highlightedCoord ? gtpToCoords(highlightedCoord) : null;
    const validHighlightPt =
      highlightPt && highlightPt[0] >= 0 && highlightPt[0] < visSzX && highlightPt[1] >= 0 && highlightPt[1] < visSzY
        ? highlightPt
        : null;
    const axisPt = validHighlightPt ?? hoverPos;
    const isDarkBoard = boardThemeId === "slate";
    const focusStroke = isDarkBoard ? "#38bdf8" : "#0284c7";
    const focusFill = isDarkBoard ? "rgba(56, 189, 248, 0.18)" : "rgba(2, 132, 199, 0.15)";

    if (showCoordinates) {
      const baseFont = `600 ${Math.max(9, Math.round(cell * 0.31))}px Inter, sans-serif`;
      const activeFont = `700 ${Math.max(9, Math.round(cell * 0.32))}px Inter, sans-serif`;
      const activeAxisColor = validHighlightPt
        ? focusStroke
        : isDarkBoard
          ? "rgba(241, 245, 249, 0.95)"
          : "rgba(20, 14, 8, 0.98)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const topY = gridTop - cell * 0.72;
      const bottomY = gridTop + (visSzY - 1) * cell + cell * 0.72;
      const leftX = gridLeft - cell * 0.72;
      const rightX = gridLeft + (visSzX - 1) * cell + cell * 0.72;

      for (let vx = 0; vx < visSzX; vx++) {
        const label = COORD_LETTERS[vx] ?? "";
        const px = gridLeft + vx * cell;
        const isAxis = axisPt !== null && axisPt[0] === vx;
        ctx.fillStyle = isAxis ? activeAxisColor : theme.coordColor;
        ctx.font = isAxis ? activeFont : baseFont;
        ctx.fillText(label, px, topY);
        ctx.fillText(label, px, bottomY);
      }
      for (let vy = 0; vy < visSzY; vy++) {
        const label = String(vy + 1);
        const py = gridTop + (visSzY - 1 - vy) * cell;
        const isAxis = axisPt !== null && axisPt[1] === vy;
        ctx.fillStyle = isAxis ? activeAxisColor : theme.coordColor;
        ctx.font = isAxis ? activeFont : baseFont;
        ctx.fillText(label, leftX, py);
        ctx.fillText(label, rightX, py);
      }
    }
    ctx.restore();

    // Ownership overlay (under/blended with board; suppressed when focused scoreHighlight is active)
    const trainerColorblind = config?.trainer?.theme === "theme:red-green-colourblind";
    const ownership = overlays.ownership && !scoreHighlight ? analysis?.ownership : null;
    if (ownership && ownership.length >= szx * szy) {
      ctx.save();
      for (let y = 0; y < szy; y++) {
        for (let x = 0; x < szx; x++) {
          const val = ownership[(szy - 1 - y) * szx + x];
          const absVal = Math.min(1, Math.abs(val));
          if (absVal < 0.08) continue;
          const [px, py] = toPx(x, y);
          const size = cell * (0.42 + 0.38 * absVal);
          const half = size / 2;
          const radius = size * 0.28;
          ctx.fillStyle =
            val > 0
              ? `rgba(12, 18, 28, ${(0.12 + absVal * 0.46).toFixed(3)})`
              : `rgba(248, 250, 252, ${(0.16 + absVal * 0.50).toFixed(3)})`;
          ctx.beginPath();
          if (typeof ctx.roundRect === "function") {
            ctx.roundRect(px - half, py - half, size, size, radius);
          } else {
            ctx.rect(px - half, py - half, size, size);
          }
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // Focused score breakdown territory tiles (under stones)
    if (scoreHighlight && scoreHighlight.focus !== "dead") {
      ctx.save();
      const drawTiles = (
        pts: [number, number][],
        fill: string,
        stroke: string | null,
        lineWidth = 1.6
      ) => {
        const size = cell * 0.78;
        const half = size / 2;
        const radius = size * 0.22;
        for (const [tx, ty] of pts) {
          const [px, py] = toPx(tx, ty);
          ctx.fillStyle = fill;
          ctx.beginPath();
          if (typeof ctx.roundRect === "function") {
            ctx.roundRect(px - half, py - half, size, size, radius);
          } else {
            ctx.rect(px - half, py - half, size, size);
          }
          ctx.fill();
          if (stroke) {
            ctx.strokeStyle = stroke;
            ctx.lineWidth = lineWidth;
            ctx.stroke();
          }
        }
      };

      const { focus, leader, blackTerritory, whiteTerritory } = scoreHighlight;
      if (focus === "black") {
        drawTiles(whiteTerritory, "rgba(148, 163, 184, 0.10)", null);
        drawTiles(blackTerritory, "rgba(16, 185, 129, 0.36)", "rgba(5, 150, 105, 0.85)", 1.6);
      } else if (focus === "white") {
        drawTiles(blackTerritory, "rgba(15, 23, 42, 0.10)", null);
        drawTiles(whiteTerritory, "rgba(56, 189, 248, 0.34)", "rgba(2, 132, 199, 0.88)", 1.6);
      } else if (focus === "lead") {
        const bLead = leader === "B";
        const wLead = leader === "W";
        drawTiles(
          blackTerritory,
          bLead ? "rgba(16, 185, 129, 0.40)" : "rgba(15, 23, 42, 0.20)",
          bLead ? "rgba(5, 150, 105, 0.90)" : "rgba(15, 23, 42, 0.35)",
          bLead ? 1.8 : 1.0
        );
        drawTiles(
          whiteTerritory,
          wLead ? "rgba(56, 189, 248, 0.40)" : "rgba(248, 250, 252, 0.30)",
          wLead ? "rgba(2, 132, 199, 0.90)" : "rgba(148, 163, 184, 0.45)",
          wLead ? 1.8 : 1.0
        );
      }
      ctx.restore();
    }

    // Territory loss/gain heatmap & before/after comparison overlay
    if (
      lossHeatmap &&
      (lossHeatmap.nodeId === null || lossHeatmap.nodeId === gameState?.current_node_id)
    ) {
      const mode = lossHeatmap.mode;
      const isDeltaMode = mode === "delta" || mode === "vs_best";
      const arr =
        mode === "before"
          ? lossHeatmap.before
          : mode === "after"
            ? lossHeatmap.after
            : mode === "best"
              ? lossHeatmap.best
              : mode === "vs_best"
                ? lossHeatmap.vsBest
                : lossHeatmap.delta;
      if (arr && arr.length >= szx * szy) {
        const focus = lossHeatmap.focusRegion ?? null;
        const matchesFocus = (x: number, y: number): boolean => {
          if (!focus) return true;
          const band = (v: number, s: number) => (v < s / 3 ? 0 : v >= s - s / 3 ? 2 : 1);
          const qx = (["left", "center", "right"] as const)[band(x, szx)];
          const qy = (["bottom", "center", "top"] as const)[band(y, szy)];
          let area: string;
          let quadrant: string;
          if (qx === "center" && qy === "center") {
            area = "center";
            quadrant = "center";
          } else if (qx === "center") {
            area = "side";
            quadrant = qy;
          } else if (qy === "center") {
            area = "side";
            quadrant = qx;
          } else {
            area = "corner";
            quadrant = `${qy}-${qx}`;
          }
          return area === focus.area && quadrant === focus.quadrant;
        };
        ctx.save();
        for (let y = 0; y < szy; y++) {
          for (let x = 0; x < szx; x++) {
            if (!matchesFocus(x, y)) continue;
            const val = arr[(szy - 1 - y) * szx + x];
            const mag = Math.min(1, Math.abs(val));
            if (isDeltaMode ? mag < 0.12 : mag < 0.08) continue;
            const [px, py] = toPx(x, y);
            const size =
              isDeltaMode
                ? cell * (0.48 + 0.36 * mag)
                : cell * (0.42 + 0.38 * mag);
            const half = size / 2;
            const radius = size * 0.28;
            if (isDeltaMode) {
              ctx.fillStyle =
                val < 0
                  ? `rgba(220, 38, 38, ${(0.14 + mag * 0.42).toFixed(3)})`
                  : `rgba(16, 185, 129, ${(0.12 + mag * 0.38).toFixed(3)})`;
            } else {
              ctx.fillStyle =
                val > 0
                  ? `rgba(12, 18, 28, ${(0.14 + mag * 0.48).toFixed(3)})`
                  : `rgba(248, 250, 252, ${(0.18 + mag * 0.52).toFixed(3)})`;
            }
            ctx.beginPath();
            if (typeof ctx.roundRect === "function") {
              ctx.roundRect(px - half, py - half, size, size, radius);
            } else {
              ctx.rect(px - half, py - half, size, size);
            }
            ctx.fill();
          }
        }
        ctx.restore();
      }
    }

    // Active dead-stone set when scoreHighlight is on (suppresses numbers/dots/liberties underneath dead-stone X)
    const scoreDeadWhiteSet = new Set<string>();
    const scoreDeadBlackSet = new Set<string>();
    const scoreDeadKeys = new Set<string>();
    if (scoreHighlight) {
      const { focus, deadWhite, deadBlack } = scoreHighlight;
      if (focus === "black" || focus === "lead" || focus === "dead") {
        for (const [dx, dy] of deadWhite) {
          const k = `${dx},${dy}`;
          scoreDeadWhiteSet.add(k);
          scoreDeadKeys.add(k);
        }
      }
      if (focus === "white" || focus === "lead" || focus === "dead") {
        for (const [dx, dy] of deadBlack) {
          const k = `${dx},${dy}`;
          scoreDeadBlackSet.add(k);
          scoreDeadKeys.add(k);
        }
      }
    }

    // Stones
    const stones = gameState?.stones || [];
    const occupied = new Set<string>();
    const moveNumbers = gameState?.move_numbers || {};
    for (const s of stones) {
      const sKey = `${s.x},${s.y}`;
      occupied.add(sKey);
      const [px, py] = toPx(s.x, s.y);
      let stoneAlpha = 1;
      if (ownership && ownership.length >= szx * szy) {
        const own = ownership[(szy - 1 - s.y) * szx + s.x];
        const owner = own > 0 ? "B" : "W";
        stoneAlpha = owner === s.player ? 0.85 + 0.15 * Math.abs(own) : 0.72;
      }
      drawStone(ctx, px, py, stoneRadius, s.player, stoneAlpha);

      if (showMoveNumbers && !scoreDeadKeys.has(sKey)) {
        const mnum = moveNumbers[sKey];
        if (mnum !== undefined) {
          ctx.fillStyle = s.player === "B" ? "#f8fafc" : "#0f172a";
          ctx.font = `600 ${Math.max(8, Math.round(cell * 0.34))}px Inter, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(String(mnum), px, py + 0.5);
        }
      }
    }

    // Last move marker (if not showing move numbers)
    if (!showMoveNumbers && gameState?.last_moves) {
      for (const lm of gameState.last_moves) {
        if (!lm.coords) continue;
        if (scoreDeadKeys.has(`${lm.coords[0]},${lm.coords[1]}`)) continue;
        const [px, py] = toPx(lm.coords[0], lm.coords[1]);
        ctx.save();
        ctx.strokeStyle = lm.player === "B" ? "#f8fafc" : "#0f172a";
        ctx.lineWidth = Math.max(1.6, cell * 0.065);
        ctx.beginPath();
        ctx.arc(px, py, stoneRadius * 0.44, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Eval dots on played stones
    if (overlays.eval && analysis?.stone_evals) {
      const showLastN = Number(config?.trainer?.eval_on_show_last ?? 3);
      const maxMove = gameState?.move_number ?? 0;
      const showDotsArr = (config?.trainer?.show_dots as boolean[]) || [true, true, true, true, true, true];
      for (const se of analysis.stone_evals) {
        if (scoreDeadKeys.has(`${se.x},${se.y}`)) continue;
        if (showLastN > 0 && maxMove - se.move_number >= showLastN && se.eval_class >= 4) continue;
        if (showDotsArr[se.eval_class] === false) continue;
        const [px, py] = toPx(se.x, se.y);
        const col = evalColor(se.eval_class, trainerColorblind);
        const dotR = stoneRadius * Math.min(0.46, 0.22 + Math.min(1, Math.max(0, se.points_lost) / 12) * 0.24);
        ctx.save();
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(px, py, dotR, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = "rgba(0,0,0,0.45)";
        ctx.stroke();
        ctx.restore();
      }
    }

    // Dual-side noise-reduced graphical Liberties overlay (Y)
    if (overlays.liberties && stones.length > 0) {
      const avoidRepKeys = new Set<string>();
      if (!showMoveNumbers && gameState?.last_moves) {
        for (const lm of gameState.last_moves) {
          if (lm.coords) avoidRepKeys.add(`${lm.coords[0]},${lm.coords[1]}`);
        }
      }
      const libMap = computeBoardLiberties(stones, szx, szy, avoidRepKeys);
      const hoveredGroup = hoverPos ? libMap.byStone.get(`${hoverPos[0]},${hoverPos[1]}`) ?? null : null;
      const nextPlayer = gameState?.next_player || "B";

      const tierStyle = (libs: number, player: "B" | "W") => {
        if (libs <= 1) {
          return {
            accent: "#ef4444",
            text: player === "B" ? "#fca5a5" : "#dc2626",
            ring: "rgba(239, 68, 68, 0.78)",
            pillBg: "#dc2626",
          };
        }
        if (libs === 2) {
          return {
            accent: "#f59e0b",
            text: player === "B" ? "#fbbf24" : "#d97706",
            ring: "rgba(245, 158, 11, 0.75)",
            pillBg: "#d97706",
          };
        }
        if (libs === 3) {
          return {
            accent: "#0ea5e9",
            text: player === "B" ? "#7dd3fc" : "#0284c7",
            ring: "rgba(14, 165, 233, 0.72)",
            pillBg: "#0284c7",
          };
        }
        return {
          accent: "#10b981",
          text: player === "B" ? "#6ee7b7" : "#059669",
          ring: "rgba(16, 185, 129, 0.72)",
          pillBg: "#059669",
        };
      };

      // 1) Resting layer: only tactical groups (<= 3 liberties), plus 1-liberty atari ring + critical liberty dot
      for (const grp of libMap.groups) {
        if (scoreDeadKeys.size > 0 && grp.stones.some(([gx, gy]) => scoreDeadKeys.has(`${gx},${gy}`))) continue;
        const libs = grp.liberties.length;
        const isHovered = hoveredGroup?.id === grp.id;
        if (libs > 3 && !isHovered) continue;

        const st = tierStyle(libs, grp.player);
        const turnAlpha = isHovered ? 1 : grp.player === nextPlayer ? 1 : 0.78;

        // 1-liberty atari: subtle coral-red halo around every stone + critical sole liberty marker
        if (libs === 1 && !isHovered) {
          ctx.save();
          ctx.globalAlpha = 0.75 * turnAlpha;
          ctx.strokeStyle = st.ring;
          ctx.lineWidth = Math.max(1.5, cell * 0.055);
          for (const [gx, gy] of grp.stones) {
            const [spx, spy] = toPx(gx, gy);
            ctx.beginPath();
            ctx.arc(spx, spy, stoneRadius * 0.96, 0, Math.PI * 2);
            ctx.stroke();
          }
          // Critical sole liberty intersection marker
          const [lx, ly] = grp.liberties[0];
          const [lpx, lpy] = toPx(lx, ly);
          const r = Math.max(3.4, cell * 0.145);
          ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
          ctx.beginPath();
          ctx.arc(lpx, lpy, r + 1.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#ef4444";
          ctx.lineWidth = Math.max(1.6, cell * 0.06);
          ctx.beginPath();
          ctx.arc(lpx, lpy, r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = "#ef4444";
          ctx.beginPath();
          ctx.arc(lpx, lpy, Math.max(1.8, r * 0.44), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // 2) Hover graphical perspective: glowing group outline + subtle stone->liberty guide lines + liberty nodes
      if (hoveredGroup) {
        const libs = hoveredGroup.liberties.length;
        const st = tierStyle(libs, hoveredGroup.player);

        // Subtle stone -> liberty guide lines
        ctx.save();
        ctx.strokeStyle = st.accent;
        ctx.globalAlpha = 0.52;
        ctx.lineWidth = Math.max(1.3, cell * 0.045);
        ctx.lineCap = "round";
        ctx.setLineDash([Math.max(2, cell * 0.08), Math.max(2, cell * 0.07)]);
        for (const edge of hoveredGroup.edges) {
          const [fx, fy] = toPx(edge.from[0], edge.from[1]);
          const [tx, ty] = toPx(edge.to[0], edge.to[1]);
          const dx = tx - fx;
          const dy = ty - fy;
          const dist = Math.hypot(dx, dy) || 1;
          const startOff = stoneRadius * 0.92;
          const endOff = Math.max(4, cell * 0.17);
          if (dist > startOff + endOff) {
            ctx.beginPath();
            ctx.moveTo(fx + (dx / dist) * startOff, fy + (dy / dist) * startOff);
            ctx.lineTo(tx - (dx / dist) * endOff, ty - (dy / dist) * endOff);
            ctx.stroke();
          }
        }
        ctx.restore();

        // Glowing outline on every stone of the hovered group
        ctx.save();
        ctx.strokeStyle = st.accent;
        ctx.shadowColor = st.accent;
        ctx.shadowBlur = Math.max(4, cell * 0.18);
        ctx.lineWidth = Math.max(2, cell * 0.07);
        for (const [gx, gy] of hoveredGroup.stones) {
          const [spx, spy] = toPx(gx, gy);
          ctx.beginPath();
          ctx.arc(spx, spy, stoneRadius * 0.96, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();

        // Liberty nodes on every empty liberty intersection
        const nodeR = Math.max(4, cell * 0.165);
        for (const [lx, ly] of hoveredGroup.liberties) {
          const [lpx, lpy] = toPx(lx, ly);
          ctx.save();
          ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
          ctx.beginPath();
          ctx.arc(lpx, lpy, nodeR + 1.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = st.accent;
          ctx.lineWidth = Math.max(1.8, cell * 0.065);
          ctx.beginPath();
          ctx.arc(lpx, lpy, nodeR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = st.accent;
          ctx.beginPath();
          ctx.arc(lpx, lpy, Math.max(2, nodeR * 0.45), 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // 3) Compact liberty count on representative stone (drawn last so always crisp & readable)
      for (const grp of libMap.groups) {
        if (scoreDeadKeys.size > 0 && grp.stones.some(([gx, gy]) => scoreDeadKeys.has(`${gx},${gy}`))) continue;
        const libs = grp.liberties.length;
        const isHovered = hoveredGroup?.id === grp.id;
        if (libs > 3 && !isHovered) continue;

        const st = tierStyle(libs, grp.player);
        const [rx, ry] = grp.rep;
        const [px, py] = toPx(rx, ry);
        const turnAlpha = isHovered ? 1 : grp.player === nextPlayer ? 1 : 0.78;
        const label = String(libs);

        ctx.save();
        ctx.globalAlpha = libs === 3 && !isHovered ? 0.85 * turnAlpha : turnAlpha;
        if (showMoveNumbers) {
          // Corner micro-badge so it never collides with centered move numbers
          const br = Math.max(5.5, cell * 0.185);
          const bx = px + stoneRadius * 0.64;
          const by = py - stoneRadius * 0.64;
          ctx.fillStyle = st.pillBg;
          ctx.beginPath();
          ctx.arc(bx, by, br, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "rgba(255,255,255,0.9)";
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.fillStyle = "#ffffff";
          ctx.font = `700 ${Math.max(8, Math.round(br * 1.25))}px Inter, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(label, bx, by + 0.5);
        } else {
          // Native stone-engraved number (with compact red pill if colliding with a 1-stone last-move ring)
          const overlapsLastMove = avoidRepKeys.has(`${rx},${ry}`);
          const fontSize = Math.max(10, Math.round(cell * (libs >= 10 ? 0.36 : 0.44)));
          if (overlapsLastMove) {
            const br = Math.max(6, cell * 0.21);
            ctx.fillStyle = st.pillBg;
            ctx.beginPath();
            ctx.arc(px, py, br, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#ffffff";
          } else {
            ctx.fillStyle = st.text;
          }
          ctx.font = `700 ${fontSize}px Inter, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(label, px, py + 0.5);
        }
        ctx.restore();
      }
    }

    // Focused score breakdown dead-stone markers (opaque solid disc + bold X above stones, zero bleed-through)
    if (scoreHighlight && scoreDeadKeys.size > 0) {
      const { focus, deadWhite, deadBlack } = scoreHighlight;
      const isDeadOnly = focus === "dead";
      const crossArm = stoneRadius * 0.42;
      const drawOpaqueDeadMarker = (dx: number, dy: number, isDeadWhite: boolean) => {
        const [px, py] = toPx(dx, dy);
        const bgColor = isDeadWhite
          ? isDeadOnly
            ? "#fee2e2"
            : "#fef3c7"
          : isDeadOnly
            ? "#450a0a"
            : "#451a03";
        const strokeColor = isDeadWhite
          ? isDeadOnly
            ? "#dc2626"
            : "#d97706"
          : isDeadOnly
            ? "#f87171"
            : "#fbbf24";

        // Solid opaque circle covering stone face cleanly
        ctx.fillStyle = bgColor;
        ctx.beginPath();
        ctx.arc(px, py, stoneRadius * 1.0, 0, Math.PI * 2);
        ctx.fill();

        // Crisp outer ring
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = Math.max(2, cell * 0.075);
        ctx.beginPath();
        ctx.arc(px, py, stoneRadius * 1.0, 0, Math.PI * 2);
        ctx.stroke();

        // Bold rounded X
        ctx.lineCap = "round";
        ctx.lineWidth = Math.max(2.4, cell * 0.09);
        ctx.beginPath();
        ctx.moveTo(px - crossArm, py - crossArm);
        ctx.lineTo(px + crossArm, py + crossArm);
        ctx.moveTo(px + crossArm, py - crossArm);
        ctx.lineTo(px - crossArm, py + crossArm);
        ctx.stroke();
      };

      ctx.save();
      if (scoreDeadWhiteSet.size > 0) {
        for (const [dx, dy] of deadWhite) {
          drawOpaqueDeadMarker(dx, dy, true);
        }
      }
      if (scoreDeadBlackSet.size > 0) {
        for (const [dx, dy] of deadBlack) {
          drawOpaqueDeadMarker(dx, dy, false);
        }
      }
      ctx.restore();
    }

    // Unsettled / weak group highlight (subtle dashed ring around group stones on hover)
    if (
      unsettledHighlight &&
      unsettledHighlight.stones.length > 0 &&
      (unsettledHighlight.nodeId === null || unsettledHighlight.nodeId === gameState?.current_node_id)
    ) {
      const ringColor = unsettledHighlight.isStudent ? "#f59e0b" : "#38bdf8";
      const glowColor = unsettledHighlight.isStudent ? "rgba(245, 158, 11, 0.22)" : "rgba(56, 189, 248, 0.22)";
      ctx.save();
      for (const [ux, uy] of unsettledHighlight.stones) {
        const [px, py] = toPx(ux, uy);
        ctx.fillStyle = glowColor;
        ctx.beginPath();
        ctx.arc(px, py, stoneRadius * 1.12, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = ringColor;
        ctx.lineWidth = Math.max(1.8, cell * 0.065);
        ctx.setLineDash([Math.max(3, cell * 0.12), Math.max(2, cell * 0.08)]);
        ctx.beginPath();
        ctx.arc(px, py, stoneRadius * 1.06, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Shape micro-capsule highlight (played shape stones + recommended shape stones on hover)
    if (
      shapeHighlight &&
      (shapeHighlight.playedStones.length > 0 || shapeHighlight.recommendedStones.length > 0) &&
      (shapeHighlight.nodeId === null || shapeHighlight.nodeId === gameState?.current_node_id)
    ) {
      ctx.save();
      const playedColor = shapeHighlight.isBadPlayed ? "#f59e0b" : "#6366f1";
      const playedGlow = shapeHighlight.isBadPlayed ? "rgba(245, 158, 11, 0.22)" : "rgba(99, 102, 241, 0.20)";
      for (let i = 0; i < shapeHighlight.playedStones.length; i += 1) {
        const [sx, sy] = shapeHighlight.playedStones[i];
        const [px, py] = toPx(sx, sy);
        ctx.fillStyle = playedGlow;
        ctx.beginPath();
        ctx.arc(px, py, stoneRadius * 1.1, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = playedColor;
        ctx.lineWidth = i === 0 ? Math.max(2.2, cell * 0.08) : Math.max(1.6, cell * 0.06);
        ctx.setLineDash(i === 0 ? [] : [Math.max(3, cell * 0.11), Math.max(2, cell * 0.08)]);
        ctx.beginPath();
        ctx.arc(px, py, stoneRadius * 1.04, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (let i = 0; i < shapeHighlight.recommendedStones.length; i += 1) {
        const [rx, ry] = shapeHighlight.recommendedStones[i];
        const [px, py] = toPx(rx, ry);
        ctx.fillStyle = "rgba(56, 189, 248, 0.18)";
        ctx.beginPath();
        ctx.arc(px, py, i === 0 ? stoneRadius * 0.92 : stoneRadius * 1.08, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = i === 0 ? Math.max(2.2, cell * 0.08) : Math.max(1.5, cell * 0.055);
        ctx.setLineDash([Math.max(3, cell * 0.11), Math.max(2, cell * 0.08)]);
        ctx.beginPath();
        ctx.arc(px, py, i === 0 ? stoneRadius * 0.88 : stoneRadius * 1.04, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Children branch markers
    if (overlays.showChildren && analysis?.child_evals) {
      for (const ch of analysis.child_evals) {
        if (occupied.has(`${ch.x},${ch.y}`)) continue;
        const [px, py] = toPx(ch.x, ch.y);
        ctx.save();
        ctx.lineWidth = Math.max(1.5, cell * 0.06);
        ctx.strokeStyle =
          ch.eval_class !== null ? evalColor(ch.eval_class, trainerColorblind) : "rgba(255,255,255,0.65)";
        ctx.fillStyle = ch.player === "B" ? "rgba(15,23,42,0.45)" : "rgba(248,250,252,0.55)";
        ctx.beginPath();
        ctx.arc(px, py, stoneRadius * 0.62, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }


    // Policy Overlay (Restrained Cerulean/Sky Wash + Amber-Gold Top-1 Accent, matching KaTrain Studio tokens)
    if (overlays.policy && analysis?.policy && analysis.policy.length >= szx * szy) {
      const cells: { x: number; y: number; p: number }[] = [];
      let maxP = 0;
      for (let y = 0; y < szy; y++) {
        for (let x = 0; x < szx; x++) {
          if (occupied.has(`${x},${y}`)) continue;
          const p = analysis.policy[(szy - 1 - y) * szx + x];
          if (p <= 0.005) continue;
          if (p > maxP) maxP = p;
          cells.push({ x, y, p });
        }
      }

      if (cells.length > 0 && maxP > 0) {
        // Use project --color-score cerulean/sky; never black discs so it never confuses with black stones
        const baseRgb: [number, number, number] = isDarkBoard ? [56, 189, 248] : [2, 132, 199];
        const [br, bg, bb] = baseRgb;

        ctx.save();
        for (const item of cells) {
          const [px, py] = toPx(item.x, item.y);
          const isTop = item.p === maxP && maxP >= 0.01;
          const rel = Math.pow(item.p / Math.max(maxP, 0.05), 0.55);
          const strength = Math.min(1, Math.pow(item.p, 0.45));
          const r = stoneRadius * (isTop ? 0.84 : 0.46 + 0.34 * strength);
          const fillAlpha = isTop
            ? isDarkBoard ? 0.52 : 0.62
            : (isDarkBoard ? 0.14 : 0.16) + strength * (isDarkBoard ? 0.38 : 0.44);

          // Soft flat translucent ink wash
          ctx.fillStyle = `rgba(${br}, ${bg}, ${bb}, ${fillAlpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fill();

          // Crisp thin ring: warm studio amber-gold (#eab308) for Top-1, subtle sky rim for >= 2%
          if (isTop) {
            ctx.lineWidth = Math.max(1.8, cell * 0.068);
            ctx.strokeStyle = isDarkBoard ? "#eab308" : "#ca8a04";
            ctx.stroke();
          } else if (item.p >= 0.02) {
            ctx.lineWidth = Math.max(0.9, cell * 0.032);
            ctx.strokeStyle = `rgba(${br}, ${bg}, ${bb}, ${(0.35 + 0.4 * rel).toFixed(2)})`;
            ctx.stroke();
          }

          if (item.p >= 0.02 || isTop) {
            const pct = Math.round(item.p * 100);
            const label = isTop && pct < 100 ? `${pct}%` : String(pct);
            const fontScale = isTop && label.length >= 3 ? 0.25 : 0.28;
            // Adaptive high-contrast ink: white on dark board or dense fills, deep slate-blue on light wood
            ctx.fillStyle = isDarkBoard
              ? "#f8fafc"
              : fillAlpha >= 0.46
                ? "#ffffff"
                : "#0c4a6e";
            ctx.font = `700 ${Math.max(8, Math.round(cell * fontScale))}px Inter, -apple-system, sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(label, px, py + 0.5);
          }
        }
        ctx.restore();
      }
    }

    // Hover PV Continuation Preview target (computed before Hints so non-hovered hints can fade)
    const showHints = overlays.hints || peekingHints;
    const activePreview: CandidateMove | null =
      hoveredCandidate ||
      (hoverPos && showHints && analysis?.candidate_moves
        ? analysis.candidate_moves.find((c) => c.coords && c.coords[0] === hoverPos[0] && c.coords[1] === hoverPos[1]) ||
          null
        : null);

    // Candidate Hints (Clean Flat Studio Annotation Discs & Rings, matching eval palette)
    if (showHints && analysis?.candidate_moves?.length) {
      const topShow = (config?.trainer?.top_moves_show as string) || "top_move_delta_score";
      const secShow = (config?.trainer?.top_moves_show_secondary as string) || "top_move_visits";
      const nextSign = (gameState?.next_player || "B") === "B" ? 1 : -1;
      const visibleCands = analysis.candidate_moves.slice(0, 12);
      const maxVisits = Math.max(1, ...visibleCands.map((c) => c.visits || 0));
      const isHoveringPv = Boolean(activePreview && activePreview.pv?.length);

      // Draw lower-priority candidates first so #1 best move sits cleanly on top
      for (let i = visibleCands.length - 1; i >= 0; i--) {
        const cand = visibleCands[i];
        if (!cand.coords) continue;
        const [cx, cy] = cand.coords;
        if (occupied.has(`${cx},${cy}`)) continue;
        const [px, py] = toPx(cx, cy);
        const isBest = cand.order === 0;
        const isHovered =
          activePreview?.coords?.[0] === cx && activePreview?.coords?.[1] === cy;
        const visitRatio = Math.sqrt((cand.visits || 0) / maxVisits);
        const isPrimary = isBest || cand.order <= 2 || visitRatio >= 0.35;

        const tone = hintTone(cand.pointsLost, trainerColorblind);
        const [tr, tg, tb] = tone.rgb;
        const r = stoneRadius * (isBest ? 0.86 : isPrimary ? 0.78 : 0.72);
        const fade = isHoveringPv && !isHovered ? 0.24 : 1;

        ctx.save();
        ctx.globalAlpha = fade;

        if (isPrimary) {
          // Clean flat translucent disc (no 3D candy shadow/gloss)
          const fillAlpha = isBest ? 0.86 : 0.72;
          ctx.fillStyle = `rgba(${tr}, ${tg}, ${tb}, ${fillAlpha})`;
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fill();

          ctx.lineWidth = Math.max(isBest ? 1.7 : 1.0, cell * (isBest ? 0.062 : 0.036));
          ctx.strokeStyle = isBest
            ? isDarkBoard ? "rgba(255, 255, 255, 0.85)" : tone.stroke
            : tone.stroke;
          ctx.stroke();
        } else {
          // Low-visits tail candidates: airy tinted ring so they never overpower primary moves or stones
          ctx.fillStyle = `rgba(${tr}, ${tg}, ${tb}, ${isDarkBoard ? 0.16 : 0.18})`;
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fill();

          ctx.lineWidth = Math.max(1.2, cell * 0.045);
          ctx.strokeStyle = `rgba(${tr}, ${tg}, ${tb}, ${isDarkBoard ? 0.82 : 0.88})`;
          ctx.stroke();
        }

        if (isHovered && !isBest) {
          ctx.lineWidth = Math.max(1.5, cell * 0.055);
          ctx.strokeStyle = isDarkBoard ? "rgba(255, 255, 255, 0.85)" : "rgba(15, 23, 42, 0.65)";
          ctx.beginPath();
          ctx.arc(px, py, r + Math.max(1, cell * 0.03), 0, Math.PI * 2);
          ctx.stroke();
        }

        const fmtVal = (mode: string) => {
          if (mode === "top_move_delta_score")
            return `${cand.pointsLost <= 0.05 ? "0" : (-cand.pointsLost).toFixed(1)}`;
          if (mode === "top_move_score") return `${(nextSign * cand.scoreLead).toFixed(1)}`;
          if (mode === "top_move_winrate") {
            const w = nextSign === 1 ? cand.winrate : 1 - cand.winrate;
            return `${(w * 100).toFixed(0)}%`;
          }
          if (mode === "top_move_visits") {
            return cand.visits >= 1000 ? `${(cand.visits / 1000).toFixed(1)}k` : String(cand.visits);
          }
          return "";
        };

        const primaryTxt = fmtVal(topShow);
        const secondaryTxt = fmtVal(secShow);
        const textScale = isBest ? 1 : isPrimary ? 0.94 : 0.86;
        const textColor = isPrimary
          ? tone.textOnFill
          : isDarkBoard
            ? "#f1f5f9"
            : "#1c1917";

        ctx.fillStyle = textColor;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        if (primaryTxt && secondaryTxt && secShow !== "top_move_nothing") {
          ctx.font = `700 ${Math.max(8, Math.round(cell * 0.29 * textScale))}px Inter, -apple-system, sans-serif`;
          ctx.fillText(primaryTxt, px, py - r * 0.23);
          ctx.globalAlpha = fade * 0.78;
          ctx.font = `600 ${Math.max(7, Math.round(cell * 0.21 * textScale))}px Inter, -apple-system, sans-serif`;
          ctx.fillText(secondaryTxt, px, py + r * 0.29);
        } else if (primaryTxt) {
          ctx.font = `700 ${Math.max(8, Math.round(cell * 0.32 * textScale))}px Inter, -apple-system, sans-serif`;
          ctx.fillText(primaryTxt, px, py + 0.5);
        }
        ctx.restore();
      }
    }

    if (activePreview && activePreview.pv?.length) {
      let curPlayer: "B" | "W" = gameState?.next_player || "B";
      const seen = new Set<string>(occupied);
      activePreview.pv.slice(0, 12).forEach((gtp, idx) => {
        const coords = gtpToCoords(gtp);
        if (coords && !seen.has(`${coords[0]},${coords[1]}`)) {
          seen.add(`${coords[0]},${coords[1]}`);
          const [px, py] = toPx(coords[0], coords[1]);
          drawStone(ctx, px, py, stoneRadius, curPlayer, idx === 0 ? 0.92 : 0.78);
          ctx.fillStyle = curPlayer === "B" ? "#f8fafc" : "#0f172a";
          ctx.font = `700 ${Math.max(9, Math.round(cell * 0.36))}px Inter, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(String(idx + 1), px, py + 0.5);
          if (idx === 0) {
            ctx.save();
            ctx.strokeStyle = "#38bdf8";
            ctx.lineWidth = Math.max(1.6, cell * 0.07);
            ctx.setLineDash([4, 3]);
            ctx.beginPath();
            ctx.arc(px, py, stoneRadius * 1.15, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        }
        curPlayer = curPlayer === "B" ? "W" : "B";
      });
    } else if (hoverPos && !selectingRoi && !occupied.has(`${hoverPos[0]},${hoverPos[1]}`)) {
      // Ghost stone preview
      const nextP = gameState?.next_player || "B";
      const [px, py] = toPx(hoverPos[0], hoverPos[1]);
      drawStone(ctx, px, py, stoneRadius, nextP, 0.48);

      // Real-time prospective liberty preview when Liberties overlay (Y) is active
      if (overlays.liberties) {
        const preview = simulateMoveLiberties(stones, szx, szy, hoverPos[0], hoverPos[1], nextP);
        if (preview) {
          const libs = preview.liberties.length;
          const accent =
            preview.suicide || libs <= 1
              ? "#ef4444"
              : libs === 2
                ? "#f59e0b"
                : libs === 3
                  ? "#0ea5e9"
                  : "#10b981";

          // 1) Highlight any opponent stones that this move would capture
          if (preview.captured.length > 0) {
            ctx.save();
            ctx.strokeStyle = "#ef4444";
            ctx.lineWidth = Math.max(1.8, cell * 0.065);
            for (const [cx, cy] of preview.captured) {
              const [cpx, cpy] = toPx(cx, cy);
              ctx.setLineDash([Math.max(2.5, cell * 0.09), Math.max(2, cell * 0.07)]);
              ctx.beginPath();
              ctx.arc(cpx, cpy, stoneRadius * 0.96, 0, Math.PI * 2);
              ctx.stroke();
              ctx.setLineDash([]);
              const xr = stoneRadius * 0.36;
              ctx.beginPath();
              ctx.moveTo(cpx - xr, cpy - xr);
              ctx.lineTo(cpx + xr, cpy + xr);
              ctx.moveTo(cpx + xr, cpy - xr);
              ctx.lineTo(cpx - xr, cpy + xr);
              ctx.stroke();
            }
            ctx.restore();
          }

          // 2) Subtle translucent stone -> liberty guide lines (lighter than settled-stone hover)
          if (!preview.suicide && preview.edges.length > 0) {
            ctx.save();
            ctx.strokeStyle = accent;
            ctx.globalAlpha = 0.32;
            ctx.lineWidth = Math.max(1.1, cell * 0.036);
            ctx.lineCap = "round";
            ctx.setLineDash([Math.max(2, cell * 0.07), Math.max(2.5, cell * 0.09)]);
            for (const edge of preview.edges) {
              const [fx, fy] = toPx(edge.from[0], edge.from[1]);
              const [tx, ty] = toPx(edge.to[0], edge.to[1]);
              const dx = tx - fx;
              const dy = ty - fy;
              const dist = Math.hypot(dx, dy) || 1;
              const startOff = stoneRadius * 0.92;
              const endOff = Math.max(4, cell * 0.16);
              if (dist > startOff + endOff) {
                ctx.beginPath();
                ctx.moveTo(fx + (dx / dist) * startOff, fy + (dy / dist) * startOff);
                ctx.lineTo(tx - (dx / dist) * endOff, ty - (dy / dist) * endOff);
                ctx.stroke();
              }
            }
            ctx.restore();
          }

          // 3) Translucent dashed outline on the merged friendly group (clearly "prospective")
          ctx.save();
          ctx.strokeStyle = accent;
          ctx.globalAlpha = preview.suicide ? 0.72 : 0.52;
          ctx.lineWidth = Math.max(1.5, cell * 0.052);
          ctx.setLineDash([Math.max(3, cell * 0.11), Math.max(2.5, cell * 0.085)]);
          for (const [gx, gy] of preview.groupStones) {
            const [gpx, gpy] = toPx(gx, gy);
            ctx.beginPath();
            ctx.arc(gpx, gpy, stoneRadius * 0.96, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.restore();

          // 4) Hollow translucent liberty rings on empty intersections (distinct from solid settled-stone dots)
          const nodeR = Math.max(3.6, cell * 0.145);
          for (const [lx, ly] of preview.liberties) {
            const [lpx, lpy] = toPx(lx, ly);
            ctx.save();
            ctx.globalAlpha = 0.62;
            ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
            ctx.beginPath();
            ctx.arc(lpx, lpy, nodeR, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = accent;
            ctx.lineWidth = Math.max(1.5, cell * 0.055);
            ctx.setLineDash([Math.max(2, cell * 0.07), Math.max(1.5, cell * 0.05)]);
            ctx.beginPath();
            ctx.arc(lpx, lpy, nodeR, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }

          // 5) Translucent center liberty count (or × for illegal 0-liberty suicide) on the ghost stone
          ctx.save();
          const badgeR = Math.max(6.8, cell * 0.22);
          ctx.globalAlpha = preview.suicide ? 0.85 : 0.7;
          ctx.fillStyle = accent;
          ctx.beginPath();
          ctx.arc(px, py, badgeR, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "rgba(255, 255, 255, 0.75)";
          ctx.lineWidth = 1.1;
          ctx.setLineDash([2.5, 2]);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.globalAlpha = preview.suicide ? 0.96 : 0.88;
          ctx.fillStyle = "#ffffff";
          ctx.font = `700 ${Math.max(9, Math.round(cell * (libs >= 10 ? 0.3 : 0.35)))}px Inter, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(preview.suicide ? "×" : String(libs), px, py + 0.5);
          ctx.restore();
        }
      }
    }

    // Coach suggested line / demo playback (shown while a coach card or demo is open)
    const demoVisible = demo ? demo.steps.slice(0, demo.index + 1) : null;
    if (demoVisible && demoVisible.length) {
      const seen = new Set<string>(occupied);
      demoVisible.forEach((item, idx) => {
        const coords = gtpToCoords(item.move);
        if (coords && !seen.has(`${coords[0]},${coords[1]}`)) {
          seen.add(`${coords[0]},${coords[1]}`);
          const [px, py] = toPx(coords[0], coords[1]);
          drawStone(ctx, px, py, stoneRadius, item.player, 0.9);
          ctx.fillStyle = item.player === "B" ? "#f8fafc" : "#0f172a";
          ctx.font = `700 ${Math.max(9, Math.round(cell * 0.34))}px Inter, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(String(idx + 1), px, py + 0.5);
          ctx.save();
          ctx.strokeStyle = idx === demoVisible.length - 1 ? "#34d399" : "#10b98166";
          ctx.lineWidth = Math.max(1.4, cell * 0.06);
          ctx.beginPath();
          ctx.arc(px, py, stoneRadius * 1.06, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      });
    } else if (!activePreview) {
      const overrideActive =
        coachEnabled &&
        boardPvOverride &&
        boardPvOverride.pv.length > 0 &&
        (boardPvOverride.nodeId === null || boardPvOverride.nodeId === currentNodeId);
      const pvMoves = overrideActive ? boardPvOverride.pv : coachPv;
      if (pvMoves && pvMoves.length) {
        const firstMoveUpper = pvMoves[0]?.toUpperCase();
        const evBestUpper = coachCard?.evidence?.best?.move?.toUpperCase();
        const evContUpper = coachCard?.evidence?.continuation?.move?.toUpperCase();
        const pvMatchesParentBestOnly =
          Boolean(firstMoveUpper && evBestUpper && firstMoveUpper === evBestUpper && firstMoveUpper !== evContUpper);
        const pvIsNextPlayer =
          !pvMatchesParentBestOnly &&
          (coachCard?.reason === "threat" ||
            coachCard?.reason === "opponent-threat" ||
            coachCard?.reason === "opponent-blunder" ||
            coachCard?.tone === "threat" ||
            coachCard?.tone === "opportunity" ||
            coachCard?.evidence?.moment?.by === "opponent" ||
            coachCard?.reason === "asked-point" ||
            coachCard?.reason === "why-move");
        let curPlayer: "B" | "W" = overrideActive
          ? boardPvOverride.startPlayer
          : coachCard?.pvStartPlayer
            ? coachCard.pvStartPlayer
            : pvIsNextPlayer
              ? (gameState?.next_player || "B")
              : (coachCard?.player || gameState?.next_player || "B");
        const firstRingColor =
          overrideActive && boardPvOverride.kind === "continuation" ? "#f59e0b" : "#38bdf8";
        const seen = new Set<string>(occupied);
        pvMoves.slice(0, 10).forEach((gtp, idx) => {
          const coords = gtpToCoords(gtp);
          if (coords && !seen.has(`${coords[0]},${coords[1]}`)) {
            seen.add(`${coords[0]},${coords[1]}`);
            const [px, py] = toPx(coords[0], coords[1]);
            drawStone(ctx, px, py, stoneRadius, curPlayer, idx === 0 ? 0.62 : 0.46);
            ctx.fillStyle = curPlayer === "B" ? "#f8fafc" : "#0f172a";
            ctx.font = `700 ${Math.max(9, Math.round(cell * 0.32))}px Inter, sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(String(idx + 1), px, py + 0.5);
            if (idx === 0) {
              ctx.save();
              ctx.strokeStyle = firstRingColor;
              ctx.lineWidth = Math.max(1.6, cell * 0.07);
              ctx.setLineDash([4, 3]);
              ctx.beginPath();
              ctx.arc(px, py, stoneRadius * 1.15, 0, Math.PI * 2);
              ctx.stroke();
              ctx.restore();
            }
          }
          curPlayer = curPlayer === "B" ? "W" : "B";
        });
      }
    }

    // Coach marker: draw the flagged move so "mark only" actually marks something on the
    // board. Without this the mode only produced a line of grey text in the sidebar.
    if (coachMarkerCard && coachMarkerCard.severity === "marker" && coachMarkerCard.evidence?.moment?.played) {
      const markerCoords = gtpToCoords(coachMarkerCard.evidence.moment.played);
      if (markerCoords) {
        const [mx, my] = toPx(markerCoords[0], markerCoords[1]);
        const lost = coachMarkerCard.pointsLost;
        const colour = lost != null && lost > 3 ? "#ef4444" : lost != null && lost > 1 ? "#f59e0b" : "#22c55e";
        ctx.save();
        ctx.strokeStyle = colour;
        ctx.lineWidth = Math.max(2, cell * 0.09);
        ctx.beginPath();
        ctx.arc(mx, my, stoneRadius * 1.18, 0, Math.PI * 2);
        ctx.stroke();
        if (lost != null) {
          ctx.fillStyle = colour;
          ctx.font = `700 ${Math.max(9, Math.round(cell * 0.3))}px Inter, sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(`-${Math.abs(lost).toFixed(1)}`, mx, my - stoneRadius * 1.55);
        }
        ctx.restore();
      }
    }

    // Active ROI box or drag box
    const activeRoi =
      roiDragStart && roiDragEnd
        ? [
            Math.min(roiDragStart[0], roiDragEnd[0]),
            Math.max(roiDragStart[0], roiDragEnd[0]),
            Math.min(roiDragStart[1], roiDragEnd[1]),
            Math.max(roiDragStart[1], roiDragEnd[1]),
          ]
        : gameState?.region_of_interest;

    if (activeRoi && activeRoi.length === 4) {
      const [xmin, xmax, ymin, ymax] = activeRoi;
      const [p1x, p1y] = toPx(xmin, ymin);
      const [p2x, p2y] = toPx(xmax, ymax);
      const rx = Math.min(p1x, p2x) - cell * 0.5;
      const ry = Math.min(p1y, p2y) - cell * 0.5;
      const rw = Math.abs(p2x - p1x) + cell;
      const rh = Math.abs(p2y - p1y) + cell;
      ctx.save();
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.fillStyle = "rgba(56, 189, 248, 0.08)";
      ctx.fillRect(rx, ry, rw, rh);
      ctx.restore();
    }

    // Coach text coordinate focus ring (matches KaTrain Studio's native sky-blue analysis ring)
    if (validHighlightPt && highlightedCoord) {
      const [hx, hy] = validHighlightPt;
      const [px, py] = toPx(hx, hy);
      const isOccupied = occupied.has(`${hx},${hy}`);

      ctx.save();
      // Soft halo around the intersection/stone
      ctx.fillStyle = focusFill;
      ctx.beginPath();
      ctx.arc(px, py, stoneRadius * 1.32, 0, Math.PI * 2);
      ctx.fill();

      // Clean focus ring matching the stroke weight of best-move / PV overlays
      ctx.strokeStyle = focusStroke;
      ctx.lineWidth = Math.max(1.8, cell * 0.075);
      ctx.beginPath();
      ctx.arc(px, py, stoneRadius * 1.08, 0, Math.PI * 2);
      ctx.stroke();

      // Subtle center point when highlighting an empty intersection
      if (!isOccupied) {
        ctx.fillStyle = focusStroke;
        ctx.beginPath();
        ctx.arc(px, py, Math.max(2.6, stoneRadius * 0.24), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Instant move feedback: crisp vector corner badge on the latest human stone (persists across AI reply)
    if (
      pinnedBadge &&
      !scoreHighlight &&
      occupied.has(`${pinnedBadge.coords[0]},${pinnedBadge.coords[1]}`)
    ) {
      const [bx, by] = pinnedBadge.coords;
      const [spx, spy] = toPx(bx, by);
      const badgeR = Math.max(8, Math.min(13.5, stoneRadius * 0.5));
      const cx = spx + stoneRadius * 0.66;
      const cy = spy - stoneRadius * 0.66;

      const palette: Record<
        MoveFeedbackTier,
        { bg: string; border: string; fg: string; text?: string }
      > = {
        divine: { bg: "#7c3aed", border: "#fde047", fg: "#fef08a" },
        brilliant: { bg: "#0891b2", border: "#a5f3fc", fg: "#ffffff", text: "!!" },
        best: { bg: "#d97706", border: "#fef3c7", fg: "#ffffff" },
        inaccuracy: { bg: "#ea580c", border: "#ffedd5", fg: "#ffffff", text: "?" },
        blunder: { bg: "#dc2626", border: "#fee2e2", fg: "#ffffff", text: "??" },
      };
      const style = palette[pinnedBadge.tier];

      ctx.save();
      ctx.shadowColor = "rgba(0, 0, 0, 0.42)";
      ctx.shadowBlur = 5;
      ctx.shadowOffsetY = 1.5;
      ctx.fillStyle = style.bg;
      ctx.beginPath();
      ctx.arc(cx, cy, badgeR, 0, Math.PI * 2);
      ctx.fill();

      ctx.shadowColor = "transparent";
      ctx.strokeStyle = style.border;
      ctx.lineWidth = Math.max(1.5, badgeR * 0.16);
      ctx.stroke();

      ctx.fillStyle = style.fg;
      if (pinnedBadge.tier === "divine") {
        drawFourPointStar(ctx, cx, cy, badgeR * 0.62, badgeR * 0.24);
        ctx.fill();
      } else if (pinnedBadge.tier === "best") {
        drawFivePointStar(ctx, cx, cy, badgeR * 0.58, badgeR * 0.25);
        ctx.fill();
      } else if (style.text) {
        const fontSize = Math.max(
          8.5,
          Math.round(badgeR * (style.text.length > 1 ? 1.05 : 1.25))
        );
        ctx.font = `800 ${fontSize}px Inter, -apple-system, sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(style.text, cx, cy + 0.5);
      }
      ctx.restore();
    }
  }, [
    analysis,
    boardPvOverride,
    lossHeatmap,
    unsettledHighlight,
    scoreHighlight,
    pinnedBadge,
    shapeHighlight,
    boardThemeId,
    coachCard,
    coachEnabled,
    coachMarkerCard,
    coachPv,
    currentNodeId,
    demo,
    demoToggle,
    computeGeometry,
    config,
    gameState,
    highlightedCoord,
    hoverPos,
    hoveredCandidate,
    overlays,
    peekingHints,
    roiDragEnd,
    roiDragStart,
    selectingRoi,
    showCoordinates,
    showMoveNumbers,
    szx,
    szy,
    visSzX,
    visSzY,
  ]);

  // Dedicated 60fps overlay animation layer for instant move feedback (0% CPU at rest)
  useEffect(() => {
    const fxCanvas = fxCanvasRef.current;
    const container = containerRef.current;
    if (!fxCanvas || !container) return;
    const ctx = fxCanvas.getContext("2d");
    if (!ctx) return;

    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width <= 0 || height <= 0) return;

    const geom = computeGeometry(width, height);
    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (fxCanvas.width !== targetW || fxCanvas.height !== targetH) {
      fxCanvas.width = targetW;
      fxCanvas.height = targetH;
    }

    if (!activeBurst) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      return;
    }

    const tier = activeBurst.tier;
    const durationMs =
      tier === "divine"
        ? 1450
        : tier === "brilliant"
          ? 1100
          : tier === "blunder"
            ? 950
            : 880;
    const startTs = performance.now();

    const [bx, by] = activeBurst.coords;
    const px = geom.gridLeft + bx * geom.cell;
    const py = geom.gridTop + (visSzY - 1 - by) * geom.cell;
    const stoneR = geom.cell * 0.48;

    const palette: Record<
      MoveFeedbackTier,
      { ring: string; ring2: string; particle: string; pillBg: string; pillFg: string; pillBorder: string }
    > = {
      divine: {
        ring: "#a855f7",
        ring2: "#facc15",
        particle: "#fde047",
        pillBg: "rgba(88, 28, 135, 0.94)",
        pillFg: "#fef08a",
        pillBorder: "#facc15",
      },
      brilliant: {
        ring: "#06b6d4",
        ring2: "#34d399",
        particle: "#67e8f9",
        pillBg: "rgba(8, 145, 178, 0.94)",
        pillFg: "#ffffff",
        pillBorder: "#a5f3fc",
      },
      best: {
        ring: "#f59e0b",
        ring2: "#fbbf24",
        particle: "#fde68a",
        pillBg: "rgba(180, 83, 9, 0.92)",
        pillFg: "#ffffff",
        pillBorder: "#fcd34d",
      },
      inaccuracy: {
        ring: "#f97316",
        ring2: "#fb923c",
        particle: "#fdba74",
        pillBg: "rgba(194, 65, 12, 0.92)",
        pillFg: "#ffffff",
        pillBorder: "#fed7aa",
      },
      blunder: {
        ring: "#ef4444",
        ring2: "#f87171",
        particle: "#fca5a5",
        pillBg: "rgba(185, 28, 28, 0.94)",
        pillFg: "#ffffff",
        pillBorder: "#fecaca",
      },
    };
    const colors = palette[tier];

    const labelText =
      tier === "divine"
        ? t("ui:feedback-divine", undefined, "Divine Move")
        : tier === "brilliant"
          ? `!! ${t("ui:feedback-brilliant", undefined, "Brilliant")}`
          : tier === "best"
            ? t("ui:feedback-best", undefined, "AI Best")
            : tier === "inaccuracy"
              ? `? -${activeBurst.pointsLost.toFixed(1)}`
              : `?? -${activeBurst.pointsLost.toFixed(1)}`;

    const particleCount =
      tier === "divine" ? 18 : tier === "brilliant" ? 12 : tier === "best" ? 6 : 0;
    const particles = Array.from({ length: particleCount }, (_, i) => {
      const angle = (Math.PI * 2 * i) / Math.max(1, particleCount) + (i % 2 === 0 ? 0.16 : -0.14);
      const speed = stoneR * (tier === "divine" ? 2.7 : tier === "brilliant" ? 2.2 : 1.75) * (0.76 + ((i * 37) % 10) * 0.045);
      const size = Math.max(2.6, stoneR * (tier === "divine" ? 0.22 : tier === "brilliant" ? 0.18 : 0.14));
      return { angle, speed, size, alt: i % 2 === 1 };
    });

    let rafId = 0;
    const drawFrame = (now: number) => {
      const elapsed = now - startTs;
      const p = Math.min(1, elapsed / durationMs);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      if (p >= 1) return;

      const easeOut = 1 - Math.pow(1 - p, 3);

      // 0) Brief ambient board aura for Divine Move + stone glow pulse for positive tiers
      if (tier === "divine" && p < 0.7) {
        const auraAlpha = Math.sin((p / 0.7) * Math.PI) * 0.26;
        ctx.save();
        ctx.strokeStyle = "#a855f7";
        ctx.lineWidth = 8;
        ctx.globalAlpha = auraAlpha;
        ctx.strokeRect(4, 4, width - 8, height - 8);
        ctx.restore();
      }
      if ((tier === "best" || tier === "brilliant" || tier === "divine") && p < 0.35) {
        const flashAlpha = (1 - p / 0.35) * 0.42;
        ctx.save();
        ctx.globalAlpha = flashAlpha;
        ctx.fillStyle = colors.ring2;
        ctx.beginPath();
        ctx.arc(px, py, stoneR * 1.05, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 1) Expanding energy ripples
      const rippleCount = tier === "divine" ? 3 : tier === "brilliant" ? 2 : 2;
      for (let r = 0; r < rippleCount; r += 1) {
        const delay = r * 0.11;
        const rp = Math.max(0, Math.min(1, (p - delay) / (0.74 - delay * 0.35)));
        if (rp <= 0 || rp >= 1) continue;
        const rEase = 1 - Math.pow(1 - rp, 2.5);
        const rad = stoneR * (0.95 + rEase * (tier === "divine" ? 2.45 : tier === "brilliant" ? 1.85 : 1.55));
        ctx.save();
        ctx.globalAlpha = (1 - rp) * (r === 0 ? 0.9 : 0.65);
        ctx.strokeStyle = r % 2 === 0 ? colors.ring : colors.ring2;
        ctx.lineWidth = Math.max(2, stoneR * (0.16 - rp * 0.09));
        ctx.beginPath();
        ctx.arc(px, py, rad, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 2) Crisp diamond starlight particles (best / brilliant / divine)
      if (particles.length > 0 && p < 0.85) {
        const pp = p / 0.85;
        const pEase = 1 - Math.pow(1 - pp, 2.4);
        for (const pt of particles) {
          const dist = stoneR * 0.6 + pt.speed * pEase;
          const x = px + Math.cos(pt.angle) * dist;
          const y = py + Math.sin(pt.angle) * dist;
          const alpha = (1 - pp) * 0.95;
          const radius = pt.size * (1 - pp * 0.45);
          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.fillStyle = pt.alt && tier === "divine" ? "#c084fc" : colors.particle;
          drawDiamond(ctx, x, y, radius);
          ctx.fill();
          ctx.restore();
        }
      }

      // 3) Floating vector pill label above the stone (zero emoji)
      const fadeIn = Math.min(1, p / 0.12);
      const fadeOut = p > 0.72 ? Math.max(0, (1 - p) / 0.28) : 1;
      const pillAlpha = fadeIn * fadeOut;
      const liftY = stoneR * 1.28 + easeOut * Math.max(18, geom.cell * 0.6);
      const labelY = Math.max(22, py - liftY);

      ctx.save();
      ctx.globalAlpha = pillAlpha;
      const fontSize = Math.max(11, Math.min(13.5, Math.round(geom.cell * 0.34)));
      ctx.font = `700 ${fontSize}px Inter, -apple-system, sans-serif`;
      const hasVectorIcon = tier === "best" || tier === "divine";
      const iconGap = hasVectorIcon ? fontSize * 1.15 : 0;
      const textW = ctx.measureText(labelText).width;
      const padX = 10;
      const pillW = textW + iconGap + padX * 2;
      const pillH = fontSize + 10;
      const pillX = Math.max(8, Math.min(width - pillW - 8, px - pillW / 2));
      const pillY = labelY - pillH / 2;

      ctx.shadowColor = "rgba(0, 0, 0, 0.3)";
      ctx.shadowBlur = 9;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = colors.pillBg;
      ctx.beginPath();
      ctx.roundRect(pillX, pillY, pillW, pillH, pillH / 2);
      ctx.fill();

      ctx.shadowColor = "transparent";
      ctx.strokeStyle = colors.pillBorder;
      ctx.lineWidth = 1.3;
      ctx.stroke();

      ctx.fillStyle = colors.pillFg;
      if (tier === "divine") {
        drawFourPointStar(ctx, pillX + padX + fontSize * 0.42, pillY + pillH / 2, fontSize * 0.48, fontSize * 0.19);
        ctx.fill();
      } else if (tier === "best") {
        drawFivePointStar(ctx, pillX + padX + fontSize * 0.42, pillY + pillH / 2, fontSize * 0.46, fontSize * 0.2);
        ctx.fill();
      }

      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(labelText, pillX + padX + iconGap, pillY + pillH / 2 + 0.5);
      ctx.restore();

      rafId = window.requestAnimationFrame(drawFrame);
    };

    rafId = window.requestAnimationFrame(drawFrame);
    return () => {
      window.cancelAnimationFrame(rafId);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
    };
  }, [activeBurst, computeGeometry, t, visSzY]);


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

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const pt = clientToBoard(e.clientX, e.clientY);
    if (!pt) return;
    if (selectingRoi) {
      setRoiDragStart(pt);
      setRoiDragEnd(pt);
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pt = clientToBoard(e.clientX, e.clientY);
    setHoverPos(pt);
    setHoveredPoint(pt);
    if (selectingRoi && roiDragStart && pt) {
      setRoiDragEnd(pt);
    }
  };

  const handleMouseUp = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const pt = clientToBoard(e.clientX, e.clientY);
    if (selectingRoi && roiDragStart) {
      const end = pt || roiDragEnd || roiDragStart;
      const region = [
        Math.min(roiDragStart[0], end[0]),
        Math.max(roiDragStart[0], end[0]),
        Math.min(roiDragStart[1], end[1]),
        Math.max(roiDragStart[1], end[1]),
      ];
      setRoiDragStart(null);
      setRoiDragEnd(null);
      setSelectingRoi(false);
      rpc("select_roi", { region });
      return;
    }
    if (!pt) return;
    if (demo) {
      demoToggle();
      return;
    }
    if (e.altKey && coachEnabled) {
      void askPoint(coordsToGtp(pt[0], pt[1]), gameState?.current_node_id ?? null);
      return;
    }
    if (guessMode) {
      void submitGuess(coordsToGtp(pt[0], pt[1]));
      return;
    }
    const occupied = gameState?.stones?.some((s) => s.x === pt[0] && s.y === pt[1]);
    if (!occupied) {
      rpc("play", { coords: pt });
    }
  };

  /** Double-click / right-click open the ask menu; Alt-click asks immediately. */
  const handleAskPoint = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!coachEnabled) return;
    const pt = clientToBoard(e.clientX, e.clientY);
    if (!pt) return;
    openAskMenu(pt, coordsToGtp(pt[0], pt[1]), e.clientX, e.clientY);
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (Math.abs(e.deltaY) < 4) return;
    if (e.deltaY > 0) void navigateBoard({ action: "next", steps: 1 });
    else void navigateBoard({ action: "prev", steps: 1 });
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (/\.(sgf|ngf|gib)$/i.test(file.name)) {
      const text = await file.text();
      await rpc("load_sgf_content", { content: text, fast: true, rewind: true });
    }
  };

  return (
    <div
      ref={containerRef}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
      className="relative flex-1 w-full h-full min-h-0 flex items-center justify-center select-none"
    >
      <canvas
        ref={canvasRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseLeave={() => {
          setHoverPos(null);
          setHoveredPoint(null);
          setHoveredCandidate(null);
        }}
        onMouseUp={handleMouseUp}
        onContextMenu={(e) => {
          e.preventDefault();
          handleAskPoint(e);
        }}
        onWheel={handleWheel}
        className="w-full h-full cursor-pointer"
      />
      <canvas
        ref={fxCanvasRef}
        className="pointer-events-none absolute inset-0 w-full h-full"
      />
      {comboBanner &&
        comboBanner.streak >= 2 &&
        !selectingRoi &&
        !gameState?.region_of_interest &&
        !activeBoardPuzzle &&
        !gameState?.end_result && (
          <div
            key={comboBanner.id}
            className={`pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-bold shadow-lg border backdrop-blur-md animate-in fade-in zoom-in-90 duration-200 ${
              comboBanner.streak >= 8
                ? "bg-gradient-to-r from-violet-900/95 via-purple-800/95 to-amber-700/95 text-amber-100 border-amber-300/80 ring-2 ring-purple-400/35"
                : comboBanner.streak >= 5
                  ? "bg-gradient-to-r from-orange-600/95 to-rose-600/95 text-white border-amber-200/80 ring-2 ring-orange-400/30"
                  : comboBanner.streak >= 3
                    ? "bg-gradient-to-r from-amber-600/95 to-orange-500/95 text-white border-amber-200/75 shadow-amber-500/20"
                    : "bg-card/92 text-amber-700 dark:text-amber-300 border-amber-500/45"
            }`}
          >
            {comboBanner.streak >= 8 ? (
              <Crown className="h-3.5 w-3.5 text-amber-300" />
            ) : comboBanner.streak >= 3 ? (
              <Flame className="h-3.5 w-3.5 text-amber-200" />
            ) : (
              <Zap className="h-3.5 w-3.5 text-amber-500" />
            )}
            <span className="tabular-nums tracking-tight">
              {t(
                "ui:feedback-combo",
                { count: comboBanner.streak },
                `${comboBanner.streak} Accurate Streak`
              )}
            </span>
            {comboBanner.streak >= 8 ? (
              <span className="rounded-full bg-amber-300/20 px-1.5 py-0.2 text-[10px] font-semibold text-amber-200">
                {t("ui:feedback-combo-master", undefined, "Unstoppable")}
              </span>
            ) : comboBanner.streak >= 5 ? (
              <span className="rounded-full bg-white/18 px-1.5 py-0.2 text-[10px] font-semibold text-amber-100">
                {t("ui:feedback-combo-hot", undefined, "On Fire")}
              </span>
            ) : null}
          </div>
        )}
      {unlockToast && (
        <div
          key={unlockToast.seq}
          className={`pointer-events-none absolute top-3 right-3 flex items-center gap-2 rounded-xl px-3 py-2 text-xs shadow-lg border backdrop-blur-md animate-in fade-in slide-in-from-top-2 duration-200 ${
            unlockToast.rarity === "divine"
              ? "bg-purple-950/92 text-amber-100 border-amber-400/75"
              : unlockToast.rarity === "amethyst"
                ? "bg-violet-950/92 text-violet-100 border-violet-400/70"
                : unlockToast.rarity === "emerald"
                  ? "bg-emerald-950/92 text-emerald-100 border-emerald-400/70"
                  : unlockToast.rarity === "gold"
                    ? "bg-amber-950/92 text-amber-100 border-amber-400/70"
                    : "bg-card/95 text-foreground border-primary/45"
          }`}
        >
          <Trophy
            className={`h-4 w-4 shrink-0 ${
              unlockToast.rarity === "divine"
                ? "text-amber-300"
                : unlockToast.rarity === "amethyst"
                  ? "text-violet-300"
                  : unlockToast.rarity === "emerald"
                    ? "text-emerald-300"
                    : unlockToast.rarity === "gold"
                      ? "text-amber-400"
                      : "text-primary"
            }`}
          />
          <div className="leading-tight">
            <div className="text-[10px] opacity-75">
              {unlockToast.tierIndex
                ? t("ui:ach-tier-up-toast", undefined, "Achievement Tier Up")
                : t("ui:ach-unlocked-toast", undefined, "Achievement Unlocked")}
            </div>
            <div className="font-semibold">
              {t(`ui:ach-${unlockToast.id}-title`, undefined, unlockToast.id)}
              {unlockToast.tierIndex ? ` · Lv.${unlockToast.tierIndex}` : ""}
            </div>
          </div>
        </div>
      )}
      {selectingRoi && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-sky-500/90 px-3 py-1 text-xs font-medium text-white shadow">
          {t("ui:drag-roi", undefined, "Drag on the board to select the analysis region")}
        </div>
      )}
      {(gameState?.region_of_interest || activeBoardPuzzle) && !selectingRoi && !gameState?.insert_mode && !guessMode && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 rounded-full border border-border/80 bg-card/90 pl-3 pr-2 py-1 text-xs font-medium text-foreground shadow-sm backdrop-blur-xs">
          <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
          <span className="max-w-[200px] truncate">
            {activeBoardPuzzle
              ? `实战演练：${activeBoardPuzzle}`
              : t("ui:roi-active", undefined, "Local region active")}
          </span>
          {activeBoardPuzzle && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                useCoachStore.getState().openPracticeStudio({ tab: "bank" });
              }}
              className="ml-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/10 transition-colors cursor-pointer"
            >
              {t("ui:back-to-practice-studio", undefined, "Back to Practice Studio")}
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (gameState?.region_of_interest) {
                void rpc("select_roi", { region: null });
              }
              if (activeBoardPuzzle) {
                setActiveBoardPuzzle(null);
              }
            }}
            title={t("ui:clear-region", undefined, "Clear region of interest")}
            aria-label={t("ui:clear-region", undefined, "Clear region of interest")}
            className="ml-0.5 inline-flex h-4.5 w-4.5 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}
      {gameState?.insert_mode && (
        <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-amber-500 px-3 py-1 text-xs font-semibold text-slate-950 shadow">
          {t("ui:insert-active", undefined, "Insert mode active — press I to finish")}
        </div>
      )}
      {guessMode && (
        <>
          <div className="pointer-events-none absolute inset-2 rounded-2xl ring-2 ring-cyan-400/70 animate-pulse" />
          <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-cyan-500/90 px-3 py-1 text-xs font-semibold text-slate-950 shadow">
            {t("ui:guess-mode", undefined, "Guess mode · click the best move on the board (Esc to exit)")}
          </div>
        </>
      )}
      {hoverPos && (
        <div className="pointer-events-none absolute bottom-2 right-3 rounded-md bg-card/75 px-2 py-0.5 text-[11px] font-mono text-muted-foreground border border-border backdrop-blur-xs">
          {coordsToGtp(hoverPos[0], hoverPos[1])}
        </div>
      )}
    </div>
  );
}

