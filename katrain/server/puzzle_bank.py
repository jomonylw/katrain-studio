"""Built-in puzzle bank loader and user progress store for Practice Studio."""

from __future__ import annotations

import json
import os
import sys
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional

_LOCK = threading.RLock()
_CATALOG_CACHE: Optional[Dict[str, Any]] = None
_PACK_CACHE: Dict[str, List[Dict[str, Any]]] = {}
_META_CACHE: Dict[str, List[tuple[str, int, str]]] = {}


def _puzzles_dir() -> Path:
    meipass = getattr(sys, "_MEIPASS", None)
    if meipass:
        candidate = Path(meipass) / "katrain" / "data" / "puzzles"
        if candidate.is_dir():
            return candidate
    return Path(__file__).resolve().parent.parent / "data" / "puzzles"


def _progress_path() -> Path:
    override = os.environ.get("KATRAIN_PUZZLE_PROGRESS_PATH")
    if override:
        return Path(override)
    return Path(os.path.expanduser("~/.katrain/puzzle_progress.json"))


def _empty_progress() -> Dict[str, Any]:
    return {
        "solved": [],
        "wrong": [],
        "attempts": {},
        "last_pack": "basics",
        "last_puzzle_id": None,
        "updated_at": 0,
    }


def load_progress() -> Dict[str, Any]:
    with _LOCK:
        path = _progress_path()
        try:
            if not path.is_file():
                return _empty_progress()
            raw = json.loads(path.read_text(encoding="utf-8"))
            if not isinstance(raw, dict):
                return _empty_progress()
            return {
                "solved": list(raw.get("solved") or []),
                "wrong": list(raw.get("wrong") or []),
                "attempts": dict(raw.get("attempts") or {}),
                "last_pack": raw.get("last_pack") or "basics",
                "last_puzzle_id": raw.get("last_puzzle_id"),
                "updated_at": int(raw.get("updated_at") or 0),
            }
        except Exception:
            return _empty_progress()


def save_progress(progress: Dict[str, Any]) -> None:
    with _LOCK:
        path = _progress_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(progress, ensure_ascii=False, indent=2), encoding="utf-8")
        os.replace(tmp, path)


def _load_raw_catalog() -> Dict[str, Any]:
    global _CATALOG_CACHE
    with _LOCK:
        if _CATALOG_CACHE is not None:
            return _CATALOG_CACHE
        path = _puzzles_dir() / "catalog.json"
        if not path.is_file():
            return {"version": 1, "total": 0, "packs": []}
        _CATALOG_CACHE = json.loads(path.read_text(encoding="utf-8"))
        return _CATALOG_CACHE


def _load_pack(pack_id: str) -> List[Dict[str, Any]]:
    with _LOCK:
        if pack_id in _PACK_CACHE:
            return _PACK_CACHE[pack_id]
        path = _puzzles_dir() / f"{pack_id}.json"
        if not path.is_file():
            return []
        items = json.loads(path.read_text(encoding="utf-8"))
        _PACK_CACHE[pack_id] = items
        return items


def _load_pack_meta(pack_id: str) -> List[tuple[str, int, str]]:
    with _LOCK:
        if pack_id in _META_CACHE:
            return _META_CACHE[pack_id]
        items = _load_pack(pack_id)
        meta = [
            (str(it["id"]), int(it.get("unit") or 1), str(it.get("intent") or "life_and_weak_groups"))
            for it in items
        ]
        _META_CACHE[pack_id] = meta
        return meta


