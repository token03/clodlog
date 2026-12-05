#!/usr/bin/env python3
"""Build a compact enriched search index for client-side fuzzy search.

Reads:
  pokemon-tcg-data/sets/en.json
  pokemon-tcg-data/cards/en/<setId>.json
  data/assets/<setId>/manifest.json (optional, for local WebP thumbs)

Writes:
  data/search-index.json
"""

from __future__ import annotations

import gzip
import json
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
TCG_DATA_ROOT = REPO_ROOT / "pokemon-tcg-data"
SETS_FILE = TCG_DATA_ROOT / "sets" / "en.json"
CARDS_DIR = TCG_DATA_ROOT / "cards" / "en"
ASSETS_DIR = REPO_ROOT / "data" / "assets"
OUT_FILE = REPO_ROOT / "data" / "search-index.json"


def load_manifest_thumbs(set_id: str) -> dict[str, str]:
    manifest_path = ASSETS_DIR / set_id / "manifest.json"
    if not manifest_path.exists():
        return {}
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except Exception:
        return {}
    thumbs: dict[str, str] = {}
    for card_id, entries in manifest.get("cards", {}).items():
        if not entries:
            continue
        preferred = next((e for e in entries if e.get("variant") == "std"), entries[0])
        thumb = preferred.get("thumb")
        if thumb:
            thumbs[card_id] = f"/assets/{thumb}"
    return thumbs


def main() -> None:
    sets = json.loads(SETS_FILE.read_text(encoding="utf-8"))
    rows: list[list[str]] = []

    for s in sets:
        set_id = s["id"]
        card_file = CARDS_DIR / f"{set_id}.json"
        if not card_file.exists():
            continue
        set_name = s.get("name", "")
        ptcgo_code = s.get("ptcgoCode", "")
        printed_total = str(s.get("printedTotal") or s.get("total") or "")
        thumbs = load_manifest_thumbs(set_id)

        cards = json.loads(card_file.read_text(encoding="utf-8"))
        for c in cards:
            card_id = c["id"]
            small_img = c.get("images", {}).get("small", "")
            thumb = thumbs.get(card_id, "")
            row = [
                card_id,
                c.get("name", ""),
                c.get("number", ""),
                printed_total,
                set_id,
                set_name,
                ptcgo_code,
                c.get("rarity", ""),
                c.get("artist", ""),
                small_img,
            ]
            if thumb:
                row.append(thumb)
            rows.append(row)

    OUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(rows, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    OUT_FILE.write_bytes(payload)
    gz_size = len(gzip.compress(payload, compresslevel=6))
    print(
        f"Wrote {len(rows):,} cards -> {OUT_FILE.relative_to(REPO_ROOT)} "
        f"({len(payload) / (1024 * 1024):.2f} MB raw, {gz_size / 1024:.0f} KB gz)"
    )


if __name__ == "__main__":
    main()
