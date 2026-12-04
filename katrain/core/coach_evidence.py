"""Build the evidence pack handed to the LLM coach.

Design rule: every number and coordinate the coach may mention is computed here, by code.
The LLM only rephrases; anything outside ``allowed`` gets rejected downstream.
"""

from __future__ import annotations

import math
from typing import Any, Dict, List, Optional, Tuple

from pysgf import Move

from katrain.core.coach_rules import (
    CERTAINTY_OK,
    MODE_ASK_FIRST,
    ST_WR_ERROR_MAX,
    certainty_state,
    decide,
    game_stage,
    thresholds,
)
from katrain.core.coach_tactics import analyze_move, chain_liberties, chain_points, weak_groups
from katrain.core.coach_terms import (
    COORD_LETTERS,  # re-exported: callers and tests still import it from this module
    coords_to_gtp,
    region_of,
    region_text,
    shape_gloss,
    shape_text,
)

SCHEMA = "katrain.evidence/1"


def gtp_to_coords(gtp: str):
    """Inverse of `coords_to_gtp`; returns None for a pass or an unknown string."""
    if not gtp or gtp == "pass":
        return None
    letter = gtp[0].upper()
    if letter not in COORD_LETTERS:
        return None
    try:
        return COORD_LETTERS.index(letter), int(gtp[1:]) - 1
    except ValueError:
        return None


def _move_gtp(move: Optional[Move]) -> Optional[str]:
    if move is None:
        return None
    if move.coords is None:
        return "pass"
    return coords_to_gtp(*move.coords)


def _chain_liberties(game, chain_id: int) -> List[Tuple[int, int]]:
    """Empty neighbour points of a chain (== liberties)."""
    szx, szy = game.board_size
    if chain_id < 0 or chain_id >= len(game.chains):
        return []
    libs = set()
    for stone in game.chains[chain_id]:
        x, y = stone.coords
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < szx and 0 <= ny < szy and game.board[ny][nx] == -1:
                libs.add((nx, ny))
    return sorted(libs)


def groups_in_atari_at(board, chains, szx, szy, player=None, limit: int = 3):
    """Groups with at most one liberty, on a fixed position snapshot."""
    out = []
    for cid, chain in enumerate(chains):
        if not chain:
            continue
        if player and chain[0].player != player:
            continue
        libs = chain_liberties(board, chains, cid, szx, szy)
        if len(libs) <= 1:
            out.append(
                {
                    "player": chain[0].player,
                    "coords": [coords_to_gtp(*s.coords) for s in chain[:6]],
                    "size": len(chain),
                    "liberties": len(libs),
                }
            )
    out.sort(key=lambda g: (g["liberties"], -g["size"]))
    return out[:limit]


def groups_in_atari(game, player: Optional[str] = None, limit: int = 3):
    """Atari groups at the *current* position (kept for callers that have no node at hand)."""
    szx, szy = game.board_size
    return groups_in_atari_at(game.board, game.chains, szx, szy, player, limit)


def build_tactics(game, node, parent, ownership, lang: str, szx: int, szy: int):
    """Tactical labels for the played move, computed from geometry alone.

    Without these the model can only restate the numbers: "connects", "cut" or "only two
    liberties left" have no source in the pack, so saying them would count as fabrication and
    the reply would be thrown away.
    """
    move = getattr(node, "move", None)
    if move is None or parent is None or move.coords is None:
        return None
    try:
        board_after, chains_after, last_capture = game.position_at(node)
        board_before, chains_before, _ = game.position_at(parent)
    except Exception:  # a broken tree must not take the whole evidence pack down
        return None

    point = tuple(move.coords)
    played = analyze_move(board_before, chains_before, szx, szy, point, move.player)
    if not played.get("legal"):
        return None

    cid = board_after[point[1]][point[0]]
    liberties_after = len(chain_liberties(board_after, chains_after, cid, szx, szy)) if cid >= 0 else None

    area, quadrant = region_of(point[0], point[1], szx, szy)
    distance = None
    prev = getattr(parent, "move", None)
    if prev is not None and prev.coords is not None:
        distance = max(abs(point[0] - prev.coords[0]), abs(point[1] - prev.coords[1]))

    settled = None
    if ownership and len(ownership) >= szx * szy and cid >= 0:
        values = [
            abs(float(ownership[(szy - 1 - p[1]) * szx + p[0]])) for p in chain_points(chains_after, cid)
        ]
        settled = bool(values) and (sum(values) / len(values)) > 0.85

    return {
        "played": {
            "move": _move_gtp(move),
            "player": move.player,
            "shape": played["shape"],
            "shape_text": shape_text(played["shape"], lang),
            "shape_gloss": shape_gloss(played["shape"], lang),
            "shape_stones": played.get("shape_stones") or [],
            "merges": played["merges"],
            "liberties_before": played["liberties_before"],
            "liberties_after": liberties_after,
            "captures": len(last_capture),
            "capture_points": [coords_to_gtp(*p) for p in played["captured_points"][:6]],
            "region": area,
            "region_text": region_text(area, quadrant, lang),
            "distance_to_prev": distance,
        },
        "weak_groups": [
            {
                "color": group["player"],
                "coords": [coords_to_gtp(*p) for p in group["points"][:6]],
                "liberties": group["liberties"],
                "size": group["size"],
            }
            for group in weak_groups(board_after, chains_after, szx, szy)
        ],
        "settled": settled,
    }


