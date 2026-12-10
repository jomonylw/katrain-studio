"""Serialization helpers between KaTrain core objects and the JSON-RPC / WebSocket protocol."""

from __future__ import annotations

from itertools import count
from typing import Any, Dict, Optional

from katrain.core.ai import game_report
from katrain.core.constants import PLAYER_AI
from katrain.core.game_node import GameNode
from katrain.core.lang import rank_label
from katrain.core.utils import evaluation_class

# Node ids are session-scoped opaque handles. Python's id(node) used to be reused after an
# undo freed the old GameNode, so replaying the same point could look like the old node and
# inherit its coach verdict / released state. A monotonic counter cannot be reused.
_NODE_ID_COUNTER = count(1)


def get_node_id(node: Optional[GameNode]) -> Optional[str]:
    if node is None:
        return None
    nid = getattr(node, "_server_node_id", None)
    if nid is None:
        nid = f"n{next(_NODE_ID_COUNTER)}"
        setattr(node, "_server_node_id", nid)
    return nid


def build_node_index(root: Optional[GameNode]) -> Dict[str, GameNode]:
    index: Dict[str, GameNode] = {}
    if root is None:
        return index
    stack = [root]
    while stack:
        node = stack.pop()
        index[get_node_id(node)] = node
        stack.extend(node.children)
    return index


def _move_dict(move) -> Optional[Dict[str, Any]]:
    if move is None:
        return None
    return {
        "coords": list(move.coords) if move.coords is not None else None,
        "player": move.player,
        "gtp": move.gtp(),
        "is_pass": bool(move.is_pass),
    }


def serialize_players(controller) -> Dict[str, Any]:
    out = {}
    for bw, p in controller.players_info.items():
        out[bw] = {
            "player": bw,
            "player_type": p.player_type,
            "player_subtype": p.player_subtype,
            "name": p.name or "",
            "sgf_rank": p.sgf_rank,
            "calculated_rank": p.calculated_rank,
            "ai_strength": p.ai_strength,
            "strength_label": p.strength_label,
            "rank_label": (
                p.sgf_rank
                if p.player_type != PLAYER_AI
                else (rank_label(p.calculated_rank) if p.calculated_rank is not None else None)
            ),
            "periods_used": p.periods_used,
            "is_ai": p.ai,
            "is_human": p.human,
            "being_taught": p.being_taught,
        }
    return out


def serialize_state_snapshot(controller) -> Dict[str, Any]:
    game = controller.game
    if game is None or game.current_node is None:
        return {"has_game": False}

    cn = game.current_node
    thresholds = controller.config("trainer/eval_thresholds") or [12, 6, 3, 1.5, 0.5, 0]
    nodes_from_root = cn.nodes_from_root

    stones = [
        {"x": s.coords[0], "y": s.coords[1], "player": s.player}
        for s in game.stones
        if s.coords is not None
    ]

    move_numbers: Dict[str, int] = {}
    stone_coords = {(s.coords[0], s.coords[1]): s.player for s in game.stones if s.coords is not None}
    for n in nodes_from_root:
        if n.move and n.move.coords is not None and n.move.coords in stone_coords:
            move_numbers[f"{n.move.coords[0]},{n.move.coords[1]}"] = n.depth

    children = [
        {"id": get_node_id(c), "move": _move_dict(c.move), "auto_undo": c.auto_undo}
        for c in cn.ordered_children
    ]
    last_moves = [_move_dict(m) for m in cn.move_with_placements if m.coords is not None]
    teach = controller.players_info[cn.player].being_taught if cn.player in controller.players_info else False

    return {
        "has_game": True,
        "game_id": game.game_id,
        "board_size": list(game.board_size),
        "komi": game.komi,
        "rules": game.rules,
        "sgf_filename": game.sgf_filename,
        "end_result": game.end_result,
        "mode": controller.play_analyze_mode,
        "contributing": controller.contributing,
        "pondering": controller.pondering,
        "insert_mode": bool(getattr(game, "insert_mode", False)),
        "game_paused": bool(getattr(controller, "game_paused", False)),
        "insert_after_id": get_node_id(getattr(game, "insert_after", None)),
        "region_of_interest": list(game.region_of_interest) if getattr(game, "region_of_interest", None) else None,
        "current_node_id": get_node_id(cn),
        "parent_node_id": get_node_id(cn.parent),
        "move_number": cn.depth,
        "next_player": cn.next_player,
        "mistakes": controller.mistake_nav_summary() if hasattr(controller, "mistake_nav_summary") else None,
        "last_player": cn.player,
        "stones": stones,
        "move_numbers": move_numbers,
        "last_move": _move_dict(cn.move),
        "last_moves": last_moves,
        "prisoners": dict(game.prisoner_count),
        "players": serialize_players(controller),
        "note": cn.note,
        "info_text": cn.comment(sgf=False, teach=teach, details=True, interactive=False),
        "info_basic": cn.comment(sgf=False, teach=teach, details=False, interactive=False),
        "children": children,
        "eval_thresholds": thresholds,
        "ai_coach_hold": controller.coach_hold_snapshot(),
    }


