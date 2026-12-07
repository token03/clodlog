#!/usr/bin/env python3
"""Build a compact enriched search index for client-side fuzzy search.

Reads:
  pokemon-tcg-data/sets/en.json
  pokemon-tcg-data/cards/en/<setId>.json
  data/assets/<setId>/manifest.json (every card must have a local WebP thumb)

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

SUPERTYPE_CODES = {"Pokémon": "P", "Trainer": "T", "Energy": "E"}
TYPE_CODES = {
    "Grass": "G",
    "Fire": "R",
    "Water": "W",
    "Lightning": "L",
    "Psychic": "P",
    "Fighting": "F",
    "Darkness": "D",
    "Metal": "M",
    "Fairy": "Y",
    "Dragon": "N",
    "Colorless": "C",
}
LEGAL_STANDARD = 1
LEGAL_EXPANDED = 2
HAS_ABILITY = 1
HAS_RULE_BOX = 2
HAS_ANCIENT_TRAIT = 4
HAS_FLAVOR = 8


def load_manifest_thumbs(set_id: str) -> dict[str, str]:
    manifest = json.loads((ASSETS_DIR / set_id / "manifest.json").read_text(encoding="utf-8"))
    thumbs: dict[str, str] = {}
    for card_id, entries in manifest.get("cards", {}).items():
        if not entries:
            continue
        preferred = next((e for e in entries if e.get("variant") == "std"), entries[0])
        thumb = preferred.get("thumb")
        if thumb:
            thumbs[card_id] = f"/assets/{thumb}"
    return thumbs


def type_codes(types: list[str]) -> str:
    return "".join(TYPE_CODES[t] for t in types)


def legal_mask(card: dict) -> int:
    legalities = card.get("legalities") or {}
    mask = 0
    if legalities.get("standard") == "Legal":
        mask |= LEGAL_STANDARD
    if legalities.get("expanded") == "Legal":
        mask |= LEGAL_EXPANDED
    return mask


def has_mask(card: dict) -> int:
    mask = 0
    if card.get("abilities"):
        mask |= HAS_ABILITY
    if card.get("supertype") == "Pokémon" and card.get("rules"):
        mask |= HAS_RULE_BOX
    if card.get("ancientTrait"):
        mask |= HAS_ANCIENT_TRAIT
    if card.get("flavorText"):
        mask |= HAS_FLAVOR
    return mask


def facet_columns(card: dict) -> list:
    """Filter facets appended after the text columns; see SearchIndexRow in the mobile app"""
    retreat = card.get("convertedRetreatCost")
    if retreat is None and card["supertype"] == "Pokémon":
        retreat = 0
    return [
        SUPERTYPE_CODES[card["supertype"]],
        card.get("subtypes") or [],
        type_codes(card.get("types") or []),
        int(card.get("hp") or 0),
        type_codes([w["type"] for w in card.get("weaknesses") or []]),
        type_codes([r["type"] for r in card.get("resistances") or []]),
        -1 if retreat is None else retreat,
        card.get("regulationMark") or "",
        legal_mask(card),
        has_mask(card),
    ]


def main() -> None:
    sets = json.loads(SETS_FILE.read_text(encoding="utf-8"))
    rows: list[list] = []

    for s in sets:
        set_id = s["id"]
        card_file = CARDS_DIR / f"{set_id}.json"
        if not card_file.exists():
            continue
        set_name = s.get("name", "")
        series = s.get("series", "")
        ptcgo_code = s.get("ptcgoCode", "")
        printed_total = str(s.get("printedTotal") or s.get("total") or "")
        thumbs = load_manifest_thumbs(set_id)

        cards = json.loads(card_file.read_text(encoding="utf-8"))
        for c in cards:
            card_id = c["id"]
            thumb = thumbs.get(card_id)
            if not thumb:
                raise SystemExit(f"{card_id} has no local thumb; run pipeline:sync-legacy first")
            rows.append([
                card_id,
                c.get("name", ""),
                c.get("number", ""),
                printed_total,
                set_id,
                set_name,
                ptcgo_code,
                c.get("rarity", ""),
                c.get("artist", ""),
                thumb,
                *facet_columns(c),
                series,
            ])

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
