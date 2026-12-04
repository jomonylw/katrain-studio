"""Career Achievement & Hall-of-Fame system for KaTrain Studio Coach Profile.

Features:
- 12 Progressive Tiered Tracks (74 tiers total, scaling up to 1000 games, 365-day streak,
  5000 AI Best moves, 5D+ AI victory, etc.)
- 10 Standalone Highlight Milestones (close endgame win, crushing win, all 3 board sizes, etc.)
- 6 Rarity Tiers (bronze, silver, gold, emerald, amethyst, divine)
- 10-Level Go Title Progression (Lv.1 ~ Lv.10) driven by Achievement Points (AP)
- Hall of Fame showcase with one-click jump to move

Persisted under `~/.katrain/coach/achievements.json` so it is automatically included in
full `.zip` archive backups.
"""

from __future__ import annotations

import datetime
import json
import os
import re
import threading
import time
from typing import Any, Dict, List, Optional, Tuple

from katrain.server import coach_profile

_LOCK = threading.Lock()
_FILENAME = "achievements.json"

RARITY_AP: Dict[str, int] = {
    "bronze": 10,
    "silver": 20,
    "gold": 35,
    "emerald": 50,
    "amethyst": 75,
    "divine": 100,
}

# 10-level Go Career Title ladder:
# (level, ap_threshold, title_key, min_board_size, min_ai_strength, min_ai_rank_label)
# strength = 21 - kyu (18k=3, 15k=6, 12k=9, 10k=11, 5k=16, 1k=20, 1d=21)
# Larger boards downward-satisfy smaller board requirements (19x19 >= 13x13 >= 9x9).
CAREER_LEVELS: List[Tuple[int, int, str, int, int, str]] = [
    (1, 0, "lv1", 0, 0, ""),
    (2, 100, "lv2", 0, 0, ""),
    (3, 260, "lv3", 0, 0, ""),
    (4, 480, "lv4", 9, 3, "18k"),
    (5, 780, "lv5", 13, 6, "15k"),
    (6, 1150, "lv6", 13, 9, "12k"),
    (7, 1600, "lv7", 19, 11, "10k"),
    (8, 2200, "lv8", 19, 16, "5k"),
    (9, 2950, "lv9", 19, 20, "1k"),
    (10, 3800, "lv10", 19, 21, "1d"),
]

