"""Full user archive backup (.zip) export and restore (merge / overwrite).

Backs up all user learning data without leaking API keys or machine-specific engine paths:
    - history/             (index.json, sgf/*.sgf, reviews/*.json, coach/*.json)
    - coach/               (events.jsonl, problems.json, backfill.json)
    - puzzle_progress.json (Practice Studio puzzle bank progress)
"""

from __future__ import annotations

import base64
import datetime
import io
import json
import os
import posixpath
import shutil
import time
import zipfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from katrain.server import coach_profile, game_history, puzzle_bank

ARCHIVE_FORMAT = "katrain-backup"
ARCHIVE_VERSION = 1

_ALLOWED_PREFIXES = ("history/", "coach/")
_ALLOWED_ROOT_FILES = ("manifest.json", "puzzle_progress.json")


def _safe_arcname(name: str) -> Optional[str]:
    """Validate zip member path to prevent Zip Slip / path traversal."""
    if not name or name.endswith("/"):
        return None
    norm = posixpath.normpath(name.replace("\\", "/"))
    if norm.startswith("/") or norm.startswith("../") or "/../" in norm or norm == "..":
        return None
    if norm in _ALLOWED_ROOT_FILES:
        return norm
    if any(norm.startswith(prefix) for prefix in _ALLOWED_PREFIXES):
        return norm
    return None


def _collect_files() -> Tuple[List[Tuple[str, Path]], Dict[str, int]]:
    items: List[Tuple[str, Path]] = []

    hist_root = Path(game_history.history_dir())
    if hist_root.is_dir():
        for dirpath, _, filenames in os.walk(hist_root):
            for fname in sorted(filenames):
                if fname.endswith(".tmp") or fname.startswith("._"):
                    continue
                full = Path(dirpath) / fname
                rel = full.relative_to(hist_root).as_posix()
                items.append((f"history/{rel}", full))

    coach_root = Path(coach_profile.coach_dir())
    if coach_root.is_dir():
        for dirpath, _, filenames in os.walk(coach_root):
            for fname in sorted(filenames):
                if fname.endswith(".tmp") or fname.startswith("._"):
                    continue
                full = Path(dirpath) / fname
                rel = full.relative_to(coach_root).as_posix()
                items.append((f"coach/{rel}", full))

    prog_path = puzzle_bank._progress_path()
    if prog_path.is_file():
        items.append(("puzzle_progress.json", prog_path))

    hist_games = game_history._load_index()
    events = coach_profile.read_events(compact_if_dirty=False)
    problems = coach_profile.load_problems()
    progress = puzzle_bank.load_progress()
    counts = {
        "games": len(hist_games),
        "events": len(events),
        "problems": len(problems),
        "puzzles_solved": len(progress.get("solved") or []),
    }
    return items, counts


def export_backup_zip(target_path: Optional[str] = None) -> Dict[str, Any]:
    """Export all user archive data as a .zip file (to disk or base64 for browser download)."""
    items, counts = _collect_files()
    manifest = {
        "format": ARCHIVE_FORMAT,
        "version": ARCHIVE_VERSION,
        "created_at": time.time(),
        "counts": counts,
    }
    filename = f"katrain-backup-{datetime.datetime.now().strftime('%Y%m%d-%H%M%S')}.zip"

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
        for arcname, full_path in items:
            try:
                zf.write(full_path, arcname=arcname)
            except OSError:
                continue

    data = buf.getvalue()
    if target_path:
        dest = Path(target_path)
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_suffix(dest.suffix + ".tmp")
        tmp.write_bytes(data)
        os.replace(tmp, dest)
        return {
            "ok": True,
            "path": str(dest),
            "filename": dest.name,
            "size_bytes": len(data),
            "counts": counts,
        }

    return {
        "ok": True,
        "filename": filename,
        "size_bytes": len(data),
        "base64": base64.b64encode(data).decode("ascii"),
        "counts": counts,
    }


