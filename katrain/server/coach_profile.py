"""Coach memory: per-move mistake events, aggregated profile, problems and battle reports.

Everything lives under ``~/.katrain/coach`` so it survives app upgrades:

    events.jsonl   one JSON object per notable mistake (append-only)
    profile.json   aggregated profile (radar / trend / tags)
    problems.json  generated tsumego-style problems with SM-2 scheduling

The tagging is rule based; the LLM only ever rephrases the result.
"""

from __future__ import annotations

import json
import os
import time
from typing import Any, Dict, List, Optional

DIMENSIONS = ("life_death", "fighting", "strategy", "endgame")

DIMENSION_LABELS = {
    "life_death": "死活",
    "fighting": "战斗",
    "strategy": "大局",
    "endgame": "官子",
}

TAG_TO_DIMENSION = {
    "死活漏算": "life_death",
    "漏看叫吃 / 没数气": "life_death",
    "对杀气紧": "fighting",
    "紧跟对手随手应": "strategy",
    "方向对了选点差一格": "fighting",
    "大局方向": "strategy",
    "官子小亏": "endgame",
    "中盘战斗": "fighting",
}


def coach_dir() -> str:
    override = os.environ.get("KATRAIN_COACH_DIR")
    if override:
        return override
    return os.path.join(os.path.expanduser("~"), ".katrain", "coach")


def _path(name: str) -> str:
    directory = coach_dir()
    os.makedirs(directory, exist_ok=True)
    return os.path.join(directory, name)


def _load_json(name: str, default: Any) -> Any:
    path = _path(name)
    if not os.path.isfile(path):
        return default
    try:
        with open(path, encoding="utf-8") as handle:
            return json.load(handle)
    except (OSError, ValueError):
        return default