# 12 Progressive Tiered Tracks (74 total tiers)
TIERED_TRACKS: List[Dict[str, Any]] = [
    {
        "id": "track_games",
        "category": "persistence",
        "icon": "shield",
        "metric": "completed_games",
        "tiers": [
            {"target": 5, "rarity": "bronze"},
            {"target": 20, "rarity": "silver"},
            {"target": 50, "rarity": "gold"},
            {"target": 100, "rarity": "emerald"},
            {"target": 300, "rarity": "amethyst"},
            {"target": 500, "rarity": "amethyst"},
            {"target": 1000, "rarity": "divine"},
        ],
    },
    {
        "id": "track_wins",
        "category": "growth",
        "icon": "swords",
        "metric": "wins",
        "tiers": [
            {"target": 1, "rarity": "bronze"},
            {"target": 10, "rarity": "silver"},
            {"target": 30, "rarity": "gold"},
            {"target": 100, "rarity": "emerald"},
            {"target": 250, "rarity": "amethyst"},
            {"target": 500, "rarity": "amethyst"},
            {"target": 1000, "rarity": "divine"},
        ],
    },
    {
        "id": "track_best",
        "category": "inspiration",
        "icon": "star",
        "metric": "best_count",
        "tiers": [
            {"target": 10, "rarity": "bronze"},
            {"target": 50, "rarity": "silver"},
            {"target": 200, "rarity": "gold"},
            {"target": 500, "rarity": "emerald"},
            {"target": 1500, "rarity": "amethyst"},
            {"target": 3000, "rarity": "amethyst"},
            {"target": 5000, "rarity": "divine"},
        ],
    },
    {
        "id": "track_brilliant",
        "category": "inspiration",
        "icon": "sparkles",
        "metric": "brilliant_count",
        "tiers": [
            {"target": 1, "rarity": "silver"},
            {"target": 10, "rarity": "gold"},
            {"target": 30, "rarity": "emerald"},
            {"target": 100, "rarity": "amethyst"},
            {"target": 300, "rarity": "amethyst"},
            {"target": 500, "rarity": "divine"},
        ],
    },
    {
        "id": "track_divine",
        "category": "inspiration",
        "icon": "zap",
        "metric": "divine_count",
        "tiers": [
            {"target": 1, "rarity": "amethyst"},
            {"target": 3, "rarity": "amethyst"},
            {"target": 10, "rarity": "divine"},
            {"target": 30, "rarity": "divine"},
            {"target": 100, "rarity": "divine"},
        ],
    },
    {
        "id": "track_streak",
        "category": "streak",
        "icon": "flame",
        "metric": "max_streak",
        "tiers": [
            {"target": 2, "rarity": "bronze"},
            {"target": 3, "rarity": "silver"},
            {"target": 5, "rarity": "gold"},
            {"target": 8, "rarity": "emerald"},
            {"target": 12, "rarity": "amethyst"},
            {"target": 16, "rarity": "divine"},
        ],
    },
    {
        "id": "track_win_streak",
        "category": "growth",
        "icon": "crown",
        "metric": "max_win_streak",
        "tiers": [
            {"target": 3, "rarity": "silver"},
            {"target": 5, "rarity": "gold"},
            {"target": 10, "rarity": "emerald"},
            {"target": 20, "rarity": "amethyst"},
            {"target": 30, "rarity": "divine"},
        ],
    },
    {
        "id": "track_days",
        "category": "persistence",
        "icon": "calendar",
        "metric": "max_day_streak",
        "tiers": [
            {"target": 3, "rarity": "bronze"},
            {"target": 7, "rarity": "silver"},
            {"target": 14, "rarity": "gold"},
            {"target": 30, "rarity": "emerald"},
            {"target": 100, "rarity": "amethyst"},
            {"target": 365, "rarity": "divine"},
        ],
    },
    {
        "id": "track_reviews",
        "category": "study",
        "icon": "book-open",
        "metric": "reviewed_games",
        "tiers": [
            {"target": 1, "rarity": "bronze"},
            {"target": 5, "rarity": "silver"},
            {"target": 20, "rarity": "gold"},
            {"target": 50, "rarity": "emerald"},
            {"target": 100, "rarity": "amethyst"},
            {"target": 300, "rarity": "divine"},
        ],
    },
    {
        "id": "track_puzzles",
        "category": "study",
        "icon": "check-circle",
        "metric": "puzzles_solved",
        "tiers": [
            {"target": 5, "rarity": "bronze"},
            {"target": 20, "rarity": "silver"},
            {"target": 50, "rarity": "gold"},
            {"target": 150, "rarity": "emerald"},
            {"target": 500, "rarity": "divine"},
        ],
    },
    {
        "id": "track_zero_blunder",
        "category": "growth",
        "icon": "shield-check",
        "metric": "zero_blunder_games",
        "tiers": [
            {"target": 1, "rarity": "gold"},
            {"target": 5, "rarity": "emerald"},
            {"target": 20, "rarity": "amethyst"},
            {"target": 50, "rarity": "amethyst"},
            {"target": 100, "rarity": "divine"},
        ],
    },
    {
        "id": "track_ai_rank",
        "category": "growth",
        "icon": "trending-up",
        "metric": "max_defeated_strength",
        # strength = 21 - kyu (so 18k=3, 15k=6, 12k=9, 10k=11, 7k=14, 5k=16, 1k=20, 1d=21, 5d=25)
        "tiers": [
            {"target": 3, "rarity": "bronze", "label": "18k"},
            {"target": 6, "rarity": "silver", "label": "15k"},
            {"target": 9, "rarity": "silver", "label": "12k"},
            {"target": 11, "rarity": "gold", "label": "10k"},
            {"target": 14, "rarity": "gold", "label": "7k"},
            {"target": 16, "rarity": "emerald", "label": "5k"},
            {"target": 20, "rarity": "amethyst", "label": "1k"},
            {"target": 21, "rarity": "amethyst", "label": "1d"},
            {"target": 25, "rarity": "divine", "label": "5d"},
        ],
    },
]