def recommended_tactics(board, chains, szx, szy, gtp: Optional[str], player: str, lang: str):
    """Tactical label for a suggested move, so the coach can explain *why* it is better."""
    point = gtp_to_coords(gtp or "")
    if point is None:
        return None
    info = analyze_move(board, chains, szx, szy, point, player)
    if not info.get("legal"):
        return None
    enemy_color = "W" if player == "B" else "B"
    atari_gtp = [coords_to_gtp(*p) for p in info["atari_points"][:6]]
    return {
        "move": gtp,
        "player": player,
        "shape": info["shape"],
        "shape_text": shape_text(info["shape"], lang),
        "shape_gloss": shape_gloss(info["shape"], lang),
        "shape_stones": info.get("shape_stones") or [],
        "merges": info["merges"],
        "liberties_before": info["liberties_before"],
        "liberties_after": info["liberties_after"],
        "captures": info["captures"],
        "puts_in_atari": atari_gtp,
        "puts_in_atari_color": enemy_color if atari_gtp else None,
        "splits_groups": info["enemy_groups"],
    }


def territory_delta(
    prev_ownership: Optional[List[float]],
    cur_ownership: Optional[List[float]],
    szx: int,
    szy: int,
) -> Optional[Dict[str, Any]]:
    """Aggregate ownership change per coarse region (left/right/top/bottom)."""
    if not prev_ownership or not cur_ownership:
        return None
    n = szx * szy
    if len(prev_ownership) < n or len(cur_ownership) < n:
        return None
    regions: Dict[str, Dict[str, float]] = {
        "left": {"black": 0.0, "white": 0.0},
        "right": {"black": 0.0, "white": 0.0},
        "top": {"black": 0.0, "white": 0.0},
        "bottom": {"black": 0.0, "white": 0.0},
        "total": {"black": 0.0, "white": 0.0},
    }
    for y in range(szy):
        for x in range(szx):
            idx = (szy - 1 - y) * szx + x
            diff = float(cur_ownership[idx]) - float(prev_ownership[idx])
            if abs(diff) < 0.02:
                continue
            keys = ["total", "left" if x < szx / 2 else "right", "bottom" if y < szy / 2 else "top"]
            for key in keys:
                if diff > 0:
                    regions[key]["black"] += diff
                else:
                    regions[key]["white"] -= diff
    ranked = sorted(
        ((k, v) for k, v in regions.items() if k != "total"),
        key=lambda kv: abs(kv[1]["black"] - kv[1]["white"]),
        reverse=True,
    )
    region, values = ranked[0]
    return {
        "region": region,
        "black": round(values["black"], 1),
        "white": round(values["white"], 1),
        "total": regions["total"],
    }


def territory_shift_detail(
    prev_ownership: Optional[List[float]],
    cur_ownership: Optional[List[float]],
    szx: int,
    szy: int,
    mover: str,
    lang: str,
) -> Tuple[Optional[Dict[str, Any]], Optional[List[float]]]:
    """Per-region territory attribution + per-intersection heatmap from mover's perspective."""
    if not prev_ownership or not cur_ownership:
        return None, None
    n = szx * szy
    if len(prev_ownership) < n or len(cur_ownership) < n:
        return None, None
    sign = 1.0 if mover == "B" else -1.0
    buckets: Dict[Tuple[str, str], float] = {}
    heatmap: List[float] = [0.0] * n
    has_signal = False
    for y in range(szy):
        for x in range(szx):
            idx = (szy - 1 - y) * szx + x
            diff = (float(cur_ownership[idx]) - float(prev_ownership[idx])) * sign
            heatmap[idx] = round(diff, 2)
            if abs(diff) < 0.03:
                continue
            has_signal = True
            key = region_of(x, y, szx, szy)
            buckets[key] = buckets.get(key, 0.0) + diff
    if not has_signal:
        return None, None
    ranked = sorted(
        ((k, v) for k, v in buckets.items() if abs(v) >= 0.5),
        key=lambda kv: abs(kv[1]),
        reverse=True,
    )[:3]
    regions = [
        {
            "region_text": region_text(area, quadrant, lang),
            "area": area,
            "quadrant": quadrant,
            "delta": round(val, 1),
        }
        for (area, quadrant), val in ranked
    ]
    shift = {"regions": regions} if regions else None
    return shift, heatmap