def get_catalog() -> Dict[str, Any]:
    raw = _load_raw_catalog()
    progress = load_progress()
    solved_set = set(progress["solved"])
    wrong_set = set(progress["wrong"])

    packs_out = []
    intent_totals: Dict[str, Dict[str, int]] = {}
    valid_id_unit: Dict[str, tuple[str, int]] = {}

    for pack in raw.get("packs") or []:
        pid = pack["id"]
        meta = _load_pack_meta(pid)
        solved_count = 0
        wrong_count = 0
        unit_totals: Dict[int, List[int]] = {}  # unit -> [total, solved]

        for item_id, unit, intent in meta:
            valid_id_unit[item_id] = (pid, unit)
            is_solved = item_id in solved_set
            if is_solved:
                solved_count += 1
            elif item_id in wrong_set:
                wrong_count += 1

            u_slot = unit_totals.get(unit)
            if u_slot is None:
                unit_totals[unit] = [1, 1 if is_solved else 0]
            else:
                u_slot[0] += 1
                if is_solved:
                    u_slot[1] += 1

            slot = intent_totals.get(intent)
            if slot is None:
                intent_totals[intent] = {"total": 1, "solved": 1 if is_solved else 0}
            else:
                slot["total"] += 1
                if is_solved:
                    slot["solved"] += 1

        unit_stats = [
            {"unit": u, "total": vals[0], "solved": vals[1]}
            for u, vals in sorted(unit_totals.items())
        ]
        packs_out.append(
            {
                **pack,
                "solved": solved_count,
                "wrong": wrong_count,
                "unit_stats": unit_stats,
            }
        )

    total_solved = sum(p["solved"] for p in packs_out)
    total_wrong = sum(p["wrong"] for p in packs_out)

    last_pack = progress.get("last_pack") or (packs_out[0]["id"] if packs_out else "basics")
    last_puzzle_id = progress.get("last_puzzle_id")
    last_unit: Optional[int] = None
    if last_puzzle_id and last_puzzle_id in valid_id_unit:
        last_pack, last_unit = valid_id_unit[last_puzzle_id]
    else:
        last_puzzle_id = None
    if not last_puzzle_id and packs_out:
        first_meta = _load_pack_meta(last_pack)
        first_unsolved = next(((iid, u) for iid, u, _ in first_meta if iid not in solved_set), None)
        if first_unsolved:
            last_puzzle_id, last_unit = first_unsolved
        elif first_meta:
            last_puzzle_id, last_unit = first_meta[0][0], first_meta[0][1]

    return {
        "total": int(raw.get("total") or 0),
        "solved": total_solved,
        "wrong": total_wrong,
        "tiers": list(raw.get("tiers") or ["beginner", "elementary", "intermediate", "advanced", "dan"]),
        "packs": packs_out,
        "intents": intent_totals,
        "resume": {
            "pack": last_pack,
            "puzzle_id": last_puzzle_id,
            "unit": last_unit,
        },
    }


def list_puzzles(
    pack: Optional[str] = None,
    intent: Optional[str] = None,
    unit: Optional[int] = None,
    status: str = "all",
    limit: int = 200,
) -> Dict[str, Any]:
    raw = _load_raw_catalog()
    progress = load_progress()
    solved_set = set(progress["solved"])
    wrong_set = set(progress["wrong"])

    if pack:
        source_items = _load_pack(pack)
    else:
        source_items = []
        for p in raw.get("packs") or []:
            source_items.extend(_load_pack(p["id"]))

    filtered = []
    for it in source_items:
        if intent and it.get("intent") != intent:
            continue
        if unit is not None and int(it.get("unit") or 0) != int(unit):
            continue
        is_solved = it["id"] in solved_set
        is_wrong = it["id"] in wrong_set and not is_solved
        if status == "unsolved" and is_solved:
            continue
        if status == "wrong" and not is_wrong:
            continue
        if status == "solved" and not is_solved:
            continue
        filtered.append(
            {
                **it,
                "solved": is_solved,
                "wrong": is_wrong,
            }
        )

    total = len(filtered)
    sliced = filtered[: max(1, min(600, int(limit or 200)))]
    return {"puzzles": sliced, "total": total}


def set_resume_point(puzzle_id: str, pack: Optional[str] = None) -> None:
    with _LOCK:
        progress = load_progress()
        if pack:
            progress["last_pack"] = pack
        progress["last_puzzle_id"] = puzzle_id
        progress["updated_at"] = int(time.time())
        save_progress(progress)


def record_result(puzzle_id: str, solved: bool, pack: Optional[str] = None) -> Dict[str, Any]:
    with _LOCK:
        progress = load_progress()
        solved_set = set(progress["solved"])
        wrong_set = set(progress["wrong"])
        attempts = progress["attempts"]
        attempts[puzzle_id] = int(attempts.get(puzzle_id) or 0) + 1

        if solved:
            solved_set.add(puzzle_id)
            wrong_set.discard(puzzle_id)
        else:
            if puzzle_id not in solved_set:
                wrong_set.add(puzzle_id)

        progress["solved"] = sorted(solved_set)
        progress["wrong"] = sorted(wrong_set)
        progress["attempts"] = attempts
        if pack:
            progress["last_pack"] = pack
        progress["last_puzzle_id"] = puzzle_id
        progress["updated_at"] = int(time.time())
        save_progress(progress)

        return {
            "ok": True,
            "puzzle_id": puzzle_id,
            "solved": puzzle_id in solved_set,
            "wrong": puzzle_id in wrong_set,
            "total_solved": len(solved_set),
            "total_wrong": len(wrong_set - solved_set),
        }