def serialize_analysis_update(controller) -> Dict[str, Any]:
    game = controller.game
    if game is None or game.current_node is None:
        return {"has_game": False}

    cn = game.current_node
    thresholds = controller.config("trainer/eval_thresholds") or [12, 6, 3, 1.5, 0.5, 0]
    szx, szy = game.board_size

    candidates = []
    for c in cn.candidate_moves[:30]:
        mv = c.get("move", "pass")
        coords = None
        if mv and mv.lower() != "pass":
            try:
                from pysgf import Move

                coords = list(Move.from_gtp(mv, player=cn.next_player).coords)
            except Exception:
                coords = None
        candidates.append(
            {
                "move": mv,
                "coords": coords,
                "order": c.get("order", 999),
                "winrate": c.get("winrate"),
                "scoreLead": c.get("scoreLead"),
                "pointsLost": c.get("pointsLost"),
                "winrateLost": c.get("winrateLost"),
                "visits": c.get("visits", 0),
                "prior": c.get("prior"),
                "scoreStdev": c.get("scoreStdev"),
                "utilityLcb": c.get("utilityLcb"),
                "playSelectionValue": c.get("playSelectionValue"),
                "pv": c.get("pv", []),
            }
        )

    stone_coords = {s.coords for s in game.stones if s.coords is not None}
    stone_evals = []
    for n in cn.nodes_from_root:
        if n.move and n.move.coords is not None and n.move.coords in stone_coords and n.points_lost is not None:
            pts = n.points_lost
            stone_evals.append(
                {
                    "x": n.move.coords[0],
                    "y": n.move.coords[1],
                    "player": n.player,
                    "move_number": n.depth,
                    "points_lost": pts,
                    "eval_class": evaluation_class(pts, thresholds),
                }
            )

    child_evals = []
    for c in cn.ordered_children:
        if c.move and c.move.coords is not None:
            pts = c.points_lost
            child_evals.append(
                {
                    "id": get_node_id(c),
                    "x": c.move.coords[0],
                    "y": c.move.coords[1],
                    "player": c.player,
                    "points_lost": pts,
                    "eval_class": evaluation_class(pts, thresholds) if pts is not None else None,
                }
            )

    ownership = cn.ownership
    if ownership is not None:
        ownership = [round(float(v), 3) for v in ownership[: szx * szy]]

    policy = cn.policy
    if policy is not None:
        policy = [round(float(v), 5) for v in policy[: szx * szy + 1]]

    return {
        "has_game": True,
        "node_id": get_node_id(cn),
        "analysis_exists": bool(cn.analysis_exists),
        "analysis_complete": bool(cn.analysis_complete),
        "root_visits": cn.root_visits,
        "winrate": cn.winrate,
        "score": cn.score,
        "points_lost": cn.points_lost,
        "player": cn.player,
        "next_player": cn.next_player,
        "root": {
            "score_stdev": (cn.analysis.get("root") or {}).get("scoreStdev"),
            "st_wr_error": (cn.analysis.get("root") or {}).get("rawStWrError"),
            "var_time_left": (cn.analysis.get("root") or {}).get("rawVarTimeLeft"),
            "no_result_prob": (cn.analysis.get("root") or {}).get("rawNoResultProb"),
        },
        "candidate_moves": candidates,
        "stone_evals": stone_evals,
        "child_evals": child_evals,
        "ownership": ownership,
        "policy": policy,
    }


def serialize_move_tree(controller) -> Dict[str, Any]:
    game = controller.game
    if game is None or game.root is None:
        return {"nodes": [], "root_id": None, "current_node_id": None}

    thresholds = controller.config("trainer/eval_thresholds") or [12, 6, 3, 1.5, 0.5, 0]
    cn = game.current_node
    active_path = set(get_node_id(n) for n in cn.nodes_from_root) if cn else set()

    main_branch = set()
    cur = game.root
    while cur is not None:
        main_branch.add(get_node_id(cur))
        children = cur.ordered_children
        cur = children[0] if children else None

    nodes = []
    stack = [game.root]
    while stack:
        node = stack.pop()
        nid = get_node_id(node)
        pts = node.points_lost
        ordered = node.ordered_children
        nodes.append(
            {
                "id": nid,
                "parent_id": get_node_id(node.parent),
                "children_ids": [get_node_id(c) for c in ordered],
                "move": _move_dict(node.move),
                "depth": node.depth,
                "is_main_branch": nid in main_branch,
                "is_active_path": nid in active_path,
                "analysis_exists": bool(node.analysis_exists),
                "points_lost": pts,
                "eval_class": evaluation_class(pts, thresholds) if pts is not None else None,
                "auto_undo": node.auto_undo,
                "has_note": bool(node.note and node.note.strip()),
            }
        )
        for child in reversed(ordered):
            stack.append(child)

    return {
        "root_id": get_node_id(game.root),
        "current_node_id": get_node_id(cn),
        "insert_node_id": (
            get_node_id(getattr(game, "insert_after", None)) if getattr(game, "insert_mode", False) else None
        ),
        "nodes": nodes,
    }



