import { coordsToGtp, gtpToCoords } from "@/lib/utils";

export type StoneColor = "B" | "W";

export interface BoardStone {
  x: number;
  y: number;
  player: StoneColor;
}

export interface PuzzleTreeNode {
  move?: string;
  explanation?: string;
  result?: "success" | "fail" | "continue" | string;
  children?: PuzzleTreeNode[];
}

export interface PuzzleItemI18n {
  title?: Record<string, string>;
  prompt?: Record<string, string>;
  hint?: Record<string, string>;
  explanation?: Record<string, string>;
}

export interface PuzzleItem {
  id: string;
  pack: string;
  unit: number;
  order: number;
  title: string;
  prompt: string;
  hint: string;
  skill: string;
  intent: string;
  concept?: string | null;
  difficulty: number;
  board_size: number;
  to_play: StoneColor;
  stones: [number, number, StoneColor][];
  marks: [number, number, string][];
  region: [number, number, number, number] | null;
  tree: PuzzleTreeNode;
  solved?: boolean;
  wrong?: boolean;
  answer_mode?: "point" | string;
  classic_one_move?: boolean;
  i18n?: PuzzleItemI18n;
}

export interface PuzzleUnitStat {
  unit: number;
  total: number;
  solved: number;
}

export interface PuzzlePackMeta {
  id: string;
  tier?: string;
  badge?: string;
  title: string;
  subtitle: string;
  level: string;
  intents: string[];
  count: number;
  units: number;
  solved: number;
  wrong: number;
  unit_stats?: PuzzleUnitStat[];
}

export interface PuzzleCatalog {
  total: number;
  solved: number;
  wrong: number;
  tiers?: string[];
  packs: PuzzlePackMeta[];
  intents: Record<string, { total: number; solved: number }>;
  resume: {
    pack: string;
    puzzle_id: string | null;
    unit?: number | null;
  };
}

export interface MoveResult {
  ok: boolean;
  reason?: "occupied" | "suicide" | "out-of-bounds";
  stones: BoardStone[];
  captured: number;
}

/** Apply a Go move with full BFS capture & suicide rules (no ko needed for short tactical trees). */
export function applyPuzzleMove(
  stones: BoardStone[],
  boardSize: number,
  gtp: string,
  player: StoneColor
): MoveResult {
  const pt = gtpToCoords(gtp);
  if (!pt) return { ok: false, reason: "out-of-bounds", stones, captured: 0 };
  const [mx, my] = pt;
  if (mx < 0 || mx >= boardSize || my < 0 || my >= boardSize) {
    return { ok: false, reason: "out-of-bounds", stones, captured: 0 };
  }

  const grid: (StoneColor | null)[][] = Array.from({ length: boardSize }, () =>
    Array<StoneColor | null>(boardSize).fill(null)
  );
  for (const s of stones) {
    if (s.x >= 0 && s.x < boardSize && s.y >= 0 && s.y < boardSize) {
      grid[s.y][s.x] = s.player;
    }
  }
  if (grid[my][mx] !== null) {
    return { ok: false, reason: "occupied", stones, captured: 0 };
  }

  grid[my][mx] = player;
  const opp: StoneColor = player === "B" ? "W" : "B";
  const dirs: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  const getGroup = (sx: number, sy: number) => {
    const color = grid[sy][sx];
    const group: [number, number][] = [];
    const libs = new Set<string>();
    const seen = new Set<string>([`${sx},${sy}`]);
    const stack: [number, number][] = [[sx, sy]];
    while (stack.length) {
      const [cx, cy] = stack.pop()!;
      group.push([cx, cy]);
      for (const [dx, dy] of dirs) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || nx >= boardSize || ny < 0 || ny >= boardSize) continue;
        const cell = grid[ny][nx];
        if (cell === null) {
          libs.add(`${nx},${ny}`);
        } else if (cell === color && !seen.has(`${nx},${ny}`)) {
          seen.add(`${nx},${ny}`);
          stack.push([nx, ny]);
        }
      }
    }
    return { group, liberties: libs.size };
  };

  let captured = 0;
  for (const [dx, dy] of dirs) {
    const nx = mx + dx;
    const ny = my + dy;
    if (nx < 0 || nx >= boardSize || ny < 0 || ny >= boardSize) continue;
    if (grid[ny][nx] === opp) {
      const { group, liberties } = getGroup(nx, ny);
      if (liberties === 0) {
        for (const [gx, gy] of group) {
          grid[gy][gx] = null;
          captured += 1;
        }
      }
    }
  }

  if (captured === 0) {
    const selfGroup = getGroup(mx, my);
    if (selfGroup.liberties === 0) {
      return { ok: false, reason: "suicide", stones, captured: 0 };
    }
  }

  const nextStones: BoardStone[] = [];
  for (let y = 0; y < boardSize; y++) {
    for (let x = 0; x < boardSize; x++) {
      const c = grid[y][x];
      if (c) nextStones.push({ x, y, player: c });
    }
  }
  return { ok: true, stones: nextStones, captured };
}

/** Dihedral group D4 coordinate transform (sym in 0..7) to prevent coordinate memorization. */
export function transformCoord(x: number, y: number, size: number, sym: number): [number, number] {
  const m = size - 1;
  switch (sym & 7) {
    case 1:
      return [m - y, x];
    case 2:
      return [m - x, m - y];
    case 3:
      return [y, m - x];
    case 4:
      return [m - x, y];
    case 5:
      return [y, x];
    case 6:
      return [x, m - y];
    case 7:
      return [m - y, m - x];
    default:
      return [x, y];
  }
}

export function transformGtp(gtp: string, size: number, sym: number): string {
  if ((sym & 7) === 0) return gtp;
  const pt = gtpToCoords(gtp);
  if (!pt) return gtp;
  const [tx, ty] = transformCoord(pt[0], pt[1], size, sym);
  return coordsToGtp(tx, ty);
}

export function transformTree(node: PuzzleTreeNode, size: number, sym: number): PuzzleTreeNode {
  if ((sym & 7) === 0) return node;
  return {
    ...node,
    move: node.move ? transformGtp(node.move, size, sym) : undefined,
    children: (node.children || []).map((c) => transformTree(c, size, sym)),
  };
}

export function transformRegion(
  region: [number, number, number, number] | null,
  size: number,
  sym: number
): [number, number, number, number] | null {
  if (!region || (sym & 7) === 0) return region;
  const corners = [
    transformCoord(region[0], region[2], size, sym),
    transformCoord(region[1], region[2], size, sym),
    transformCoord(region[0], region[3], size, sym),
    transformCoord(region[1], region[3], size, sym),
  ];
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
}

/** Collect the primary winning move sequence from a puzzle tree (for hints & coach context). */
export function extractMainLine(node: PuzzleTreeNode, maxPlies = 6): string[] {
  const line: string[] = [];
  let cur: PuzzleTreeNode | undefined = node;
  while (cur && line.length < maxPlies) {
    const kids: PuzzleTreeNode[] = cur.children || [];
    if (!kids.length) break;
    const good: PuzzleTreeNode =
      kids.find((c) => c.result !== "fail" && hasWinningLeaf(c)) ||
      kids.find((c) => c.result !== "fail") ||
      kids[0];
    if (!good?.move) break;
    line.push(good.move);
    cur = good;
  }
  return line;
}

export function hasWinningLeaf(node: PuzzleTreeNode): boolean {
  if (node.result === "fail") return false;
  const kids = node.children || [];
  if (!kids.length) return node.result !== "fail";
  return kids.some((c) => hasWinningLeaf(c));
}
