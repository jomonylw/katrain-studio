"""Geometric move classifier for the coach.

Pure geometry on a (board, chains) snapshot: no engine calls, no mutation. The point is to give
the LLM something concrete it is *allowed* to say ("this connects", "that leaves the group in
atari") without letting it read the board itself.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Set, Tuple

Point = Tuple[int, int]

NEIGHBOURS = ((1, 0), (-1, 0), (0, 1), (0, -1))
KNIGHT = ((1, 2), (2, 1), (-1, 2), (-2, 1), (1, -2), (2, -1), (-1, -2), (-2, -1))
LARGE_KNIGHT = ((1, 3), (3, 1), (-1, 3), (-3, 1), (1, -3), (3, -1), (-1, -3), (-3, -1))
ELEPHANT = ((2, 2), (2, -2), (-2, 2), (-2, -2))
JUMP = ((2, 0), (0, 2), (-2, 0), (0, -2))
TWO_SPACE_JUMP = ((3, 0), (0, 3), (-3, 0), (0, -3))
DIAGONAL = ((1, 1), (1, -1), (-1, 1), (-1, -1))


def _in_board(point: Point, szx: int, szy: int) -> bool:
    x, y = point
    return 0 <= x < szx and 0 <= y < szy


def chain_player(chains: List[List[Any]], chain_id: int) -> Optional[str]:
    if chain_id < 0 or chain_id >= len(chains) or not chains[chain_id]:
        return None
    return chains[chain_id][0].player


def chain_points(chains: List[List[Any]], chain_id: int) -> List[Point]:
    if chain_id < 0 or chain_id >= len(chains):
        return []
    return [tuple(stone.coords) for stone in chains[chain_id]]


def chain_liberties(
    board: List[List[int]], chains: List[List[Any]], chain_id: int, szx: int, szy: int
) -> Set[Point]:
    libs: Set[Point] = set()
    for stone in chains[chain_id] if 0 <= chain_id < len(chains) else []:
        x, y = stone.coords
        for dx, dy in NEIGHBOURS:
            nx, ny = x + dx, y + dy
            if 0 <= nx < szx and 0 <= ny < szy and board[ny][nx] == -1:
                libs.add((nx, ny))
    return libs


def _adjacent_chain_ids(board: List[List[int]], point: Point, szx: int, szy: int) -> List[int]:
    """Chain ids of the four orthogonal neighbours, without duplicates."""
    x, y = point
    found: List[int] = []
    for dx, dy in NEIGHBOURS:
        nx, ny = x + dx, y + dy
        if 0 <= nx < szx and 0 <= ny < szy:
            cid = board[ny][nx]
            if cid >= 0 and cid not in found:
                found.append(cid)
    return found


def _empty_neighbours(board: List[List[int]], point: Point, szx: int, szy: int) -> Set[Point]:
    x, y = point
    out: Set[Point] = set()
    for dx, dy in NEIGHBOURS:
        nx, ny = x + dx, y + dy
        if 0 <= nx < szx and 0 <= ny < szy and board[ny][nx] == -1:
            out.add((nx, ny))
    return out


def _has_stone_at(
    board: List[List[int]], chains: List[List[Any]], point: Point, player: str, offsets, szx: int, szy: int
) -> bool:
    x, y = point
    for dx, dy in offsets:
        nx, ny = x + dx, y + dy
        if 0 <= nx < szx and 0 <= ny < szy:
            cid = board[ny][nx]
            if cid >= 0 and chain_player(chains, cid) == player:
                return True
    return False



def analyze_move(
    board: List[List[int]],
    chains: List[List[Any]],
    szx: int,
    szy: int,
    point: Optional[Point],
    player: str,
) -> Dict[str, Any]:
    """Classify playing `point` (assumed empty) by `player`.

    Labels are deliberately conservative: when the geometry is ambiguous we say "other" rather
    than risk the coach teaching a wrong term.
    """
    empty: Dict[str, Any] = {
        "legal": False,
        "shape": "other",
        "merges": 0,
        "liberties_before": None,
        "liberties_after": None,
        "captures": 0,
        "captured_points": [],
        "atari_points": [],
        "enemy_groups": 0,
    }
    if point is None or not _in_board(point, szx, szy):
        return empty
    x, y = point
    if board[y][x] != -1:
        return empty

    adjacent = _adjacent_chain_ids(board, (x, y), szx, szy)
    friendly = [cid for cid in adjacent if chain_player(chains, cid) == player]
    enemy = [cid for cid in adjacent if chain_player(chains, cid) not in (None, player)]

    libs_union: Set[Point] = set()
    for cid in friendly:
        libs_union |= chain_liberties(board, chains, cid, szx, szy)
    liberties_before = len(libs_union) if friendly else None

    captured: List[Point] = []
    atari: List[Point] = []
    for cid in enemy:
        enemy_libs = chain_liberties(board, chains, cid, szx, szy)
        enemy_libs.discard((x, y))
        if not enemy_libs:
            captured.extend(chain_points(chains, cid))
        elif len(enemy_libs) == 1:
            atari.extend(chain_points(chains, cid))

    liberties_after: Set[Point] = set(libs_union)
    liberties_after.discard((x, y))
    liberties_after |= _empty_neighbours(board, (x, y), szx, szy)
    if captured:  # captured points become empty and count as liberties of the new stone
        liberties_after |= set(captured)

    opponent = "W" if player == "B" else "B"

    def _point_player(pt: Point) -> Optional[str]:
        if not _in_board(pt, szx, szy):
            return None
        cid = board[pt[1]][pt[0]]
        return chain_player(chains, cid) if cid >= 0 else None

    def is_cut() -> bool:
        """True when playing `point` splits two distinct enemy chains."""
        if len(enemy) < 2:
            return False
        enemy_dirs: List[Tuple[int, int, int]] = []
        for dx, dy in NEIGHBOURS:
            nx, ny = x + dx, y + dy
            if 0 <= nx < szx and 0 <= ny < szy:
                cid = board[ny][nx]
                if cid >= 0 and cid in enemy:
                    enemy_dirs.append((dx, dy, cid))
        # Classic cut: two distinct enemy chains at 90 degrees (cutting a diagonal/kosumi)
        for i in range(len(enemy_dirs)):
            dx1, dy1, cid1 = enemy_dirs[i]
            for j in range(i + 1, len(enemy_dirs)):
                dx2, dy2, cid2 = enemy_dirs[j]
                if cid1 != cid2 and dx1 * dx2 + dy1 * dy2 == 0:
                    return True
        # Push-and-cut (冲断): pushing from a friendly stone directly between two opposite enemy chains
        if friendly:
            return True
        return False

    def is_hane() -> bool:
        """True for a true hane (扳): no orthogonal friendly stone, adjacent to an enemy stone
        that itself is orthogonally adjacent to a friendly stone diagonal to `point`."""
        if friendly or not enemy:
            return False
        for dx, dy in NEIGHBOURS:
            ex, ey = x + dx, y + dy
            if not _in_board((ex, ey), szx, szy):
                continue
            ecid = board[ey][ex]
            if ecid < 0 or ecid not in enemy:
                continue
            # Perpendicular offsets from E give the two points diagonal to `point` and orthogonal to E.
            perp = ((0, 1), (0, -1)) if dx != 0 else ((1, 0), (-1, 0))
            for pdx, pdy in perp:
                if _point_player((ex + pdx, ey + pdy)) == player:
                    return True
        return False

    def is_bamboo() -> bool:
        """True when `point` completes a 2x3 bamboo joint (双 / 竹节): F . F / F . P with empty gap."""
        if len(friendly) != 1:
            return False
        for dx, dy in NEIGHBOURS:
            fx, fy = x + dx, y + dy
            if _point_player((fx, fy)) != player:
                continue
            perp = ((0, 1), (0, -1)) if dx != 0 else ((1, 0), (-1, 0))
            for px, py in perp:
                gap1 = (x + px, y + py)
                gap2 = (fx + px, fy + py)
                far1 = (x + 2 * px, y + 2 * py)
                far2 = (fx + 2 * px, fy + 2 * py)
                if (
                    _in_board(gap1, szx, szy)
                    and _in_board(gap2, szx, szy)
                    and board[gap1[1]][gap1[0]] == -1
                    and board[gap2[1]][gap2[0]] == -1
                    and _point_player(far1) == player
                    and _point_player(far2) == player
                ):
                    return True
        return False

    def is_tiger_mouth() -> bool:
        """True when `point` completes a tiger's mouth (虎) around an empty orthogonal neighbour."""
        if friendly or enemy:
            return False
        for dx, dy in NEIGHBOURS:
            cx, cy = x + dx, y + dy
            if not _in_board((cx, cy), szx, szy) or board[cy][cx] != -1:
                continue
            in_board_n = 0
            friendly_n = 0
            for ndx, ndy in NEIGHBOURS:
                nx, ny = cx + ndx, cy + ndy
                if not _in_board((nx, ny), szx, szy):
                    continue
                in_board_n += 1
                if (nx, ny) == (x, y):
                    continue
                if _point_player((nx, ny)) == player:
                    friendly_n += 1
            if in_board_n == 4 and friendly_n == 2:
                return True
        return False

    def is_empty_triangle() -> bool:
        """True when `point` completes a 2x2 empty triangle (空三角): 3 friendly stones + 1 empty corner."""
        if not friendly:
            return False
        for sx in (-1, 1):
            for sy in (-1, 1):
                p_x = (x + sx, y)
                p_y = (x, y + sy)
                p_d = (x + sx, y + sy)
                if not (_in_board(p_x, szx, szy) and _in_board(p_y, szx, szy) and _in_board(p_d, szx, szy)):
                    continue
                others = (
                    _point_player(p_x),
                    _point_player(p_y),
                    _point_player(p_d),
                )
                if others.count(player) == 2 and others.count(None) == 1:
                    return True
        return False

    def is_block() -> bool:
        """True when `point` stands straight between a friendly stone and an enemy stone (F - P - E)."""
        if not friendly or not enemy:
            return False
        for dx, dy in ((1, 0), (0, 1)):
            a = _point_player((x + dx, y + dy))
            b = _point_player((x - dx, y - dy))
            if (a == player and b == opponent) or (a == opponent and b == player):
                return True
        return False

    def is_peep() -> bool:
        """True when `point` threatens an empty cutting point between two orthogonal enemy stones."""
        if friendly or enemy:
            return False
        for dx, dy in NEIGHBOURS:
            cx, cy = x + dx, y + dy
            if not _in_board((cx, cy), szx, szy) or board[cy][cx] != -1:
                continue
            perp = ((0, 1), (0, -1)) if dx != 0 else ((1, 0), (-1, 0))
            if (
                _point_player((cx + perp[0][0], cy + perp[0][1])) == opponent
                and _point_player((cx + perp[1][0], cy + perp[1][1])) == opponent
            ):
                return True
        return False

    def is_clamp() -> bool:
        """True when `point` pincers an enemy stone on the side with a friendly stone on the opposite side."""
        if friendly or enemy:
            return False
        # Must sit near a side (2nd..4th line)
        near_h = min(y, szy - 1 - y) in (2, 3)
        near_v = min(x, szx - 1 - x) in (2, 3)
        axes = []
        if near_h:
            axes.append((1, 0))
        if near_v:
            axes.append((0, 1))
        for dx, dy in axes:
            for sign in (-1, 1):
                for dist_e in (2, 3):
                    ex, ey = x + sign * dx * dist_e, y + sign * dy * dist_e
                    if _point_player((ex, ey)) != opponent:
                        continue
                    # Friendly stone flanking the same enemy stone on the far side (distance 1..3)
                    for dist_f in (1, 2, 3):
                        for off in (-1, 0, 1):
                            fx = ex + sign * dx * dist_f + dy * off
                            fy = ey + sign * dy * dist_f + dx * off
                            if _point_player((fx, fy)) == player:
                                return True
        return False

    def corner_opening_shape() -> Optional[str]:
        """Recognize classic corner openings & invasions (3-3 invasion, approach, star/komoku/3-3)."""
        if szx < 13 or szy < 13:
            return None
        cx = x if x < szx // 2 else szx - 1 - x
        cy = y if y < szy // 2 else szy - 1 - y
        sx = 1 if x < szx // 2 else -1
        sy = 1 if y < szy // 2 else -1
        corner_x = 0 if sx == 1 else szx - 1
        corner_y = 0 if sy == 1 else szy - 1

        def rel(rx: int, ry: int) -> Optional[str]:
            return _point_player((corner_x + sx * rx, corner_y + sy * ry))

        # 3-3 invasion under an opponent's 4-4 star point
        if cx == 2 and cy == 2 and rel(3, 3) == opponent:
            return "san_san_invasion"

        # Corner approach (挂角) against an opponent's 4-4 or 3-4 corner stone
        if ((cx == 2 and cy in (4, 5)) or (cy == 2 and cx in (4, 5)) or (cx == 3 and cy == 5) or (cy == 3 and cx == 5)):
            if rel(3, 3) == opponent or rel(2, 3) == opponent or rel(3, 2) == opponent:
                return "corner_approach"

        # Empty-corner occupation (no stones in the 6x6 corner box)
        if cx <= 3 and cy <= 3:
            corner_empty = True
            for rx in range(6):
                for ry in range(6):
                    if rel(rx, ry) is not None:
                        corner_empty = False
                        break
                if not corner_empty:
                    break
            if corner_empty:
                if cx == 3 and cy == 3:
                    return "star_point"
                if (cx == 2 and cy == 3) or (cx == 3 and cy == 2):
                    return "komoku"
                if cx == 2 and cy == 2:
                    return "san_san"
        return None

    if captured:
        shape = "capture"
    elif atari:
        shape = "atari"
    elif liberties_after and len(liberties_after) == 1:
        shape = "self_atari"
    elif len(friendly) >= 2:
        shape = "connect"
    elif is_cut():
        shape = "cut"
    elif len(enemy) >= 2:
        shape = "wedge"
    elif is_hane():
        shape = "hane"
    elif is_bamboo():
        shape = "bamboo"
    elif is_empty_triangle():
        shape = "empty_triangle"
    elif is_block():
        shape = "block"
    elif friendly:
        shape = "extend"
    elif len(enemy) == 1:
        shape = "attach"
    elif is_tiger_mouth():
        shape = "tiger_mouth"
    elif is_peep():
        shape = "peep"
    elif (opening_shape := corner_opening_shape()) is not None:
        shape = opening_shape
    elif is_clamp():
        shape = "clamp"
    elif _has_stone_at(board, chains, (x, y), player, DIAGONAL, szx, szy):
        shape = "diagonal"
    elif _has_stone_at(board, chains, (x, y), player, JUMP, szx, szy):
        shape = "jump"
    elif _has_stone_at(board, chains, (x, y), player, KNIGHT, szx, szy):
        shape = "keima"
    elif _has_stone_at(board, chains, (x, y), player, ELEPHANT, szx, szy):
        shape = "elephant_jump"
    elif _has_stone_at(board, chains, (x, y), player, LARGE_KNIGHT, szx, szy):
        shape = "large_keima"
    elif _has_stone_at(board, chains, (x, y), player, TWO_SPACE_JUMP, szx, szy):
        shape = "two_space_jump"
    else:
        shape = "other"

    def _collect_shape_stones(shape_name: str) -> List[List[int]]:
        """Return [x, y] coordinates of the stones participating in the classified shape."""
        pts: List[Point] = [(x, y)]

        def add_pt(pt: Point) -> None:
            if _in_board(pt, szx, szy) and pt not in pts:
                pts.append(pt)

        def add_offsets(target_player: str, offsets: Sequence[Point]) -> None:
            for dx, dy in offsets:
                p = (x + dx, y + dy)
                if _point_player(p) == target_player:
                    add_pt(p)

        if shape_name == "capture":
            for p in captured[:6]:
                add_pt(p)
        elif shape_name == "atari":
            for p in atari[:6]:
                add_pt(p)
        elif shape_name in ("self_atari", "connect", "extend"):
            add_offsets(player, NEIGHBOURS)
        elif shape_name in ("cut", "wedge", "attach"):
            add_offsets(opponent, NEIGHBOURS)
            if shape_name == "cut":
                add_offsets(player, NEIGHBOURS)
        elif shape_name == "hane":
            for dx, dy in NEIGHBOURS:
                ex, ey = x + dx, y + dy
                if _point_player((ex, ey)) != opponent:
                    continue
                perp = ((0, 1), (0, -1)) if dx != 0 else ((1, 0), (-1, 0))
                for pdx, pdy in perp:
                    if _point_player((ex + pdx, ey + pdy)) == player:
                        add_pt((ex, ey))
                        add_pt((ex + pdx, ey + pdy))
                        break
        elif shape_name == "bamboo":
            for dx, dy in NEIGHBOURS:
                fx, fy = x + dx, y + dy
                if _point_player((fx, fy)) != player:
                    continue
                perp = ((0, 1), (0, -1)) if dx != 0 else ((1, 0), (-1, 0))
                for px, py in perp:
                    gap1, gap2 = (x + px, y + py), (fx + px, fy + py)
                    far1, far2 = (x + 2 * px, y + 2 * py), (fx + 2 * px, fy + 2 * py)
                    if (
                        _in_board(gap1, szx, szy)
                        and _in_board(gap2, szx, szy)
                        and board[gap1[1]][gap1[0]] == -1
                        and board[gap2[1]][gap2[0]] == -1
                        and _point_player(far1) == player
                        and _point_player(far2) == player
                    ):
                        add_pt((fx, fy))
                        add_pt(far1)
                        add_pt(far2)
                        break
        elif shape_name == "empty_triangle":
            for sx in (-1, 1):
                for sy in (-1, 1):
                    cand = ((x + sx, y), (x, y + sy), (x + sx, y + sy))
                    if not all(_in_board(p, szx, szy) for p in cand):
                        continue
                    roles = tuple(_point_player(p) for p in cand)
                    if roles.count(player) == 2 and roles.count(None) == 1:
                        for p, r in zip(cand, roles):
                            if r == player:
                                add_pt(p)
                        break
                if len(pts) > 1:
                    break
        elif shape_name == "block":
            for dx, dy in ((1, 0), (0, 1)):
                pa, pb = (x + dx, y + dy), (x - dx, y - dy)
                a, b = _point_player(pa), _point_player(pb)
                if (a == player and b == opponent) or (a == opponent and b == player):
                    add_pt(pa)
                    add_pt(pb)
                    break
        elif shape_name == "tiger_mouth":
            for dx, dy in NEIGHBOURS:
                cx, cy = x + dx, y + dy
                if not _in_board((cx, cy), szx, szy) or board[cy][cx] != -1:
                    continue
                friends = [
                    (cx + ndx, cy + ndy)
                    for ndx, ndy in NEIGHBOURS
                    if _in_board((cx + ndx, cy + ndy), szx, szy)
                    and (cx + ndx, cy + ndy) != (x, y)
                    and _point_player((cx + ndx, cy + ndy)) == player
                ]
                if len(friends) == 2:
                    for fp in friends:
                        add_pt(fp)
                    break
        elif shape_name == "peep":
            for dx, dy in NEIGHBOURS:
                cx, cy = x + dx, y + dy
                if not _in_board((cx, cy), szx, szy) or board[cy][cx] != -1:
                    continue
                perp = ((0, 1), (0, -1)) if dx != 0 else ((1, 0), (-1, 0))
                p1, p2 = (cx + perp[0][0], cy + perp[0][1]), (cx + perp[1][0], cy + perp[1][1])
                if _point_player(p1) == opponent and _point_player(p2) == opponent:
                    add_pt(p1)
                    add_pt(p2)
                    break
        elif shape_name == "clamp":
            near_h = min(y, szy - 1 - y) in (2, 3)
            near_v = min(x, szx - 1 - x) in (2, 3)
            axes = ([((1, 0))] if near_h else []) + ([((0, 1))] if near_v else [])
            found_clamp = False
            for dx, dy in axes:
                for sign in (-1, 1):
                    for dist_e in (2, 3):
                        ep = (x + sign * dx * dist_e, y + sign * dy * dist_e)
                        if _point_player(ep) != opponent:
                            continue
                        for dist_f in (1, 2, 3):
                            for off in (-1, 0, 1):
                                fp = (ep[0] + sign * dx * dist_f + dy * off, ep[1] + sign * dy * dist_f + dx * off)
                                if _point_player(fp) == player:
                                    add_pt(ep)
                                    add_pt(fp)
                                    found_clamp = True
                                    break
                            if found_clamp:
                                break
                        if found_clamp:
                            break
                    if found_clamp:
                        break
                if found_clamp:
                    break
        elif shape_name in ("san_san_invasion", "corner_approach"):
            sx = 1 if x < szx // 2 else -1
            sy = 1 if y < szy // 2 else -1
            corner_x = 0 if sx == 1 else szx - 1
            corner_y = 0 if sy == 1 else szy - 1
            for rx, ry in ((3, 3), (2, 3), (3, 2)):
                cp = (corner_x + sx * rx, corner_y + sy * ry)
                if _point_player(cp) == opponent:
                    add_pt(cp)
                    break
        elif shape_name == "diagonal":
            add_offsets(player, DIAGONAL)
        elif shape_name == "jump":
            add_offsets(player, JUMP)
        elif shape_name == "keima":
            add_offsets(player, KNIGHT)
        elif shape_name == "elephant_jump":
            add_offsets(player, ELEPHANT)
        elif shape_name == "large_keima":
            add_offsets(player, LARGE_KNIGHT)
        elif shape_name == "two_space_jump":
            add_offsets(player, TWO_SPACE_JUMP)

        return [[px, py] for px, py in pts]

    return {
        "legal": True,
        "shape": shape,
        "shape_stones": _collect_shape_stones(shape),
        "merges": len(friendly),
        "liberties_before": liberties_before,
        "liberties_after": len(liberties_after),
        "captures": len(captured),
        "captured_points": captured,
        "atari_points": atari,
        "enemy_groups": len(enemy),
    }


def weak_groups(
    board: List[List[int]],
    chains: List[List[Any]],
    szx: int,
    szy: int,
    min_size: int = 2,
    max_liberties: int = 3,
    limit: int = 3,
) -> List[Dict[str, Any]]:
    """Groups short of liberties: the usual candidates for "this group is weak"."""
    out: List[Dict[str, Any]] = []
    for cid in range(len(chains)):
        chain = chains[cid]
        if len(chain) < min_size:
            continue
        libs = chain_liberties(board, chains, cid, szx, szy)
        if len(libs) > max_liberties:
            continue
        out.append(
            {
                "player": chain[0].player,
                "points": chain_points(chains, cid),
                "size": len(chain),
                "liberties": len(libs),
            }
        )
    out.sort(key=lambda item: (item["liberties"], -item["size"]))
    return out[:limit]

