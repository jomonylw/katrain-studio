"""Headless KaTrainController decoupled from Kivy for the Tauri/React UI."""

from __future__ import annotations

import os
import sys
import threading
import time
import traceback
from queue import Queue
from typing import Any, Callable, Dict, List, Optional, Set

from pysgf import Move, ParseError

from katrain.core.ai import generate_ai_move
from katrain.core.base_katrain import _UNSET, KaTrainBase, effective_ai_settings
from katrain.core.constants import (
    AI_DEFAULT,
    AI_HUMAN,
    AI_HUMAN_RANK_VALUES,
    AI_RANK,
    AI_RANK_VALUES,
    AI_STRATEGIES,
    GAME_TYPES,
    MODE_ANALYZE,
    MODE_PLAY,
    OUTPUT_DEBUG,
    OUTPUT_ERROR,
    OUTPUT_EXTRA_DEBUG,
    OUTPUT_INFO,
    OUTPUT_KATAGO_STDERR,
    PLAYER_AI,
    PLAYER_HUMAN,
    PLAYER_TYPES,
    PLAYING_NORMAL,
    SGF_INTERNAL_COMMENTS_MARKER,
    STATUS_ERROR,
    STATUS_INFO,
    STATUS_TEACHING,
)
from katrain.core.contribute_engine import KataGoContributeEngine
from katrain.core.engine import BaseEngine
from katrain.core.game import BaseGame, Game, IllegalMoveException, KaTrainSGF
from katrain.core.lang import i18n
from katrain.core.remote_engine import make_engine
from katrain.server.protocol import (
    build_node_index,
    get_node_id,
    serialize_analysis_update,
    serialize_engine_status,
    serialize_game_report,
    serialize_graph,
    serialize_move_tree,
    serialize_state_snapshot,
)


class _DummyEngine(BaseEngine):
    """Fallback no-op engine when controller starts with start_engine=False (e.g. tests)."""

    def __init__(self, katrain):
        super().__init__(katrain, katrain.config("engine") or {})

    def request_analysis(self, *args, **kwargs):
        pass

    def stop_pondering(self):
        pass

    def terminate_queries(self, *args, **kwargs):
        pass

    def on_new_game(self):
        pass

    def check_alive(self, *args, **kwargs):
        return False

    def is_idle(self):
        return True

    def queries_remaining(self):
        return 0

    def shutdown(self, finish=False):
        pass


DEFAULT_STARTUP_PLAYERS: Dict[str, Dict[str, Any]] = {
    "B": {
        "player_type": PLAYER_HUMAN,
        "player_subtype": PLAYING_NORMAL,
        "ai_strength": None,
    },
    "W": {
        "player_type": PLAYER_AI,
        "player_subtype": AI_HUMAN,
        "ai_strength": 15,
    },
}