# 10 Standalone Highlight Milestones
MILESTONE_DEFS: List[Dict[str, Any]] = [
    {"id": "close_win", "category": "highlight", "rarity": "gold", "icon": "scale", "target": 1, "metric": "close_wins"},
    {"id": "crushing_win", "category": "highlight", "rarity": "silver", "icon": "swords", "target": 1, "metric": "crushing_wins"},
    {"id": "both_colors", "category": "highlight", "rarity": "silver", "icon": "contrast", "target": 2, "metric": "colors_won"},
    {"id": "game_10_best", "category": "highlight", "rarity": "emerald", "icon": "award", "target": 10, "metric": "max_game_best"},
    {"id": "game_2_brilliant", "category": "highlight", "rarity": "amethyst", "icon": "sparkles", "target": 2, "metric": "max_game_brilliant"},
    {"id": "rock_solid", "category": "highlight", "rarity": "gold", "icon": "target", "target": 1, "metric": "solid_wins"},
    {"id": "flowing_water", "category": "highlight", "rarity": "divine", "icon": "feather", "target": 1, "metric": "flowing_wins"},
    {"id": "board_13_win", "category": "highlight", "rarity": "silver", "icon": "grid", "target": 1, "metric": "wins_13"},
    {"id": "board_19_win", "category": "highlight", "rarity": "gold", "icon": "compass", "target": 1, "metric": "wins_19"},
    {"id": "all_boards_win", "category": "highlight", "rarity": "amethyst", "icon": "trophy", "target": 3, "metric": "boards_won_count"},
]


def _default_store() -> Dict[str, Any]:
    return {
        "version": 2,
        "totals": {
            "best_count": 0,
            "brilliant_count": 0,
            "divine_count": 0,
            "max_streak": 0,
        },
        "recorded_moves": [],
        "hall_of_fame": [],
        "per_game": {},
        "unlocked": {},  # key ("track_games:3" or "close_win") -> {unlocked_at, value, ...}
    }


def _file_path() -> str:
    return os.path.join(coach_profile.coach_dir(), _FILENAME)


def _load_store() -> Dict[str, Any]:
    path = _file_path()
    if not os.path.isfile(path):
        return _default_store()
    try:
        with open(path, "r", encoding="utf-8") as f:
            raw = json.load(f)
        if not isinstance(raw, dict):
            return _default_store()
        base = _default_store()
        if isinstance(raw.get("totals"), dict):
            for k in base["totals"]:
                base["totals"][k] = int(raw["totals"].get(k, 0) or 0)
        if isinstance(raw.get("recorded_moves"), list):
            base["recorded_moves"] = [str(x) for x in raw["recorded_moves"][-1000:]]
        if isinstance(raw.get("hall_of_fame"), list):
            base["hall_of_fame"] = [x for x in raw["hall_of_fame"] if isinstance(x, dict)][:24]
        if isinstance(raw.get("per_game"), dict):
            base["per_game"] = {
                str(k): {
                    "best_count": int(v.get("best_count", 0) or 0),
                    "brilliant_count": int(v.get("brilliant_count", 0) or 0),
                    "divine_count": int(v.get("divine_count", 0) or 0),
                    "max_streak": int(v.get("max_streak", 0) or 0),
                }
                for k, v in raw["per_game"].items()
                if isinstance(v, dict)
            }
        if isinstance(raw.get("unlocked"), dict):
            base["unlocked"] = dict(raw["unlocked"])
        return base
    except Exception:
        return _default_store()


def _save_store(store: Dict[str, Any]) -> None:
    path = _file_path()
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = f"{path}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(store, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def _parse_margin(end_result: Optional[str]) -> Tuple[bool, Optional[float]]:
    """Return (is_resign, numeric_margin) from SGF result like 'B+0.5', 'W+R', 'B+22.5'."""
    if not end_result:
        return False, None
    s = str(end_result).strip().upper()
    if "+R" in s or "RESIGN" in s:
        return True, None
    m = re.search(r"[+-]\s*(\d+(?:\.\d+)?)", s)
    if m:
        try:
            return False, float(m.group(1))
        except ValueError:
            return False, None
    return False, None


