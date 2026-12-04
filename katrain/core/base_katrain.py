import json
import os
import shutil
import sys

from katrain.core.ai import ai_rank_estimation
from katrain.core.constants import (
    AI_DEFAULT,
    AI_HUMAN,
    AI_RANK,
    CONFIG_MIN_VERSION,
    DATA_FOLDER,
    OUTPUT_DEBUG,
    OUTPUT_ERROR,
    OUTPUT_INFO,
    PLAYER_AI,
    PLAYER_HUMAN,
    PLAYING_NORMAL,
    PLAYING_TEACHING,
)
from katrain.core.utils import find_package_resource


_UNSET = object()


class Player:
    def __init__(self, player="B", player_type=PLAYER_HUMAN, player_subtype=PLAYING_NORMAL, periods_used=0, ai_strength=None):
        self.player = player
        self.sgf_rank = None
        self.calculated_rank = None
        self.strength_label = None
        self.name = ""
        self.ai_strength = ai_strength
        self.update(player_type, player_subtype, ai_strength=ai_strength if ai_strength is not None else _UNSET)
        self.periods_used = periods_used

    def update(self, player_type=PLAYER_HUMAN, player_subtype=PLAYING_NORMAL, ai_strength=_UNSET):
        self.player_type = player_type
        self.player_subtype = player_subtype
        if ai_strength is not _UNSET:
            self.ai_strength = ai_strength

    @property
    def ai(self):
        return self.player_type == PLAYER_AI

    @property
    def human(self):
        return self.player_type == PLAYER_HUMAN

    @property
    def being_taught(self):
        return self.player_type == PLAYER_HUMAN and self.player_subtype == PLAYING_TEACHING

    @property
    def strategy(self):
        return self.player_subtype if self.ai else AI_DEFAULT

    def __str__(self):
        return f"{self.player_type} ({self.player_subtype})"


def effective_ai_settings(katrain, player_info):
    """Return AI settings with the player's calibrated strength applied.

    ``ai_strength`` is stored per player so Black and White can use different
    ranks. The global ``ai/ai:p:rank`` config remains the fallback and the
    advanced-settings default.
    """
    mode = player_info.strategy
    settings = dict(katrain.config(f"ai/{mode}") or {})
    if mode == AI_RANK and player_info.ai_strength is not None:
        settings["kyu_rank"] = player_info.ai_strength
    elif mode == AI_HUMAN and player_info.ai_strength is not None:
        settings["human_kyu_rank"] = player_info.ai_strength
    return settings


def ai_strength_label(player_info):
    if not player_info.ai:
        return None
    if player_info.player_subtype == AI_DEFAULT:
        return "strongest"
    if player_info.player_subtype in (AI_RANK, AI_HUMAN) and player_info.calculated_rank is not None:
        from katrain.core.lang import rank_label

        return rank_label(player_info.calculated_rank)
    return None


def parse_version(s):
    parts = [int(p) for p in s.split(".")]
    while len(parts) < 3:
        parts.append(0)
    return parts


class _JsonConfigStore:
    """Drop-in replacement for Kivy JsonStore using Python's stdlib json."""

    def __init__(self, filename, indent=4):
        self.filename = filename
        self.indent = indent
        self._data = {}
        if os.path.exists(filename):
            with open(filename, "r", encoding="utf-8") as f:
                self._data = json.load(f)

    def get(self, key):
        return self._data[key]

    def put(self, key, **values):
        self._data[key] = values
        with open(self.filename, "w", encoding="utf-8") as f:
            json.dump(self._data, f, indent=self.indent)

    def __iter__(self):
        return iter(self._data.items())

    def keys(self):
        return self._data.keys()

    def items(self):
        return self._data.items()

    def __getitem__(self, key):
        return self._data[key]