def detect_unsettled_groups(
    chains: List[List[Any]],
    ownership_stdev: Optional[List[float]],
    szx: int,
    szy: int,
    lang: str,
    move_number: int,
    min_move: int = 20,
    stdev_threshold: float = 0.42,
) -> List[Dict[str, Any]]:
    """Identify unsettled / weak groups using KataGo's per-intersection ownershipStdev.

    Skips early opening moves where whole-board variance is naturally high, and only
    inspects actual stone chains of size >= 2 so empty corners are never flagged.
    """
    n = szx * szy
    if (
        not ownership_stdev
        or len(ownership_stdev) < n
        or move_number < min_move
        or not chains
    ):
        return []

    found: List[Tuple[float, Dict[str, Any]]] = []
    for chain in chains:
        if not chain or len(chain) < 2:
            continue
        pts = [m.coords for m in chain if getattr(m, "coords", None) is not None]
        if len(pts) < 2:
            continue
        color = getattr(chain[0], "player", None)
        if color not in ("B", "W"):
            continue
        stdevs = [float(ownership_stdev[(szy - 1 - y) * szx + x]) for x, y in pts]
        avg_stdev = sum(stdevs) / len(stdevs)
        if avg_stdev < stdev_threshold:
            continue
        cx = sum(x for x, _ in pts) / len(pts)
        cy = sum(y for _, y in pts) / len(pts)
        ax, ay = min(pts, key=lambda p: (p[0] - cx) ** 2 + (p[1] - cy) ** 2)
        area, quadrant = region_of(ax, ay, szx, szy)
        score = avg_stdev * math.sqrt(len(pts))
        found.append(
            (
                score,
                {
                    "color": color,
                    "anchor": coords_to_gtp(ax, ay),
                    "size": len(pts),
                    "region_text": region_text(area, quadrant, lang),
                    "area": area,
                    "quadrant": quadrant,
                    "stdev": round(avg_stdev, 2),
                    "stones": [[x, y] for x, y in pts],
                },
            )
        )
    found.sort(key=lambda item: item[0], reverse=True)
    return [item[1] for item in found[:2]]


def human_intuition_summary(
    parent_human_policy: Optional[List[float]],
    played_gtp: Optional[str],
    best_gtp: Optional[str],
    szx: int,
    szy: int,
    points_lost: Optional[float],
) -> Optional[Dict[str, Any]]:
    """Summarize Human SL instinct probabilities for the played move vs the engine's top move."""
    n = szx * szy
    if not parent_human_policy or len(parent_human_policy) < n or not played_gtp:
        return None
    pt_played = gtp_to_coords(played_gtp)
    if pt_played is None:
        return None
    played_prob = round(float(parent_human_policy[(szy - 1 - pt_played[1]) * szx + pt_played[0]]) * 100)
    best_prob = None
    if best_gtp:
        pt_best = gtp_to_coords(best_gtp)
        if pt_best is not None:
            best_prob = round(float(parent_human_policy[(szy - 1 - pt_best[1]) * szx + pt_best[0]]) * 100)

    tag = None
    if points_lost is not None and points_lost >= 1.5 and best_gtp and played_gtp != best_gtp:
        if played_prob >= 20:
            tag = "common_human_mistake"
        elif best_prob is not None and best_prob <= 3:
            tag = "hard_to_find_best"

    return {
        "played_prob": played_prob,
        "best_prob": best_prob,
        "tag": tag,
    }