def serialize_graph(controller) -> Dict[str, Any]:
    game = controller.game
    if game is None or game.root is None or game.current_node is None:
        return {"points": [], "current_index": 0}

    thresholds = controller.config("trainer/eval_thresholds") or [12, 6, 3, 1.5, 0.5, 0]
    cn = game.current_node

    nodes = list(cn.nodes_from_root)
    tail = cn
    while tail.children:
        tail = tail.ordered_children[0]
        nodes.append(tail)

    points = []
    for idx, n in enumerate(nodes):
        pts = n.points_lost
        points.append(
            {
                "index": idx,
                "node_id": get_node_id(n),
                "move_number": n.depth,
                "player": n.player,
                "score": n.score,
                "winrate": (n.winrate - 0.5) * 100.0 if n.winrate is not None else None,
                "points_lost": pts,
                "eval_class": evaluation_class(pts, thresholds) if pts is not None else None,
            }
        )

    return {
        "points": points,
        "current_index": cn.depth,
        "eval_thresholds": thresholds,
    }


def serialize_engine_status(controller) -> Dict[str, Any]:
    engine = getattr(controller, "engine", None)
    if engine is None:
        return {"status": "down", "queries_remaining": 0, "pondering": False, "human_model_loaded": False}
    if not engine.check_alive():
        status = "down"
    elif getattr(controller, "_engine_starting", False):
        # KataGo is alive but still loading/tuning the model. Reporting "ready" here would
        # claim the engine is usable while it cannot answer a single query yet.
        status = "starting"
    elif controller.pondering or (controller.contributing and controller.animate_contributing):
        status = "pondering"
    elif engine.is_idle():
        status = "ready"
    else:
        status = "busy"
    return {
        "status": status,
        "queries_remaining": engine.queries_remaining(),
        "pondering": bool(controller.pondering),
        "contributing": bool(controller.contributing),
        "human_model_loaded": bool(getattr(engine, "has_human_model", False)),
    }


def serialize_game_report(controller, depth_filter=None, up_to_current: bool = False) -> Dict[str, Any]:
    game = controller.game
    if game is None:
        return {"sum_stats": {}, "histogram": [], "mistakes": []}

    thresholds = controller.config("trainer/eval_thresholds") or [12, 6, 3, 1.5, 0.5, 0]
    max_depth = game.current_node.depth if (up_to_current and game.current_node is not None) else None
    sum_stats, histogram, player_ptloss = game_report(
        game, thresholds, depth_filter=depth_filter, max_depth=max_depth
    )

    cn = game.current_node
    nodes = list(cn.nodes_from_root)
    while cn.children:
        cn = cn.children[0]
        nodes.append(cn)

    mistake_threshold = thresholds[-4] if len(thresholds) >= 4 else 3.0
    mistakes_by_side = {"B": [], "W": []}
    for n in nodes:
        if max_depth is not None and n.depth > max_depth:
            continue
        if n.move and not n.is_root and n.points_lost is not None and n.points_lost >= mistake_threshold:
            best_move = None
            if n.parent and n.parent.candidate_moves:
                best_move = n.parent.candidate_moves[0].get("move")
            entry = {
                "node_id": get_node_id(n),
                "move_number": n.depth,
                "player": n.player,
                "move": n.move.gtp(),
                "best_move": best_move,
                "points_lost": round(n.points_lost, 2),
                "eval_class": evaluation_class(n.points_lost, thresholds),
            }
            if n.player in mistakes_by_side:
                mistakes_by_side[n.player].append(entry)
    for side in ("B", "W"):
        mistakes_by_side[side].sort(key=lambda m: -m["points_lost"])
    mistakes = sorted(
        mistakes_by_side["B"][:15] + mistakes_by_side["W"][:15],
        key=lambda m: -m["points_lost"],
    )

    return {
        "thresholds": thresholds,
        "sum_stats": sum_stats,
        "histogram": histogram,
        "total_moves": {bw: len(player_ptloss[bw]) for bw in ("B", "W")},
        "mistakes": mistakes[:30],
        "players": serialize_players(controller),
    }

