import type { BoardThemeId } from "@/types/katrain";

export interface BoardThemeSpec {
  id: BoardThemeId;
  name: string;
  bgGradient: [string, string];
  grainColor: string;
  borderColor: string;
  lineColor: string;
  coordColor: string;
}

export const BOARD_THEMES: Record<BoardThemeId, BoardThemeSpec> = {
  kaya: {
    id: "kaya",
    name: "Shin-Kaya",
    bgGradient: ["#e5be7d", "#d3a358"],
    grainColor: "rgba(120, 74, 22, 0.06)",
    borderColor: "#8f6229",
    lineColor: "rgba(25, 18, 10, 0.85)",
    coordColor: "rgba(42, 28, 12, 0.78)",
  },
  walnut: {
    id: "walnut",
    name: "Warm Walnut",
    bgGradient: ["#b58654", "#98693b"],
    grainColor: "rgba(55, 28, 10, 0.08)",
    borderColor: "#5e3e20",
    lineColor: "rgba(20, 12, 6, 0.88)",
    coordColor: "rgba(25, 16, 8, 0.82)",
  },
  bamboo: {
    id: "bamboo",
    name: "Soft Bamboo",
    bgGradient: ["#c9cfa6", "#b2ba89"],
    grainColor: "rgba(60, 74, 34, 0.05)",
    borderColor: "#7c8559",
    lineColor: "rgba(22, 28, 16, 0.82)",
    coordColor: "rgba(30, 38, 20, 0.78)",
  },
  slate: {
    id: "slate",
    name: "Midnight Slate",
    bgGradient: ["#232b36", "#1a2029"],
    grainColor: "rgba(255, 255, 255, 0.02)",
    borderColor: "#334155",
    lineColor: "rgba(226, 232, 240, 0.35)",
    coordColor: "rgba(148, 163, 184, 0.75)",
  },
};

// 6 eval classes matching KaTrain: [worst -> best]
export const EVAL_PALETTE_NORMAL = [
  "#9333ea", // catastrophic
  "#ef4444", // blunder
  "#f97316", // mistake
  "#eab308", // inaccuracy
  "#84cc16", // minor
  "#22c55e", // good/best
];

export const EVAL_PALETTE_COLORBLIND = [
  "#ec4899",
  "#ef4444",
  "#f97316",
  "#facc15",
  "#22d3ee",
  "#3b82f6",
];

export function evalColor(evalClass: number | null | undefined, colorblind = false): string {
  const palette = colorblind ? EVAL_PALETTE_COLORBLIND : EVAL_PALETTE_NORMAL;
  if (evalClass === null || evalClass === undefined) return palette[palette.length - 1];
  return palette[Math.max(0, Math.min(palette.length - 1, evalClass))];
}

export function starPointCoords(szx: number, szy: number): [number, number][] {
  const getAxis = (sz: number): number[] => {
    if (sz >= 13) {
      const d = 3;
      return sz % 2 === 1 ? [d, (sz - 1) / 2, sz - 1 - d] : [d, sz - 1 - d];
    }
    if (sz >= 9) {
      const d = 2;
      return sz % 2 === 1 ? [d, (sz - 1) / 2, sz - 1 - d] : [d, sz - 1 - d];
    }
    return [];
  };
  const xs = getAxis(szx);
  const ys = getAxis(szy);
  const pts: [number, number][] = [];
  for (const x of xs) {
    for (const y of ys) {
      // On 9x9 only keep tengen + 4 corners (already 3x3=9 or 5 depending on taste; standard 9x9 is 5)
      if (szx === 9 && szy === 9 && ((x === 4) !== (y === 4))) continue;
      pts.push([x, y]);
    }
  }
  return pts;
}