def classify_move_intent(
    tactics_block: Optional[Dict[str, Any]],
    atari_groups: List[Dict[str, Any]],
    unsettled_groups: List[Dict[str, Any]],
    played_liberties: Optional[int],
    is_opponent: bool,
) -> Dict[str, Any]:
    """Classify the move into one of 4 concrete beginner-friendly Go intents with board stones."""
    played_t = (tactics_block or {}).get("played") or {}
    target_t = (tactics_block or {}).get("continuation" if is_opponent else "recommended") or {}
    weak_list = (tactics_block or {}).get("weak_groups") or []

    def _dedupe(pts: List[List[int]]) -> List[List[int]]:
        seen: set[Tuple[int, int]] = set()
        out: List[List[int]] = []
        for p in pts:
            if not isinstance(p, (list, tuple)) or len(p) != 2:
                continue
            key = (int(p[0]), int(p[1]))
            if key not in seen:
                seen.add(key)
                out.append([key[0], key[1]])
        return out

    def _gtp_list_to_pts(gtps: List[str]) -> List[List[int]]:
        out: List[List[int]] = []
        for g in gtps:
            c = gtp_to_coords(g)
            if c is not None:
                out.append([c[0], c[1]])
        return out

    played_shape = played_t.get("shape") or "other"
    target_shape = target_t.get("shape") or "other"
    played_stones = list(played_t.get("shape_stones") or [])
    target_stones = list(target_t.get("shape_stones") or [])

    # 1. Save / Capture (immediate liberty crisis, atari, or capture)
    has_capture_or_atari = (
        bool(atari_groups)
        or (played_liberties is not None and played_liberties <= 2)
        or int(played_t.get("captures") or 0) > 0
        or int(target_t.get("captures") or 0) > 0
        or bool(target_t.get("puts_in_atari"))
        or played_shape in ("capture", "atari", "self_atari")
        or target_shape in ("capture", "atari")
    )
    if has_capture_or_atari:
        stones: List[List[int]] = []
        for g in atari_groups[:2]:
            stones.extend(_gtp_list_to_pts(g.get("coords") or []))
        stones.extend(_gtp_list_to_pts(target_t.get("puts_in_atari") or []))
        stones.extend(played_stones)
        stones.extend(target_stones)
        return {"id": "save_or_capture", "stones": _dedupe(stones)[:12]}

    # 2. Life / Weak & Unsettled Groups
    if unsettled_groups:
        stones = list(unsettled_groups[0].get("stones") or [])
        return {"id": "life_and_weak_groups", "stones": _dedupe(stones)[:14]}
    urgent_weak = [g for g in weak_list if int(g.get("liberties") or 9) <= 2]
    if urgent_weak:
        stones = _gtp_list_to_pts(urgent_weak[0].get("coords") or [])
        return {"id": "life_and_weak_groups", "stones": _dedupe(stones)[:12]}

    # 3. Connect / Cut
    connect_cut_shapes = {"connect", "cut", "wedge", "bamboo", "peep", "clamp", "block", "tiger_mouth"}
    if (
        played_shape in connect_cut_shapes
        or target_shape in connect_cut_shapes
        or int(played_t.get("merges") or 0) >= 2
        or int(target_t.get("splits_groups") or 0) >= 2
    ):
        return {"id": "connect_or_cut", "stones": _dedupe(played_stones + target_stones)[:10]}

    # 4. Territory (corners, sides, enclosure, endgame)
    return {"id": "territory", "stones": _dedupe(played_stones + target_stones)[:8]}


def policy_entropy(node) -> Optional[float]:
    """Normalised Shannon entropy of the policy (0 = forced move, 1 = wide open)."""
    policy = node.policy
    if not policy:
        return None
    total = sum(p for p in policy if p > 0)
    if total <= 0:
        return None
    h = 0.0
    count = 0
    for p in policy:
        if p <= 0:
            continue
        q = p / total
        h -= q * math.log(q)
        count += 1
    if count <= 1:
        return 0.0
    return round(min(1.0, h / math.log(count)), 2)


def _certainty(node) -> Dict[str, Any]:
    root = node.analysis.get("root") or {}
    return {
        "visits": int(root.get("visits") or 0),
        "st_wr_error": root.get("rawStWrError"),
        "score_stdev": root.get("scoreStdev"),
    }


def _num(value: Any, digits: int = 1) -> Optional[float]:
    if value is None:
        return None
    try:
        return round(float(value), digits)
    except (TypeError, ValueError):
        return None


def _add_number(numbers: List[float], value: Any, digits: int = 1) -> None:
    v = _num(value, digits)
    if v is not None and v not in numbers:
        numbers.append(v)


def resolve_student(controller, override: Optional[str] = None) -> Optional[str]:
    """Which colour is the human being coached?

    Priority: explicit setting > the side being taught > the only human side.
    Returns None when there is no single student (two humans or two AIs), in which case
    the coach must talk about "black"/"white" instead of "you".
    """
    if override in ("B", "W"):
        return override
    info = getattr(controller, "players_info", None)
    if not info:
        return None
    try:
        taught = [bw for bw in ("B", "W") if bw in info and info[bw].being_taught]
        humans = [bw for bw in ("B", "W") if bw in info and info[bw].human]
    except AttributeError:
        return None
    if taught:
        return taught[0]
    if len(humans) == 1:
        return humans[0]
    return None


