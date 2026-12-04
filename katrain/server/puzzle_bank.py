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


def get_catalog() -> Dict[str, Any]:
    raw = _load_raw_catalog()
    progress = load_progress()
    solved_set = set(progress["solved"])
    wrong_set = set(progress["wrong"])

    packs_out = []
    intent_totals: Dict[str, Dict[str, int]] = {}
    for pack in raw.get("packs") or []:
        pid = pack["id"]
        items = _load_pack(pid)
        solved_count = sum(1 for it in items if it["id"] in solved_set)
        wrong_count = sum(1 for it in items if it["id"] in wrong_set and it["id"] not in solved_set)
        for it in items:
            intent = it.get("intent") or "life_and_weak_groups"
            slot = intent_totals.setdefault(intent, {"total": 0, "solved": 0})
            slot["total"] += 1
            if it["id"] in solved_set:
                slot["solved"] += 1
        packs_out.append(
            {
                **pack,
                "solved": solved_count,
                "wrong": wrong_count,
            }
        )

    total_solved = sum(p["solved"] for p in packs_out)
    total_wrong = sum(p["wrong"] for p in packs_out)
    valid_ids = {it["id"] for p in raw.get("packs") or [] for it in _load_pack(p["id"])}

    last_pack = progress.get("last_pack") or (packs_out[0]["id"] if packs_out else "basics")
    last_puzzle_id = progress.get("last_puzzle_id")
    if last_puzzle_id and last_puzzle_id not in valid_ids:
        last_puzzle_id = None
    if not last_puzzle_id and packs_out:
        first_items = _load_pack(last_pack)
        first_unsolved = next((it["id"] for it in first_items if it["id"] not in solved_set), None)
        last_puzzle_id = first_unsolved or (first_items[0]["id"] if first_items else None)

    return {
        "total": int(raw.get("total") or 0),
        "solved": total_solved,
        "wrong": total_wrong,
        "packs": packs_out,
        "intents": intent_totals,
        "resume": {
            "pack": last_pack,
            "puzzle_id": last_puzzle_id,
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
    sliced = filtered[: max(1, min(1500, int(limit or 200)))]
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
