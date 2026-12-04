"""Optional plain-text LLM settings file (`llm.config`).

Format (any order, one setting per line, `#` starts a comment):

    http://127.0.0.1:8080/v1
    key:sk-...
    model: auto/deepseek-v4.1-flash

A bare line starting with http(s):// is read as the base URL. This keeps the API key out of
`config.json` and out of version control.
"""

from __future__ import annotations

import os
import sys
from typing import Dict, Optional

FILENAME = "llm.config"

KEY_ALIASES = {
    "key": "api_key",
    "api_key": "api_key",
    "apikey": "api_key",
    "base_url": "base_url",
    "baseurl": "base_url",
    "url": "base_url",
    "model": "model",
    "quick_model": "model",
    "deep_model": "model_deep",
    "temperature": "temperature",
    "reasoning_effort": "reasoning_effort",
    "reasoning": "reasoning_effort",
    "max_tokens": "max_tokens",
    "maxtokens": "max_tokens",
    "max_tokens_quick": "max_tokens",
    "max_tokens_deep": "max_tokens_deep",
}

FLOAT_KEYS = {"temperature"}
INT_KEYS = {"max_tokens", "max_tokens_deep"}


def _candidate_paths() -> list[str]:
    here = os.path.dirname(os.path.abspath(__file__))
    package_root = os.path.dirname(os.path.dirname(here))  # repo root when run from source
    exe_dir = os.path.dirname(os.path.abspath(sys.executable))
    paths = [
        os.environ.get("KATRAIN_LLM_CONFIG", ""),
        os.path.join(os.getcwd(), FILENAME),
        os.path.join(package_root, FILENAME),
        os.path.expanduser(os.path.join("~", ".katrain", FILENAME)),
        os.path.join(exe_dir, FILENAME),
        os.path.abspath(os.path.join(exe_dir, "..", "Resources", FILENAME)),
    ]
    return [p for p in paths if p]


def find_llm_config() -> Optional[str]:
    for path in _candidate_paths():
        if os.path.isfile(path):
            return path
    return None


def parse_llm_config(path: str) -> Dict[str, object]:
    values: Dict[str, object] = {}
    with open(path, encoding="utf-8") as handle:
        for raw in handle:
            line = raw.strip()
            if not line or line.startswith("#") or line.startswith("//"):
                continue
            if line.lower().startswith(("http://", "https://")):
                values["base_url"] = line
                continue
            if ":" not in line and "=" not in line:
                continue
            colon = line.find(":")
            equals = line.find("=")
            if equals != -1 and (colon == -1 or equals < colon):
                sep = "="
            else:
                sep = ":"
            raw_key, _, raw_value = line.partition(sep)
            key = KEY_ALIASES.get(raw_key.strip().lower())
            if not key:
                continue
            value = raw_value.strip().strip('"').strip("'")
            if not value:
                continue
            if key in FLOAT_KEYS:
                try:
                    values[key] = float(value)
                except ValueError:
                    continue
            elif key in INT_KEYS:
                try:
                    parsed = int(float(value))
                except ValueError:
                    continue
                if parsed >= 0:
                    values[key] = parsed
            else:
                values[key] = value
    return values


def apply_llm_config(config: Dict[str, object]) -> Optional[str]:
    """Merge `llm.config` into the `llm` section of a config dict in place."""
    path = find_llm_config()
    if not path:
        return None
    try:
        values = parse_llm_config(path)
    except OSError:
        return None
    if not values:
        return None
    section = config.setdefault("llm", {})
    if isinstance(section, dict):
        section.update(values)
    return path