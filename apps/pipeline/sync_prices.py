#!/usr/bin/env python3
"""
TCGCSV -> pokemon-tcg-data Pokémon singles price history sidecar builder.

Downloads daily TCGCSV archives (starting 2024-02-08) via HTTP/2, extracts ONLY
Category 3 (Pokémon) in temporary storage (immediately deleting each archive),
maps TCGplayer singles products to pokemon-tcg-data card IDs + finish variants,
and writes compact lossless sparse daily history sidecars to:
  data/prices/en/<setId>.json
  data/prices/en/latest.json
"""

from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import gzip
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

import httpx

USER_AGENT = "clodlog-price-sync/1.0 (personal non-commercial card tracker)"
TCGCSV_BASE = "https://tcgcsv.com/tcgplayer/3"
ARCHIVE_BASE = "https://tcgcsv.com/archive/tcgplayer"
EPOCH_DATE = dt.date(2024, 2, 8)

REPO_ROOT = Path(__file__).resolve().parents[2]
TCG_DATA_ROOT = REPO_ROOT / "pokemon-tcg-data"
SETS_FILE = TCG_DATA_ROOT / "sets" / "en.json"
CARDS_DIR = TCG_DATA_ROOT / "cards" / "en"
PRICES_DIR = REPO_ROOT / "data" / "prices" / "en"

# Explicit pokemon-tcg-data setId -> TCGCSV groupId overrides for promo / base / legacy naming
EXPLICIT_SET_GROUP_IDS: dict[str, int] = {
    "base1": 604,
    "basep": 1418,
    "bp": 1455,
    "np": 1423,
    "ex7": 1428,
    "dpp": 1421,
    "ru1": 1433,
    "hsp": 1453,
    "bwp": 1407,
    "mcd11": 1401,
    "mcd12": 1427,
    "mcd14": 1692,
    "mcd15": 1694,
    "mcd16": 3087,
    "mcd17": 2148,
    "mcd18": 2364,
    "mcd19": 2555,
    "mcd21": 2782,
    "mcd22": 3150,
    "xy1": 1387,
    "xyp": 1451,
    "sm1": 1863,
    "smp": 1861,
    "sma": 2594,
    "swsh1": 2585,
    "swshp": 2545,
    "swsh45sv": 2781,
    "cel25c": 2931,
    "swsh9tg": 3020,
    "swsh10tg": 3068,
    "swsh11tg": 3172,
    "swsh12tg": 17674,
    "swsh12pt5gg": 17689,
    "sv1": 22873,
    "svp": 22872,
    "sv8pt5": 23821,
    "me1": 24380,
    "me2": 24448,
    "me2pt5": 24541,
    "me3": 24587,
    "me4": 24655,
    "me5": 24688,
    "me55": 24722,
    "me55c": 24837,
    "me6": 24831,
}

SUBTYPE_MAP: dict[str, str] = {
    "Normal": "normal",
    "Holofoil": "holo",
    "Reverse Holofoil": "reverse",
    "1st Edition Holofoil": "1stHolo",
    "1st Edition Normal": "1stNormal",
    "Unlimited Holofoil": "unlimitedHolo",
    "Unlimited Normal": "unlimitedNormal",
    "1st Edition": "1st",
    "Unlimited": "unlimited",
}


def norm_name(s: str) -> str:
    s = s.lower()
    s = re.sub(
        r"^(me\d*(?:\.\d+)?|sv\d*(?:\.\d+)?|swsh\d*(?:\.\d+)?|sm\d*|xy\d*|bw\d*|dp\d*|pl\d*|ex|hs|hgss)\s*[:\-]\s*",
        "",
        s,
    )
    s = re.sub(r"\bbase set\b", "", s)
    s = re.sub(r"[^a-z0-9]+", "", s)
    return s


