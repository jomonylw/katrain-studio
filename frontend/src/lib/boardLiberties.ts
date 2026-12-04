import type { Stone } from "@/types/katrain";

export interface LibertyEdge {
  from: [number, number];
  to: [number, number];
}

export interface LibertyGroup {
  id: number;
  player: "B" | "W";
  stones: [number, number][];
  liberties: [number, number][];
  /** Adjacent (stone -> liberty) pairs used to render subtle hover guide lines */
  edges: LibertyEdge[];
  /** Representative stone chosen to host the compact liberty count */
  rep: [number, number];
}

export interface BoardLibertiesMap {
  groups: LibertyGroup[];
  byStone: Map<string, LibertyGroup>;
}

const DIRS: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * Pure O(N^2) BFS grouping of all stones on the board with exact liberties,
 * stone-to-liberty adjacency edges, and a centroid-nearest representative stone.
 */
export function computeBoardLiberties(
  stones: Stone[],
  szx: number,
  szy: number,
  avoidRepKeys?: Set<string>
): BoardLibertiesMap {
  const grid: ("B" | "W" | null)[][] = Array.from({ length: szy }, () => Array(szx).fill(null));
  for (const s of stones) {
    if (s.x >= 0 && s.x < szx && s.y >= 0 && s.y < szy) {
      grid[s.y][s.x] = s.player;
    }
  }

  const visited = new Set<string>();
  const groups: LibertyGroup[] = [];
  const byStone = new Map<string, LibertyGroup>();

  for (const s of stones) {
    if (s.x < 0 || s.x >= szx || s.y < 0 || s.y >= szy) continue;
    const startKey = `${s.x},${s.y}`;
    if (visited.has(startKey)) continue;

    const player = s.player;
    const queue: [number, number][] = [[s.x, s.y]];
    visited.add(startKey);

    const groupStones: [number, number][] = [];
    const libMap = new Map<string, [number, number]>();
    const edges: LibertyEdge[] = [];

    while (queue.length > 0) {
      const [cx, cy] = queue.pop()!;
      groupStones.push([cx, cy]);
      for (const [dx, dy] of DIRS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || nx >= szx || ny < 0 || ny >= szy) continue;
        const cell = grid[ny][nx];
        if (cell === null) {
          const lKey = `${nx},${ny}`;
          if (!libMap.has(lKey)) libMap.set(lKey, [nx, ny]);
          edges.push({ from: [cx, cy], to: [nx, ny] });
        } else if (cell === player) {
          const nKey = `${nx},${ny}`;
          if (!visited.has(nKey)) {
            visited.add(nKey);
            queue.push([nx, ny]);
          }
        }
      }
    }

    // Choose representative stone nearest to group centroid, avoiding last-move markers when possible
    let sumX = 0;
    let sumY = 0;
    for (const [gx, gy] of groupStones) {
      sumX += gx;
      sumY += gy;
    }
    const meanX = sumX / groupStones.length;
    const meanY = sumY / groupStones.length;

    let bestStone = groupStones[0];
    let bestScore = Infinity;
    for (const st of groupStones) {
      const dist2 = (st[0] - meanX) ** 2 + (st[1] - meanY) ** 2;
      const penalty = avoidRepKeys && avoidRepKeys.has(`${st[0]},${st[1]}`) && groupStones.length > 1 ? 1e6 : 0;
      const score = dist2 + penalty;
      if (score < bestScore) {
        bestScore = score;
        bestStone = st;
      }
    }

    const group: LibertyGroup = {
      id: groups.length,
      player,
      stones: groupStones,
      liberties: Array.from(libMap.values()),
      edges,
      rep: bestStone,
    };
    groups.push(group);
    for (const [gx, gy] of groupStones) {
      byStone.set(`${gx},${gy}`, group);
    }
  }

  return { groups, byStone };
}

export interface MoveLibertyPreview {
  x: number;
  y: number;
  player: "B" | "W";
  suicide: boolean;
  groupStones: [number, number][];
  liberties: [number, number][];
  edges: LibertyEdge[];
  captured: [number, number][];
}

/**
 * Simulate placing `player` at empty intersection (x, y) — including real captures
 * of zero-liberty adjacent opponent groups and merging with friendly neighbors —
 * to preview the resulting group's liberties before clicking.
 */
export function simulateMoveLiberties(
  stones: Stone[],
  szx: number,
  szy: number,
  x: number,
  y: number,
  player: "B" | "W"
): MoveLibertyPreview | null {
  if (x < 0 || x >= szx || y < 0 || y >= szy) return null;
  const grid: ("B" | "W" | null)[][] = Array.from({ length: szy }, () => Array(szx).fill(null));
  for (const s of stones) {
    if (s.x >= 0 && s.x < szx && s.y >= 0 && s.y < szy) {
      grid[s.y][s.x] = s.player;
    }
  }
  if (grid[y][x] !== null) return null;

  grid[y][x] = player;
  const opp: "B" | "W" = player === "B" ? "W" : "B";
  const captured: [number, number][] = [];
  const checkedOpp = new Set<string>();

  // 1) Check adjacent opponent groups for captures
  for (const [dx, dy] of DIRS) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || nx >= szx || ny < 0 || ny >= szy) continue;
    if (grid[ny][nx] !== opp) continue;
    const nKey = `${nx},${ny}`;
    if (checkedOpp.has(nKey)) continue;

    const queue: [number, number][] = [[nx, ny]];
    const oppStones: [number, number][] = [];
    const localVisited = new Set<string>([nKey]);
    checkedOpp.add(nKey);
    let hasLiberty = false;

    while (queue.length > 0) {
      const [cx, cy] = queue.pop()!;
      oppStones.push([cx, cy]);
      for (const [ddx, ddy] of DIRS) {
        const ax = cx + ddx;
        const ay = cy + ddy;
        if (ax < 0 || ax >= szx || ay < 0 || ay >= szy) continue;
        const cell = grid[ay][ax];
        if (cell === null) {
          hasLiberty = true;
        } else if (cell === opp) {
          const aKey = `${ax},${ay}`;
          if (!localVisited.has(aKey)) {
            localVisited.add(aKey);
            checkedOpp.add(aKey);
            queue.push([ax, ay]);
          }
        }
      }
    }

    if (!hasLiberty) {
      for (const st of oppStones) {
        grid[st[1]][st[0]] = null;
        captured.push(st);
      }
    }
  }

  // 2) BFS the newly placed stone's merged group on the post-capture board
  const queue: [number, number][] = [[x, y]];
  const visited = new Set<string>([`${x},${y}`]);
  const groupStones: [number, number][] = [];
  const libMap = new Map<string, [number, number]>();
  const edges: LibertyEdge[] = [];

  while (queue.length > 0) {
    const [cx, cy] = queue.pop()!;
    groupStones.push([cx, cy]);
    for (const [dx, dy] of DIRS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || nx >= szx || ny < 0 || ny >= szy) continue;
      const cell = grid[ny][nx];
      if (cell === null) {
        const lKey = `${nx},${ny}`;
        if (!libMap.has(lKey)) libMap.set(lKey, [nx, ny]);
        edges.push({ from: [cx, cy], to: [nx, ny] });
      } else if (cell === player) {
        const nKey = `${nx},${ny}`;
        if (!visited.has(nKey)) {
          visited.add(nKey);
          queue.push([nx, ny]);
        }
      }
    }
  }

  const liberties = Array.from(libMap.values());
  return {
    x,
    y,
    player,
    suicide: liberties.length === 0,
    groupStones,
    liberties,
    edges,
    captured,
  };
}