def _merge_history(zf: zipfile.ZipFile, valid_names: List[str], overwrite: bool) -> int:
    hist_root = Path(game_history.history_dir())
    if overwrite and hist_root.is_dir():
        shutil.rmtree(hist_root, ignore_errors=True)
    hist_root.mkdir(parents=True, exist_ok=True)

    incoming_index: List[Dict[str, Any]] = []
    if "history/index.json" in valid_names:
        try:
            raw = json.loads(zf.read("history/index.json").decode("utf-8"))
            if isinstance(raw, dict) and isinstance(raw.get("games"), list):
                incoming_index = [g for g in raw["games"] if isinstance(g, dict) and g.get("game_id")]
        except (ValueError, UnicodeDecodeError):
            incoming_index = []

    if overwrite:
        for arc in valid_names:
            if not arc.startswith("history/"):
                continue
            rel = arc[len("history/") :]
            dest = hist_root / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(zf.read(arc))
        return len(incoming_index)

    # Merge mode: merge index.json by game_id (keep newer updated_at, preserve starred/note/action_rule)
    existing_index = game_history._load_index()
    by_id: Dict[str, Dict[str, Any]] = {str(g["game_id"]): dict(g) for g in existing_index if g.get("game_id")}
    added_or_updated_ids = set()

    for inc in incoming_index:
        gid = str(inc["game_id"])
        cur = by_id.get(gid)
        if cur is None:
            by_id[gid] = dict(inc)
            added_or_updated_ids.add(gid)
        else:
            inc_ts = float(inc.get("updated_at") or 0)
            cur_ts = float(cur.get("updated_at") or 0)
            merged = dict(inc) if inc_ts > cur_ts else dict(cur)
            merged["starred"] = bool(cur.get("starred") or inc.get("starred"))
            if not merged.get("note"):
                merged["note"] = cur.get("note") or inc.get("note") or ""
            if not merged.get("action_rule"):
                merged["action_rule"] = cur.get("action_rule") or inc.get("action_rule")
            if cur.get("review_status") == "reviewed" or inc.get("review_status") == "reviewed":
                merged["review_status"] = "reviewed"
            by_id[gid] = merged
            if inc_ts > cur_ts:
                added_or_updated_ids.add(gid)

    # Copy supporting files (sgf, reviews, coach) when missing or when incoming game is newer
    for arc in valid_names:
        if not arc.startswith("history/") or arc == "history/index.json":
            continue
        rel = arc[len("history/") :]
        dest = hist_root / rel
        if not dest.exists():
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(zf.read(arc))
        else:
            stem = Path(rel).stem
            if stem in added_or_updated_ids:
                dest.write_bytes(zf.read(arc))

    game_history._save_index(list(by_id.values()))
    return len(incoming_index)


def _merge_coach(zf: zipfile.ZipFile, valid_names: List[str], overwrite: bool) -> Tuple[int, int]:
    coach_root = Path(coach_profile.coach_dir())
    if overwrite and coach_root.is_dir():
        shutil.rmtree(coach_root, ignore_errors=True)
    coach_root.mkdir(parents=True, exist_ok=True)

    if overwrite:
        for arc in valid_names:
            if not arc.startswith("coach/"):
                continue
            rel = arc[len("coach/") :]
            dest = coach_root / rel
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(zf.read(arc))
        events = coach_profile.read_events(compact_if_dirty=True)
        problems = coach_profile.load_problems()
        return len(events), len(problems)

    # Merge events.jsonl
    imported_events = 0
    if "coach/events.jsonl" in valid_names:
        raw_events: List[Dict[str, Any]] = []
        try:
            text = zf.read("coach/events.jsonl").decode("utf-8")
            for line in text.splitlines():
                line = line.strip()
                if not line:
                    continue
                try:
                    raw_events.append(json.loads(line))
                except ValueError:
                    continue
        except UnicodeDecodeError:
            pass
        imported_events = coach_profile.record_events_bulk(raw_events)

    # Merge problems.json by id
    imported_problems = 0
    if "coach/problems.json" in valid_names:
        try:
            raw_p = json.loads(zf.read("coach/problems.json").decode("utf-8"))
            inc_probs = list(raw_p.get("problems") or []) if isinstance(raw_p, dict) else []
        except (ValueError, UnicodeDecodeError):
            inc_probs = []
        existing_probs = coach_profile.load_problems()
        by_id = {str(p.get("id")): dict(p) for p in existing_probs if p.get("id")}
        for p in inc_probs:
            pid = str(p.get("id") or "")
            if not pid:
                continue
            cur = by_id.get(pid)
            if cur is None:
                by_id[pid] = dict(p)
                imported_problems += 1
            elif int(p.get("reviews") or 0) > int(cur.get("reviews") or 0):
                by_id[pid] = dict(p)
        coach_profile.save_problems(list(by_id.values()))

    return imported_events, imported_problems


