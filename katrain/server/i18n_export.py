"""Export gettext .po locale files into JSON bundles for the React frontend."""

from __future__ import annotations

import json
from pathlib import Path

import polib


def export_locales(locales_dir: Path | None = None, output_dir: Path | None = None) -> list[str]:
    repo_root = Path(__file__).resolve().parents[2]
    src_dir = locales_dir or (repo_root / "katrain" / "i18n" / "locales")
    dst_dir = output_dir or (repo_root / "frontend" / "src" / "locales")
    dst_dir.mkdir(parents=True, exist_ok=True)

    exported: list[str] = []
    for po_path in sorted(src_dir.glob("*/LC_MESSAGES/katrain.po")):
        lang = po_path.parents[1].name
        po = polib.pofile(str(po_path))
        mapping: dict[str, str] = {}
        for entry in po:
            if entry.msgid and not entry.obsolete:
                mapping[entry.msgid] = entry.msgstr or entry.msgid
        out_file = dst_dir / f"{lang}.json"
        with open(out_file, "w", encoding="utf-8") as f:
            json.dump(mapping, f, ensure_ascii=False, indent=2)
        exported.append(lang)
    return exported


if __name__ == "__main__":
    langs = export_locales()
    print(f"Exported {len(langs)} locales: {', '.join(langs)}")