def _rank_strength(game_entry: Dict[str, Any]) -> Optional[int]:
    """Convert AI rank to monotonic strength integer: 20k->1, 18k->3, 1k->20, 1d->21, 5d->25."""
    kyu = coach_profile._parse_rank_kyu(game_entry)
    if kyu is not None:
        return max(1, 21 - int(kyu))
    raw = str(game_entry.get("ai_rank") or "").strip().lower()
    m_dan = re.search(r"(\d+)\s*(?:d|段)", raw)
    if m_dan:
        return 20 + int(m_dan.group(1))
    return None


def _max_consecutive_days(timestamps: List[float]) -> int:
    if not timestamps:
        return 0
    days = sorted({datetime.date.fromtimestamp(ts) for ts in timestamps if ts and ts > 0})
    if not days:
        return 0
    best = 1
    cur = 1
    for i in range(1, len(days)):
        if (days[i] - days[i - 1]).days == 1:
            cur += 1
            if cur > best:
                best = cur
        else:
            cur = 1
    return best


def _count_solved_puzzles() -> int:
    count = 0
    try:
        for p in coach_profile.load_problems():
            if isinstance(p, dict) and int(p.get("reps") or 0) > 0:
                count += 1
    except Exception:
        pass
    try:
        from katrain.server import puzzle_bank

        prog = puzzle_bank.load_progress()
        if isinstance(prog, dict):
            solved_map = prog.get("solved") if isinstance(prog.get("solved"), dict) else prog
            if isinstance(solved_map, dict):
                count += sum(1 for v in solved_map.values() if v)
    except Exception:
        pass
    return count


def _compute_history_metrics(
    history_games: Any,
    per_game: Dict[str, Dict[str, int]],
) -> Dict[str, int]:
    if isinstance(history_games, dict):
        history_games = history_games.get("games", [])
    valid_games = [g for g in (history_games or []) if isinstance(g, dict)]
    chronological = sorted(valid_games, key=coach_profile._game_start_ts)

    wins = 0
    completed_games = 0
    reviewed_games = 0
    zero_blunder_games = 0
    solid_wins = 0
    flowing_wins = 0
    close_wins = 0
    crushing_wins = 0
    wins_9 = 0
    wins_13 = 0
    wins_19 = 0
    max_defeated_strength = 0
    max_defeated_9 = 0
    max_defeated_13 = 0
    max_defeated_19 = 0
    colors_won_set = set()

    cur_win_streak = 0
    max_win_streak = 0
    game_timestamps: List[float] = []

    for g in chronological:
        ts = coach_profile._game_start_ts(g)
        if ts:
            game_timestamps.append(ts)
        moves = int(g.get("move_count") or g.get("moves") or 0)
        end_result = g.get("end_result")
        if end_result or moves >= 20:
            completed_games += 1
        if g.get("review_status") == "reviewed":
            reviewed_games += 1

        blunders = g.get("blunder_count")
        if moves >= 25 and blunders is not None and int(blunders) == 0 and g.get("mean_loss") is not None:
            zero_blunder_games += 1

        outcome = coach_profile._parse_outcome(end_result, g.get("human_color"))
        if outcome == "win":
            wins += 1
            cur_win_streak += 1
            if cur_win_streak > max_win_streak:
                max_win_streak = cur_win_streak

            hc = g.get("human_color")
            if hc in ("B", "W"):
                colors_won_set.add(hc)

            bs = coach_profile._board_size_int(g.get("board_size"))
            if bs == 9:
                wins_9 += 1
            elif bs == 13:
                wins_13 += 1
            elif bs == 19:
                wins_19 += 1

            is_resign, margin = _parse_margin(end_result)
            if is_resign or (margin is not None and margin >= 20.0):
                crushing_wins += 1
            if not is_resign and margin is not None and margin <= 2.5:
                close_wins += 1

            mean_loss = g.get("mean_loss")
            if moves >= 25 and isinstance(mean_loss, (int, float)):
                ml = abs(float(mean_loss))
                if ml < 2.0:
                    solid_wins += 1
                if ml < 1.2:
                    flowing_wins += 1

            strength = _rank_strength(g)
            if strength is not None:
                if strength > max_defeated_strength:
                    max_defeated_strength = strength
                if bs is None or bs >= 9:
                    if strength > max_defeated_9:
                        max_defeated_9 = strength
                if bs is not None and bs >= 13:
                    if strength > max_defeated_13:
                        max_defeated_13 = strength
                if bs is not None and bs >= 19:
                    if strength > max_defeated_19:
                        max_defeated_19 = strength
        elif outcome == "loss":
            cur_win_streak = 0

    max_game_best = max((int(v.get("best_count", 0)) for v in per_game.values()), default=0)
    max_game_brilliant = max((int(v.get("brilliant_count", 0)) for v in per_game.values()), default=0)
    boards_won_count = int(wins_9 > 0) + int(wins_13 > 0) + int(wins_19 > 0)

    return {
        "wins": wins,
        "completed_games": completed_games,
        "reviewed_games": reviewed_games,
        "zero_blunder_games": zero_blunder_games,
        "solid_wins": solid_wins,
        "flowing_wins": flowing_wins,
        "close_wins": close_wins,
        "crushing_wins": crushing_wins,
        "colors_won": len(colors_won_set),
        "wins_13": wins_13,
        "wins_19": wins_19,
        "boards_won_count": boards_won_count,
        "max_defeated_strength": max_defeated_strength,
        "max_defeated_9": max_defeated_9,
        "max_defeated_13": max_defeated_13,
        "max_defeated_19": max_defeated_19,
        "max_win_streak": max_win_streak,
        "max_day_streak": _max_consecutive_days(game_timestamps),
        "puzzles_solved": _count_solved_puzzles(),
        "max_game_best": max_game_best,
        "max_game_brilliant": max_game_brilliant,
    }