def norm_card_num(raw: str) -> str:
    s = raw.strip()
    if "/" in s:
        s = s.split("/", 1)[0].strip()
    m = re.fullmatch(r"([A-Za-z]*)0*(\d+)([A-Za-z]*)", s)
    if m:
        prefix, digits, suffix = m.groups()
        return f"{prefix.lower()}{int(digits)}{suffix.lower()}"
    return s.lower()


def norm_card_title(s: str) -> str:
    s = s.lower()
    s = re.sub(r"\([^)]*\)", "", s)
    s = re.sub(r"\s*-\s*\d+\s*/\s*\d+.*$", "", s)
    s = re.sub(r"[^a-z0-9]+", "", s)
    return s


def make_client() -> httpx.Client:
    return httpx.Client(
        http2=True,
        timeout=httpx.Timeout(30.0, connect=10.0),
        limits=httpx.Limits(max_connections=24, max_keepalive_connections=24),
        headers={"User-Agent": USER_AGENT},
        follow_redirects=True,
    )


def match_sets_to_groups(
    tcg_sets: list[dict[str, Any]], groups: list[dict[str, Any]]
) -> dict[str, dict[str, Any]]:
    by_id = {g["groupId"]: g for g in groups}
    by_norm: dict[str, list[dict[str, Any]]] = {}
    by_abbr: dict[str, list[dict[str, Any]]] = {}
    for g in groups:
        by_norm.setdefault(norm_name(g["name"]), []).append(g)
        abbr = (g.get("abbreviation") or "").strip().lower()
        if abbr:
            by_abbr.setdefault(abbr, []).append(g)

    matched: dict[str, dict[str, Any]] = {}
    for s in tcg_sets:
        sid = s["id"]
        if sid in EXPLICIT_SET_GROUP_IDS and EXPLICIT_SET_GROUP_IDS[sid] in by_id:
            matched[sid] = by_id[EXPLICIT_SET_GROUP_IDS[sid]]
            continue
        n = norm_name(s["name"])
        ptcgo = (s.get("ptcgoCode") or "").strip().lower()
        if n in by_norm:
            matched[sid] = by_norm[n][0]
        elif ptcgo and ptcgo in by_abbr:
            matched[sid] = by_abbr[ptcgo][0]
    return matched


def detect_pattern_override(product_name: str) -> str | None:
    low = product_name.lower()
    if "master ball" in low:
        return "masterball"
    if "poke ball" in low or "poké ball" in low:
        return "pokeball"
    return None