class KaTrainController(KaTrainBase):
    """Headless controller wrapping KaTrainBase, KataGo engine, Game, and event emission."""

    def __init__(
        self,
        force_package_config: bool = False,
        debug_level: Optional[int] = None,
        start_engine: bool = True,
    ):
        super().__init__(force_package_config=force_package_config, debug_level=debug_level)
        self.engine = None
        self.contributing = False
        self.animate_contributing = False
        # Engine lifecycle is reported through the toolbar capsule, not the status banner.
        self._engine_starting = False
        self._status: Optional[Dict[str, Any]] = None
        self.pondering = False
        self.play_analyze_mode = MODE_PLAY
        self.modal_open = False
        self.timer_paused = True
        self.game_paused = False
        self._ai_resign_disabled_for_game = False
        # One-shot guard: when loading a game for viewing/review, avoid firing an immediate
        # AI move on the loaded node until the user actually plays a stone or resumes play.
        self._suppress_ai_auto_move_node_id: Optional[str] = None

        # Coach hold: the frontend owns the LLM verdict, so the backend parks the automatic
        # AI reply until the coach is done and the user (or the auto setting) releases it.
        self._coach_lock = threading.Lock()
        self.coach_gate_enabled = False
        self.coach_hold_node_id: Optional[str] = None
        self.coach_released_nodes: Set[str] = set()

        self._listeners: List[Callable[[str, Dict[str, Any]], None]] = []
        self._listeners_lock = threading.Lock()
        self._emit_lock = threading.Lock()
        self._emit_timer: Optional[threading.Timer] = None

        self.message_queue: Queue = Queue()
        self._stop_event = threading.Event()
        self._last_timer_update = (None, time.time(), False)
        self._start_engine_flag = start_engine

        lang = self.config("general/lang", "en")
        if lang:
            try:
                i18n.switch_lang(lang)
            except Exception:
                pass

        self._msg_thread = threading.Thread(target=self._message_loop_thread, daemon=True)
        self._timer_thread = threading.Thread(target=self._timer_loop_thread, daemon=True)
        self._restore_startup_players()

    def _restore_startup_players(self):
        saved_players = self.config("game/players")
        for bw in ("B", "W"):
            default = DEFAULT_STARTUP_PLAYERS[bw]
            cfg = saved_players.get(bw) if isinstance(saved_players, dict) else None
            if not isinstance(cfg, dict):
                cfg = default

            player_type = cfg.get("player_type", default["player_type"])
            if player_type not in PLAYER_TYPES:
                player_type = default["player_type"]

            ai_strength = cfg.get("ai_strength", default["ai_strength"])
            if ai_strength is not None and ai_strength not in AI_HUMAN_RANK_VALUES:
                ai_strength = default["ai_strength"]

            player_subtype = cfg.get("player_subtype", default["player_subtype"])
            if player_type == PLAYER_HUMAN:
                if player_subtype not in GAME_TYPES:
                    player_subtype = PLAYING_NORMAL
            elif player_subtype not in AI_STRATEGIES:
                player_subtype = AI_RANK if ai_strength is not None else AI_DEFAULT

            self.update_player(
                bw,
                player_type=player_type,
                player_subtype=player_subtype,
                ai_strength=ai_strength,
            )

    def _save_players_config(self):
        game_cfg = self._config.setdefault("game", {})
        players_cfg = game_cfg.setdefault("players", {})
        strength_cfg = game_cfg.setdefault("ai_strength", {})
        for bw in ("B", "W"):
            p = self.players_info[bw]
            players_cfg[bw] = {
                "player_type": p.player_type,
                "player_subtype": p.player_subtype,
                "ai_strength": p.ai_strength,
            }
            strength_cfg[bw] = p.ai_strength
        self.save_config("game")

    def start(self, initial_sgf: Optional[str] = None):
        if self.engine is not None:
            return
        self.engine = make_engine(self, self.config("engine")) if self._start_engine_flag else _DummyEngine(self)
        self._msg_thread.start()
        self._timer_thread.start()
        if initial_sgf and os.path.isfile(initial_sgf):
            self.load_sgf_file(initial_sgf, fast=True, rewind=True)
        else:
            self._do_new_game()

    def shutdown(self):
        self._auto_save_history()
        self._stop_event.set()
        if self._emit_timer is not None:
            self._emit_timer.cancel()
        if self.engine is not None:
            try:
                self.engine.shutdown(finish=False)
            except Exception:
                pass
        self.message_queue.put((None, "__stop__", (), {}))

    def _auto_save_history(self, force: bool = False):
        if self.contributing or not self.game or not getattr(self.game, "root", None):
            return
        try:
            from katrain.server import game_history

            game_history.save_game_snapshot(self, self.game, force=force)
        except Exception:
            pass

    def subscribe(self, callback: Callable[[str, Dict[str, Any]], None]):
        with self._listeners_lock:
            if callback not in self._listeners:
                self._listeners.append(callback)

    def unsubscribe(self, callback: Callable[[str, Dict[str, Any]], None]):
        with self._listeners_lock:
            if callback in self._listeners:
                self._listeners.remove(callback)

    def emit(self, event: str, payload: Dict[str, Any]):
        with self._listeners_lock:
            listeners = list(self._listeners)
        for cb in listeners:
            try:
                cb(event, payload)
            except Exception as exc:
                print(f"Listener error on {event}: {exc}", file=sys.stderr)

    def log(self, message, level=OUTPUT_INFO):
        if level == OUTPUT_ERROR:
            print(f"ERROR: {message}", file=sys.stderr)
        elif self.debug_level >= level:
            print(message, file=sys.stderr)
        if level == OUTPUT_KATAGO_STDERR:
            low = message.lower()
            if self.contributing:
                # Contribution-mode engine chatter never belongs on the board UI.
                pass
            elif "starting" in low or message.startswith("Tuning"):
                # Engine lifecycle goes to the toolbar capsule only. Showing it as a status
                # banner made "KataGo engine ready." a permanent red alarm in the sidebar.
                self._engine_starting = True
                self.emit("engine_status", serialize_engine_status(self))
            elif "ready" in low:
                self._engine_starting = False
                self.emit("engine_status", serialize_engine_status(self))
        if level == OUTPUT_ERROR or (
            level == OUTPUT_KATAGO_STDERR and "error" in message.lower() and "tuning" not in message.lower()
        ):
            self.set_status(f"ERROR: {message}", STATUS_ERROR)

    def set_status(self, message, level=OUTPUT_INFO, check_level=True):
        kind = "error" if level >= STATUS_ERROR else ("teaching" if level >= STATUS_TEACHING else "info")
        # An error must not be silently replaced by the next informational message; the old
        # Kivy UI honoured check_level, the web port ignored it entirely.
        if check_level and kind != "error":
            current = self._status
            if current is not None and current.get("kind") == "error" and message:
                return
        self._status = {"message": message, "level": level, "kind": kind} if message else None
        self.emit("status_toast", {"message": message, "level": level, "kind": kind})

    def update_state(self, redraw_board=False):
        self("update_state", redraw_board=redraw_board)

    def update_move_tree(self, insert_node=None, redraw=True, update_insert_node=False):
        if redraw:
            self.emit("move_tree_update", serialize_move_tree(self))

    def __call__(self, message, *args, **kwargs):
        if message == "engine_recovery_popup":
            err_msg = args[0] if len(args) > 0 else ""
            code = args[1] if len(args) > 1 else None
            engine_type = args[2] if len(args) > 2 else "local"
            self.emit(
                "engine_recovery",
                {"message": err_msg, "code": code, "engine_type": engine_type},
            )
            return
        if self.game:
            self.message_queue.put((self.game.game_id, message, args, kwargs))

    def _schedule_emit_state(self, immediate: bool = False):
        def _flush():
            with self._emit_lock:
                self._emit_timer = None
            if self._stop_event.is_set() or not self.game:
                return
            self.emit("state_snapshot", serialize_state_snapshot(self))
            self.emit("analysis_update", serialize_analysis_update(self))
            self.emit("move_tree_update", serialize_move_tree(self))
            self.emit("graph_update", serialize_graph(self))
            self.emit("engine_status", serialize_engine_status(self))

        if immediate:
            with self._emit_lock:
                if self._emit_timer is not None:
                    self._emit_timer.cancel()
                    self._emit_timer = None
            _flush()
            return

        with self._emit_lock:
            if self._emit_timer is None:
                self._emit_timer = threading.Timer(0.05, _flush)
                self._emit_timer.daemon = True
                self._emit_timer.start()

    def _message_loop_thread(self):
        while not self._stop_event.is_set():
            game_id, msg, args, kwargs = self.message_queue.get()
            if msg == "__stop__":
                break
            try:
                self.log(f"Message Loop Received {msg}: {args} for Game {game_id}", OUTPUT_EXTRA_DEBUG)
                if not self.game or game_id != self.game.game_id:
                    continue
                msg = msg.replace("-", "_")
                if self.contributing and msg not in [
                    "katago_contribute",
                    "redo",
                    "undo",
                    "update_state",
                    "save_game",
                    "find_mistake",
                ]:
                    self.set_status(i18n._("gui-locked").format(action=msg), STATUS_INFO, check_level=False)
                    continue
                fn = getattr(self, f"_do_{msg}", None)
                if fn is None:
                    self.log(f"Unhandled message {msg}", OUTPUT_DEBUG)
                    continue
                fn(*args, **kwargs)
                if msg != "update_state":
                    self._do_update_state()
            except Exception as exc:
                self.log(f"Exception in processing message {msg} {args}: {exc}", OUTPUT_ERROR)
                traceback.print_exc()

    def coach_hold_snapshot(self) -> Dict[str, Any]:
        with self._coach_lock:
            active = self.coach_hold_node_id is not None
            node_id = self.coach_hold_node_id
            enabled = self.coach_gate_enabled
        player = None
        if active and self.game and self.game.current_node:
            player = self.game.current_node.next_player
        return {
            "active": active,
            "enabled": enabled,
            "node_id": node_id,
            "player": player,
        }

    def _clear_coach_hold(self, clear_released: bool = False) -> None:
        with self._coach_lock:
            self.coach_hold_node_id = None
            if clear_released:
                self.coach_released_nodes.clear()

    def _sync_coach_hold(self, node_id: Optional[str]) -> None:
        """Drop a hold whose node is no longer on the board (undo / navigation)."""
        if node_id is None:
            self._clear_coach_hold()
            return
        with self._coach_lock:
            if self.coach_hold_node_id is not None and self.coach_hold_node_id != node_id:
                self.coach_hold_node_id = None

    def _should_hold_for_coach(self, node_id: str) -> bool:
        with self._coach_lock:
            return self.coach_gate_enabled and node_id not in self.coach_released_nodes

    def set_coach_gate(self, enabled: bool, node_id: Optional[str] = None) -> Dict[str, Any]:
        with self._coach_lock:
            self.coach_gate_enabled = bool(enabled)
            if not self.coach_gate_enabled:
                self.coach_hold_node_id = None
            elif node_id:
                # Re-enabling for a fresh evaluation must not inherit an old release.
                self.coach_released_nodes.discard(node_id)
        self.update_state()
        return self.coach_hold_snapshot()

    def release_coach_hold(self, node_id: Optional[str] = None, reason: str = "user") -> Dict[str, Any]:
        if node_id is None and self.game and self.game.current_node:
            node_id = get_node_id(self.game.current_node)
        with self._coach_lock:
            if self.coach_hold_node_id is not None and node_id is not None and self.coach_hold_node_id == node_id:
                self.coach_hold_node_id = None
            if node_id:
                # A fast coach can release before the state thread installs the hold.
                self.coach_released_nodes.add(node_id)
        # No LLM verdict may stall the game: re-evaluating immediately either plays the AI
        # move or re-arms the hold if the gate was simultaneously re-enabled.
        self.update_state()
        return self.coach_hold_snapshot()

    def _do_update_state(self, redraw_board=False):
        if not self.game or not self.game.current_node:
            return
        cn = self.game.current_node
        node_id = get_node_id(cn)
        self._sync_coach_hold(node_id)
        if not self.contributing:
            last_player = self.players_info[cn.player]
            next_player = self.players_info[cn.next_player]
            if not self.modal_open:
                points_lost = cn.points_lost
                if (
                    last_player.human
                    and cn.analysis_complete
                    and points_lost is not None
                    and points_lost > self.config("trainer/eval_thresholds")[-4]
                    and cn.played_mistake_sound is None
                ):
                    cn.played_mistake_sound = True
                if (
                    cn.analysis_complete
                    and next_player.ai
                    and not cn.children
                    and not self.game.end_result
                    and not getattr(self.game, "insert_mode", False)
                    and not self.game_paused
                    and self._suppress_ai_auto_move_node_id != node_id
                ):
                    if self._should_hold_for_coach(node_id):
                        with self._coach_lock:
                            self.coach_hold_node_id = node_id
                    else:
                        self._do_ai_move(cn)
            if self.engine:
                if self.pondering:
                    self.game.analyze_extra("ponder")
                else:
                    self.engine.stop_pondering()
        self._schedule_emit_state(immediate=redraw_board)


    def _timer_loop_thread(self):
        interval = 0.2
        beep_start = 5.2
        while not self._stop_event.wait(interval):
            game = self.game
            cn = game.current_node if game else None
            if not game or not cn:
                continue
            last_node, last_time, beeping = self._last_timer_update
            new_beeping = beeping
            now = time.time()
            main_time = (self.config("timer/main_time", 0) or 0) * 60
            byo_len = max(1, self.config("timer/byo_length", 30) or 30)
            byo_num = max(1, self.config("timer/byo_periods", 5) or 5)
            min_use = self.config("timer/minimal_use", 0) or 0
            player = self.next_player_info
            ai = player.ai
            main_rem = main_time - game.main_time_used
            used_period = False

            if not self.timer_paused and not self.game_paused and not ai and not self.modal_open:
                if last_node == cn and not cn.children:
                    if main_rem > 0:
                        game.main_time_used += now - last_time
                    else:
                        cn.time_used += now - last_time
                else:
                    cn.time_used = 0
                    new_beeping = False
                time_rem = byo_len - cn.time_used
                while time_rem < 0 and player.periods_used < byo_num:
                    cn.time_used -= byo_len
                    time_rem += byo_len
                    player.periods_used += 1
                    used_period = True
                if beep_start - 2 * interval < time_rem < beep_start and player.periods_used < byo_num:
                    new_beeping = True
                elif time_rem > beep_start:
                    new_beeping = False
                boing_at = byo_len - min_use
                if (
                    min_use
                    and not new_beeping
                    and boing_at - interval < time_rem < boing_at + interval
                    and player.periods_used < byo_num
                ):
                    self.emit("sound", {"name": "min_time", "volume": 0.15})
            else:
                new_beeping = False

            periods_rem = max(0, byo_num - player.periods_used)
            time_rem = 0 if player.periods_used >= byo_num else max(0.0, byo_len - cn.time_used)
            if self.config("timer/sound") and not beeping and new_beeping and not used_period:
                self.emit("sound", {"name": "countdown", "volume": 0.5 if periods_rem > 1 else 1.0})

            self._last_timer_update = (cn, now, new_beeping)
            self.emit(
                "timer_state",
                {
                    "main_time_remaining": max(0.0, main_rem) if main_rem > 0 else 0.0,
                    "byo_time_remaining": time_rem,
                    "periods_remaining": periods_rem,
                    "in_byo_yomi": main_rem <= 0,
                    "paused": self.timer_paused or self.game_paused,
                    "ai_turn": ai,
                },
            )

    def update_player(self, bw, **kwargs):
        super().update_player(bw, **kwargs)
        if self.game:
            sgf_name = self.game.root.get_property("P" + bw)
            self.players_info[bw].name = None if not sgf_name or SGF_INTERNAL_COMMENTS_MARKER in sgf_name else sgf_name

    def restart_engine(self):
        self.log("Restarting engine", OUTPUT_INFO)
        self.set_status(i18n._("restarting engine"), STATUS_INFO)
        if self.engine is not None:
            self.engine.shutdown(finish=False)
        self.engine = make_engine(self, self.config("engine")) if self._start_engine_flag else _DummyEngine(self)
        if self.game is not None:
            self.game.engines = {"B": self.engine, "W": self.engine}
            self.game.analyze_all_nodes(analyze_fast=True)
        self.update_state(redraw_board=True)

    def _do_new_game(self, move_tree=None, analyze_fast=False, sgf_filename=None, preserve_game_id=None):
        prev_game_id = getattr(self.game, "game_id", None)
        if self.game is not None and not self.contributing:
            self._auto_save_history()
        self.pondering = False
        self.contributing = False
        self.game_paused = False
        self._ai_resign_disabled_for_game = False
        self._suppress_ai_auto_move_node_id = None
        self._clear_coach_hold(clear_released=True)
        self.play_analyze_mode = MODE_PLAY
        if move_tree is not None:
            self.timer_paused = True
        if self.engine is not None:
            self.engine.on_new_game()
        self.game = Game(
            self,
            self.engine,
            move_tree=move_tree,
            analyze_fast=analyze_fast or not move_tree,
            sgf_filename=sgf_filename,
        )
        if preserve_game_id:
            self.game.game_id = preserve_game_id
        elif prev_game_id and self.game.game_id == prev_game_id:
            self.game.game_id = f"{self.game.game_id}_{int(time.time() * 1000) % 1000:03d}"
        for bw, player_info in self.players_info.items():
            player_info.sgf_rank = self.game.root.get_property(bw + "R")
            player_info.calculated_rank = None
            if sgf_filename is not None:
                player_info.player_type = PLAYER_HUMAN
                player_info.player_subtype = PLAYING_NORMAL
            self.update_player(bw, player_type=player_info.player_type, player_subtype=player_info.player_subtype)
        self._do_update_state(redraw_board=True)


    def _do_katago_contribute(self):
        if (
            self.contributing
            and not getattr(self.engine, "server_error", None)
            and getattr(self.engine, "katago_process", None) is not None
        ):
            return
        self.contributing = self.animate_contributing = True
        self.play_analyze_mode = MODE_ANALYZE
        self.pondering = False
        for bw in self.players_info:
            self.update_player(bw, player_type=PLAYER_AI, player_subtype=AI_DEFAULT)
        if self.engine is not None:
            self.engine.shutdown(finish=False)
        self.engine = KataGoContributeEngine(self)
        self.game = BaseGame(self)
        self._schedule_emit_state(immediate=True)

    def _do_insert_mode(self, mode="toggle"):
        self.game.set_insert_mode(mode)

    def _should_ai_resign(self, node) -> bool:
        """KataGo-inspired 4-gate auto-resign check (min moves, consecutive turns, winrate, score safety net)."""
        if not self.config("game/ai_auto_resign", True) or self._ai_resign_disabled_for_game:
            return False
        if self.game is None or node is None:
            return False
        # Only resign in Human vs AI games (never in AI-vs-AI self-play or analysis).
        if self.players_info["B"].ai == self.players_info["W"].ai:
            return False

        ai_color = node.next_player
        ai_player = self.players_info[ai_color]
        if not ai_player.ai:
            return False

        szx, szy = self.game.board_size
        board_area = szx * szy
        is_beginner_ai = ai_player.ai_strength is not None and ai_player.ai_strength >= 10
        if board_area <= 100:
            min_moves = 42 if is_beginner_ai else 36
            min_score_diff = 14.0
        elif board_area <= 200:
            min_moves = max(42, int(round(board_area * 0.25)))
            min_score_diff = 18.0
        else:
            min_moves = int(round(board_area * 0.25))
            min_score_diff = 25.0
        if node.depth < min_moves:
            return False

        try:
            handicap = int(self.game.root.get_property("HA") or 0)
        except (TypeError, ValueError):
            handicap = 0
        if handicap > 0:
            min_score_diff += handicap * 8.0
        if is_beginner_ai and board_area <= 100:
            min_score_diff += 11.0  # 25 pts margin on 9x9 so beginners get to finish middle/endgame
        elif ai_player.ai_strength is not None and ai_player.ai_strength >= 6:
            min_score_diff += 5.0

        wr_threshold = 0.03
        consec_turns = 4 if (is_beginner_ai and board_area <= 100) else 3
        checked = 0
        cur = node
        while cur is not None and checked < consec_turns:
            if cur.next_player == ai_color:
                if not cur.analysis_exists or cur.winrate is None or cur.score is None:
                    return False
                ai_wr = cur.winrate if ai_color == "B" else 1.0 - cur.winrate
                ai_score = cur.score if ai_color == "B" else -cur.score
                if ai_wr > wr_threshold or ai_score > -min_score_diff:
                    return False
                checked += 1
            cur = cur.parent
        return checked >= consec_turns

    def _do_ai_move(self, node=None):
        if self.game_paused:
            return
        if node is None or self.game.current_node == node:
            target = self.game.current_node
            if self._should_ai_resign(target):
                ai_color = target.next_player
                winner = "W" if ai_color == "B" else "B"
                target.end_state = f"{winner}+R"
                self.set_status(f"{i18n._('resign')}: {ai_color}", STATUS_INFO)
                self._auto_save_history(force=True)
                self.update_state(redraw_board=True)
                return
            settings = effective_ai_settings(self, self.next_player_info)
            mode = self.next_player_info.strategy
            if settings is not None:
                old_prisoners = self.game.prisoner_count["W"] + self.game.prisoner_count["B"]
                prev_node = self.game.current_node
                generate_ai_move(self.game, mode, settings)
                if self.game.current_node is not prev_node:
                    new_prisoners = self.game.prisoner_count["W"] + self.game.prisoner_count["B"]
                    if new_prisoners > old_prisoners:
                        self.emit("sound", {"name": "capture", "volume": 0.95})
                    elif not self.game.current_node.is_pass:
                        self.emit("sound", {"name": "stone"})
                    depth = self.game.current_node.depth
                    if self.game.end_result or (depth >= 4 and depth % 5 == 0):
                        self._auto_save_history(force=bool(self.game.end_result))
            else:
                self.log(f"AI Mode {mode} not found!", OUTPUT_ERROR)

    def _do_undo(self, n_times=1):
        if n_times == "smart":
            n_times = 1
            if self.last_player_info.ai and self.next_player_info.human:
                n_times = 2
        self.game.undo(n_times)

    def _do_redo(self, n_times=1):
        self.game.redo(n_times)

    def _do_reset_analysis(self):
        self.game.reset_current_analysis()

    def _do_resign(self):
        resign_color = self.game.current_node.player or self.game.next_player
        self.game.current_node.end_state = f"{resign_color}+R"
        self.set_status(f"{i18n._('resign')}: {resign_color}", STATUS_INFO)
        self._auto_save_history(force=True)

    def _do_continue_game(self):
        self._ai_resign_disabled_for_game = True
        node = self.game.current_node
        while node is not None and node.end_state:
            node.end_state = None
            node = node.parent

    def _mistake_threshold(self) -> float:
        """Linked to Trainer -> Eval Thresholds tier index 2 ('Inaccuracy / Medium loss', default 3.0)."""
        thresholds = self.config("trainer/eval_thresholds") or [12, 6, 3, 1.5, 0.5, 0]
        try:
            if len(thresholds) >= 4:
                return float(thresholds[-4])
            return float(thresholds[-1])
        except Exception:
            return 3.0

    def _should_include_mistake_player(self, player: Optional[str]) -> bool:
        if not player or player not in self.players_info:
            return False
        b_ai = self.players_info["B"].player_type == PLAYER_AI
        w_ai = self.players_info["W"].player_type == PLAYER_AI
        if b_ai == w_ai:
            return True
        return self.players_info[player].player_type != PLAYER_AI

    def _collect_line_mistakes(self):
        threshold = self._mistake_threshold()
        if not self.game or not self.game.current_node:
            return [], None, None, None, threshold
        cn = self.game.current_node
        line = list(cn.nodes_from_root)
        tail = cn
        while tail.children:
            nxt = tail.ordered_children[0]
            line.append(nxt)
            tail = nxt

        mistakes = [
            n
            for n in line
            if n.move is not None
            and not n.is_pass
            and n.points_lost is not None
            and n.points_lost >= threshold
            and self._should_include_mistake_player(n.player)
        ]
        prev_node = None
        next_node = None
        current_idx = None
        cur_depth = cn.depth
        for idx, n in enumerate(mistakes, start=1):
            if n is cn:
                current_idx = idx
            elif n.depth < cur_depth:
                prev_node = n
            elif n.depth > cur_depth and next_node is None:
                next_node = n
        return mistakes, prev_node, next_node, current_idx, threshold

    def mistake_nav_summary(self) -> Dict[str, Any]:
        mistakes, prev_node, next_node, current_idx, threshold = self._collect_line_mistakes()
        return {
            "total": len(mistakes),
            "current": current_idx,
            "has_prev": prev_node is not None,
            "has_next": next_node is not None,
            "threshold": round(threshold, 2),
        }

    def _do_find_mistake(self, fn="redo"):
        mistakes, prev_node, next_node, _, threshold = self._collect_line_mistakes()
        target = prev_node if fn == "undo" else next_node
        if target is not None:
            self.game.set_current_node(target)
            return
        if not mistakes:
            self.set_status(f"当前分支暂无失误（阈值 ≥ {threshold:g} 目）", STATUS_INFO, check_level=False)
        elif fn == "undo":
            self.set_status("前面没有更早的失误了", STATUS_INFO, check_level=False)
        else:
            self.set_status("后面没有更多失误了", STATUS_INFO, check_level=False)

    def _do_play(self, coords):
        if self.game.end_result:
            self.set_status(i18n._("board-game-end"), STATUS_INFO)
            return
        if self.game_paused:
            self.set_status("棋局已暂停，点击底栏「继续」恢复对局", STATUS_INFO, check_level=False)
            return
        self._suppress_ai_auto_move_node_id = None
        try:
            old_prisoners = self.game.prisoner_count["W"] + self.game.prisoner_count["B"]
            move_coords = tuple(coords) if coords is not None else None
            self.game.play(Move(move_coords, player=self.next_player_info.player))
            new_prisoners = self.game.prisoner_count["W"] + self.game.prisoner_count["B"]
            if new_prisoners > old_prisoners:
                self.emit("sound", {"name": "capture", "volume": 0.95})
            elif not self.game.current_node.is_pass:
                self.emit("sound", {"name": "stone"})
            depth = self.game.current_node.depth
            if self.game.end_result or (depth >= 4 and depth % 5 == 0):
                self._auto_save_history(force=bool(self.game.end_result))
        except IllegalMoveException as e:
            self.set_status(f"Illegal Move: {e}", STATUS_ERROR)

    def _do_analyze_extra(self, mode, **kwargs):
        self.game.analyze_extra(mode, **kwargs)

    def _do_selfplay_setup(self, until_move, target_b_advantage=None):
        self.game.selfplay(int(until_move) if isinstance(until_move, float) else until_move, target_b_advantage)

    def _do_tsumego_frame(self, ko, margin):
        from katrain.core.tsumego_frame import tsumego_frame_from_katrain_game

        if not self.game.stones:
            self.set_status("Place at least one stone before applying a tsumego frame.", STATUS_INFO, check_level=False)
            return
        black_to_play_p = self.next_player_info.player == "B"
        node, analysis_region = tsumego_frame_from_katrain_game(
            self.game, self.game.komi, black_to_play_p, ko_p=ko, margin=margin
        )
        self.game.set_current_node(node)
        self._suppress_ai_auto_move_node_id = get_node_id(node)
        if analysis_region:
            flattened_region = [
                analysis_region[0][1],
                analysis_region[0][0],
                analysis_region[1][1],
                analysis_region[1][0],
            ]
            self.game.set_region_of_interest(flattened_region)
        node.analyze(self.game.engines[node.next_player])
        self._do_update_state(redraw_board=True)

    def _do_navigate_node(self, node_id: str):
        if not self.game or not self.game.root:
            return
        index = build_node_index(self.game.root)
        target = index.get(node_id)
        if target is not None:
            self.game.set_current_node(target)

    def _do_switch_branch(self, direction: int):
        if not self.game or not self.game.current_node or not self.game.current_node.parent:
            return
        parent = self.game.current_node.parent
        children = parent.ordered_children
        if len(children) <= 1:
            return
        idx = children.index(self.game.current_node)
        new_idx = (idx + direction) % len(children)
        self.game.set_current_node(children[new_idx])

    def _do_delete_node(self, node_id: Optional[str] = None):
        if not self.game or not self.game.root:
            return
        index = build_node_index(self.game.root)
        target = index.get(node_id) if node_id else self.game.current_node
        if target is None or target.parent is None:
            return
        parent = target.parent
        parent.children = [c for c in parent.children if c != target]
        self.game.set_current_node(parent)

    def _do_make_main_branch(self, node_id: Optional[str] = None):
        if not self.game or not self.game.root:
            return
        index = build_node_index(self.game.root)
        target = index.get(node_id) if node_id else self.game.current_node
        cur = target
        while cur is not None and cur.parent is not None:
            parent = cur.parent
            if cur in parent.children:
                parent.children.remove(cur)
                parent.children.insert(0, cur)
            cur = parent


    def _do_set_note(self, note: str, node_id: Optional[str] = None):
        if not self.game or not self.game.root:
            return
        index = build_node_index(self.game.root)
        target = index.get(node_id) if node_id else self.game.current_node
        if target is not None:
            target.note = note

    def _do_select_roi(self, region: Optional[List[int]]):
        if region and len(region) == 4:
            self.game.set_region_of_interest(region)
            if self.game.region_of_interest and self.game.current_node:
                cn = self.game.current_node
                cn.analyze(self.game.engines[cn.next_player], region_of_interest=self.game.region_of_interest)
        else:
            self.game.region_of_interest = None

    def _do_save_game(self, filename=None):
        filename = filename or self.game.sgf_filename
        if not filename:
            return
        try:
            msg = self.game.write_sgf(filename)
            self.log(msg, OUTPUT_INFO)
            self.set_status(msg, STATUS_INFO, check_level=False)
        except Exception as e:
            self.set_status(f"Failed to save SGF: {e}", STATUS_ERROR)

    def load_sgf_file(self, file_path: str, fast: bool = False, rewind: bool = True):
        if self.contributing:
            return
        try:
            abs_path = os.path.abspath(os.path.expanduser(file_path))
            move_tree = KaTrainSGF.parse_file(abs_path)
        except (ParseError, FileNotFoundError, OSError) as e:
            self.set_status(i18n._("Failed to load SGF").format(error=e), STATUS_ERROR)
            return
        self._do_new_game(move_tree=move_tree, analyze_fast=fast, sgf_filename=abs_path)
        if not rewind:
            self.game.redo(999)
            self.update_state(redraw_board=True)

    def load_sgf_content(self, sgf_text: str, fast: bool = True, rewind: bool = False):
        if self.contributing:
            return
        try:
            move_tree = KaTrainSGF.parse_sgf(sgf_text)
        except Exception as e:
            self.set_status(
                i18n._("Failed to import from clipboard").format(error=e, contents=sgf_text[:50]),
                STATUS_ERROR,
            )
            return
        self._do_new_game(move_tree=move_tree, analyze_fast=fast)
        if not rewind:
            self.game.redo(9999)
            self.update_state(redraw_board=True)

    def handle_rpc(self, method: str, params: Dict[str, Any]) -> Dict[str, Any]:
        if method == "get_full_state":
            return {
                "state": serialize_state_snapshot(self),
                "analysis": serialize_analysis_update(self),
                "move_tree": serialize_move_tree(self),
                "graph": serialize_graph(self),
                "engine": serialize_engine_status(self),
                "config": self._config,
            }
        if method == "get_config":
            return {"config": self._config, "config_file": self.config_file}
        if method == "update_config":
            updates: Dict[str, Dict[str, Any]] = params.get("updates", {})
            restart_engine_flag = bool(params.get("restart_engine", False))
            for section, values in updates.items():
                if isinstance(values, dict):
                    self._config.setdefault(section, {}).update(values)
                    self.save_config(section)
            if "general" in updates and "lang" in updates["general"]:
                i18n.switch_lang(updates["general"]["lang"])
            self.update_calculated_ranks()
            if restart_engine_flag:
                self.restart_engine()
            else:
                self.update_state(redraw_board=True)
            return {"ok": True, "config": self._config}
        if method == "set_language":
            lang = params.get("lang", "en")
            self._config.setdefault("general", {})["lang"] = lang
            self.save_config("general")
            i18n.switch_lang(lang)
            self.update_state(redraw_board=True)
            return {"ok": True, "lang": lang}
        if method == "new_game":
            game_cfg = params.get("game")
            if isinstance(game_cfg, dict):
                self._config.setdefault("game", {}).update(game_cfg)
                self.save_config("game")
            players_cfg = params.get("players")
            if isinstance(players_cfg, dict):
                for bw in ("B", "W"):
                    if bw in players_cfg:
                        p = players_cfg[bw]
                        strength = p.get("ai_strength")
                        if "ai_strength" in p and strength not in (None, *AI_HUMAN_RANK_VALUES):
                            return {"error": f"unknown ai_strength: {strength}", "allowed": [None, *AI_HUMAN_RANK_VALUES]}
                        self.update_player(
                            bw,
                            player_type=p.get("player_type", self.players_info[bw].player_type),
                            player_subtype=p.get("player_subtype", self.players_info[bw].player_subtype),
                            ai_strength=strength if "ai_strength" in p else _UNSET,
                        )
                self._save_players_config()
            self("new_game")
            return {"ok": True}
        return self._handle_rpc_ext(method, params)


    def _handle_rpc_ext(self, method: str, params: Dict[str, Any]) -> Dict[str, Any]:
        if method == "load_sgf":
            self.load_sgf_file(
                params["path"],
                fast=bool(params.get("fast", False)),
                rewind=bool(params.get("rewind", True)),
            )
            return {"ok": True}
        if method == "load_sgf_content":
            self.load_sgf_content(
                params["content"],
                fast=bool(params.get("fast", True)),
                rewind=bool(params.get("rewind", False)),
            )
            return {"ok": True}
        if method == "save_sgf":
            self("save_game", params.get("path"))
            return {"ok": True}
        if method == "export_sgf":
            return {"sgf": self.game.root.sgf() if self.game and self.game.root else ""}
        if method == "play":
            self("play", params.get("coords"))
            return {"ok": True}
        if method == "pass":
            self("play", None)
            return {"ok": True}
        if method == "resign":
            self("resign")
            return {"ok": True}
        if method == "continue_game":
            self("continue_game")
            return {"ok": True}
        if method == "undo":
            self("undo", params.get("n_times", 1))
            return {"ok": True}
        if method == "redo":
            self("redo", params.get("n_times", 1))
            return {"ok": True}
        if method == "navigate":
            action = params.get("action")
            if action == "node":
                self("navigate_node", params["node_id"])
            elif action == "prev":
                self("undo", params.get("steps", 1))
            elif action == "next":
                self("redo", params.get("steps", 1))
            elif action == "start":
                self("undo", 9999)
            elif action == "end":
                self("redo", 9999)
            elif action == "prev_branch":
                self("undo", "main-branch")
            elif action == "branch":
                self("switch_branch", int(params.get("direction", 1)))
            elif action == "mistake":
                self("find_mistake", params.get("direction", "redo"))
            return {"ok": True}
        if method == "delete_node":
            self("delete_node", params.get("node_id"))
            return {"ok": True}
        if method == "make_main_branch":
            self("make_main_branch", params.get("node_id"))
            return {"ok": True}
        if method == "set_note":
            self("set_note", params.get("note", ""), params.get("node_id"))
            return {"ok": True}
        if method == "insert_mode":
            self("insert_mode", params.get("mode", "toggle"))
            return {"ok": True}
        if method == "ai_move":
            self("ai_move")
            return {"ok": True}
        if method == "set_coach_gate":
            return self.set_coach_gate(
                bool(params.get("enabled", False)),
                params.get("node_id"),
            )
        if method == "release_coach_hold":
            return self.release_coach_hold(
                params.get("node_id"),
                str(params.get("reason", "user")),
            )
        if method == "set_player":
            bw = params["player"]
            player_type = params["player_type"]
            player_subtype = params["player_subtype"]
            # Reject unknown identifiers instead of storing them: a typo used to be accepted
            # silently, which made "game:teaching" (the real value is "game:teach") look
            # like a dead button because being_taught stayed False forever.
            if player_type not in PLAYER_TYPES:
                return {"error": f"unknown player_type: {player_type}", "allowed": PLAYER_TYPES}
            if player_type == PLAYER_HUMAN and player_subtype not in GAME_TYPES:
                return {"error": f"unknown player_subtype: {player_subtype}", "allowed": GAME_TYPES}
            was_ai = self.players_info[bw].ai
            self.update_player(
                bw,
                player_type=player_type,
                player_subtype=player_subtype,
            )
            if not was_ai and self.players_info[bw].ai:
                self._suppress_ai_auto_move_node_id = None
            self._save_players_config()
            self.update_state()
            return {"ok": True, "being_taught": self.players_info[bw].being_taught}
        if method == "set_ai_strength":
            bw = params.get("player")
            if bw not in ("B", "W"):
                return {"error": "player must be B or W"}
            strength = params.get("strength")
            if strength is not None and strength not in AI_HUMAN_RANK_VALUES:
                return {"error": f"unknown ai_strength: {strength}", "allowed": [None, *AI_HUMAN_RANK_VALUES]}
            if strength is None:
                player_type, player_subtype = PLAYER_AI, AI_DEFAULT
            else:
                cur_sub = self.players_info[bw].player_subtype
                player_type = PLAYER_AI
                if cur_sub == AI_RANK:
                    player_subtype = AI_RANK
                    strength = max(-2, strength)
                elif cur_sub == AI_HUMAN or getattr(self.engine, "has_human_model", False):
                    player_subtype = AI_HUMAN
                else:
                    player_subtype = AI_RANK
                    strength = max(-2, strength)
            self.update_player(
                bw,
                player_type=player_type,
                player_subtype=player_subtype,
                ai_strength=strength,
            )
            self._save_players_config()
            self.update_state()
            from katrain.server.protocol import serialize_players

            return {"ok": True, "player": serialize_players(self)[bw]}
        if method == "set_mode":
            mode = params.get("mode", MODE_PLAY)
            if mode in (MODE_PLAY, MODE_ANALYZE):
                self.play_analyze_mode = mode
                self.update_state()
            return {"ok": True, "mode": self.play_analyze_mode}
        if method == "toggle_ponder":
            if self.contributing:
                self.animate_contributing = not self.animate_contributing
            else:
                self.pondering = not self.pondering
                if not self.pondering:
                    self.set_status("", STATUS_INFO)
                self.update_state()
            return {"ok": True, "pondering": self.pondering}
        if method == "analyze_extra":
            self("analyze_extra", params.get("mode", "extra"), **{k: v for k, v in params.items() if k != "mode"})
            return {"ok": True}
        if method == "reset_analysis":
            self("reset_analysis")
            return {"ok": True}
        if method == "selfplay_setup":
            self("selfplay_setup", params.get("until_move", "end"), params.get("target_b_advantage"))
            return {"ok": True}
        if method == "tsumego_frame":
            self("tsumego_frame", bool(params.get("ko", False)), int(params.get("margin", 3)))
            return {"ok": True}
        if method == "select_roi":
            self("select_roi", params.get("region"))
            return {"ok": True}
        if method == "set_timer_paused":
            self.timer_paused = bool(params.get("paused", True))
            return {"ok": True, "paused": self.timer_paused}
        if method == "set_game_paused":
            self.game_paused = bool(params.get("paused", not self.game_paused))
            self.update_state(redraw_board=False)
            return {"ok": True, "game_paused": self.game_paused}
        if method == "set_modal_open":
            self.modal_open = bool(params.get("open", False))
            if not self.modal_open:
                self.update_state()
            return {"ok": True}
        if method == "restart_engine":
            self.restart_engine()
            return {"ok": True}
        if method == "get_game_report":
            return serialize_game_report(
                self,
                depth_filter=params.get("depth_filter"),
                up_to_current=bool(params.get("up_to_current", False)),
            )
        if method == "katago_contribute":
            self("katago_contribute")
            return {"ok": True}
        if method == "coach_evidence":
            return self._rpc_coach_evidence(params)
        if method == "coach_move_tactics":
            return self._rpc_coach_move_tactics(params)
        if method == "coach_explain_move":
            return self._rpc_coach_explain_move(params)
        if method == "coach_virtual_line":
            return self._rpc_coach_virtual_line(params)
        if method == "coach_demo_steps":
            return self._rpc_coach_demo_steps(params)
        if method == "coach_profile_get":
            return self._rpc_coach_profile_get(params)
        if method == "coach_achievements_get":
            return self._rpc_coach_achievements_get(params)
        if method == "coach_achievement_record":
            return self._rpc_coach_achievement_record(params)
        if method == "coach_record_event":
            return self._rpc_coach_record_event(params)
        if method == "coach_generate_problems":
            return self._rpc_coach_generate_problems(params)
        if method == "coach_problems_list":
            return self._rpc_coach_problems_list(params)
        if method == "coach_review_problem":
            return self._rpc_coach_review_problem(params)
        if method == "coach_delete_problem":
            return self._rpc_coach_delete_problem(params)
        if method == "coach_problem_load_to_board":
            return self._rpc_coach_problem_load_to_board(params)
        if method == "coach_battle_report":
            return self._rpc_coach_battle_report(params)
        if method == "puzzle_catalog":
            return self._rpc_puzzle_catalog(params)
        if method == "puzzle_list":
            return self._rpc_puzzle_list(params)
        if method == "puzzle_record":
            return self._rpc_puzzle_record(params)
        if method == "puzzle_refute":
            return self._rpc_puzzle_refute(params)
        if method == "puzzle_coach_evidence":
            return self._rpc_puzzle_coach_evidence(params)
        if method == "puzzle_load_to_board":
            return self._rpc_puzzle_load_to_board(params)
        if method == "history_list":
            return self._rpc_history_list(params)
        if method == "backup_export":
            return self._rpc_backup_export(params)
        if method == "backup_import":
            return self._rpc_backup_import(params)
        if method == "score_breakdown":
            return self._rpc_score_breakdown(params)
        if method == "history_save_current":
            return self._rpc_history_save_current(params)
        if method == "history_load":
            return self._rpc_history_load(params)
        if method == "history_update_meta":
            return self._rpc_history_update_meta(params)
        if method == "history_delete":
            return self._rpc_history_delete(params)
        if method == "history_save_review":
            return self._rpc_history_save_review(params)
        if method == "history_load_review":
            return self._rpc_history_load_review(params)
        if method == "history_save_coach":
            return self._rpc_history_save_coach(params)
        if method == "history_load_coach":
            return self._rpc_history_load_coach(params)
        raise ValueError(f"Unknown RPC method: {method}")

    # ------------------------------------------------------------------ history
    def _rpc_history_list(self, params):
        from katrain.server import game_history

        board_size = params.get("board_size")
        return game_history.list_games(
            filter_kind=str(params.get("filter") or "all"),
            board_size=int(board_size) if board_size is not None else None,
            query=str(params.get("query") or ""),
            limit=int(params.get("limit") or 100),
            offset=int(params.get("offset") or 0),
        )

    def _rpc_history_save_current(self, params):
        from katrain.server import game_history

        entry = game_history.save_game_snapshot(self, self.game, force=bool(params.get("force", True)))
        return {"ok": entry is not None, "entry": entry}

    def _rpc_history_load(self, params):
        from katrain.server import game_history

        game_id = str(params.get("game_id") or "")
        if not game_id:
            return {"error": "missing-game-id"}
        sgf_path = game_history.get_game_sgf_path(game_id)
        entry = game_history.get_game_entry(game_id)
        if not sgf_path:
            return {"error": "history-not-found"}
        try:
            move_tree = KaTrainSGF.parse_file(sgf_path)
        except Exception as e:
            return {"error": f"parse-failed: {e}"}

        target_mode = str(params.get("mode") or "analyze")
        rewind = bool(params.get("rewind", False))
        self._do_new_game(
            move_tree=move_tree,
            analyze_fast=True,
            sgf_filename=None,
            preserve_game_id=game_id,
        )
        # Restore player roles & AI strength when continuing a saved game (or for accurate human_color).
        snap = (entry or {}).get("players_snapshot") or {}
        for bw in ("B", "W"):
            p = snap.get(bw)
            if isinstance(p, dict) and p.get("player_type"):
                self.update_player(
                    bw,
                    player_type=p["player_type"],
                    player_subtype=p.get("player_subtype", self.players_info[bw].player_subtype),
                    ai_strength=p.get("ai_strength") if "ai_strength" in p else _UNSET,
                )
        self.play_analyze_mode = MODE_PLAY
        if not rewind:
            self.game.redo(9999)
        self._suppress_ai_auto_move_node_id = (
            None if target_mode == "play" else get_node_id(self.game.current_node)
        )
        self._do_update_state(redraw_board=True)
        review = game_history.load_review_state(game_id)
        return {"ok": True, "entry": entry, "review": review}

    def _rpc_history_update_meta(self, params):
        from katrain.server import game_history

        game_id = str(params.get("game_id") or "")
        entry = game_history.update_game_meta(
            game_id,
            starred=params.get("starred"),
            note=params.get("note"),
            review_status=params.get("review_status"),
            action_rule=params.get("action_rule"),
        )
        return {"ok": entry is not None, "entry": entry}

    def _rpc_history_delete(self, params):
        from katrain.server import game_history

        removed = game_history.delete_game(str(params.get("game_id") or ""))
        return {"ok": removed}

    def _rpc_history_save_review(self, params):
        from katrain.server import game_history

        game_id = str(params.get("game_id") or (self.game.game_id if self.game else ""))
        review = params.get("review")
        if not game_id or not isinstance(review, dict):
            return {"ok": False}
        # Ensure current game is indexed in history so review status & action rule attach cleanly.
        if self.game and self.game.game_id == game_id:
            game_history.save_game_snapshot(self, self.game, force=True)
        saved = game_history.save_review_state(game_id, review)
        return {"ok": True, "review": saved}

    def _rpc_history_load_review(self, params):
        from katrain.server import game_history

        game_id = str(params.get("game_id") or (self.game.game_id if self.game else ""))
        if not game_id:
            return {"review": None}
        return {"review": game_history.load_review_state(game_id)}

    def _rpc_history_save_coach(self, params):
        from katrain.server import game_history

        game_id = str(params.get("game_id") or (self.game.game_id if self.game else ""))
        session = params.get("session")
        if not game_id or not isinstance(session, dict):
            return {"ok": False}
        saved = game_history.save_coach_session(game_id, session)
        return {"ok": True, "session": saved}

    def _rpc_history_load_coach(self, params):
        from katrain.server import game_history

        game_id = str(params.get("game_id") or (self.game.game_id if self.game else ""))
        if not game_id:
            return {"session": None}
        return {"session": game_history.load_coach_session(game_id)}

    # ------------------------------------------------------------------ coach
    def _node_by_id(self, node_id):
        if not self.game or not self.game.root:
            return None
        index = build_node_index(self.game.root)
        return index.get(node_id) if node_id else self.game.current_node

    def _rpc_coach_evidence(self, params):
        from katrain.core.coach_evidence import build_evidence_pack

        node = self._node_by_id(params.get("node_id"))
        if node is None:
            return {"error": "node-not-found"}
        pack = build_evidence_pack(
            self,
            node=node,
            lang=params.get("lang", "zh"),
            max_chars=int(params.get("max_chars") or self.config("coach/max_chars", 180)),
            mode=params.get("mode", "ask_first"),
            sensitivity=float(params.get("sensitivity", 0.5)),
            spoken=int(params.get("spoken", 0)),
            max_per_game=int(params.get("max_per_game", 6)),
            student_color=params.get("student_color"),
            praise_spoken=int(params.get("praise_spoken", 0)),
            max_praise=int(params.get("max_praise", 3)),
            praise_enabled=bool(params.get("praise_enabled", True)),
        )
        return {"evidence": pack}

    def _rpc_coach_move_tactics(self, params):
        """Tactical label for a specific point, for the 'why play here' explanation."""
        from katrain.core.coach_evidence import gtp_to_coords
        from katrain.core.coach_tactics import analyze_move
        from katrain.core.coach_terms import region_of, region_text, shape_gloss, shape_text
        from katrain.server.protocol import get_node_id

        node = self._node_by_id(params.get("node_id"))
        if node is None:
            return {"error": "node-not-found"}
        gtp = str(params.get("move") or "").strip().upper()
        point = gtp_to_coords(gtp)
        if point is None:
            return {"error": "illegal-move"}
        szx, szy = self.game.board_size
        x, y = point
        if not (0 <= x < szx and 0 <= y < szy):
            return {"error": "illegal-move"}
        try:
            board, chains, _ = self.game.position_at(node)
        except Exception:
            board, chains = self.game.board, self.game.chains
        if board[y][x] != -1:
            return {"error": "occupied"}
        req_player = str(params.get("player") or "").strip().upper()
        player = req_player if req_player in ("B", "W") else node.next_player
        info = analyze_move(board, chains, szx, szy, point, player)
        area, quadrant = region_of(x, y, szx, szy)
        shape = info["shape"]
        candidate = None
        same_turn = player == node.next_player
        if same_turn:
            for c in (node.candidate_moves if node.analysis_exists else []):
                if str(c.get("move", "")).upper() == gtp:
                    candidate = {
                        "points_lost": round(float(c["pointsLost"]), 2) if c.get("pointsLost") is not None else None,
                        "winrate": round(float(c.get("winrate") or 0) * 100, 1),
                        "score_lead": round(float(c.get("scoreLead")), 2) if c.get("scoreLead") is not None else None,
                        "visits": int(c.get("visits") or 0),
                        "pv": list((c.get("pv") or [])[:6]),
                    }
                    break
        return {
            "ok": True,
            "move": gtp,
            "player": player,
            "node_id": get_node_id(node),
            "legal": info["legal"],
            "shape": shape,
            "shape_text": shape_text(shape, params.get("lang", "zh")),
            "shape_gloss": shape_gloss(shape, params.get("lang", "zh")),
            "region_text": region_text(area, quadrant, params.get("lang", "zh")),
            "liberties_after": info["liberties_after"],
            "captures": info["captures"],
            "is_best": bool(same_turn and node.candidate_moves and str(node.candidate_moves[0].get("move", "")).upper() == gtp),
            "candidate": candidate,
        }

    def _rpc_coach_explain_move(self, params):
        """Facts for explaining an already played move from the position before it."""
        from katrain.core.coach_evidence import build_evidence_pack
        from katrain.core.coach_tactics import analyze_move
        from katrain.core.coach_terms import region_of, region_text, shape_gloss, shape_text
        from katrain.server.protocol import get_node_id

        node = self._node_by_id(params.get("node_id"))
        if node is None or node.parent is None or node.move is None or node.move.coords is None:
            return {"error": "no-played-move"}
        parent = node.parent
        lang = str(params.get("lang", "zh"))
        x, y = node.move.coords
        szx, szy = self.game.board_size
        try:
            board, chains, _ = self.game.position_at(parent)
        except Exception:
            board, chains = self.game.board, self.game.chains
        info = analyze_move(board, chains, szx, szy, (x, y), node.move.player)
        area, quadrant = region_of(x, y, szx, szy)
        shape = info["shape"]
        candidates = parent.candidate_moves if parent.analysis_exists else []
        played_gtp = node.move.gtp().upper()
        played_candidate = next(
            (c for c in candidates if str(c.get("move", "")).upper() == played_gtp), None
        )
        best = candidates[0] if candidates else None
        best_gtp = str(best.get("move", "")).upper() if best else None

        def as_num(value, digits=1):
            if value is None:
                return None
            try:
                return round(float(value), digits)
            except (TypeError, ValueError):
                return None

        explanation = {
            "ok": True,
            "node_id": get_node_id(node),
            "parent_id": get_node_id(parent),
            "move": played_gtp,
            "player": node.move.player,
            "move_number": node.depth,
            "shape": shape,
            "shape_text": shape_text(shape, lang),
            "shape_gloss": shape_gloss(shape, lang),
            "region_text": region_text(area, quadrant, lang),
            "liberties_before": info["liberties_before"],
            "liberties_after": info["liberties_after"],
            "captures": info["captures"],
            "points_lost": as_num(node.points_lost, 2),
            "is_engine_best": bool(best_gtp and best_gtp == played_gtp),
            "best_move_before": best_gtp,
            "best_line_before": list((best.get("pv") or [])[:6]) if best else [],
            "line": list((played_candidate or {}).get("pv") or [])[:6] if played_candidate else [],
            "candidate": {
                "points_lost": as_num((played_candidate or {}).get("pointsLost"), 2),
                "winrate": as_num(float((played_candidate or {}).get("winrate") or 0) * 100, 1),
                "score_lead": as_num((played_candidate or {}).get("scoreLead"), 2),
                "visits": int((played_candidate or {}).get("visits") or 0),
            } if played_candidate else None,
        }
        evidence = build_evidence_pack(
            self,
            node=parent,
            lang=lang,
            max_chars=int(params.get("max_chars") or self.config("coach/max_chars", 180)),
            mode="instant",
            student_color=params.get("student_color"),
        )
        return {"evidence": evidence, "explanation": explanation}

    def _rpc_coach_virtual_line(self, params):
        """Analyse 'current position + a speculative move' and return the refutation chain."""
        node = self._node_by_id(params.get("node_id"))
        if node is None or self.engine is None:
            return {"error": "node-not-found"}
        gtp = (params.get("move") or "").strip()
        plies = max(1, min(10, int(params.get("plies", 4))))
        timeout = max(1.0, min(15.0, float(params.get("timeout", 4.0))))
        visits = max(10, min(400, int(params.get("visits", 60))))

        req_player = str(params.get("player") or "").strip().upper()
        player = req_player if req_player in ("B", "W") else node.next_player
        try:
            move = Move.from_gtp(gtp, player=player) if gtp.lower() != "pass" else Move(None, player=player)
        except Exception:
            return {"error": "illegal-move", "detail": f"cannot parse {gtp!r}"}
        szx, szy = self.game.board_size
        if move.coords is not None:
            x, y = move.coords
            if not (0 <= x < szx and 0 <= y < szy):
                return {"error": "illegal-move", "detail": "out of board"}
            if node is self.game.current_node and self.game.board[y][x] != -1:
                return {"error": "illegal-move", "detail": "occupied"}

        # Fast-path: if `node` already has a well-analyzed candidate for this exact move
        # (e.g. from Recommended Moves), reuse its PV & evaluation directly for 100% consistency.
        if player == node.next_player and node.analysis_exists:
            target_gtp = move.gtp().upper()
            for cand in node.candidate_moves or []:
                if str(cand.get("move") or "").upper() != target_gtp:
                    continue
                c_visits = int(cand.get("visits") or 0)
                c_pv = [str(m) for m in (cand.get("pv") or []) if m]
                if c_visits >= max(40, visits // 2) and len(c_pv) >= 2:
                    reply_pv = c_pv[1 : 1 + plies] if c_pv[0].upper() == target_gtp else c_pv[:plies]
                    wr_b = cand.get("winrate")
                    return {
                        "ok": True,
                        "move": move.gtp(),
                        "player": player,
                        "refutation_pv": reply_pv,
                        "reply": reply_pv[0] if reply_pv else None,
                        "winrate_black": wr_b,
                        "winrate_to_move": (wr_b if player == "B" else 1 - wr_b) if wr_b is not None else None,
                        "score_after": cand.get("scoreLead"),
                        "visits": c_visits,
                    }
                break

        from katrain.core.game_node import GameNode

        virtual = GameNode(properties={move.player: [move.sgf((szx, szy))]})
        virtual.parent = node  # detached: not appended to node.children

        done = threading.Event()
        holder = {}

        def callback(analysis, partial_result=False):
            if partial_result:
                return
            holder["analysis"] = analysis
            done.set()

        def on_error(err):
            holder["error"] = err
            done.set()

        self.engine.request_analysis(
            virtual,
            callback,
            error_callback=on_error,
            visits=visits,
            analyze_fast=True,
            priority=40,
            time_limit=False,
            include_policy=False,
            ownership=False,
        )
        finished = done.wait(timeout)
        if not finished:
            try:
                self.engine.terminate_queries(virtual)
            except Exception:
                pass
            return {"error": "timeout"}

        if "error" in holder:
            err = holder["error"]
            text = err.get("error") if isinstance(err, dict) else str(err)
            return {"error": "illegal-move" if "Illegal" in str(text) else "engine-error", "detail": str(text)[:200]}

        analysis = holder.get("analysis") or {}
        infos = analysis.get("moveInfos") or []
        top = infos[0] if infos else {}
        pv = (top.get("pv") or [])[:plies]
        root = analysis.get("rootInfo") or {}
        wr = root.get("winrate")
        return {
            "ok": True,
            "move": move.gtp(),
            "player": player,
            "refutation_pv": pv,
            "reply": pv[0] if pv else None,
            "winrate_black": wr,
            "winrate_to_move": (wr if player == "B" else 1 - wr) if wr is not None else None,
            "score_after": root.get("scoreLead"),
            "visits": root.get("visits"),
        }

    def _rpc_coach_demo_steps(self, params):
        """Steps for the read-only demo player: the speculative move + refutation PV."""
        node = self._node_by_id(params.get("node_id"))
        if node is None or self.engine is None:
            return {"error": "node-not-found"}
        move = (params.get("move") or "").strip()
        if not move:
            candidates = node.candidate_moves if node.analysis_exists else []
            move = candidates[0]["move"] if candidates else ""
        if not move:
            return {"error": "no-move"}

        plies = max(1, min(8, int(params.get("plies", 6))))
        line = self._rpc_coach_virtual_line({**params, "move": move, "plies": plies})
        if line.get("error"):
            return line

        req_player = str(params.get("player") or "").strip().upper()
        player = req_player if req_player in ("B", "W") else node.next_player
        steps = _demo_steps_from_line(line, player)
        return {
            "ok": True,
            "move": line["move"],
            "steps": steps,
            "winrate_to_move": line.get("winrate_to_move"),
            "score_after": line.get("score_after"),
            "visits": line.get("visits"),
        }

    # ------------------------------------------------------------ memory (P5)
    def _rpc_coach_profile_get(self, params):
        from katrain.server import coach_profile

        raw_bs = params.get("board_size")
        board_size = int(raw_bs) if raw_bs not in (None, "", "all") else None
        return {"profile": coach_profile.compute_profile(board_size=board_size)}

    def _rpc_coach_achievements_get(self, _params):
        from katrain.server import achievements, game_history

        hist = game_history.list_games(limit=500)
        games = hist.get("games", []) if isinstance(hist, dict) else (hist or [])
        active_gid = getattr(self.game, "game_id", None) if self.game is not None else None
        return {"achievements": achievements.get_achievements_summary(games, active_game_id=active_gid)}

    def _rpc_coach_achievement_record(self, params):
        from katrain.server import achievements

        raw_bs = params.get("board_size")
        board_size = int(raw_bs) if raw_bs not in (None, "") else None
        raw_mn = params.get("move_number")
        move_number = int(raw_mn) if raw_mn not in (None, "") else None
        raw_sg = params.get("score_gap")
        raw_wg = params.get("wr_gap")
        return achievements.record_move_feedback(
            tier=params.get("tier"),
            streak=int(params.get("streak") or 0),
            game_id=params.get("game_id"),
            move_number=move_number,
            gtp=params.get("gtp"),
            board_size=board_size,
            player=params.get("player"),
            score_gap=float(raw_sg) if raw_sg not in (None, "") else None,
            wr_gap=float(raw_wg) if raw_wg not in (None, "") else None,
        )

    def _rpc_coach_record_event(self, params):
        from katrain.core.coach_evidence import _chain_liberties
        from katrain.server import coach_profile

        node = self._node_by_id(params.get("node_id"))
        if node is None:
            return {"error": "node-not-found"}
        if node.depth <= 0 or node.move is None:
            return {"skipped": "root-node"}
        if node.points_lost is None or float(node.points_lost) < coach_profile.MIN_MISTAKE_POINTS_LOST:
            return {"skipped": "not-a-mistake"}

        # In Human-vs-AI games, only log the human student's mistakes.
        b_ai = self.players_info["B"].ai
        w_ai = self.players_info["W"].ai
        if b_ai != w_ai and node.player in self.players_info and self.players_info[node.player].ai:
            return {"skipped": "ai-move"}

        # The student's best move lives on `parent` (position BEFORE `node` was played).
        parent = node.parent
        candidates = (
            parent.candidate_moves
            if (parent is not None and parent.analysis_exists and parent.candidate_moves)
            else []
        )
        best = candidates[0]["move"] if candidates else None
        atari = params.get("atari_size")
        liberties = params.get("liberties")
        played_gtp = params.get("played") or _gtp_or_pass(node.move)
        if atari is None or liberties is None:
            chain_id = -1
            if node.move is not None and node.move.coords is not None:
                chain_id = self.game.board[node.move.coords[1]][node.move.coords[0]]
            if chain_id >= 0:
                liberties = len(_chain_liberties(self.game, chain_id))

        prev_gtp = (
            _gtp_or_pass(parent.move)
            if (parent is not None and parent.move is not None and not parent.move.is_pass)
            else None
        )
        event = {
            "game_id": params.get("game_id") or self.game.game_id,
            "move_number": node.depth,
            "player": node.player,
            "points_lost": round(float(node.points_lost), 1),
            "stage": params.get("stage") or _stage_for(node.depth, self.game.board_size),
            "played": played_gtp,
            "best": best,
            "dist_to_prev": coach_profile._chebyshev_gtp(played_gtp, prev_gtp),
            "dist_to_best": coach_profile._chebyshev_gtp(played_gtp, best),
            "atari_size": atari or 0,
            "liberties": liberties,
            "board_size": int(self.game.board_size[0]),
            "node_id": params.get("node_id"),
        }
        saved = coach_profile.record_event(event)
        if saved is None:
            return {"skipped": "invalid-event"}
        return {"event": saved}

    def _rpc_coach_generate_problems(self, params):
        from katrain.server import coach_profile

        node = self._node_by_id(params.get("node_id"))
        if node is None:
            return {"error": "node-not-found"}
        limit = max(1, min(20, int(params.get("limit", 5))))
        min_loss = float(params.get("min_points_lost", 3.0))
        b_ai = self.players_info["B"].ai
        w_ai = self.players_info["W"].ai
        human_only = b_ai != w_ai

        if params.get("from_game", True):
            sources = []
            stack = [self.game.root] if self.game.root else []
            while stack:
                current = stack.pop()
                is_ai_move = (
                    human_only
                    and current.player in self.players_info
                    and self.players_info[current.player].ai
                )
                if (
                    current.depth > 0
                    and not is_ai_move
                    and current.analysis_exists
                    and current.points_lost is not None
                    and current.points_lost >= min_loss
                ):
                    sources.append(current)
                stack.extend(current.children)
        else:
            sources = [node] if (node.depth > 0 and node.points_lost is not None and node.points_lost >= min_loss) else []

        from katrain.core.coach_evidence import gtp_to_coords

        sources.sort(key=lambda n: -(n.points_lost or 0))
        generated = []
        szx, szy = self.game.board_size
        for source in sources[:limit]:
            parent = source.parent
            # The student's best move lives on `parent` (position BEFORE `source` was played).
            candidates = (
                parent.candidate_moves
                if (parent is not None and parent.analysis_exists and parent.candidate_moves)
                else (source.candidate_moves if source.analysis_exists else [])
            )
            if not candidates:
                continue
            best_move = candidates[0]["move"]
            pv = list(candidates[0].get("pv") or [])[:6]
            alternatives = [
                c["move"]
                for c in candidates[1:4]
                if c.get("move") and float(c.get("pointsLost") or 0.0) <= 2.0
            ]

            anchor_pts = []
            if source.move is not None and source.move.coords is not None:
                anchor_pts.append(source.move.coords)
            best_coords = gtp_to_coords(best_move) if best_move else None
            if best_coords is not None:
                anchor_pts.append(best_coords)

            region = None
            if anchor_pts:
                xs = [p[0] for p in anchor_pts]
                ys = [p[1] for p in anchor_pts]
                xmin = max(0, min(xs) - 3)
                xmax = min(szx - 1, max(xs) + 3)
                ymin = max(0, min(ys) - 3)
                ymax = min(szy - 1, max(ys) + 3)
                if xmin <= 2:
                    xmin = 0
                if xmax >= szx - 3:
                    xmax = szx - 1
                if ymin <= 2:
                    ymin = 0
                if ymax >= szy - 3:
                    ymax = szy - 1
                region = [xmin, xmax, ymin, ymax]

            # Capture stones BEFORE `source` was played so the student sees the exact decision board.
            pos_node = parent if parent is not None else source
            try:
                _, chains_at_node, _ = self.game.position_at(pos_node)
                stones = _stones_from_chains(chains_at_node, None)
            except Exception:
                stones = _stones_in_region(self.game, None)

            generated.append(
                coach_profile.make_problem(
                    game_id=self.game.game_id,
                    move_number=source.depth,
                    player=source.player,
                    points_lost=source.points_lost or 0.0,
                    region=region,
                    best=best_move,
                    played=_gtp_or_pass(source.move),
                    pv=pv,
                    alternatives=alternatives,
                    stones=stones,
                    board_size=list(self.game.board_size),
                    komi=float(self.game.komi),
                )
            )

        existing = coach_profile.load_problems()
        known = {p["id"] for p in existing}
        merged = existing + [p for p in generated if p["id"] not in known]
        coach_profile.save_problems(merged)
        if generated:
            self._auto_save_history(force=True)
        return {"problems": generated, "total": len(merged)}

    def _rpc_coach_problems_list(self, params):
        from katrain.server import coach_profile

        all_problems = coach_profile.load_problems()
        limit = int(params.get("limit", 20))
        if params.get("due_only", True):
            problems = coach_profile.due_problems(limit)
        else:
            problems = all_problems[:limit]
        return {
            "problems": problems,
            "total": len(all_problems),
            "due_total": coach_profile.count_due_problems(),
            "current_game_id": self.game.game_id,
        }

    def _rpc_coach_review_problem(self, params):
        from katrain.server import coach_profile

        updated = coach_profile.review_problem(params.get("id"), int(params.get("quality", 3)))
        if updated is None:
            return {"error": "problem-not-found"}
        return {"problem": updated, "due": len(coach_profile.due_problems())}

    def _rpc_coach_delete_problem(self, params):
        from katrain.server import coach_profile

        removed = coach_profile.delete_problem(str(params.get("id") or ""))
        return {"ok": removed, "total": len(coach_profile.load_problems())}

    def _rpc_coach_problem_load_to_board(self, params):
        from katrain.server import coach_profile, game_history

        pid = str(params.get("id") or "")
        problem = next((p for p in coach_profile.load_problems() if p.get("id") == pid), None)
        if problem is None:
            return {"error": "problem-not-found"}

        game_id = str(problem.get("game_id") or "")
        move_number = max(1, int(problem.get("move_number") or 1))
        target_depth = max(0, move_number - 1)

        # Path A: Restore full historical game archive and seek to the exact decision node.
        if game_id and game_history.get_game_sgf_path(game_id):
            loaded = self._rpc_history_load({"game_id": game_id, "mode": "play", "rewind": True})
            if loaded.get("ok"):
                if target_depth > 0:
                    self.game.redo(target_depth)
                self._suppress_ai_auto_move_node_id = None
                self._do_update_state(redraw_board=True)
                return {
                    "ok": True,
                    "source": "history",
                    "game_id": game_id,
                    "move_number": self.game.current_node.depth,
                }

        # Path B: Fallback for older problems without a history SGF — reconstruct from stones snapshot.
        bs = problem.get("board_size") or [19, 19]
        szx, szy = int(bs[0]), int(bs[1] if len(bs) > 1 else bs[0])
        komi = float(problem.get("komi", 6.5))
        player = str(problem.get("player") or "B")
        if player not in ("B", "W"):
            player = "B"
        sz_prop = str(szx) if szx == szy else f"{szx}:{szy}"

        def _sgf_coord(x: int, y: int) -> str:
            return chr(ord("a") + x) + chr(ord("a") + (szy - 1 - y))

        ab = [_sgf_coord(int(s["x"]), int(s["y"])) for s in (problem.get("stones") or []) if s.get("player") == "B"]
        aw = [_sgf_coord(int(s["x"]), int(s["y"])) for s in (problem.get("stones") or []) if s.get("player") == "W"]
        parts = [f"GM[1]FF[4]SZ[{sz_prop}]KM[{komi}]PL[{player}]"]
        if ab:
            parts.append("AB" + "".join(f"[{c}]" for c in ab))
        if aw:
            parts.append("AW" + "".join(f"[{c}]" for c in aw))
        sgf_text = f"(;{''.join(parts)})"
        move_tree = KaTrainSGF.parse_sgf(sgf_text)
        self._do_new_game(move_tree=move_tree, analyze_fast=True)
        # Ensure the student side to move is human so they can immediately play on the board.
        if self.players_info[player].ai:
            self.update_player(player, player_type=PLAYER_HUMAN, player_subtype=PLAYING_NORMAL)
        self._suppress_ai_auto_move_node_id = None
        self._do_update_state(redraw_board=True)
        return {"ok": True, "source": "snapshot", "move_number": 0}

    def _rpc_coach_battle_report(self, params):
        from katrain.server import coach_profile

        game_id = params.get("game_id") or self.game.game_id
        events = [e for e in coach_profile.read_events() if e.get("game_id") == game_id]
        return {"report": coach_profile.battle_report(events, params.get("player") or "B"), "game_id": game_id}

    def _rpc_backup_export(self, params):
        from katrain.server import archive_backup

        try:
            self._auto_save_history()
        except Exception:
            pass
        target_path = str(params.get("path") or "").strip() or None
        return archive_backup.export_backup_zip(target_path=target_path)

    def _rpc_backup_import(self, params):
        import base64
        from katrain.server import archive_backup

        mode = str(params.get("mode") or "merge").strip().lower()
        source_path = str(params.get("path") or "").strip() or None
        raw_b64 = params.get("base64")
        raw_bytes = None
        if raw_b64:
            try:
                raw_bytes = base64.b64decode(raw_b64)
            except Exception:
                return {"ok": False, "error": "invalid-base64"}
        return archive_backup.import_backup_zip(source_path=source_path, raw_bytes=raw_bytes, mode=mode)

    def _rpc_score_breakdown(self, params):
        """Return a beginner-friendly territory + dead stones + komi breakdown for the current position."""
        node = self._node_by_id(params.get("node_id")) or self.game.current_node
        if node is None:
            return {"ok": False, "error": "no-node"}
        ownership = getattr(node, "ownership", None)
        szx, szy = self.game.board_size
        if not ownership or len(ownership) < szx * szy:
            return {"ok": False, "error": "no-ownership"}

        # Map board stones at `node`
        stone_map = {}
        try:
            _, chains_at, _ = self.game.position_at(node)
            for chain in chains_at:
                for st in chain:
                    if st.coords is not None:
                        stone_map[(st.coords[0], st.coords[1])] = st.player
        except Exception:
            for st in self.game.stones:
                if st.coords is not None:
                    stone_map[(st.coords[0], st.coords[1])] = st.player

        black_territory_pts = []
        white_territory_pts = []
        dead_white_pts = []
        dead_black_pts = []
        dame = 0
        alive_black = 0
        alive_white = 0

        for y in range(szy):
            for x in range(szx):
                val = float(ownership[(szy - 1 - y) * szx + x])
                st = stone_map.get((x, y))
                if st is None:
                    if val >= 0.45:
                        black_territory_pts.append([x, y])
                    elif val <= -0.45:
                        white_territory_pts.append([x, y])
                    else:
                        dame += 1
                elif st == "B":
                    if val <= -0.45:
                        dead_black_pts.append([x, y])
                    else:
                        alive_black += 1
                elif st == "W":
                    if val >= 0.45:
                        dead_white_pts.append([x, y])
                    else:
                        alive_white += 1

        black_territory = len(black_territory_pts)
        white_territory = len(white_territory_pts)
        dead_white = len(dead_white_pts)
        dead_black = len(dead_black_pts)

        komi = float(self.game.komi)
        black_captures = int(self.game.prisoner_count.get("W", 0))
        white_captures = int(self.game.prisoner_count.get("B", 0))
        rules = str(self.game.rules or "japanese").lower()
        is_area = any(k in rules for k in ("chinese", "tromp", "aga", "nz", "area"))

        if is_area:
            black_total = round(alive_black + black_territory, 1)
            white_total = round(alive_white + white_territory + komi, 1)
        else:
            # Under territory (Japanese) rules, each dead opponent stone on board counts 2 pts
            # (1 prisoner + 1 territory point underneath).
            black_total = round(black_territory + black_captures + 2 * dead_white, 1)
            white_total = round(white_territory + white_captures + 2 * dead_black + komi, 1)

        diff = round(black_total - white_total, 1)
        engine_score = round(float(node.score), 1) if node.score is not None else diff

        return {
            "ok": True,
            "rules": "area" if is_area else "territory",
            "komi": komi,
            "black_territory": black_territory,
            "white_territory": white_territory,
            "black_captures": black_captures,
            "white_captures": white_captures,
            "dead_white": dead_white,
            "dead_black": dead_black,
            "alive_black": alive_black,
            "alive_white": alive_white,
            "dame": dame,
            "black_total": black_total,
            "white_total": white_total,
            "diff": diff,
            "engine_score": engine_score,
            "end_result": self.game.end_result,
            "black_territory_pts": black_territory_pts,
            "white_territory_pts": white_territory_pts,
            "dead_white_pts": dead_white_pts,
            "dead_black_pts": dead_black_pts,
        }



    # ------------------------------------------------------------ puzzle bank
    def _rpc_puzzle_catalog(self, params):
        from katrain.server import puzzle_bank

        return puzzle_bank.get_catalog()

    def _rpc_puzzle_list(self, params):
        from katrain.server import puzzle_bank

        return puzzle_bank.list_puzzles(
            pack=params.get("pack"),
            intent=params.get("intent"),
            unit=params.get("unit"),
            status=str(params.get("status") or "all"),
            limit=int(params.get("limit") or 200),
        )

    def _rpc_puzzle_record(self, params):
        from katrain.server import puzzle_bank

        puzzle_id = str(params.get("puzzle_id") or "").strip()
        if not puzzle_id:
            return {"error": "missing-puzzle-id"}
        return puzzle_bank.record_result(
            puzzle_id=puzzle_id,
            solved=bool(params.get("solved", False)),
            pack=params.get("pack"),
        )

    def _rpc_puzzle_refute(self, params):
        """Run concurrent local KataGo analysis on a puzzle position + user's move vs best move."""
        if self.engine is None:
            return {"error": "engine-unavailable"}
        size = max(5, min(19, int(params.get("board_size") or 9)))
        stones = params.get("stones") or []
        to_play = "W" if str(params.get("to_play") or "B").upper() == "W" else "B"
        gtp = str(params.get("move") or "").strip()
        best_gtp = str(params.get("best_move") or "").strip()
        region = params.get("region")
        plies = max(1, min(6, int(params.get("plies") or 4)))
        visits = max(30, min(240, int(params.get("visits") or 90)))
        timeout = max(3.0, min(25.0, float(params.get("timeout") or 15.0)))

        try:
            user_move = Move.from_gtp(gtp, player=to_play)
        except Exception:
            return {"error": "illegal-move"}

        from katrain.core.game_node import GameNode

        ab = []
        aw = []
        xs = []
        ys = []
        for s in stones:
            if isinstance(s, dict):
                sx, sy, sp = int(s["x"]), int(s["y"]), str(s["player"]).upper()
            else:
                sx, sy, sp = int(s[0]), int(s[1]), str(s[2]).upper()
            if not (0 <= sx < size and 0 <= sy < size):
                continue
            xs.append(sx)
            ys.append(sy)
            sgf_coord = Move((sx, sy)).sgf((size, size))
            if sp == "B":
                ab.append(sgf_coord)
            else:
                aw.append(sgf_coord)

        if user_move.coords is not None:
            xs.append(user_move.coords[0])
            ys.append(user_move.coords[1])

        # Compute local ROI even for 9x9/13x13 so KataGo focuses strictly on the local fight.
        eff_region = None
        if isinstance(region, list) and len(region) == 4:
            eff_region = [int(v) for v in region]
        elif xs and ys:
            x0, x1 = max(0, min(xs) - 2), min(size - 1, max(xs) + 2)
            y0, y1 = max(0, min(ys) - 2), min(size - 1, max(ys) + 2)
            if not (x0 == 0 and x1 == size - 1 and y0 == 0 and y1 == size - 1):
                eff_region = [x0, x1, y0, y1]

        # For sparse local puzzles on 13x13 / 19x19 boards, wrap the temporary KataGo query
        # in a balanced tsumego frame so empty-board moyo noise never masks local life-and-death loss.
        ab_user = list(ab)
        aw_user = list(aw)
        ab_best = list(ab)
        aw_best = list(aw)
        if size >= 13 and len(xs) > 0 and len(xs) < int(size * size * 0.35):
            try:
                from katrain.core.tsumego_frame import katrain_sgf_from_ijs, tsumego_frame

                bw_board = [["-"] * size for _ in range(size)]
                for s in stones:
                    if isinstance(s, dict):
                        sx, sy, sp = int(s["x"]), int(s["y"]), str(s["player"]).upper()
                    else:
                        sx, sy, sp = int(s[0]), int(s[1]), str(s[2]).upper()
                    if 0 <= sx < size and 0 <= sy < size and sp in ("B", "W"):
                        bw_board[sy][sx] = sp
                f_blacks, f_whites, _ = tsumego_frame(bw_board, 0.5, to_play == "B", False, 3)

                blocked_user = set()
                blocked_opp = set()
                if user_move.coords is not None:
                    ux, uy = user_move.coords
                    blocked_user.add((uy, ux))
                    # Ensure a user click deep inside the opposite-color frame never becomes a 0-liberty suicide.
                    for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                        nx, ny = ux + dx, uy + dy
                        if 0 <= nx < size and 0 <= ny < size:
                            blocked_opp.add((ny, nx))
                fb_u = [
                    (i, j)
                    for i, j in f_blacks
                    if (i, j) not in blocked_user and (to_play == "B" or (i, j) not in blocked_opp)
                ]
                fw_u = [
                    (i, j)
                    for i, j in f_whites
                    if (i, j) not in blocked_user and (to_play == "W" or (i, j) not in blocked_opp)
                ]
                ab_user = ab_user + katrain_sgf_from_ijs(fb_u, size, size, "B")
                aw_user = aw_user + katrain_sgf_from_ijs(fw_u, size, size, "W")

                blocked_best = set()
                if best_gtp:
                    try:
                        bm = Move.from_gtp(best_gtp, player=to_play)
                        if bm.coords is not None:
                            blocked_best.add((bm.coords[1], bm.coords[0]))
                    except Exception:
                        pass
                fb_b = [(i, j) for i, j in f_blacks if (i, j) not in blocked_best]
                fw_b = [(i, j) for i, j in f_whites if (i, j) not in blocked_best]
                ab_best = ab_best + katrain_sgf_from_ijs(fb_b, size, size, "B")
                aw_best = aw_best + katrain_sgf_from_ijs(fw_b, size, size, "W")
            except Exception:
                pass

        def make_root(cur_ab: List[str], cur_aw: List[str]) -> GameNode:
            p_map: Dict[str, Any] = {"SZ": size, "KM": 0.5, "PL": to_play}
            if cur_ab:
                p_map["AB"] = cur_ab
            if cur_aw:
                p_map["AW"] = cur_aw
            return GameNode(properties=p_map)

        root_user = make_root(ab_user, aw_user)
        root_best = make_root(ab_best, aw_best)

        def submit(root_node: GameNode, move_obj: Move):
            node = GameNode(properties={move_obj.player: [move_obj.sgf((size, size))]})
            node.parent = root_node
            done = threading.Event()
            holder: Dict[str, Any] = {}

            def cb(analysis, partial_result=False):
                if partial_result:
                    return
                holder["analysis"] = analysis
                done.set()

            def on_err(err):
                holder["error"] = err
                done.set()

            self.engine.request_analysis(
                node,
                cb,
                error_callback=on_err,
                visits=visits,
                analyze_fast=True,
                region_of_interest=eff_region,
                priority=50,
                time_limit=False,
                include_policy=False,
                ownership=False,
            )
            return node, done, holder

        def collect(node, done, holder):
            if not done.wait(timeout):
                try:
                    self.engine.terminate_queries(node)
                except Exception:
                    pass
                return None, "timeout"
            if "error" in holder:
                return None, str(holder["error"])[:160]
            return holder.get("analysis") or {}, None

        # Cache best-move baseline per puzzle position so repeated clicks only run 1 KataGo query.
        best_cache: Dict[Any, Any] = getattr(self, "_puzzle_best_cache", None)
        if best_cache is None:
            best_cache = {}
            self._puzzle_best_cache = best_cache
        cache_key = (
            size,
            tuple(sorted(ab)),
            tuple(sorted(aw)),
            to_play,
            best_gtp.upper(),
            tuple(eff_region) if eff_region is not None else None,
        )
        cached_best = best_cache.get(cache_key) if (best_gtp and best_gtp.upper() != gtp.upper()) else None

        # Launch user query (and uncached best query concurrently).
        u_job = submit(root_user, user_move)
        b_job = None
        if cached_best is None and best_gtp and best_gtp.upper() != gtp.upper():
            try:
                b_job = submit(root_best, Move.from_gtp(best_gtp, player=to_play))
            except Exception:
                b_job = None

        user_res, err = collect(*u_job)
        best_res, best_err = collect(*b_job) if b_job is not None else (None, None)

        if err or not user_res:
            return {"error": err or "engine-error"}

        infos = user_res.get("moveInfos") or []
        top = infos[0] if infos else {}
        raw_pv = list(top.get("pv") or [])

        # Filter out tenuki moves outside the local region (padded by 1) so punishment stays local.
        pv: List[str] = []
        for mv in raw_pv:
            if len(pv) >= plies:
                break
            if not mv or mv.lower() == "pass":
                break
            if eff_region is not None:
                try:
                    m_obj = Move.from_gtp(mv, player=to_play)
                    if m_obj.coords is not None:
                        mx, my = m_obj.coords
                        if not (eff_region[0] - 1 <= mx <= eff_region[1] + 1 and eff_region[2] - 1 <= my <= eff_region[3] + 1):
                            break
                except Exception:
                    break
            pv.append(mv)

        u_root = user_res.get("rootInfo") or {}
        u_score = float(u_root.get("scoreLead") or 0.0)
        u_wr = float(u_root.get("winrate") or 0.5)
        u_score_to_move = u_score if to_play == "B" else -u_score
        u_wr_to_move = u_wr if to_play == "B" else 1.0 - u_wr

        alternative_ok = False
        score_diff = None
        wr_diff = None
        if cached_best is not None:
            b_score_to_move, b_wr_to_move = cached_best
            score_diff = round(b_score_to_move - u_score_to_move, 1)
            wr_diff = round(b_wr_to_move - u_wr_to_move, 3)
        elif not best_err and best_res:
            b_root = best_res.get("rootInfo") or {}
            b_score = float(b_root.get("scoreLead") or 0.0)
            b_wr = float(b_root.get("winrate") or 0.5)
            b_score_to_move = b_score if to_play == "B" else -b_score
            b_wr_to_move = b_wr if to_play == "B" else 1.0 - b_wr
            if len(best_cache) >= 64:
                best_cache.pop(next(iter(best_cache)))
            best_cache[cache_key] = (b_score_to_move, b_wr_to_move)
            score_diff = round(b_score_to_move - u_score_to_move, 1)
            wr_diff = round(b_wr_to_move - u_wr_to_move, 3)
        if score_diff is not None and wr_diff is not None and score_diff <= 1.5 and wr_diff <= 0.03:
            alternative_ok = True

        other = "W" if to_play == "B" else "B"
        steps = [
            {"index": idx, "move": mv, "player": other if idx % 2 == 0 else to_play}
            for idx, mv in enumerate(pv)
        ]

        return {
            "ok": True,
            "move": user_move.gtp(),
            "alternative_ok": alternative_ok,
            "score_diff": score_diff,
            "wr_diff": wr_diff,
            "steps": steps,
            "reply": pv[0] if pv else None,
        }

    def _rpc_puzzle_coach_evidence(self, params):
        """Compute instant pure-Python tactical evidence (groups, liberties, shapes, captures) for a puzzle."""
        from katrain.core import coach_tactics
        from katrain.core.coach_evidence import coords_to_gtp, gtp_to_coords
        from katrain.core.coach_terms import shape_gloss, shape_text

        size = max(5, min(19, int(params.get("board_size") or 9)))
        stones = params.get("stones") or []
        to_play = "W" if str(params.get("to_play") or "B").upper() == "W" else "B"
        lang = str(params.get("lang") or "cn")
        best_gtp = str(params.get("best_move") or "").strip()
        wrong_gtp = str(params.get("wrong_move") or "").strip()
        main_line = [str(m).strip().upper() for m in (params.get("main_line") or []) if m]
        refute_steps = params.get("refute_steps") or []
        marks = params.get("marks") or []

        # Build (board, chains) via BFS so coach_tactics can run directly.
        grid: List[List[Optional[str]]] = [[None] * size for _ in range(size)]
        for s in stones:
            if isinstance(s, dict):
                sx, sy, sp = int(s["x"]), int(s["y"]), str(s["player"]).upper()
            else:
                sx, sy, sp = int(s[0]), int(s[1]), str(s[2]).upper()
            if 0 <= sx < size and 0 <= sy < size and sp in ("B", "W"):
                grid[sy][sx] = sp

        board: List[List[int]] = [[-1] * size for _ in range(size)]
        chains: List[List[Move]] = []
        for y in range(size):
            for x in range(size):
                color = grid[y][x]
                if color is None or board[y][x] != -1:
                    continue
                cid = len(chains)
                chain: List[Move] = []
                stack = [(x, y)]
                board[y][x] = cid
                while stack:
                    cx, cy = stack.pop()
                    chain.append(Move((cx, cy), player=color))
                    for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < size and 0 <= ny < size and board[ny][nx] == -1 and grid[ny][nx] == color:
                            board[ny][nx] = cid
                            stack.append((nx, ny))
                chains.append(chain)

        allowed_coords = set(main_line)
        if best_gtp:
            allowed_coords.add(best_gtp.upper())
        if wrong_gtp:
            allowed_coords.add(wrong_gtp.upper())
        for st in refute_steps:
            mv = st.get("move") if isinstance(st, dict) else None
            if mv:
                allowed_coords.add(str(mv).upper())
        mark_gtps: List[str] = []
        for m in marks:
            if isinstance(m, (list, tuple)) and len(m) >= 2:
                g = coords_to_gtp(int(m[0]), int(m[1]))
                mark_gtps.append(g)
                allowed_coords.add(g)

        # Critical groups (liberties <= 3), including single stones in atari.
        groups_info = []
        for cid, chain in enumerate(chains):
            libs = coach_tactics.chain_liberties(board, chains, cid, size, size)
            if len(libs) <= 3:
                anchor_pt = chain[0].coords
                anchor = coords_to_gtp(*anchor_pt)
                lib_gtps = [coords_to_gtp(lx, ly) for lx, ly in sorted(libs)][:4]
                allowed_coords.add(anchor)
                allowed_coords.update(lib_gtps)
                groups_info.append(
                    {
                        "player": chain[0].player,
                        "anchor": anchor,
                        "size": len(chain),
                        "liberties": len(libs),
                        "liberty_points": lib_gtps,
                    }
                )
        groups_info.sort(key=lambda g: (g["liberties"], -g["size"]))
        groups_info = groups_info[:6]

        def describe_move(gtp: str) -> Optional[Dict[str, Any]]:
            if not gtp:
                return None
            pt = gtp_to_coords(gtp)
            if pt is None:
                return None
            info = coach_tactics.analyze_move(board, chains, size, size, pt, to_play)
            if not info.get("legal"):
                return None
            atari_gtps = [coords_to_gtp(ax, ay) for ax, ay in (info.get("atari_points") or [])][:4]
            allowed_coords.update(atari_gtps)
            return {
                "move": gtp.upper(),
                "shape": info.get("shape"),
                "shape_text": shape_text(info.get("shape", "other"), lang),
                "shape_gloss": shape_gloss(info.get("shape", "other"), lang),
                "captures": int(info.get("captures") or 0),
                "merges": int(info.get("merges") or 0),
                "liberties_after": info.get("liberties_after"),
                "puts_enemy_in_atari": atari_gtps,
            }

        return {
            "ok": True,
            "to_play": to_play,
            "board_size": size,
            "marked_points": mark_gtps,
            "critical_groups": groups_info,
            "best_tactics": describe_move(best_gtp),
            "wrong_tactics": describe_move(wrong_gtp),
            "allowed_coords": sorted(allowed_coords),
        }

    def _rpc_puzzle_load_to_board(self, params):
        """Load a puzzle position onto the main board as Human (to_play) vs Default AI with local ROI."""
        from katrain.core.constants import AI_DEFAULT, PLAYER_AI, PLAYER_HUMAN
        from katrain.core.game_node import GameNode
        from katrain.server import puzzle_bank

        size = max(5, min(19, int(params.get("board_size") or 9)))
        stones = params.get("stones") or []
        to_play = "W" if str(params.get("to_play") or "B").upper() == "W" else "B"
        opp = "B" if to_play == "W" else "W"
        title = str(params.get("title") or "Puzzle Practice")
        region = params.get("region")
        puzzle_id = str(params.get("puzzle_id") or "").strip()
        pack = params.get("pack")

        ab = []
        aw = []
        xs = []
        ys = []
        for s in stones:
            if isinstance(s, dict):
                sx, sy, sp = int(s["x"]), int(s["y"]), str(s["player"]).upper()
            else:
                sx, sy, sp = int(s[0]), int(s[1]), str(s[2]).upper()
            if not (0 <= sx < size and 0 <= sy < size):
                continue
            xs.append(sx)
            ys.append(sy)
            sgf_coord = Move((sx, sy)).sgf((size, size))
            if sp == "B":
                ab.append(sgf_coord)
            else:
                aw.append(sgf_coord)

        props = {"SZ": size, "KM": 0.5, "PL": to_play, "GN": title}
        if ab:
            props["AB"] = ab
        if aw:
            props["AW"] = aw
        root = GameNode(properties=props)

        self._do_new_game(move_tree=root, analyze_fast=False)
        # Configure players and force Play mode AFTER _do_new_game (which defaults move_tree to MODE_ANALYZE).
        self.update_player(to_play, player_type=PLAYER_HUMAN)
        self.update_player(opp, player_type=PLAYER_AI, player_subtype=AI_DEFAULT)
        self.play_analyze_mode = MODE_PLAY

        # Compute or apply local ROI so KataGo fights locally instead of tenuki-ing to empty corners.
        roi = None
        if isinstance(region, list) and len(region) == 4:
            roi = [int(v) for v in region]
        elif xs and ys:
            xmin = max(0, min(xs) - 2)
            xmax = min(size - 1, max(xs) + 2)
            ymin = max(0, min(ys) - 2)
            ymax = min(size - 1, max(ys) + 2)
            if xmin <= 2:
                xmin = 0
            if xmax >= size - 3:
                xmax = size - 1
            if ymin <= 2:
                ymin = 0
            if ymax >= size - 3:
                ymax = size - 1
            roi = [xmin, xmax, ymin, ymax]

        if roi and self.game:
            self.game.set_region_of_interest(roi)
            if self.game.region_of_interest and self.game.current_node:
                cn = self.game.current_node
                cn.analyze(self.game.engines[cn.next_player], region_of_interest=self.game.region_of_interest)

        if puzzle_id:
            try:
                puzzle_bank.set_resume_point(puzzle_id, pack=pack)
            except Exception:
                pass

        self._do_update_state(redraw_board=True)
        return {"ok": True, "region_of_interest": self.game.region_of_interest if self.game else None}


def _demo_steps_from_line(line, player):
    """Turn a virtual-line result into alternating demo steps (index/move/player).

    The engine sometimes echoes the analysed move as the first PV entry; that echo is dropped
    so the player never shows the same point twice in a row.
    """
    other = "W" if player == "B" else "B"
    steps = [{"index": 0, "move": line["move"], "player": player}]
    last = line["move"].upper()
    for gtp in line.get("refutation_pv") or []:
        if gtp.upper() == last:
            continue
        steps.append({"index": len(steps), "move": gtp, "player": other if len(steps) % 2 == 1 else player})
        last = gtp.upper()
    return steps


def _gtp_or_pass(move):
    from katrain.core.coach_evidence import coords_to_gtp

    if move is None:
        return None
    if move.coords is None:
        return "pass"
    return coords_to_gtp(*move.coords)


def _stage_for(depth, board_size):
    from katrain.core.coach_rules import game_stage

    return game_stage(depth, int(0.62 * board_size[0] * board_size[1]))


def _stones_from_chains(chains, region):
    stones = []
    for chain in chains:
        for stone in chain:
            if stone.coords is None:
                continue
            x, y = stone.coords
            if region and not (region[0] <= x <= region[1] and region[2] <= y <= region[3]):
                continue
            stones.append({"x": x, "y": y, "player": stone.player})
    return stones


def _stones_in_region(game, region):
    return _stones_from_chains(game.chains, region)