def _evaluate_all_unlocks(
    store: Dict[str, Any],
    metrics: Dict[str, int],
    context: Optional[Dict[str, Any]] = None,
) -> List[Dict[str, Any]]:
    now = time.time()
    newly_unlocked: List[Dict[str, Any]] = []
    unlocked = store["unlocked"]

    # 1. Tiered tracks
    for track in TIERED_TRACKS:
        tid = track["id"]
        val = int(metrics.get(track["metric"], 0))
        tiers = track["tiers"]
        for idx, tdef in enumerate(tiers, start=1):
            key = f"{tid}:{idx}"
            if key in unlocked:
                continue
            if val >= int(tdef["target"]):
                meta: Dict[str, Any] = {"unlocked_at": now, "value": val, "tier_index": idx}
                if context:
                    for k in ("game_id", "move_number", "gtp", "board_size"):
                        if context.get(k) is not None:
                            meta[k] = context[k]
                unlocked[key] = meta
                newly_unlocked.append(
                    {
                        "id": tid,
                        "tier_index": idx,
                        "max_tiers": len(tiers),
                        "rarity": tdef["rarity"],
                        "icon": track["icon"],
                        "unlocked_at": now,
                    }
                )

    # 2. Standalone milestones
    for mdef in MILESTONE_DEFS:
        mid = mdef["id"]
        if mid in unlocked:
            continue
        val = int(metrics.get(mdef["metric"], 0))
        if val >= int(mdef["target"]):
            meta = {"unlocked_at": now, "value": val}
            if context:
                for k in ("game_id", "move_number", "gtp", "board_size"):
                    if context.get(k) is not None:
                        meta[k] = context[k]
            unlocked[mid] = meta
            newly_unlocked.append(
                {
                    "id": mid,
                    "rarity": mdef["rarity"],
                    "icon": mdef["icon"],
                    "unlocked_at": now,
                }
            )

    return newly_unlocked


def _gate_satisfied(min_board: int, min_strength: int, defeated_by_board: Dict[int, int]) -> bool:
    if min_strength <= 0:
        return True
    if min_board >= 19:
        return defeated_by_board.get(19, 0) >= min_strength
    if min_board >= 13:
        return defeated_by_board.get(13, 0) >= min_strength
    return defeated_by_board.get(9, 0) >= min_strength