def _save_json(name: str, data: Any) -> None:
    path = _path(name)
    tmp = f"{path}.tmp"
    with open(tmp, "w", encoding="utf-8") as handle:
        json.dump(data, handle, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


MIN_MISTAKE_POINTS_LOST = 1.5


def _chebyshev_gtp(a: Optional[str], b: Optional[str]) -> Optional[int]:
    if not a or not b:
        return None
    from katrain.core.coach_evidence import gtp_to_coords

    pa = gtp_to_coords(a)
    pb = gtp_to_coords(b)
    if pa is None or pb is None:
        return None
    return max(abs(pa[0] - pb[0]), abs(pa[1] - pb[1]))


def classify_event(
    points_lost: float,
    stage: str,
    atari_size: int = 0,
    liberties: Optional[int] = None,
    dist_to_prev: Optional[int] = None,
    dist_to_best: Optional[int] = None,
) -> List[str]:
    """Rule-based fine-grained habit tags for one mistake; each tag maps onto a radar dimension."""
    tags: List[str] = []
    lost = max(0.0, float(points_lost or 0.0))
    if atari_size > 0 or (liberties is not None and liberties <= 1):
        tags.append("漏看叫吃 / 没数气")
    elif liberties is not None and liberties <= 2:
        tags.append("对杀气紧")

    if dist_to_prev is not None and dist_to_prev <= 2 and dist_to_best is not None and dist_to_best >= 5:
        tags.append("紧跟对手随手应")
    elif dist_to_best is not None and 1 <= dist_to_best <= 2 and not tags:
        tags.append("方向对了选点差一格")

    if stage == "opening" and lost >= 3 and "紧跟对手随手应" not in tags:
        tags.append("大局方向")
    if stage == "endgame" and not tags:
        tags.append("官子小亏")
    if not tags:
        tags.append("中盘战斗")
    return tags


def _normalize_event(event: Any) -> Optional[Dict[str, Any]]:
    """Validate and sanitize a single mistake event.

    Filters out legacy/dirty rows: root moves (move_number <= 0), unanalyzed moves
    (points_lost is None), gaining or trivial moves (points_lost < MIN_MISTAKE_POINTS_LOST),
    and rows without a played coordinate.
    """
    if not isinstance(event, dict):
        return None
    try:
        move_number = int(event.get("move_number") or 0)
    except (TypeError, ValueError):
        return None
    if move_number <= 0:
        return None

    raw_loss = event.get("points_lost")
    if raw_loss is None:
        return None
    try:
        loss = float(raw_loss)
    except (TypeError, ValueError):
        return None
    if loss < MIN_MISTAKE_POINTS_LOST:
        return None

    played = str(event.get("played") or "").strip()
    if not played:
        return None

    best_raw = event.get("best")
    best = str(best_raw).strip() if best_raw else None
    player = str(event.get("player") or "B").strip().upper()
    if player not in ("B", "W"):
        player = "B"
    stage = str(event.get("stage") or "midgame").strip() or "midgame"
    atari_size = int(event.get("atari_size") or 0)
    liberties = event.get("liberties")
    rounded_loss = round(loss, 1)

    cleaned = dict(event)
    cleaned["move_number"] = move_number
    cleaned["player"] = player
    cleaned["points_lost"] = rounded_loss
    cleaned["stage"] = stage
    cleaned["played"] = played
    cleaned["best"] = best
    cleaned["atari_size"] = atari_size
    cleaned["liberties"] = liberties
    raw_bs = event.get("board_size")
    if isinstance(raw_bs, (list, tuple)) and raw_bs:
        try:
            cleaned["board_size"] = int(raw_bs[0])
        except (TypeError, ValueError):
            cleaned["board_size"] = None
    elif raw_bs is not None:
        try:
            cleaned["board_size"] = int(raw_bs)
        except (TypeError, ValueError):
            cleaned["board_size"] = None
    dist_to_prev = event.get("dist_to_prev")
    dist_to_best = event.get("dist_to_best")
    if dist_to_best is None and played and best:
        dist_to_best = _chebyshev_gtp(played, best)
    cleaned["dist_to_prev"] = int(dist_to_prev) if dist_to_prev is not None else None
    cleaned["dist_to_best"] = int(dist_to_best) if dist_to_best is not None else None
    raw_tags = event.get("tags")
    if not raw_tags or raw_tags == ["中盘战斗"]:
        cleaned["tags"] = classify_event(
            rounded_loss,
            stage,
            atari_size,
            liberties,
            dist_to_prev=cleaned["dist_to_prev"],
            dist_to_best=cleaned["dist_to_best"],
        )
    else:
        cleaned["tags"] = ["漏看叫吃 / 没数气" if t == "死活漏算" else t for t in raw_tags]
    return cleaned


def _write_events(events: List[Dict[str, Any]]) -> None:
    path = _path("events.jsonl")
    tmp = f"{path}.tmp"
    with open(tmp, "w", encoding="utf-8") as handle:
        for item in events:
            handle.write(json.dumps(item, ensure_ascii=False) + "\n")
    os.replace(tmp, path)


def read_events(compact_if_dirty: bool = True) -> List[Dict[str, Any]]:
    path = _path("events.jsonl")
    if not os.path.isfile(path):
        return []
    raw_count = 0
    needs_compact = False
    deduped: Dict[tuple, Dict[str, Any]] = {}
    order: List[tuple] = []
    try:
        with open(path, encoding="utf-8") as handle:
            for line in handle:
                line = line.strip()
                if not line:
                    continue
                raw_count += 1
                try:
                    raw = json.loads(line)
                except ValueError:
                    needs_compact = True
                    continue
                cleaned = _normalize_event(raw)
                if cleaned is None:
                    needs_compact = True
                    continue
                if cleaned.get("points_lost") != raw.get("points_lost"):
                    needs_compact = True
                key = (cleaned.get("game_id"), cleaned.get("move_number"), cleaned.get("player"))
                if key in deduped:
                    needs_compact = True
                    deduped[key] = cleaned
                else:
                    deduped[key] = cleaned
                    order.append(key)
    except OSError:
        return []
    events = [deduped[k] for k in order]
    if compact_if_dirty and needs_compact and raw_count > 0:
        try:
            _write_events(events)
        except OSError:
            pass
    return events


def record_event(event: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    """Append one valid mistake event (deduplicated by game_id + move_number + player)."""
    payload = dict(event)
    payload.setdefault("ts", time.time())
    cleaned = _normalize_event(payload)
    if cleaned is None:
        return None
    key = (cleaned.get("game_id"), cleaned.get("move_number"), cleaned.get("player"))
    if any((e.get("game_id"), e.get("move_number"), e.get("player")) == key for e in read_events(compact_if_dirty=False)):
        return cleaned
    with open(_path("events.jsonl"), "a", encoding="utf-8") as handle:
        handle.write(json.dumps(cleaned, ensure_ascii=False) + "\n")
    return cleaned


def record_events_bulk(events: List[Dict[str, Any]]) -> int:
    """Append multiple valid mistake events in one pass, deduplicating against existing events."""
    if not events:
        return 0
    existing = read_events(compact_if_dirty=False)
    known = {(e.get("game_id"), e.get("move_number"), e.get("player")) for e in existing}
    to_append: List[Dict[str, Any]] = []
    now = time.time()
    for raw in events:
        payload = dict(raw)
        payload.setdefault("ts", now)
        cleaned = _normalize_event(payload)
        if cleaned is None:
            continue
        key = (cleaned.get("game_id"), cleaned.get("move_number"), cleaned.get("player"))
        if key in known:
            continue
        known.add(key)
        to_append.append(cleaned)
    if not to_append:
        return 0
    with open(_path("events.jsonl"), "a", encoding="utf-8") as handle:
        for item in to_append:
            handle.write(json.dumps(item, ensure_ascii=False) + "\n")
    return len(to_append)


def extract_events_from_tree(
    game_id: str,
    root: Any,
    board_size: Any,
    human_color: Optional[str] = None,
    updated_at: Optional[float] = None,
) -> List[Dict[str, Any]]:
    """Extract valid mistake events (>= MIN_MISTAKE_POINTS_LOST) from a game mainline."""
    from katrain.core.coach_rules import game_stage

    if isinstance(board_size, (list, tuple)) and len(board_size) >= 2:
        szx, szy = int(board_size[0]), int(board_size[1])
    elif isinstance(board_size, (list, tuple)) and len(board_size) == 1:
        szx = szy = int(board_size[0])
    else:
        szx = szy = int(board_size or 19)

    ts = float(updated_at or time.time())
    extracted: List[Dict[str, Any]] = []
    cur = root
    while cur is not None:
        move = getattr(cur, "move", None)
        depth = int(getattr(cur, "depth", 0) or 0)
        pts = getattr(cur, "points_lost", None)
        player = getattr(cur, "player", None)
        if (
            depth >= 1
            and move is not None
            and pts is not None
            and float(pts) >= MIN_MISTAKE_POINTS_LOST
            and (not human_color or player == human_color)
        ):
            parent = getattr(cur, "parent", None)
            best = None
            if parent is not None and getattr(parent, "analysis_exists", False):
                cands = getattr(parent, "candidate_moves", None) or []
                if cands:
                    best = cands[0].get("move")
            played = move.gtp() if not getattr(move, "is_pass", False) else "pass"
            stage = game_stage(depth, int(0.62 * szx * szy))
            prev_gtp = None
            if parent is not None and getattr(parent, "move", None) is not None and not getattr(parent.move, "is_pass", False):
                prev_gtp = parent.move.gtp()
            dist_to_prev = _chebyshev_gtp(played, prev_gtp)
            dist_to_best = _chebyshev_gtp(played, best)
            extracted.append(
                {
                    "game_id": game_id,
                    "move_number": depth,
                    "player": player or "B",
                    "points_lost": round(float(pts), 1),
                    "stage": stage,
                    "played": played,
                    "best": best,
                    "dist_to_prev": dist_to_prev,
                    "dist_to_best": dist_to_best,
                    "board_size": szx,
                    "ts": ts,
                }
            )
        children = getattr(cur, "children", None)
        cur = children[0] if children else None
    return extracted


def backfill_from_history(history_games: List[Dict[str, Any]]) -> int:
    """One-time lightweight extraction of mistake events from saved history SGFs."""
    if not history_games:
        return 0
    state = _load_json("backfill.json", {"game_ids": []})
    done_ids = set(state.get("game_ids") or [])
    pending = [
        g
        for g in history_games
        if g.get("game_id")
        and g["game_id"] not in done_ids
        and int(g.get("analyzed_moves") or 0) > 0
    ]
    if not pending:
        return 0

    from katrain.core.game import KaTrainSGF
    from katrain.server import game_history

    added = 0
    changed = False
    for g in pending:
        gid = g["game_id"]
        sgf_path = game_history.get_game_sgf_path(gid)
        done_ids.add(gid)
        changed = True
        if not sgf_path:
            continue
        try:
            root = KaTrainSGF.parse_file(sgf_path)
            evs = extract_events_from_tree(
                game_id=gid,
                root=root,
                board_size=g.get("board_size") or [19, 19],
                human_color=g.get("human_color"),
                updated_at=g.get("updated_at"),
            )
            added += record_events_bulk(evs)
        except Exception:
            continue
    if changed:
        _save_json("backfill.json", {"game_ids": sorted(done_ids)})
    return added


def _parse_outcome(end_result: Optional[str], human_color: Optional[str]) -> str:
    if not end_result or human_color not in ("B", "W"):
        return "unknown"
    text = str(end_result).strip().upper()
    if text.startswith("B+"):
        return "win" if human_color == "B" else "loss"
    if text.startswith("W+"):
        return "win" if human_color == "W" else "loss"
    return "unknown"


def _board_size_int(raw: Any) -> int:
    if isinstance(raw, (list, tuple)) and raw:
        try:
            return int(raw[0])
        except (TypeError, ValueError):
            return 19
    try:
        return int(raw or 19)
    except (TypeError, ValueError):
        return 19


def _game_start_ts(game_entry: Dict[str, Any]) -> float:
    """Stable chronological timestamp for a game: prefer started_at, fallback to game_id or updated_at."""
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

            dt = datetime.datetime.strptime(gid[:19], "%Y-%m-%d %H %M %S")
            return dt.timestamp()
        except ValueError:
            pass
    try:
        return float(game_entry.get("updated_at") or 0)
    except (TypeError, ValueError):
        return 0.0


def _trend(events: List[Dict[str, Any]], games: int = 18) -> List[Dict[str, Any]]:
    by_game: Dict[str, List[float]] = {}
    order: List[str] = []
    for event in events:
        game_id = str(event.get("game_id") or "unknown")
        if game_id not in by_game:
            by_game[game_id] = []
            order.append(game_id)
        by_game[game_id].append(float(event.get("points_lost") or 0.0))
    points = []
    for game_id in order[-games:]:
        losses = by_game[game_id]
        points.append(
            {
                "game_id": game_id,
                "moves": len(losses),
                "mean_loss": round(sum(losses) / len(losses), 1) if losses else 0.0,
                "max_loss": round(max(losses), 1) if losses else 0.0,
            }
        )
    return points


def _suggestion_for(tag: str) -> str:
    return {
        "死活漏算": "每手落子前先数自己最弱那块棋的气；只有 1–2 口气时先补。",
        "漏看叫吃 / 没数气": "落子前先花两秒检查己方气最少的棋块，剩 1–2 气时先补再攻。",
        "对杀气紧": "对杀前把双方气数都数一遍，气少的一方要避免硬拼。",
        "紧跟对手随手应": "对手落子后先停三秒：问自己不理他会怎样，能脱先就先抢远处大场。",
        "方向对了选点差一格": "大方向已经找对了！落子前多比较旁边 1–2 格的棋形（扳、虎、立），少走笨重缓手。",
        "大局方向": "布局阶段少在已有棋的地方加厚，优先占空角与拆边。",
        "官子小亏": "官子阶段按「先大后小」排队，双先手官子不要放过。",
        "中盘战斗": "战斗前先确认自己的弱棋安全，再决定是否开战。",
    }.get(tag, "多复盘同类局面，注意同一类错误重复出现。")


def _parse_rank_kyu(game_entry: Dict[str, Any]) -> Optional[int]:
    """Extract AI opponent rank on KaTrain's kyu scale (20=20k .. 1=1k, 0=1d .. -8=9d)."""
    snap = game_entry.get("players_snapshot")
    if isinstance(snap, dict):
        for bw in ("B", "W"):
            info = snap.get(bw)
            if isinstance(info, dict) and str(info.get("player_type") or "").endswith("ai"):
                st = info.get("ai_strength")
                if st is not None:
                    try:
                        val = int(round(float(st)))
                        if -8 <= val <= 20:
                            return val
                    except (TypeError, ValueError):
                        pass

    raw = str(game_entry.get("ai_rank") or "").strip()
    if not raw:
        return None
    import re

    m_kyu = re.search(r"(\d+)\s*(?:k|kyu|级|級|급)", raw, re.IGNORECASE)
    if m_kyu:
        return max(1, min(20, int(m_kyu.group(1))))
    m_dan = re.search(r"(\d+)\s*(?:d|dan|段|단)", raw, re.IGNORECASE)
    if m_dan:
        dan = max(1, min(9, int(m_dan.group(1))))
        return 1 - dan
    return None


def _compute_milestone(chronological: List[Dict[str, Any]], board_size_filter: Optional[int]) -> Optional[Dict[str, Any]]:
    """Compute an actionable 1-rank-at-a-time stage progression milestone (plus 9->13->19)."""
    if not chronological:
        return None
    target_bs = int(board_size_filter) if board_size_filter is not None else _board_size_int(chronological[-1].get("board_size"))
    same_bs = [g for g in chronological if _board_size_int(g.get("board_size")) == target_bs]
    if not same_bs:
        return None

    latest_rank = next((str(g["ai_rank"]) for g in reversed(same_bs) if g.get("ai_rank")), None)
    current_kyu = next((k for k in (_parse_rank_kyu(g) for g in reversed(same_bs)) if k is not None), None)
    next_kyu = max(-8, current_kyu - 1) if (current_kyu is not None and current_kyu > -8) else None

    # Count progress only against current rank or stronger so weaker AI games don't inflate progress.
    if current_kyu is not None:
        eligible = [
            g for g in same_bs if (_parse_rank_kyu(g) is None or _parse_rank_kyu(g) <= current_kyu)
        ]
    else:
        eligible = same_bs

    recent_decided = [
        g for g in eligible if _parse_outcome(g.get("end_result"), g.get("human_color")) in ("win", "loss")
    ][-5:]
    recent_wins = sum(1 for g in recent_decided if _parse_outcome(g.get("end_result"), g.get("human_color")) == "win")
    wins_target = 3

    recent_analyzed = [g for g in eligible if g.get("mean_loss") is not None][-3:]
    recent_3_loss = (
        round(sum(float(g["mean_loss"]) for g in recent_analyzed) / len(recent_analyzed), 1)
        if recent_analyzed
        else None
    )
    loss_target = 2.5 if target_bs <= 9 else (2.2 if target_bs <= 13 else 1.8)

    wins_ready = recent_wins >= wins_target
    loss_ready = len(recent_analyzed) >= 3 and recent_3_loss is not None and recent_3_loss <= loss_target
    ready = wins_ready or loss_ready

    next_board_size: Optional[int] = None
    if ready and len(same_bs) >= 8:
        if target_bs <= 9:
            next_board_size = 13
        elif target_bs <= 13:
            next_board_size = 19

    if next_kyu is not None:
        next_goal = "rank_up"
    elif next_board_size == 13:
        next_goal = "try_13"
    elif next_board_size == 19:
        next_goal = "try_19"
    else:
        next_goal = "rank_up"

    progress_pct = min(
        100,
        max(
            round((recent_wins / wins_target) * 100),
            round(min(1.0, loss_target / max(recent_3_loss, 0.1)) * 100) if recent_3_loss is not None else 0,
        ),
    )

    return {
        "board_size": target_bs,
        "games_on_size": len(same_bs),
        "current_rank": latest_rank,
        "current_kyu": current_kyu,
        "next_kyu": next_kyu,
        "next_board_size": next_board_size,
        "recent_wins": recent_wins,
        "wins_target": wins_target,
        "recent_3_loss": recent_3_loss,
        "loss_target": loss_target,
        "ready": ready,
        "next_goal": next_goal,
        "progress_pct": 100 if ready else progress_pct,
    }


def compute_profile(board_size: Optional[int] = None) -> Dict[str, Any]:
    from katrain.server import game_history

    all_history = game_history.list_games(limit=200).get("games") or []
    backfill_from_history(all_history)

    available_board_sizes = sorted({_board_size_int(g.get("board_size")) for g in all_history})
    game_size_map = {str(g.get("game_id")): _board_size_int(g.get("board_size")) for g in all_history if g.get("game_id")}

    if board_size is not None:
        filtered_history = [g for g in all_history if _board_size_int(g.get("board_size")) == int(board_size)]
    else:
        filtered_history = list(all_history)

    all_events = read_events()
    if board_size is not None:
        events = [
            e
            for e in all_events
            if (e.get("board_size") or game_size_map.get(str(e.get("game_id")))) == int(board_size)
        ]
    else:
        events = all_events

    counts = {dim: 0 for dim in DIMENSIONS}
    tag_counts: Dict[str, int] = {}
    examples: Dict[str, List[Dict[str, Any]]] = {}

    for event in events:
        for tag in event.get("tags") or []:
            tag_counts[tag] = tag_counts.get(tag, 0) + 1
            dim = TAG_TO_DIMENSION.get(tag)
            if dim:
                counts[dim] += 1

    # Take the 3 most recent valid examples per tag (newest first).
    for event in reversed(events):
        for tag in event.get("tags") or []:
            bucket = examples.setdefault(tag, [])
            if len(bucket) < 3:
                bucket.append(
                    {
                        "game_id": event.get("game_id"),
                        "move_number": event.get("move_number"),
                        "points_lost": round(float(event.get("points_lost") or 0.0), 1),
                        "played": event.get("played"),
                        "best": event.get("best"),
                    }
                )

    total = sum(counts.values()) or 1
    radar = [
        {"key": dim, "label": DIMENSION_LABELS[dim], "value": round(counts[dim] / total, 3), "count": counts[dim]}
        for dim in DIMENSIONS
    ]

    top_tags = sorted(tag_counts.items(), key=lambda kv: kv[1], reverse=True)[:3]
    suggestions = [
        {"tag": tag, "count": count, "text": _suggestion_for(tag), "evidence": examples.get(tag, [])}
        for tag, count in top_tags
    ]

    # Chronological (oldest -> newest) by game start time so reopening an old game for review
    # never shuffles the growth curve or recent-5 vs previous-5 deltas.
    chronological = sorted(filtered_history, key=_game_start_ts)
    newest_first = list(reversed(chronological))
    analyzed = [g for g in chronological if g.get("mean_loss") is not None]

    curve: List[Dict[str, Any]] = []
    window_losses: List[float] = []
    window_blunders: List[int] = []
    for g in analyzed[-30:]:
        ml = round(float(g["mean_loss"]), 2)
        bl = int(g.get("blunder_count") or 0)
        window_losses.append(ml)
        window_blunders.append(bl)
        recent_l = window_losses[-5:]
        recent_b = window_blunders[-5:]
        start_ts = _game_start_ts(g)
        curve.append(
            {
                "game_id": g["game_id"],
                "started_at": start_ts,
                "updated_at": start_ts,
                "board_size": _board_size_int(g.get("board_size")),
                "human_color": g.get("human_color"),
                "ai_rank": g.get("ai_rank"),
                "result": g.get("end_result"),
                "outcome": _parse_outcome(g.get("end_result"), g.get("human_color")),
                "move_count": int(g.get("move_count") or 0),
                "mean_loss": ml,
                "ma_loss": round(sum(recent_l) / len(recent_l), 2),
                "blunder_count": bl,
                "ma_blunders": round(sum(recent_b) / len(recent_b), 1),
            }
        )

    wins = 0
    losses_count = 0
    reviewed_games = 0
    action_rules: List[Dict[str, Any]] = []
    history_rows: List[Dict[str, Any]] = []
    from katrain.server import achievements as _ach

    per_game_feel = _ach.get_per_game_feel()
    for g in newest_first:
        outcome = _parse_outcome(g.get("end_result"), g.get("human_color"))
        if outcome == "win":
            wins += 1
        elif outcome == "loss":
            losses_count += 1
        if g.get("review_status") == "reviewed":
            reviewed_games += 1
        start_ts = _game_start_ts(g)
        if g.get("action_rule") and len(action_rules) < 3:
            action_rules.append(
                {
                    "game_id": g["game_id"],
                    "started_at": start_ts,
                    "updated_at": start_ts,
                    "board_size": _board_size_int(g.get("board_size")),
                    "rule": str(g["action_rule"]),
                }
            )
        if len(history_rows) < 60:
            history_rows.append(
                {
                    "game_id": g["game_id"],
                    "started_at": start_ts,
                    "updated_at": start_ts,
                    "board_size": _board_size_int(g.get("board_size")),
                    "human_color": g.get("human_color"),
                    "ai_rank": g.get("ai_rank"),
                    "result": g.get("end_result"),
                    "outcome": outcome,
                    "move_count": int(g.get("move_count") or 0),
                    "mean_loss": round(float(g["mean_loss"]), 2) if g.get("mean_loss") is not None else None,
                    "blunder_count": int(g.get("blunder_count") or 0),
                    "review_status": g.get("review_status", "unreviewed"),
                    "action_rule": g.get("action_rule"),
                    "feel": per_game_feel.get(g["game_id"]),
                }
            )

    decided = wins + losses_count
    win_rate = round((wins / decided) * 100) if decided > 0 else None

    recent_5 = analyzed[-5:]
    prev_5 = analyzed[-10:-5]
    recent_mean_loss = round(sum(float(g["mean_loss"]) for g in recent_5) / len(recent_5), 2) if recent_5 else None
    prev_mean_loss = round(sum(float(g["mean_loss"]) for g in prev_5) / len(prev_5), 2) if prev_5 else None
    mean_loss_delta = (
        round(recent_mean_loss - prev_mean_loss, 2)
        if (recent_mean_loss is not None and prev_mean_loss is not None)
        else None
    )

    recent_blunders = (
        round(sum(int(g.get("blunder_count") or 0) for g in recent_5) / len(recent_5), 1) if recent_5 else None
    )
    prev_blunders = (
        round(sum(int(g.get("blunder_count") or 0) for g in prev_5) / len(prev_5), 1) if prev_5 else None
    )
    blunders_delta = (
        round(recent_blunders - prev_blunders, 1)
        if (recent_blunders is not None and prev_blunders is not None)
        else None
    )

    event_losses = [float(e.get("points_lost") or 0.0) for e in events]
    overall_mean_loss = (
        round(sum(float(g["mean_loss"]) for g in analyzed) / len(analyzed), 2)
        if analyzed
        else (round(sum(event_losses) / len(event_losses), 1) if event_losses else 0.0)
    )

    has_data = bool(filtered_history or events)
    total_games_count = len(filtered_history) if filtered_history else len(
        {str(e.get("game_id")) for e in events if e.get("game_id")}
    )

    return {
        "has_data": has_data,
        "board_size_filter": int(board_size) if board_size is not None else None,
        "available_board_sizes": available_board_sizes,
        "games": total_games_count,
        "events": len(events),
        "radar": radar,
        "tags": tag_counts,
        "trend": _trend(events),
        "suggestions": suggestions,
        "mean_loss": overall_mean_loss,
        "updated": max((e.get("ts") or 0) for e in events) if events else (
            max((g.get("updated_at") or 0) for g in filtered_history) if filtered_history else None
        ),
        "summary": {
            "total_games": total_games_count,
            "wins": wins,
            "losses": losses_count,
            "win_rate": win_rate,
            "analyzed_games": len(analyzed),
            "reviewed_games": reviewed_games,
            "action_rules_count": sum(1 for g in filtered_history if g.get("action_rule")),
            "overall_mean_loss": overall_mean_loss,
            "recent_mean_loss": recent_mean_loss,
            "prev_mean_loss": prev_mean_loss,
            "mean_loss_delta": mean_loss_delta,
            "recent_blunders": recent_blunders,
            "prev_blunders": prev_blunders,
            "blunders_delta": blunders_delta,
        },
        "curve": curve,
        "milestone": _compute_milestone(chronological, board_size),
        "action_rules": action_rules,
        "history_games": history_rows,
    }


# ---------------------------------------------------------------- problems


def load_problems() -> List[Dict[str, Any]]:
    data = _load_json("problems.json", {"problems": []})
    return list(data.get("problems") or [])


def save_problems(problems: List[Dict[str, Any]]) -> None:
    _save_json("problems.json", {"problems": problems})


def make_problem(
    *,
    game_id: str,
    move_number: int,
    player: str,
    points_lost: float,
    region: Optional[List[int]],
    best: Optional[str],
    played: Optional[str],
    stones: List[Dict[str, Any]],
    board_size: List[int],
    komi: float,
    pv: Optional[List[str]] = None,
    alternatives: Optional[List[str]] = None,
) -> Dict[str, Any]:
    difficulty = "hard" if points_lost >= 6 else "medium" if points_lost >= 3 else "easy"
    now = time.time()
    return {
        "id": f"{game_id}:{move_number}:{player}",
        "game_id": game_id,
        "move_number": move_number,
        "player": player,
        "points_lost": round(float(points_lost), 1),
        "difficulty": difficulty,
        "region": region,
        "best": best,
        "played": played,
        "pv": list(pv or []),
        "alternatives": list(alternatives or []),
        "stones": stones,
        "board_size": board_size,
        "komi": komi,
        "created": now,
        "ease": 2.5,
        "interval": 0,
        "due": now,
        "reviews": 0,
        "last_result": None,
    }


def review_problem(problem_id: str, quality: int) -> Optional[Dict[str, Any]]:
    """SM-2 scheduling; quality 0..5 (>=3 counts as remembered)."""
    problems = load_problems()
    for problem in problems:
        if problem.get("id") != problem_id:
            continue
        ease = float(problem.get("ease", 2.5))
        interval = float(problem.get("interval", 0))
        quality = max(0, min(5, int(quality)))
        if quality < 3:
            interval = 0
            due = time.time() + 10 * 60
        else:
            if interval <= 0:
                interval = 1
            elif interval == 1:
                interval = 3
            else:
                interval = round(interval * ease, 1)
            due = time.time() + interval * 86400
        ease = max(1.3, ease + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)))
        problem.update(
            {
                "ease": round(ease, 2),
                "interval": interval,
                "due": due,
                "reviews": int(problem.get("reviews", 0)) + 1,
                "last_result": quality,
            }
        )
        save_problems(problems)
        return problem
    return None