class KaTrainBase:
    USER_CONFIG_FILE = os.path.expanduser(os.path.join(DATA_FOLDER, "config.json"))
    PACKAGE_CONFIG_FILE = "katrain/config.json"

    """Settings, logging, and players functionality, so other classes like bots who need a katrain instance can be used without a GUI"""

    def __init__(self, force_package_config=False, debug_level=None, **kwargs):
        self.debug_level = debug_level or 0
        self.game = None
        self._force_package_config = bool(force_package_config)

        self.logger = lambda message, level=OUTPUT_INFO: self.log(message, level)
        self.config_file = self._load_config(force_package_config=force_package_config)
        self.debug_level = self.config("general/debug_level", OUTPUT_INFO) if debug_level is None else debug_level

        self.players_info = {"B": Player("B"), "W": Player("W")}
        self.reset_players()

    def __call__(self, message, *args, **kwargs):
        # Headless fallback; GUI / Controller subclasses override this to route commands.
        self.log(f"Ignoring command {message}({args}, {kwargs}) in headless KaTrainBase", OUTPUT_DEBUG)

    def set_status(self, message, level=OUTPUT_INFO, check_level=True):
        controls = getattr(self, "controls", None)
        if controls is not None and hasattr(controls, "set_status"):
            controls.set_status(message, level, check_level=check_level)
        elif message:
            self.log(message, OUTPUT_INFO)

    def update_state(self, redraw_board=False):
        pass

    def update_move_tree(self, insert_node=None, redraw=True, update_insert_node=False):
        controls = getattr(self, "controls", None)
        if controls is not None and hasattr(controls, "move_tree"):
            if update_insert_node:
                controls.move_tree.insert_node = insert_node
            if redraw:
                controls.move_tree.redraw_tree_trigger()

    def log(self, message, level=OUTPUT_INFO):
        if level == OUTPUT_ERROR:
            print(f"ERROR: {message}")
        elif self.debug_level >= level:
            print(message)

    def _load_config(self, force_package_config):
        if len(sys.argv) > 1 and sys.argv[1].endswith("config.json"):
            config_file = os.path.abspath(sys.argv[1])
            self.log(f"Using command line config file {config_file}", OUTPUT_INFO)
        else:
            user_config_file = find_package_resource(self.USER_CONFIG_FILE)
            package_config_file = find_package_resource(self.PACKAGE_CONFIG_FILE)
            if force_package_config:
                config_file = package_config_file
            else:
                try:
                    if not os.path.exists(user_config_file):
                        self.log("User config does not exist, creating it", OUTPUT_DEBUG)
                        parent_dir = os.path.split(user_config_file)[0]
                        self.log(f"Creating parent directory if needed: {parent_dir}", OUTPUT_DEBUG)
                        os.makedirs(parent_dir, exist_ok=True)

                        self.log(
                            f"Copying package config {package_config_file} to user config {user_config_file}",
                            OUTPUT_DEBUG,
                        )
                        shutil.copyfile(package_config_file, user_config_file)
                        config_file = user_config_file
                        self.log(f"Copied package config to local file {config_file}", OUTPUT_INFO)
                    else:  # user file exists
                        try:
                            version_str = _JsonConfigStore(user_config_file).get("general")["version"]
                            version = parse_version(version_str)
                            self.log(f"Parsed version: {version}", OUTPUT_DEBUG)
                        except Exception as e:  # broken file etc
                            self.log(f"Failed to read version from user config: {e}", OUTPUT_DEBUG)
                            version_str = "0.0.0"
                            version = [0, 0, 0]
                        min_version = parse_version(CONFIG_MIN_VERSION)
                        if version < min_version:
                            backup = f"{user_config_file}.{version_str}.backup"
                            shutil.copyfile(user_config_file, backup)
                            shutil.copyfile(package_config_file, user_config_file)
                            self.log(
                                f"Copied package config file to {user_config_file} as user file is outdated or broken ({version}<{min_version}). Old version stored as {backup}",
                                OUTPUT_INFO,
                            )
                        config_file = user_config_file
                        self.log(f"Using user config file {config_file}", OUTPUT_INFO)
                except Exception as e:
                    config_file = package_config_file
                    self.log(
                        f"Using package config file {config_file} (exception {e} occurred when finding or creating user config)",
                        OUTPUT_INFO,
                    )
        try:
            self._config_store = _JsonConfigStore(config_file, indent=4)
        except Exception as e:
            self.log(f"Failed to load config {config_file}: {e}", OUTPUT_ERROR)
            sys.exit(1)
        self._config = dict(self._config_store)
        self._llm_config_file = None
        try:
            from katrain.core.llm_config import apply_llm_config

            self._llm_config_file = apply_llm_config(self._config)
            if self._llm_config_file:
                self.log(f"Applied LLM settings from {self._llm_config_file}", OUTPUT_INFO)
        except Exception as e:  # never block startup on an optional file
            self.log(f"Ignored broken llm.config: {e}", OUTPUT_ERROR)
        return config_file

    def save_config(self, key=None):
        if self._force_package_config:
            return
        if key is None:
            for k, v in self._config.items():
                self._config_store.put(k, **v)
        else:
            self._config_store.put(key, **self._config[key])

    def config(self, setting, default=None):
        try:
            if "/" in setting:
                cat, key = setting.split("/")
                return self._config.get(cat, {}).get(key, default)
            else:
                return self._config.get(setting, default)
        except KeyError:
            self.log(f"Missing configuration option {setting}", OUTPUT_ERROR)

    def update_player(self, bw, **kwargs):
        self.players_info[bw].update(**kwargs)
        self.update_calculated_ranks()

    def update_calculated_ranks(self):
        for bw, player_info in self.players_info.items():
            if player_info.player_type == PLAYER_AI:
                settings = effective_ai_settings(self, player_info)
                player_info.calculated_rank = ai_rank_estimation(player_info.strategy, settings)
                player_info.strength_label = ai_strength_label(player_info)
            else:
                player_info.calculated_rank = None
                player_info.strength_label = None

    def reset_players(self):
        self.update_player("B")
        self.update_player("W")
        for v in self.players_info.values():
            v.periods_used = 0

    @property
    def last_player_info(self) -> Player:
        return self.players_info[self.game.current_node.player]

    @property
    def next_player_info(self) -> Player:
        return self.players_info[self.game.current_node.next_player]