def _compute_level_info(
    total_ap: int,
    defeated_by_board: Optional[Dict[int, int]] = None,
) -> Dict[str, Any]:
    defeated = defeated_by_board or {9: 0, 13: 0, 19: 0}
    cur_idx = 0
    for idx in range(1, len(CAREER_LEVELS)):
        _, req_ap, _, min_board, min_strength, _ = CAREER_LEVELS[idx]
        if total_ap >= req_ap and _gate_satisfied(min_board, min_strength, defeated):
            cur_idx = idx
        else:
            break

    cur_lvl, cur_floor, cur_key, _, _, _ = CAREER_LEVELS[cur_idx]
    if cur_idx + 1 < len(CAREER_LEVELS):
        next_lvl, next_target, _, next_min_board, next_min_strength, next_min_rank = CAREER_LEVELS[cur_idx + 1]
        ap_ready = total_ap >= next_target
        gate_met = _gate_satisfied(next_min_board, next_min_strength, defeated)
        blocked_by_gate = ap_ready and not gate_met
        span = max(1, next_target - cur_floor)
        progress_pct = 100 if ap_ready else max(0, min(100, round(((total_ap - cur_floor) / span) * 100)))
    else:
        next_lvl = None
        next_target = None
        next_min_board = 0
        next_min_rank = ""
        ap_ready = True
        gate_met = True
        blocked_by_gate = False
        progress_pct = 100

    return {
        "level": cur_lvl,
        "max_level": CAREER_LEVELS[-1][0],
        "title_key": cur_key,
        "ap": total_ap,
        "current_floor": cur_floor,
        "next_level": next_lvl,
        "next_target": next_target,
        "next_min_board": next_min_board,
        "next_min_ai_rank": next_min_rank,
        "ap_ready": ap_ready,
        "gate_met": gate_met,
        "blocked_by_gate": blocked_by_gate,
        "progress_pct": progress_pct,
    }


def _trim_hall_of_fame(items: List[Dict[str, Any]], limit: int = 24) -> List[Dict[str, Any]]:
    divines = [x for x in items if x.get("tier") == "divine"]
    brilliants = [x for x in items if x.get("tier") != "divine"]
    divines.sort(key=lambda x: float(x.get("ts") or 0), reverse=True)
    brilliants.sort(key=lambda x: float(x.get("ts") or 0), reverse=True)
    kept = divines[:limit]
    rem = limit - len(kept)
    if rem > 0:
        kept.extend(brilliants[:rem])
    kept.sort(key=lambda x: float(x.get("ts") or 0), reverse=True)
    return kept