def _student_winrate(winrate: Optional[float], student: Optional[str]) -> Optional[float]:
    """KataGo reports winrate for Black; flip it so the student always sees their own odds."""
    if winrate is None or student is None:
        return None
    return winrate if student == "B" else 1.0 - winrate


def _student_territory(delta: Optional[Dict[str, Any]], student: Optional[str]) -> Optional[float]:
    """Whole-board ownership swing from the student's point of view (positive = gained)."""
    if not delta or not student:
        return None
    total = delta.get("total") or {}
    net_black = float(total.get("black", 0.0)) - float(total.get("white", 0.0))
    return net_black if student == "B" else -net_black


def build_evidence_pack(
    controller,
    node=None,
    lang: str = "zh",
    max_chars: int = 180,
    mode: str = MODE_ASK_FIRST,
    sensitivity: float = 0.5,
    spoken: int = 0,
    max_per_game: int = 6,
    last_was_trigger: bool = False,
    student_color: Optional[str] = None,
    praise_spoken: int = 0,
    max_praise: int = 3,
    praise_enabled: bool = True,
) -> Dict[str, Any]:
    game = getattr(controller, "game", None)
    if game is None:
        return {"schema": SCHEMA, "error": "no-game"}
    node = node or game.current_node
    parent = node.parent
    szx, szy = game.board_size

    # `parent.candidate_moves` are the best moves available to `node.player` BEFORE playing `node.move`.
    # `node.candidate_moves` are the replies available to `node.next_player` AFTER `node.move`.
    # Mixing these two caused the coach to recommend the opponent's punishment as the student's best move.
    parent_candidates = parent.candidate_moves if (parent is not None and parent.analysis_exists) else []
    next_candidates = node.candidate_moves if node.analysis_exists else []
    best = parent_candidates[0] if parent_candidates else None
    alternatives = parent_candidates[1:6]
    continuation = next_candidates[0] if next_candidates else None

    student = resolve_student(controller, student_color)
    mover = node.player
    is_student_move = bool(student and mover == student)
    moment_by = "student" if is_student_move else ("opponent" if student else "unknown")

    # The root node has no played move, so there is nothing to judge: points_lost is None and
    # the engine never searches it. Evaluating it left the coach retrying forever on move 0.
    if node.move is None or node.parent is None:
        return {
            "schema": SCHEMA,
            "lang": lang,
            "student": {"color": student, "rank": None, "weakness_tags": []},
            "moment": {
                "move_number": node.depth,
                "player": node.player,
                "by": "unknown",
                "is_student_move": False,
                "played": None,
                "stage": "opening",
                "severity": "silent",
                "tone": "neutral",
                "retryable": False,
                "reason": "no-move-yet",
                "points_lost": None,
                "points_gained": None,
                "winrate_delta": None,
                "winrate": [None, None],
                "score": [None, None],
                "eval_class": None,
                "certainty": {
                    "visits": 0,
                    "st_wr_error": None,
                    "score_stdev": None,
                    "min_visits": 0,
                    "st_wr_error_max": ST_WR_ERROR_MAX,
                    "state": "ok",
                },
            },
            "best": None,
            "continuation": None,
            "alternatives": [],
            "consequences": {
                "groups_in_atari": [],
                "student_in_atari": [],
                "opponent_in_atari": [],
                "territory_delta": None,
                "territory_student": None,
                "played_group_liberties": None,
            },
            "context": {"policy_entropy": None, "played_is_best": False, "thresholds": {"speak": 0.0, "marker": 0.0}},
            # No move has been played yet, so there is nothing to label.
            "tactics": None,
            "allowed": {"coords": [], "numbers": []},
            "constraints": {
                "max_chars": int(max_chars),
                "max_sentences": 3,
                "one_concept": False,
                "ask_if_unsure": True,
                "cite_coords": True,
            },
        }

    points_lost = node.points_lost
    played_gtp = _move_gtp(node.move)
    winrate_before = _student_winrate(parent.winrate if parent is not None else None, student)
    winrate_after = _student_winrate(node.winrate, student)
    score_before = parent.score if parent is not None else None
    score_after = node.score
    # Signed, student's point of view: positive means the student gained ground.
    # An absolute value here would make a winning move look like a disaster.
    winrate_delta = (
        (winrate_after - winrate_before)
        if (winrate_before is not None and winrate_after is not None)
        else 0.0
    )

    certainty = _certainty(node)
    engine_config = getattr(getattr(controller, "engine", None), "config", {}) or {}
    max_visits = float(engine_config.get("max_visits", 200) or 200)
    fast_visits = float(engine_config.get("fast_visits", 0) or 0)
    # Half of max_visits was too strict (500 -> 250) and combined with a 0.06 error gate it
    # left ordinary play permanently "low-certainty".
    #
    # Then 0.15 * max_visits (75) turned out to be unreachable too: the move that was just
    # played is analysed with `analyze_fast=True`, which caps at `fast_visits` (25 here), and
    # `max_time` (8 s) stops the search regardless. Demanding 75 visits meant the coach could
    # never speak about any move at all.
    #
    # The right question is "is this as converged as this query will get", not "did it reach
    # a fraction of a number it was never allowed to reach". Fast queries are judged against
    # their own budget.
    query_budget = fast_visits if fast_visits > 0 else max_visits
    min_visits = int(min(query_budget, max(20, 0.6 * query_budget)))
    certainty_status = certainty_state(certainty["visits"], certainty["st_wr_error"], min_visits)
    certain = certainty_status == CERTAINTY_OK

    stage = game_stage(node.depth, int(0.62 * szx * szy))
    delta = territory_delta(parent.ownership if parent is not None else None, node.ownership, szx, szy)
    territory_student = _student_territory(delta, student)
    perspective = student or mover
    territory_shift, ownership_delta = territory_shift_detail(
        parent.ownership if parent is not None else None,
        node.ownership,
        szx,
        szy,
        perspective,
        lang,
    )
    n_board = szx * szy
    ownership_before = (
        [round(float(v), 2) for v in parent.ownership[:n_board]]
        if parent is not None and parent.ownership and len(parent.ownership) >= n_board
        else None
    )
    ownership_after = (
        [round(float(v), 2) for v in node.ownership[:n_board]]
        if node.ownership and len(node.ownership) >= n_board
        else None
    )
    ownership_best = None
    ownership_vs_best = None
    territory_vs_best_shift = None
    best_move_gtp = best.get("move") if best else None
    if (
        parent is not None
        and best_move_gtp
        and best_move_gtp != played_gtp
        and (not student or mover == student)
    ):
        best_move_dict = (parent.analysis.get("moves") or {}).get(best_move_gtp) or {}
        best_own_raw = best_move_dict.get("ownership")
        if best_own_raw and len(best_own_raw) >= n_board:
            ownership_best = [round(float(v), 2) for v in best_own_raw[:n_board]]
            territory_vs_best_shift, ownership_vs_best = territory_shift_detail(
                best_own_raw,
                node.ownership,
                szx,
                szy,
                perspective,
                lang,
            )

    # Snapshot this node's position: `game.board` tracks the node currently on screen, and the
    # coach judges moves the user has already navigated away from.
    try:
        board_after, chains_after, _ = game.position_at(node)
    except Exception:
        board_after, chains_after = game.board, game.chains

    try:
        board_before, chains_before, _ = game.position_at(parent) if parent is not None else (board_after, chains_after, [])
    except Exception:
        board_before, chains_before = board_after, chains_after

    atari = groups_in_atari_at(board_after, chains_after, szx, szy, player=mover)
    student_atari = groups_in_atari_at(board_after, chains_after, szx, szy, player=student) if student else []
    opponent = ("W" if student == "B" else "B") if student else None
    opponent_atari = (
        groups_in_atari_at(board_after, chains_after, szx, szy, player=opponent) if opponent else []
    )
    # Only treat *newly created* atari groups as fresh triggers so an abandoned 1-liberty
    # dead stone does not spam "opponent-threat" on every subsequent move.
    prev_student_atari_pts = {
        c
        for g in (groups_in_atari_at(board_before, chains_before, szx, szy, player=student) if student and parent is not None else [])
        for c in g["coords"]
    }
    prev_opponent_atari_pts = {
        c
        for g in (groups_in_atari_at(board_before, chains_before, szx, szy, player=opponent) if opponent and parent is not None else [])
        for c in g["coords"]
    }
    new_student_atari = [g for g in student_atari if not (set(g["coords"]) <= prev_student_atari_pts)]
    new_opponent_atari = [g for g in opponent_atari if not (set(g["coords"]) <= prev_opponent_atari_pts)]
    unsettled_groups = detect_unsettled_groups(
        chains_after,
        getattr(node, "ownership_stdev", None),
        szx,
        szy,
        lang,
        node.depth,
    )
    human_intuition = human_intuition_summary(
        getattr(parent, "human_policy", None) if parent is not None else None,
        played_gtp,
        best_move_gtp,
        szx,
        szy,
        points_lost,
    )
    entropy = policy_entropy(node)
    played_is_best = bool(best and played_gtp and best.get("move") == played_gtp)

    decision = decide(
        points_lost=points_lost,
        winrate_delta=winrate_delta,
        territory_delta=territory_student or 0.0,
        is_student_move=is_student_move,
        student_known=student is not None,
        student_in_atari=bool(new_student_atari),
        opponent_in_atari=bool(new_opponent_atari),
        played_is_best=played_is_best,
        policy_entropy=entropy,
        stage=stage,
        mode=mode,
        sensitivity=sensitivity,
        spoken=spoken,
        max_per_game=max_per_game,
        praise_spoken=praise_spoken,
        max_praise=max_praise,
        praise_enabled=praise_enabled,
        analysis_complete=bool(node.analysis_complete),
        certainty_ok=certain,
        certainty=certainty_status,
        last_was_trigger=last_was_trigger,
    )
    speak_th, marker_th = thresholds(sensitivity, stage)
    played_chain = -1
    if node.move is not None and node.move.coords is not None:
        played_chain = board_after[node.move.coords[1]][node.move.coords[0]]
    played_liberties = (
        len(chain_liberties(board_after, chains_after, played_chain, szx, szy)) if played_chain >= 0 else None
    )

    tactics = build_tactics(game, node, parent, node.ownership, lang, szx, szy)
    recommended = (
        recommended_tactics(board_before, chains_before, szx, szy, best.get("move"), node.player, lang)
        if best
        else None
    )
    continuation_tactics = (
        recommended_tactics(board_after, chains_after, szx, szy, continuation.get("move"), node.next_player, lang)
        if continuation
        else None
    )
    tactics_block = None
    if tactics or recommended or continuation_tactics:
        tactics_block = dict(tactics or {})
        tactics_block["recommended"] = recommended
        if continuation_tactics:
            tactics_block["continuation"] = continuation_tactics

    coords: List[str] = []
    numbers: List[float] = []

    def add_coord(value: Optional[str]) -> None:
        if value and value not in coords:
            coords.append(value)

    add_coord(played_gtp)
    if best:
        add_coord(best.get("move"))
        for gtp in (best.get("pv") or [])[:6]:
            add_coord(gtp)
    if continuation:
        add_coord(continuation.get("move"))
        for gtp in (continuation.get("pv") or [])[:6]:
            add_coord(gtp)
    for alt in alternatives:
        add_coord(alt.get("move"))
        for gtp in (alt.get("pv") or [])[:3]:
            add_coord(gtp)
    for group in atari:
        for c in group["coords"]:
            add_coord(c)
    for ug in unsettled_groups:
        add_coord(ug.get("anchor"))

    # Everything the tactical labels mention must be citable, otherwise the validator treats a
    # correct sentence as a fabrication and falls back to the template line.
    if tactics_block:
        played_t = tactics_block.get("played") or {}
        for c in played_t.get("capture_points") or []:
            add_coord(c)
        for group2 in tactics_block.get("weak_groups") or []:
            for c in (group2.get("coords") or [])[:6]:
                add_coord(c)
        rec = tactics_block.get("recommended") or {}
        for c in rec.get("puts_in_atari") or []:
            add_coord(c)

    _add_number(numbers, points_lost)
    _add_number(numbers, (winrate_before if winrate_before is not None else 0.5) * 100)
    _add_number(numbers, (winrate_after if winrate_after is not None else 0.5) * 100)
    _add_number(numbers, score_before)
    _add_number(numbers, score_after)
    _add_number(numbers, speak_th)
    _add_number(numbers, marker_th)
    if best:
        _add_number(numbers, best.get("scoreLead"))
        if best.get("winrate") is not None:
            _add_number(numbers, float(best["winrate"]) * 100)
        _add_number(numbers, best.get("visits"), 0)
    if continuation:
        _add_number(numbers, continuation.get("scoreLead"))
        if continuation.get("winrate") is not None:
            _add_number(numbers, float(continuation["winrate"]) * 100)
        _add_number(numbers, continuation.get("visits"), 0)
    for alt in alternatives:
        _add_number(numbers, alt.get("pointsLost"))
    for group in atari:
        _add_number(numbers, group["liberties"], 0)
        _add_number(numbers, group["size"], 0)
    if played_liberties is not None:
        _add_number(numbers, played_liberties, 0)
    if tactics_block:
        played_t = tactics_block.get("played") or {}
        _add_number(numbers, played_t.get("liberties_before"), 0)
        _add_number(numbers, played_t.get("merges"), 0)
        _add_number(numbers, played_t.get("captures"), 0)
        _add_number(numbers, played_t.get("distance_to_prev"), 0)
        for group2 in tactics_block.get("weak_groups") or []:
            _add_number(numbers, group2.get("liberties"), 0)
            _add_number(numbers, group2.get("size"), 0)
        rec = tactics_block.get("recommended") or {}
        _add_number(numbers, rec.get("liberties_after"), 0)
        _add_number(numbers, rec.get("captures"), 0)
    if delta:
        _add_number(numbers, delta["black"])
        _add_number(numbers, delta["white"])
    if territory_shift:
        for item in territory_shift.get("regions") or []:
            _add_number(numbers, item.get("delta"))
            if item.get("delta") is not None:
                _add_number(numbers, abs(float(item["delta"])))
    if territory_vs_best_shift:
        for item in territory_vs_best_shift.get("regions") or []:
            _add_number(numbers, item.get("delta"))
            if item.get("delta") is not None:
                _add_number(numbers, abs(float(item["delta"])))
    for ug in unsettled_groups:
        _add_number(numbers, ug.get("size"), 0)

    # Show the student their own winrate; fall back to Black's when nobody is "the student".
    wr_before_show = winrate_before if student else (parent.winrate if parent is not None else None)
    wr_after_show = winrate_after if student else node.winrate

    return {
        "schema": SCHEMA,
        "lang": lang,
        "student": {
            "color": student,
            "rank": None,
            "weakness_tags": [],
        },
        "moment": {
            "move_number": node.depth,
            "player": node.player,
            "by": moment_by,
            "is_student_move": is_student_move,
            "played": played_gtp,
            "stage": stage,
            "severity": decision.severity,
            "tone": decision.tone,
            "retryable": decision.retryable,
            "reason": decision.reason,
            "points_lost": _num(points_lost),
            "points_gained": _num(-points_lost) if points_lost is not None else None,
            "winrate_delta": _num(winrate_delta * 100),
            "winrate": [
                _num(wr_before_show * 100) if wr_before_show is not None else None,
                _num(wr_after_show * 100) if wr_after_show is not None else None,
            ],
            "score": [_num(score_before), _num(score_after)],
            "eval_class": None,
            "certainty": {
                **certainty,
                "min_visits": min_visits,
                "st_wr_error_max": ST_WR_ERROR_MAX,
                "state": certainty_status,
            },
        },
        "best": (
            {
                "move": best.get("move"),
                "score_lead": _num(best.get("scoreLead")),
                "score_stdev": _num(best.get("scoreStdev")),
                "winrate": _num(float(best.get("winrate") or 0) * 100),
                "visits": best.get("visits"),
                "pv": (best.get("pv") or [])[:6],
            }
            if best
            else None
        ),
        "continuation": (
            {
                "move": continuation.get("move"),
                "score_lead": _num(continuation.get("scoreLead")),
                "score_stdev": _num(continuation.get("scoreStdev")),
                "winrate": _num(float(continuation.get("winrate") or 0) * 100),
                "visits": continuation.get("visits"),
                "pv": (continuation.get("pv") or [])[:6],
            }
            if continuation
            else None
        ),
        "alternatives": [
            {
                "move": alt.get("move"),
                "points_lost": _num(alt.get("pointsLost")),
                "score_stdev": _num(alt.get("scoreStdev")),
                "pv_head": (alt.get("pv") or [])[:3],
            }
            for alt in alternatives
        ],
        "tactics": tactics_block,
        "consequences": {
            "groups_in_atari": atari,
            "student_in_atari": student_atari,
            "opponent_in_atari": opponent_atari,
            "territory_delta": delta,
            "territory_shift": territory_shift,
            "territory_vs_best_shift": territory_vs_best_shift,
            "territory_student": _num(territory_student),
            "played_group_liberties": played_liberties,
            "unsettled_groups": unsettled_groups,
            "human_intuition": human_intuition,
            "intent": classify_move_intent(
                tactics_block,
                atari,
                unsettled_groups,
                played_liberties,
                moment_by == "opponent",
            ),
        },
        "ownership_delta": ownership_delta,
        "ownership_before": ownership_before,
        "ownership_after": ownership_after,
        "ownership_best": ownership_best,
        "ownership_vs_best": ownership_vs_best,
        "context": {
            "policy_entropy": entropy,
            "played_is_best": played_is_best,
            "thresholds": {"speak": speak_th, "marker": marker_th},
        },
        "allowed": {"coords": coords, "numbers": numbers},
        "constraints": {
            "max_chars": int(max_chars),
            "max_sentences": 3,
            "one_concept": False,
            "ask_if_unsure": True,
            "cite_coords": True,
        },
    }