def build_product_lookup(
    client: httpx.Client,
    set_to_group: dict[str, dict[str, Any]],
    workers: int,
) -> tuple[dict[int, tuple[str, str, str | None]], dict[str, int]]:
    """
    Fetch TCGCSV products for every matched set and map:
      productId -> (setId, cardId, patternOverride)
    Filters out sealed products (packs, boxes, tins) by requiring a matched single card.
    """
    group_to_sets: dict[int, list[str]] = {}
    for sid, g in set_to_group.items():
        group_to_sets.setdefault(g["groupId"], []).append(sid)

    unique_groups = list(group_to_sets.keys())

    def fetch_products(gid: int) -> tuple[int, list[dict[str, Any]]]:
        for attempt in range(3):
            try:
                r = client.get(f"{TCGCSV_BASE}/{gid}/products")
                r.raise_for_status()
                return gid, r.json().get("results", [])
            except Exception:
                if attempt == 2:
                    return gid, []
                time.sleep(0.5 * (attempt + 1))
        return gid, []

    t0 = time.perf_counter()
    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
        fetched = dict(pool.map(fetch_products, unique_groups))
    print(
        f"[products] fetched {len(fetched)} groups in {time.perf_counter() - t0:.1f}s",
        flush=True,
    )

    product_lookup: dict[int, tuple[str, str, str | None]] = {}
    matched_cards_per_set: dict[str, int] = {}

    for sid, g in set_to_group.items():
        cards_file = CARDS_DIR / f"{sid}.json"
        if not cards_file.exists():
            continue
        cards = json.loads(cards_file.read_text(encoding="utf-8"))
        by_num: dict[str, list[dict[str, Any]]] = {}
        by_title: dict[str, list[dict[str, Any]]] = {}
        for c in cards:
            by_num.setdefault(norm_card_num(str(c["number"])), []).append(c)
            by_title.setdefault(norm_card_title(c["name"]), []).append(c)

        prods = fetched.get(g["groupId"], [])
        seen_cards: set[str] = set()

        for p in prods:
            ext = {e["name"]: e["value"] for e in p.get("extendedData", [])}
            num_raw = ext.get("Number")
            if not num_raw:
                continue  # sealed product / booster box / pack / code card

            p_name = p.get("name", "")
            p_title = norm_card_title(p_name)
            p_num = norm_card_num(str(num_raw))
            pattern = detect_pattern_override(p_name)

            hit: dict[str, Any] | None = None
            cands = by_num.get(p_num)
            if cands:
                if len(cands) == 1:
                    hit = cands[0]
                else:
                    for c in cands:
                        if norm_card_title(c["name"]) == p_title:
                            hit = c
                            break
                    if hit is None:
                        hit = cands[0]
            elif p_num.isdigit():
                # Promo sets where pokemon-tcg-data uses prefix like SWSH001 / SM01 / XY01
                for c in cards:
                    m = re.search(r"(\d+)$", str(c["number"]))
                    if m and int(m.group(1)) == int(p_num):
                        hit = c
                        break
            if hit is None and p_title in by_title and len(by_title[p_title]) == 1:
                hit = by_title[p_title][0]

            if hit is not None:
                product_lookup[int(p["productId"])] = (sid, hit["id"], pattern)
                seen_cards.add(hit["id"])

        matched_cards_per_set[sid] = len(seen_cards)

    return product_lookup, matched_cards_per_set


def fetch_live_group_prices(
    client: httpx.Client,
    valid_group_ids: list[int],
    product_lookup: dict[int, tuple[str, str, str | None]],
    workers: int = 12,
) -> list[tuple[str, str, str, int, int]]:
    def fetch_one(gid: int) -> list[dict[str, Any]]:
        for attempt in range(3):
            try:
                r = client.get(f"{TCGCSV_BASE}/{gid}/prices")
                r.raise_for_status()
                return r.json().get("results", [])
            except Exception:
                if attempt == 2:
                    return []
                time.sleep(0.5 * (attempt + 1))
        return []

    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
        all_rows = list(pool.map(fetch_one, valid_group_ids))

    entries: list[tuple[str, str, str, int, int]] = []
    for rows in all_rows:
        for r in rows:
            mp = r.get("marketPrice")
            if mp is None:
                continue
            pid = int(r["productId"])
            mapped = product_lookup.get(pid)
            if mapped is None:
                continue
            sid, cid, pattern = mapped
            sub = r.get("subTypeName") or "Normal"
            vkey = pattern if pattern else SUBTYPE_MAP.get(sub, sub.lower().replace(" ", ""))
            cents = round(float(mp) * 100)
            if cents > 0:
                entries.append((sid, cid, vkey, pid, cents))
    return entries