def record_move_feedback(
    *,
    tier: Optional[str] = None,
    streak: int = 0,
    game_id: Optional[str] = None,
    move_number: Optional[int] = None,
    gtp: Optional[str] = None,
    board_size: Optional[int] = None,
    player: Optional[str] = None,
    score_gap: Optional[float] = None,
    wr_gap: Optional[float] = None,
) -> Dict[str, Any]:
    with _LOCK:
        store = _load_store()
        totals = store["totals"]
        changed = False

        if isinstance(streak, (int, float)) and int(streak) > totals["max_streak"]:
            totals["max_streak"] = int(streak)
            changed = True

        pg_entry: Optional[Dict[str, int]] = None
        if game_id:
            gid = str(game_id)
            pg_entry = store["per_game"].setdefault(
                gid,
                {"best_count": 0, "brilliant_count": 0, "divine_count": 0, "max_streak": 0},
            )
            if isinstance(streak, (int, float)) and int(streak) > pg_entry["max_streak"]:
                pg_entry["max_streak"] = int(streak)
                changed = True

        dedupe_key = f"{game_id or 'live'}:{move_number or 0}:{gtp or ''}"
        already_recorded = dedupe_key in store["recorded_moves"]

        if tier in ("best", "brilliant", "divine") and not already_recorded:
            store["recorded_moves"].append(dedupe_key)
            if len(store["recorded_moves"]) > 1000:
                store["recorded_moves"] = store["recorded_moves"][-1000:]

            totals["best_count"] += 1
            if pg_entry is not None:
                pg_entry["best_count"] += 1
            if tier == "brilliant":
                totals["brilliant_count"] += 1
                if pg_entry is not None:
                    pg_entry["brilliant_count"] += 1
            elif tier == "divine":
                totals["divine_count"] += 1
                totals["brilliant_count"] += 1
                if pg_entry is not None:
                    pg_entry["divine_count"] += 1
                    pg_entry["brilliant_count"] += 1
            changed = True

            if tier in ("brilliant", "divine") and gtp and move_number:
                entry: Dict[str, Any] = {
                    "tier": tier,
                    "game_id": game_id,
                    "move_number": int(move_number),
                    "gtp": str(gtp),
                    "board_size": int(board_size) if board_size else None,
                    "ts": time.time(),
                }
                if player in ("B", "W"):
                    entry["player"] = player
                if isinstance(score_gap, (int, float)) and score_gap > 0:
                    entry["score_gap"] = round(float(score_gap), 1)
                if isinstance(wr_gap, (int, float)) and wr_gap > 0:
                    entry["wr_gap"] = round(float(wr_gap), 3)
                store["hall_of_fame"] = _trim_hall_of_fame([entry] + store["hall_of_fame"])

        live_metrics = {
            **totals,
            "max_game_best": max((int(v.get("best_count", 0)) for v in store["per_game"].values()), default=0),
            "max_game_brilliant": max((int(v.get("brilliant_count", 0)) for v in store["per_game"].values()), default=0),
        }
        newly_unlocked = _evaluate_all_unlocks(
            store,
            live_metrics,
            context={
                "game_id": game_id,
                "move_number": move_number,
                "gtp": gtp,
                "board_size": board_size,
            },
        )
        if changed or newly_unlocked:
            _save_store(store)

        return {
            "ok": True,
            "newly_unlocked": newly_unlocked,
            "totals": dict(totals),
        }