def _merge_puzzle_progress(zf: zipfile.ZipFile, valid_names: List[str], overwrite: bool) -> int:
    if "puzzle_progress.json" not in valid_names:
        return 0
    try:
        inc = json.loads(zf.read("puzzle_progress.json").decode("utf-8"))
        if not isinstance(inc, dict):
            return 0
    except (ValueError, UnicodeDecodeError):
        return 0

    if overwrite:
        puzzle_bank.save_progress(
            {
                "solved": list(inc.get("solved") or []),
                "wrong": list(inc.get("wrong") or []),
                "attempts": dict(inc.get("attempts") or {}),
                "last_pack": inc.get("last_pack") or "basics",
                "last_puzzle_id": inc.get("last_puzzle_id"),
                "updated_at": int(inc.get("updated_at") or time.time()),
            }
        )
        return len(inc.get("solved") or [])

    cur = puzzle_bank.load_progress()
    solved_set = set(cur.get("solved") or []) | set(inc.get("solved") or [])
    wrong_set = (set(cur.get("wrong") or []) | set(inc.get("wrong") or [])) - solved_set
    attempts = dict(cur.get("attempts") or {})
    for pid, cnt in (inc.get("attempts") or {}).items():
        try:
            attempts[pid] = max(int(attempts.get(pid, 0)), int(cnt))
        except (TypeError, ValueError):
            continue
    merged = {
        "solved": sorted(solved_set),
        "wrong": sorted(wrong_set),
        "attempts": attempts,
        "last_pack": cur.get("last_pack") or inc.get("last_pack") or "basics",
        "last_puzzle_id": cur.get("last_puzzle_id") or inc.get("last_puzzle_id"),
        "updated_at": max(int(cur.get("updated_at") or 0), int(inc.get("updated_at") or 0), int(time.time())),
    }
    puzzle_bank.save_progress(merged)
    return len(solved_set)


def import_backup_zip(
    *,
    source_path: Optional[str] = None,
    raw_bytes: Optional[bytes] = None,
    mode: str = "merge",
) -> Dict[str, Any]:
    """Import a .zip backup archive in 'merge' or 'overwrite' mode."""
    mode_norm = "overwrite" if str(mode or "").strip().lower() == "overwrite" else "merge"
    if raw_bytes is None:
        if not source_path or not os.path.isfile(source_path):
            return {"ok": False, "error": "file-not-found"}
        try:
            raw_bytes = Path(source_path).read_bytes()
        except OSError as exc:
            return {"ok": False, "error": str(exc)}

    buf = io.BytesIO(raw_bytes)
    if not zipfile.is_zipfile(buf):
        return {"ok": False, "error": "invalid-zip"}
    buf.seek(0)

    try:
        with zipfile.ZipFile(buf, "r") as zf:
            valid_names: List[str] = []
            for info in zf.infolist():
                if info.is_dir():
                    continue
                safe = _safe_arcname(info.filename)
                if safe is not None:
                    valid_names.append(safe)

            has_known_content = any(
                n == "manifest.json"
                or n == "puzzle_progress.json"
                or n.startswith("history/")
                or n.startswith("coach/")
                for n in valid_names
            )
            if not has_known_content:
                return {"ok": False, "error": "not-a-katrain-backup"}

            overwrite = mode_norm == "overwrite"
            games_count = _merge_history(zf, valid_names, overwrite=overwrite)
            events_count, problems_count = _merge_coach(zf, valid_names, overwrite=overwrite)
            puzzles_solved = _merge_puzzle_progress(zf, valid_names, overwrite=overwrite)
    except (zipfile.BadZipFile, OSError) as exc:
        return {"ok": False, "error": str(exc)}

    return {
        "ok": True,
        "mode": mode_norm,
        "imported": {
            "games": games_count,
            "events": events_count,
            "problems": problems_count,
            "puzzles_solved": puzzles_solved,
        },
    }