def fetch_and_extract_day(
    day: dt.date,
    client: httpx.Client,
    valid_group_ids: set[int],
    product_lookup: dict[int, tuple[str, str, str | None]],
) -> tuple[int, list[tuple[str, str, str, int, int]]] | str | None:
    """
    Download one day's .ppmd.7z archive, extract ONLY Category 3 in temp dir,
    parse matched Pokémon singles, and immediately delete temp files.
    Returns (day_offset, entries), 'rate_limited' on persistent 429, or None on 404.
    """
    day_str = day.isoformat()
    day_offset = (day - EPOCH_DATE).days
    url = f"{ARCHIVE_BASE}/prices-{day_str}.ppmd.7z"

    raw: bytes | None = None
    for attempt in range(5):
        try:
            resp = client.get(url, timeout=30.0)
            if resp.status_code == 404:
                return None
            if resp.status_code == 429:
                wait_s = 75 * (attempt + 1)
                print(f"  [429] {day_str} rate-limited by CloudFront, sleeping {wait_s}s...", flush=True)
                time.sleep(wait_s)
                continue
            resp.raise_for_status()
            raw = resp.content
            break
        except Exception as err:
            if attempt == 4:
                print(f"  [warn] {day_str} failed: {err}", flush=True)
                return "rate_limited"
            time.sleep(2.0 * (attempt + 1))

    if not raw:
        return "rate_limited"

    entries: list[tuple[str, str, str, int, int]] = []
    with tempfile.TemporaryDirectory(prefix="tcgcsv_") as td:
        td_path = Path(td)
        arc = td_path / "a.7z"
        arc.write_bytes(raw)
        out_dir = td_path / "x"
        proc = subprocess.run(
            ["7z", "x", "-y", f"-o{out_dir}", str(arc), f"{day_str}/3/*"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        if proc.returncode != 0:
            return None

        cat3 = out_dir / day_str / "3"
        if not cat3.exists():
            return None

        for group_dir in cat3.iterdir():
            if not group_dir.name.isdigit():
                continue
            if int(group_dir.name) not in valid_group_ids:
                continue
            price_file = group_dir / "prices"
            if not price_file.exists():
                continue
            try:
                rows = json.loads(price_file.read_bytes()).get("results", [])
            except Exception:
                continue
            for r in rows:
                mp = r.get("marketPrice")
                if mp is None:
                    continue
                pid = int(r["productId"])
                mapped = product_lookup.get(pid)
                if mapped is None:
                    continue
                sid, cid, pattern = mapped
                sub = r.get("subTypeName") or "Normal"
                vkey = pattern if pattern else SUBTYPE_MAP.get(sub, sub.lower().replace(" ", ""))
                cents = round(float(mp) * 100)
                if cents > 0:
                    entries.append((sid, cid, vkey, pid, cents))

    return day_offset, entries


def load_existing_history() -> tuple[dict[str, dict[str, dict[str, dict[str, Any]]]], set[int]]:
    set_history: dict[str, dict[str, dict[str, dict[str, Any]]]] = {}
    synced_days: set[int] = set()
    state_file = PRICES_DIR / "_sync_state.json"
    if state_file.exists():
        try:
            synced_days = set(json.loads(state_file.read_text(encoding="utf-8")).get("days", []))
        except Exception:
            pass
    if PRICES_DIR.exists():
        for p in PRICES_DIR.glob("*.json"):
            if p.name in ("latest.json", "_sync_state.json"):
                continue
            try:
                obj = json.loads(p.read_text(encoding="utf-8"))
                sid = obj.get("setId")
                if sid and isinstance(obj.get("cards"), dict):
                    set_history[sid] = obj["cards"]
            except Exception:
                pass
    return set_history, synced_days


def merge_day_entries(
    set_history: dict[str, dict[str, dict[str, dict[str, Any]]]],
    day_offset: int,
    entries: list[tuple[str, str, str, int, int]],
) -> None:
    for sid, cid, vkey, pid, cents in entries:
        s_map = set_history.setdefault(sid, {})
        c_map = s_map.setdefault(cid, {})
        v_obj = c_map.get(vkey)
        if v_obj is None:
            c_map[vkey] = {"p": pid, "m": cents, "h": [[day_offset, cents]]}
            continue
        v_obj["p"] = pid
        hist: list[list[int]] = v_obj["h"]
        # Insert in sorted chronological order and collapse consecutive identical prices
        if not hist or day_offset > hist[-1][0]:
            if not hist or hist[-1][1] != cents:
                hist.append([day_offset, cents])
            v_obj["m"] = cents
        else:
            # Out-of-order merge (e.g. backfilling older days while today is already present)
            pos = 0
            while pos < len(hist) and hist[pos][0] < day_offset:
                pos += 1
            if pos < len(hist) and hist[pos][0] == day_offset:
                hist[pos][1] = cents
            else:
                hist.insert(pos, [day_offset, cents])
            # Re-compact adjacent duplicates
            compacted: list[list[int]] = []
            for pt in hist:
                if not compacted or compacted[-1][1] != pt[1]:
                    compacted.append(pt)
            v_obj["h"] = compacted
            v_obj["m"] = compacted[-1][1]


def flush_sidecars(
    set_history: dict[str, dict[str, dict[str, dict[str, Any]]]],
    set_to_group: dict[str, dict[str, Any]],
    synced_days: set[int],
    updated_label: str,
) -> tuple[int, int, int, int, int, int]:
    PRICES_DIR.mkdir(parents=True, exist_ok=True)
    latest_cards: dict[str, dict[str, int]] = {}
    total_raw_bytes = 0
    total_gz_bytes = 0
    total_series = 0
    total_points = 0

    for sid, cards_map in sorted(set_history.items()):
        if sid not in set_to_group:
            continue
        gid = set_to_group[sid]["groupId"]
        payload = {
            "setId": sid,
            "groupId": gid,
            "epoch": EPOCH_DATE.isoformat(),
            "updated": updated_label,
            "cards": cards_map,
        }
        raw_bytes = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        out_path = PRICES_DIR / f"{sid}.json"
        tmp = out_path.with_suffix(".json.tmp")
        tmp.write_bytes(raw_bytes)
        tmp.replace(out_path)

        total_raw_bytes += len(raw_bytes)
        total_gz_bytes += len(gzip.compress(raw_bytes, compresslevel=6))

        for cid, vmap in cards_map.items():
            latest_cards[cid] = {vk: v["m"] for vk, v in vmap.items()}
            total_series += len(vmap)
            for v in vmap.values():
                total_points += len(v["h"])

    latest_payload = {
        "updated": updated_label,
        "cardCount": len(latest_cards),
        "cards": latest_cards,
    }
    latest_raw = json.dumps(latest_payload, separators=(",", ":")).encode("utf-8")
    latest_path = PRICES_DIR / "latest.json"
    tmp_latest = latest_path.with_suffix(".json.tmp")
    tmp_latest.write_bytes(latest_raw)
    tmp_latest.replace(latest_path)
    latest_gz = len(gzip.compress(latest_raw, compresslevel=6))

    state_path = PRICES_DIR / "_sync_state.json"
    state_path.write_text(
        json.dumps({"updated": updated_label, "days": sorted(synced_days)}, separators=(",", ":")),
        encoding="utf-8",
    )
    return total_raw_bytes, total_gz_bytes, len(latest_raw), latest_gz, total_series, total_points


def main() -> None:
    parser = argparse.ArgumentParser(description="Build Pokémon TCGCSV price history sidecars")
    parser.add_argument("--since", type=str, default=EPOCH_DATE.isoformat())
    parser.add_argument("--until", type=str, default=dt.date.today().isoformat())
    parser.add_argument(
        "--live-only",
        action="store_true",
        help="Only fetch today's live prices from /tcgplayer/3/<gid>/prices (no archives)",
    )
    parser.add_argument(
        "--delay",
        type=float,
        default=5.2,
        help="Seconds between /archive/ downloads to stay politely under CloudFront WAF (~60 req/5min)",
    )
    parser.add_argument(
        "--cadence",
        choices=["daily", "smart"],
        default="daily",
        help="'daily' = every day since --since; 'smart' = weekly older than 90d + daily last 90d",
    )
    args = parser.parse_args()

    t_start = time.perf_counter()
    start_date = dt.date.fromisoformat(args.since)
    end_date = dt.date.fromisoformat(args.until)

    tcg_sets = json.loads(SETS_FILE.read_text(encoding="utf-8"))
    client = make_client()

    groups = client.get(f"{TCGCSV_BASE}/groups").json()["results"]
    set_to_group = match_sets_to_groups(tcg_sets, groups)
    print(f"[sets] matched {len(set_to_group)}/{len(tcg_sets)} sets to TCGCSV groups", flush=True)

    product_lookup, matched_per_set = build_product_lookup(client, set_to_group, workers=16)
    print(
        f"[products] mapped {len(product_lookup):,} singles products -> {sum(matched_per_set.values()):,} cards",
        flush=True,
    )

    valid_group_ids = {g["groupId"] for g in set_to_group.values()}
    set_history, synced_days = load_existing_history()

    # Always pull today's live snapshot first (fast, ~2s, separate CloudFront path)
    today_offset = (end_date - EPOCH_DATE).days
    t_live = time.perf_counter()
    live_entries = fetch_live_group_prices(client, sorted(valid_group_ids), product_lookup)
    merge_day_entries(set_history, today_offset, live_entries)
    synced_days.add(today_offset)
    print(
        f"[live] fetched {len(live_entries):,} current single prices in {time.perf_counter() - t_live:.1f}s",
        flush=True,
    )

    raw_b, gz_b, lat_raw, lat_gz, n_ser, n_pts = flush_sidecars(
        set_history, set_to_group, synced_days, end_date.isoformat()
    )
    print(
        f"[checkpoint] {len(set_history)} sets | {n_ser:,} series | {n_pts:,} points | "
        f"sidecars={raw_b / (1024 * 1024):.1f} MB ({gz_b / (1024 * 1024):.1f} MB gz) | "
        f"latest={lat_raw / (1024 * 1024):.2f} MB ({lat_gz / 1024:.0f} KB gz)",
        flush=True,
    )

    if args.live_only:
        client.close()
        return

    # Build remaining archive dates NEWEST-FIRST so 1M / 3M / 1Y charts fill immediately
    cutoff_daily = end_date - dt.timedelta(days=90)
    days: list[dt.date] = []
    cur = end_date - dt.timedelta(days=1)
    while cur >= start_date:
        off = (cur - EPOCH_DATE).days
        want = args.cadence == "daily" or cur >= cutoff_daily or (off % 7 == 0)
        if want and off not in synced_days:
            days.append(cur)
        cur -= dt.timedelta(days=1)

    print(
        f"[archives] backfilling {len(days)} remaining days ({args.cadence}, delay={args.delay}s)...",
        flush=True,
    )

    ok_days = 0
    for idx, d in enumerate(days, 1):
        t_req = time.perf_counter()
        res = fetch_and_extract_day(d, client, valid_group_ids, product_lookup)
        if isinstance(res, tuple):
            day_offset, entries = res
            merge_day_entries(set_history, day_offset, entries)
            synced_days.add(day_offset)
            ok_days += 1
        elif res is None:
            synced_days.add((d - EPOCH_DATE).days)  # genuine 404, don't re-request

        if idx % 20 == 0 or idx == len(days):
            raw_b, gz_b, lat_raw, lat_gz, n_ser, n_pts = flush_sidecars(
                set_history, set_to_group, synced_days, end_date.isoformat()
            )
            print(
                f"  [{idx:4d}/{len(days)}] {d} | ok={ok_days} | {n_pts:,} pts | "
                f"{raw_b / (1024 * 1024):.1f} MB ({gz_b / (1024 * 1024):.1f} MB gz) | "
                f"{time.perf_counter() - t_start:.0f}s",
                flush=True,
            )

        sleep_left = args.delay - (time.perf_counter() - t_req)
        if sleep_left > 0 and idx < len(days):
            time.sleep(sleep_left)

    client.close()


if __name__ == "__main__":
    main()
