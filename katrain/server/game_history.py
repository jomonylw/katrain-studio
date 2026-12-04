"""Automatic game history & review persistence.

Everything lives under ``~/.katrain/history`` (or ``KATRAIN_HISTORY_DIR``):

    index.json          lightweight game summaries for instant listing
    sgf/<game_id>.sgf   standard SGF with embedded KataGo analysis (KT)
    reviews/<id>.json   persisted Review Interview progress & action rules
"""

from __future__ import annotations

import json
import os
import re
import time
from typing import Any, Dict, List, Optional

MIN_AUTO_SAVE_MOVES = 4
MAX_HISTORY_GAMES = 200


def history_dir() -> str:
    override = os.environ.get("KATRAIN_HISTORY_DIR")
    if override:
        return override
    return os.path.expanduser(os.path.join("~", ".katrain", "history"))


def _safe_id(game_id: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", str(game_id or "").strip())
    return cleaned[:120] or f"game_{int(time.time())}"


def _sgf_path(game_id: str) -> str:
    return os.path.join(history_dir(), "sgf", f"{_safe_id(game_id)}.sgf")


def _review_path(game_id: str) -> str:
    return os.path.join(history_dir(), "reviews", f"{_safe_id(game_id)}.json")


def _coach_path(game_id: str) -> str:
    return os.path.join(history_dir(), "coach", f"{_safe_id(game_id)}.json")


def _index_path() -> str:
    return os.path.join(history_dir(), "index.json")


def _load_index() -> List[Dict[str, Any]]:
    path = _index_path()
    if not os.path.exists(path):
        return []
    try:
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
        games = data.get("games", []) if isinstance(data, dict) else []
        return [g for g in games if isinstance(g, dict) and g.get("game_id")]
    except (OSError, json.JSONDecodeError):
        return []


def _game_start_ts(game_entry: Dict[str, Any]) -> float:
    raw = game_entry.get("started_at")
    if raw is not None:
        try:
            val = float(raw)
            if val > 0:
                return val
        except (TypeError, ValueError):
            pass
    gid = str(game_entry.get("game_id") or "")
    if len(gid) >= 19:
        try:
            import datetime

            return datetime.datetime.strptime(gid[:19], "%Y-%m-%d %H %M %S").timestamp()
        except ValueError:
            pass
    try:
        return float(game_entry.get("updated_at") or 0)
    except (TypeError, ValueError):
        return 0.0


def _save_index(games: List[Dict[str, Any]]) -> None:
    root = history_dir()
    os.makedirs(root, exist_ok=True)
    games_sorted = sorted(games, key=_game_start_ts, reverse=True)
    # Prune oldest unstarred games beyond MAX_HISTORY_GAMES
    if len(games_sorted) > MAX_HISTORY_GAMES:
        keep: List[Dict[str, Any]] = []
        dropped: List[Dict[str, Any]] = []
        for g in games_sorted:
            if len(keep) < MAX_HISTORY_GAMES or g.get("starred"):
                keep.append(g)
            else:
                dropped.append(g)
        games_sorted = keep
        for g in dropped:
            gid = g.get("game_id")
            if gid:
                for p in (_sgf_path(gid), _review_path(gid), _coach_path(gid)):
                    try:
                        if os.path.exists(p):
                            os.remove(p)
                    except OSError:
                        pass
    tmp = _index_path() + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump({"version": 1, "games": games_sorted}, fh, ensure_ascii=False, indent=2)
    os.replace(tmp, _index_path())


def _mainline_nodes(root) -> List[Any]:
    nodes = []
    cur = root
    while cur is not None:
        nodes.append(cur)
        cur = cur.children[0] if getattr(cur, "children", None) else None
    return nodes


def _compute_game_summary(controller, game, existing: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    root = game.root
    mainline = _mainline_nodes(root)
    move_nodes = [n for n in mainline if getattr(n, "move", None) is not None]
    move_count = len(move_nodes)

    players = getattr(controller, "players_info", {}) or {}
    b_info = players.get("B")
    w_info = players.get("W")
    b_is_ai = bool(getattr(b_info, "ai", False))
    w_is_ai = bool(getattr(w_info, "ai", False))

    human_color: Optional[str] = None
    if not b_is_ai and w_is_ai:
        human_color = "B"
    elif b_is_ai and not w_is_ai:
        human_color = "W"

    ai_rank: Optional[str] = None
    for bw, info in (("B", b_info), ("W", w_info)):
        if info and getattr(info, "ai", False):
            ai_rank = getattr(info, "rank_label", None) or getattr(info, "strength_label", None)
            if not ai_rank:
                strength = getattr(info, "ai_strength", None)
                if strength:
                    ai_rank = str(strength)
            break

    threshold = 3.0
    if hasattr(controller, "_mistake_threshold"):
        try:
            threshold = float(controller._mistake_threshold())
        except Exception:
            threshold = 3.0

    analyzed_moves = 0
    blunder_count = 0
    losses: List[float] = []
    for n in move_nodes:
        if getattr(n, "analysis_exists", False):
            analyzed_moves += 1
        pts = getattr(n, "points_lost", None)
        if pts is None:
            continue
        if human_color and getattr(n, "player", None) != human_color:
            continue
        loss_val = max(0.0, float(pts))
        losses.append(loss_val)
        if loss_val >= threshold:
            blunder_count += 1

    mean_loss = round(sum(losses) / len(losses), 2) if losses else None
    end_result = getattr(game, "end_result", None)
    if not end_result and mainline:
        end_result = getattr(mainline[-1], "end_state", None)
    if not end_result:
        re_prop = root.get_property("RE") if hasattr(root, "get_property") else None
        if re_prop:
            end_result = str(re_prop)

    now = time.time()
    board_size = list(getattr(game, "board_size", (19, 19)))
    komi = float(getattr(game, "komi", 6.5))
    handicap = int(root.get_property("HA") or 0) if hasattr(root, "get_property") else 0

    b_name = (root.get_property("PB") if hasattr(root, "get_property") else None) or (
        "AI" if b_is_ai else "Black"
    )
    w_name = (root.get_property("PW") if hasattr(root, "get_property") else None) or (
        "AI" if w_is_ai else "White"
    )

    prev = existing or {}
    return {
        "game_id": game.game_id,
        "started_at": prev.get("started_at", now),
        "updated_at": now,
        "board_size": board_size,
        "komi": komi,
        "handicap": handicap,
        "black_name": str(b_name),
        "white_name": str(w_name),
        "black_is_ai": b_is_ai,
        "white_is_ai": w_is_ai,
        "human_color": human_color,
        "ai_rank": ai_rank,
        "move_count": move_count,
        "end_result": end_result or None,
        "analyzed_moves": analyzed_moves,
        "blunder_count": blunder_count,
        "mean_loss": mean_loss,
        "review_status": prev.get("review_status", "unreviewed"),
        "action_rule": prev.get("action_rule", None),
        "starred": bool(prev.get("starred", False)),
        "note": str(prev.get("note", "") or ""),
        "players_snapshot": {
            "B": {
                "player_type": getattr(b_info, "player_type", None),
                "player_subtype": getattr(b_info, "player_subtype", None),
                "ai_strength": getattr(b_info, "ai_strength", None),
            },
            "W": {
                "player_type": getattr(w_info, "player_type", None),
                "player_subtype": getattr(w_info, "player_subtype", None),
                "ai_strength": getattr(w_info, "ai_strength", None),
            },
        },
    }


def save_game_snapshot(controller, game, force: bool = False) -> Optional[Dict[str, Any]]:
    """Save the given game into ~/.katrain/history if it meets the minimum move threshold."""
    if game is None or getattr(game, "root", None) is None or not getattr(game, "game_id", None):
        return None
    mainline = _mainline_nodes(game.root)
    move_count = sum(1 for n in mainline if getattr(n, "move", None) is not None)
    has_result = bool(getattr(game, "end_result", None) or (mainline and getattr(mainline[-1], "end_state", None)))
    if not force and move_count < MIN_AUTO_SAVE_MOVES and not has_result:
        return None

    sgf_file = _sgf_path(game.game_id)
    os.makedirs(os.path.dirname(sgf_file), exist_ok=True)

    trainer_cfg = dict(controller.config("trainer", {}) or {})
    trainer_cfg["save_analysis"] = True
    trainer_cfg.setdefault("eval_thresholds", [12, 6, 3, 1.5, 0.5, 0])
    try:
        game.write_sgf(sgf_file, trainer_config=trainer_cfg)
    except Exception:
        return None

    games = _load_index()
    existing = next((g for g in games if g.get("game_id") == game.game_id), None)
    summary = _compute_game_summary(controller, game, existing=existing)
    games = [g for g in games if g.get("game_id") != game.game_id]
    games.insert(0, summary)
    _save_index(games)

    # Auto-extract human mistakes from analyzed mainline moves so Coach Profile
    # stays 100% consistent with every saved historical game.
    try:
        from katrain.server import coach_profile

        extracted = coach_profile.extract_events_from_tree(
            game_id=game.game_id,
            root=game.root,
            board_size=summary.get("board_size") or [19, 19],
            human_color=summary.get("human_color"),
            updated_at=summary.get("updated_at"),
        )
        if extracted:
            coach_profile.record_events_bulk(extracted)
    except Exception:
        pass

    return summary


def list_games(
    filter_kind: str = "all",
    board_size: Optional[int] = None,
    query: str = "",
    limit: int = 100,
    offset: int = 0,
) -> Dict[str, Any]:
    games = sorted(_load_index(), key=_game_start_ts, reverse=True)
    unreviewed_count = sum(
        1
        for g in games
        if g.get("review_status", "unreviewed") != "reviewed"
        and (g.get("end_result") or int(g.get("move_count") or 0) >= 10)
    )
    recent_rules = [
        {
            "game_id": g["game_id"],
            "action_rule": g["action_rule"],
            "updated_at": g.get("updated_at"),
            "board_size": g.get("board_size"),
        }
        for g in games
        if g.get("action_rule")
    ][:5]

    filtered: List[Dict[str, Any]] = []
    q = (query or "").strip().lower()
    for g in games:
        if filter_kind == "unreviewed" and g.get("review_status", "unreviewed") == "reviewed":
            continue
        if filter_kind == "unfinished" and g.get("end_result"):
            continue
        if filter_kind == "starred" and not g.get("starred"):
            continue
        if board_size is not None:
            bs = g.get("board_size") or [19, 19]
            if not bs or int(bs[0]) != int(board_size):
                continue
        if q:
            hay = " ".join(
                str(g.get(k) or "")
                for k in ("black_name", "white_name", "end_result", "note", "action_rule", "ai_rank")
            ).lower()
            if q not in hay:
                continue
        filtered.append(g)

    lim = max(1, int(limit))
    start = max(0, int(offset))
    page_slice = filtered[start : start + lim]

    from katrain.server import achievements as _ach

    per_game_feel = _ach.get_per_game_feel()
    enriched = [
        {**g, "feel": per_game_feel.get(g.get("game_id", ""))}
        for g in page_slice
    ]

    return {
        "games": enriched,
        "total": len(games),
        "filtered_total": len(filtered),
        "offset": start,
        "limit": lim,
        "unreviewed_count": unreviewed_count,
        "recent_rules": recent_rules,
    }


def get_game_entry(game_id: str) -> Optional[Dict[str, Any]]:
    for g in _load_index():
        if g.get("game_id") == game_id:
            return g
    return None


def get_game_sgf_path(game_id: str) -> Optional[str]:
    path = _sgf_path(game_id)
    return path if os.path.exists(path) else None


def update_game_meta(
    game_id: str,
    starred: Optional[bool] = None,
    note: Optional[str] = None,
    review_status: Optional[str] = None,
    action_rule: Optional[str] = None,
) -> Optional[Dict[str, Any]]:
    games = _load_index()
    target = None
    for g in games:
        if g.get("game_id") == game_id:
            if starred is not None:
                g["starred"] = bool(starred)
            if note is not None:
                g["note"] = str(note).strip()[:300]
            if review_status in ("unreviewed", "in_progress", "reviewed"):
                g["review_status"] = review_status
            if action_rule is not None:
                g["action_rule"] = str(action_rule).strip()[:500] or None
            target = g
            break
    if target is not None:
        _save_index(games)
    return target


def delete_game(game_id: str) -> bool:
    games = _load_index()
    before = len(games)
    games = [g for g in games if g.get("game_id") != game_id]
    if len(games) == before:
        return False
    _save_index(games)
    for p in (_sgf_path(game_id), _review_path(game_id), _coach_path(game_id)):
        try:
            if os.path.exists(p):
                os.remove(p)
        except OSError:
            pass
    try:
        from katrain.server import achievements as _ach

        _ach.prune_game(game_id)
    except Exception:
        pass
    return True


def save_review_state(game_id: str, review_data: Dict[str, Any]) -> Dict[str, Any]:
    path = _review_path(game_id)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    payload = dict(review_data)
    payload["game_id"] = game_id
    payload["updated_at"] = time.time()
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)
    os.replace(tmp, path)

    # Also sync review status & action rule into index.json if this game is indexed.
    status = payload.get("review_status")
    rule = payload.get("actionRule") or payload.get("action_rule")
    if status or rule:
        update_game_meta(
            game_id,
            review_status=status if status in ("unreviewed", "in_progress", "reviewed") else None,
            action_rule=rule if isinstance(rule, str) else None,
        )
    return payload


def load_review_state(game_id: str) -> Optional[Dict[str, Any]]:
    path = _review_path(game_id)
    if not os.path.exists(path):
        return None
    try:
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else None
    except (OSError, json.JSONDecodeError):
        return None


def save_coach_session(game_id: str, session_data: Dict[str, Any]) -> Dict[str, Any]:
    path = _coach_path(game_id)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    payload = dict(session_data)
    payload["game_id"] = game_id
    payload["updated_at"] = time.time()
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, ensure_ascii=False, indent=2)
    os.replace(tmp, path)
    return payload


def load_coach_session(game_id: str) -> Optional[Dict[str, Any]]:
    path = _coach_path(game_id)
    if not os.path.exists(path):
        return None
    try:
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
        return data if isinstance(data, dict) else None
    except (OSError, json.JSONDecodeError):
        return None