def get_achievements_summary(
    history_games: Optional[List[Dict[str, Any]]] = None,
    active_game_id: Optional[str] = None,
) -> Dict[str, Any]:
    with _LOCK:
        store = _load_store()
        totals = dict(store["totals"])
        raw_hist = history_games.get("games", []) if isinstance(history_games, dict) else (history_games or [])
        valid_hist = [g for g in raw_hist if isinstance(g, dict)]
        hist_metrics = _compute_history_metrics(valid_hist, store.get("per_game", {}))
        all_metrics = {**totals, **hist_metrics}

        newly = _evaluate_all_unlocks(store, all_metrics)
        if newly:
            _save_store(store)

        unlocked = store["unlocked"]
        unlocked_tiers_total = 0
        total_tiers_all = 0
        total_ap = 0

        # Build tiered tracks
        tracks_out: List[Dict[str, Any]] = []
        for track in TIERED_TRACKS:
            tid = track["id"]
            val = int(all_metrics.get(track["metric"], 0))
            tiers = track["tiers"]
            total_tiers_all += len(tiers)

            achieved = 0
            last_unlocked_at: Optional[float] = None
            current_rarity = tiers[0]["rarity"]
            for idx, tdef in enumerate(tiers, start=1):
                u = unlocked.get(f"{tid}:{idx}")
                if u is not None:
                    achieved = idx
                    unlocked_tiers_total += 1
                    total_ap += RARITY_AP.get(tdef["rarity"], 10)
                    current_rarity = tdef["rarity"]
                    last_unlocked_at = u.get("unlocked_at")

            next_tier_def = tiers[achieved] if achieved < len(tiers) else None
            next_target = int(next_tier_def["target"]) if next_tier_def else int(tiers[-1]["target"])
            next_label = next_tier_def.get("label") if next_tier_def else tiers[-1].get("label")
            current_label = tiers[achieved - 1].get("label") if achieved > 0 else None

            tracks_out.append(
                {
                    "id": tid,
                    "category": track["category"],
                    "icon": track["icon"],
                    "current_value": val,
                    "achieved_tier": achieved,
                    "max_tiers": len(tiers),
                    "rarity": current_rarity,
                    "next_target": next_target,
                    "next_label": next_label,
                    "current_label": current_label,
                    "completed": achieved >= len(tiers),
                    "unlocked_at": last_unlocked_at,
                    "tiers": [
                        {
                            "index": idx,
                            "target": int(td["target"]),
                            "rarity": td["rarity"],
                            "label": td.get("label"),
                            "unlocked": f"{tid}:{idx}" in unlocked,
                        }
                        for idx, td in enumerate(tiers, start=1)
                    ],
                }
            )

        # Build standalone milestones
        milestones_out: List[Dict[str, Any]] = []
        for mdef in MILESTONE_DEFS:
            mid = mdef["id"]
            total_tiers_all += 1
            u = unlocked.get(mid)
            is_unlocked = u is not None
            if is_unlocked:
                unlocked_tiers_total += 1
                total_ap += RARITY_AP.get(mdef["rarity"], 20)
            target = int(mdef["target"])
            current = target if is_unlocked else min(target, int(all_metrics.get(mdef["metric"], 0)))
            milestones_out.append(
                {
                    "id": mid,
                    "category": mdef["category"],
                    "rarity": mdef["rarity"],
                    "icon": mdef["icon"],
                    "target": target,
                    "current": current,
                    "unlocked": is_unlocked,
                    "unlocked_at": u.get("unlocked_at") if is_unlocked else None,
                }
            )

        # Enrich & filter Hall of Fame
        hist_by_id = {str(g.get("game_id")): g for g in valid_hist if g.get("game_id")}
        existing_ids = set(hist_by_id.keys())
        if active_game_id:
            existing_ids.add(str(active_game_id))
        raw_hof = (
            [
                entry
                for entry in store["hall_of_fame"]
                if (not entry.get("game_id")) or (str(entry["game_id"]) in existing_ids)
            ]
            if history_games is not None
            else list(store["hall_of_fame"])
        )
        visible_hof: List[Dict[str, Any]] = []
        for entry in raw_hof:
            item = dict(entry)
            gid = str(item.get("game_id") or "")
            hg = hist_by_id.get(gid)
            if hg:
                if not item.get("board_size"):
                    item["board_size"] = coach_profile._board_size_int(hg.get("board_size"))
                item["ai_rank"] = hg.get("ai_rank")
                item["end_result"] = hg.get("end_result")
                item["outcome"] = coach_profile._parse_outcome(hg.get("end_result"), hg.get("human_color"))
                if not item.get("player") and hg.get("human_color") in ("B", "W"):
                    item["player"] = hg.get("human_color")
                if not item.get("ts"):
                    item["ts"] = coach_profile._game_start_ts(hg)
            visible_hof.append(item)
        visible_hof.sort(
            key=lambda x: (1 if x.get("tier") == "divine" else 0, float(x.get("ts") or 0)),
            reverse=True,
        )

        defeated_by_board = {
            9: int(hist_metrics.get("max_defeated_9", 0)),
            13: int(hist_metrics.get("max_defeated_13", 0)),
            19: int(hist_metrics.get("max_defeated_19", 0)),
        }

        return {
            "level_info": _compute_level_info(total_ap, defeated_by_board),
            "totals": totals,
            "unlocked_count": unlocked_tiers_total,
            "total_count": total_tiers_all,
            "hall_of_fame": visible_hof,
            "tracks": tracks_out,
            "milestones": milestones_out,
        }


def prune_game(game_id: str) -> None:
    if not game_id:
        return
    gid = str(game_id)
    with _LOCK:
        store = _load_store()
        before_hof = len(store["hall_of_fame"])
        store["hall_of_fame"] = [
            e for e in store["hall_of_fame"] if str(e.get("game_id") or "") != gid
        ]
        removed_pg = store.get("per_game", {}).pop(gid, None)
        if len(store["hall_of_fame"]) != before_hof or removed_pg is not None:
            _save_store(store)


def get_per_game_feel() -> Dict[str, Dict[str, int]]:
    with _LOCK:
        store = _load_store()
        return {k: dict(v) for k, v in store.get("per_game", {}).items()}