def due_problems(limit: int = 20) -> List[Dict[str, Any]]:
    now = time.time()
    problems = [p for p in load_problems() if float(p.get("due", 0)) <= now]
    problems.sort(key=lambda p: float(p.get("due", 0)))
    return problems[:limit]


def count_due_problems() -> int:
    now = time.time()
    return sum(1 for p in load_problems() if float(p.get("due", 0)) <= now)


def delete_problem(problem_id: str) -> bool:
    problems = load_problems()
    kept = [p for p in problems if p.get("id") != problem_id]
    if len(kept) == len(problems):
        return False
    save_problems(kept)
    return True


# ------------------------------------------------------------- battle report


def _headline(tag: Optional[str], moves: int, total_loss: float) -> str:
    if not moves:
        return "这盘还没有记录到明显的失误。"
    if tag == "死活漏算":
        return f"这盘主要输在死活：{moves} 处失误合计 {total_loss:.1f} 目。"
    if tag == "对杀气紧":
        return f"这盘对杀吃了亏：{moves} 处失误合计 {total_loss:.1f} 目。"
    if tag == "大局方向":
        return f"这盘方向感偏弱：{moves} 处失误合计 {total_loss:.1f} 目。"
    if tag == "官子小亏":
        return f"这盘官子漏了不少：{moves} 处失误合计 {total_loss:.1f} 目。"
    return f"这盘有 {moves} 处值得复盘的手，合计丢 {total_loss:.1f} 目。"


def battle_report(events: List[Dict[str, Any]], player: str = "B") -> Dict[str, Any]:
    cleaned = [c for c in (_normalize_event(e) for e in events) if c is not None]
    own = [e for e in cleaned if e["player"] == player]
    losses = [float(e["points_lost"]) for e in own]
    worst = max(own, key=lambda e: float(e["points_lost"]), default=None)
    tag_counts: Dict[str, int] = {}
    for event in own:
        for tag in event.get("tags") or []:
            tag_counts[tag] = tag_counts.get(tag, 0) + 1
    top_tag = max(tag_counts.items(), key=lambda kv: kv[1], default=(None, 0))[0]
    total = sum(losses)
    return {
        "player": player,
        "moves": len(own),
        "mean_loss": round(total / len(losses), 1) if losses else 0.0,
        "total_loss": round(total, 1),
        "worst": (
            {
                "move_number": worst.get("move_number"),
                "points_lost": round(float(worst["points_lost"]), 1),
                "played": worst.get("played"),
                "best": worst.get("best"),
            }
            if worst
            else None
        ),
        "top_tag": top_tag,
        "headline": _headline(top_tag, len(own), total),
    }