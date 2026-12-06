#!/usr/bin/env python3
"""
TCGCSV Category 85 (Pokémon Japan) price sync + EN <-> JP artwork matcher.

Stages:
  1. Fetch all Category 85 groups, products, and live market prices from TCGCSV.
  2. Download compact 200w thumbnails for priced Japanese single cards into data/cache/jp_thumbs/.
  3. Embed all local English cards and all Japanese single cards with the app's card-scanner
     model (data/scanner/embedder.tflite, CPU), then map each English card to its Japanese
     counterpart using name-guided + global high-threshold visual matching.
  4. Optionally backfill recent/weekly Category 85 daily price history from TCGCSV archives
     and merge matched Japanese prices directly into data/prices/en/<setId>.json under
     "jpCards" and "jpMeta" (zero extra mobile network requests).
"""

from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import json
import os
import re
import subprocess
import tempfile
import threading
import time
from pathlib import Path
from typing import Any

import httpx

USER_AGENT = "clodlog-jp-sync/1.0 (personal non-commercial card tracker)"
TCGCSV_JP_BASE = "https://tcgcsv.com/tcgplayer/85"
ARCHIVE_BASE = "https://tcgcsv.com/archive/tcgplayer"
EPOCH_DATE = dt.date(2024, 2, 8)

REPO_ROOT = Path(__file__).resolve().parents[2]
TCG_DATA_ROOT = REPO_ROOT / "pokemon-tcg-data"
SETS_FILE = TCG_DATA_ROOT / "sets" / "en.json"
CARDS_DIR = TCG_DATA_ROOT / "cards" / "en"
ASSETS_DIR = REPO_ROOT / "data" / "assets"
PRICES_EN_DIR = REPO_ROOT / "data" / "prices" / "en"
PRICES_JP_DIR = REPO_ROOT / "data" / "prices" / "jp"
JP_CACHE_DIR = REPO_ROOT / "data" / "cache" / "jp_thumbs"
JP_CATALOG_CACHE = REPO_ROOT / "data" / "cache" / "jp_catalog.json"
SCANNER_EMBEDDER = REPO_ROOT / "data" / "scanner" / "embedder.tflite"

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


def norm_card_title(s: str) -> str:
    s = s.lower()
    s = re.sub(r"\([^)]*\)", "", s)
    s = re.sub(r"\s*-\s*[a-z0-9]+\s*/\s*[a-z0-9]+.*$", "", s)
    s = re.sub(r"\s*-\s*\d+.*$", "", s)
    s = s.replace("é", "e")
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


def detect_jp_variant_key(product_name: str, sub_type: str) -> str:
    low = product_name.lower()
    if "master ball" in low:
        return "masterball"
    if "poke ball" in low or "poké ball" in low:
        return "pokeball"
    if "mirror" in low or "reverse" in low:
        return "reverse"
    return SUBTYPE_MAP.get(sub_type, sub_type.lower().replace(" ", "") or "normal")


# Same-name printings often share artwork (a rainbow and a gold of one full art), so the
# print treatment, read from each side's rarity name, tells them apart where art can't.
# Gallery cards (TG/GG numbers) keep generic EN rarities but are Character Rares in Japan.
EN_TREATMENTS: dict[str, str] = {
    "Rare Rainbow": "rainbow",
    "Rare Secret": "gold",
    "Hyper Rare": "gold",
    "Mega Hyper Rare": "gold",
    "Rare Ultra": "full-art",
    "Ultra Rare": "full-art",
    "Illustration Rare": "illustration",
    "Special Illustration Rare": "special-illustration",
}
JP_TREATMENTS: dict[str, str] = {
    "Hyper Rare": "rainbow",
    "Ultra Rare": "gold",
    "Mega Ultra Rare": "gold",
    "Super Rare": "full-art",
    "Art Rare": "illustration",
    "Special Art Rare": "special-illustration",
}
GALLERY_NUMBER = re.compile(r"^(TG|GG)\d")

# Scanner-embedder similarity thresholds, calibrated on 1,629 rarity-confirmed EN <-> JP pairs:
# the right card scores 0.94 at the median (0.75 at p5), the best wrong one 0.49
NAME_MATCH_SURE_SIM = 0.88
NAME_MATCH_MIN_SIM = 0.80
NAME_MATCH_MIN_MARGIN = 0.05
SOLE_CANDIDATE_MIN_SIM = 0.70
# Name, HP, era and treatment already single out the card; its art only has to agree
TREATMENT_CONFIRMED_MIN_SIM = 0.60
GLOBAL_MATCH_SURE_SIM = 0.92
GLOBAL_MATCH_MIN_SIM = 0.88
GLOBAL_MATCH_MIN_MARGIN = 0.04


def make_client(max_conn: int = 24) -> httpx.Client:
    return httpx.Client(
        http2=True,
        timeout=httpx.Timeout(30.0, connect=10.0),
        limits=httpx.Limits(max_connections=max_conn, max_keepalive_connections=max_conn),
        headers={"User-Agent": USER_AGENT},
        follow_redirects=True,
    )


def fetch_jp_catalog(client: httpx.Client, workers: int = 16, refresh: bool = False) -> dict[str, Any]:
    if not refresh and JP_CATALOG_CACHE.exists():
        age_h = (time.time() - JP_CATALOG_CACHE.stat().st_mtime) / 3600
        if age_h < 18:
            print(f"[jp-catalog] using cached {JP_CATALOG_CACHE.name} ({age_h:.1f}h old)", flush=True)
            return json.loads(JP_CATALOG_CACHE.read_text(encoding="utf-8"))

    t0 = time.perf_counter()
    groups = client.get(f"{TCGCSV_JP_BASE}/groups").json().get("results", [])
    print(f"[jp-catalog] fetched {len(groups)} JP groups", flush=True)

    def fetch_group(g: dict[str, Any]) -> tuple[int, list[dict[str, Any]], list[dict[str, Any]]]:
        gid = int(g["groupId"])
        prods: list[dict[str, Any]] = []
        prices: list[dict[str, Any]] = []
        for attempt in range(3):
            try:
                rp = client.get(f"{TCGCSV_JP_BASE}/{gid}/products")
                if rp.status_code == 200:
                    prods = rp.json().get("results", [])
                break
            except Exception:
                time.sleep(0.4 * (attempt + 1))
        for attempt in range(3):
            try:
                rr = client.get(f"{TCGCSV_JP_BASE}/{gid}/prices")
                if rr.status_code == 200:
                    prices = rr.json().get("results", [])
                break
            except Exception:
                time.sleep(0.4 * (attempt + 1))
        return gid, prods, prices

    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
        results = list(pool.map(fetch_group, groups))

    group_meta = {
        int(g["groupId"]): {
            "name": g.get("name", ""),
            "abbr": (g.get("abbreviation") or "").strip(),
            "publishedOn": (g.get("publishedOn") or "")[:10],
        }
        for g in groups
    }

    # Build priced singles clustered by (groupId, norm_num, norm_title)
    price_by_pid: dict[int, list[tuple[str, int]]] = {}
    for _, _, pr_rows in results:
        for r in pr_rows:
            mp = r.get("marketPrice")
            if mp is None:
                continue
            cents = round(float(mp) * 100)
            if cents <= 0:
                continue
            pid = int(r["productId"])
            sub = r.get("subTypeName") or "Normal"
            price_by_pid.setdefault(pid, []).append((sub, cents))

    clusters: dict[str, dict[str, Any]] = {}
    total_priced_prods = 0

    for gid, prods, _ in results:
        for p in prods:
            pid = int(p["productId"])
            p_prices = price_by_pid.get(pid)
            if not p_prices:
                continue
            ext = {e["name"]: e["value"] for e in p.get("extendedData", [])}
            num_raw = ext.get("Number")
            if not num_raw:
                continue
            img_url = p.get("imageUrl") or ""
            if not img_url:
                continue

            p_name = p.get("name", "")
            title_norm = norm_card_title(p_name)
            if not title_norm:
                continue
            num_norm = norm_card_num(str(num_raw))
            ckey = f"{gid}:{num_norm}:{title_norm}"

            total_priced_prods += 1
            cl = clusters.get(ckey)
            if cl is None:
                pub = group_meta[gid]["publishedOn"]
                pub_year = int(pub[:4]) if len(pub) >= 4 and pub[:4].isdigit() else 0
                cl = {
                    "key": ckey,
                    "groupId": gid,
                    "groupAbbr": group_meta[gid]["abbr"],
                    "groupName": group_meta[gid]["name"],
                    "publishedYear": pub_year,
                    "name": p_name,
                    "titleNorm": title_norm,
                    "number": str(num_raw).strip(),
                    "rarity": ext.get("Rarity") or "",
                    "hp": ext.get("HP") or "",
                    "cardType": ext.get("CardType") or "",
                    "repPid": pid,
                    "imageUrl": img_url,
                    "variants": {},
                }
                clusters[ckey] = cl

            # Prefer base/non-mirror product as representative thumbnail
            low_name = p_name.lower()
            if "ball" not in low_name and "mirror" not in low_name:
                cl["repPid"] = pid
                cl["imageUrl"] = img_url

            for sub, cents in p_prices:
                vkey = detect_jp_variant_key(p_name, sub)
                existing_v = cl["variants"].get(vkey)
                if existing_v is None or cents > existing_v["m"]:
                    cl["variants"][vkey] = {"p": pid, "m": cents}

    payload = {
        "fetchedAt": dt.date.today().isoformat(),
        "groupCount": len(groups),
        "pricedProductCount": total_priced_prods,
        "clusterCount": len(clusters),
        "clusters": list(clusters.values()),
    }
    JP_CATALOG_CACHE.parent.mkdir(parents=True, exist_ok=True)
    tmp = JP_CATALOG_CACHE.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    tmp.replace(JP_CATALOG_CACHE)
    print(
        f"[jp-catalog] {len(clusters):,} unique priced JP cards ({total_priced_prods:,} variants) "
        f"in {time.perf_counter() - t0:.1f}s",
        flush=True,
    )
    return payload


def download_jp_thumbs(client: httpx.Client, clusters: list[dict[str, Any]], workers: int = 16) -> None:
    JP_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    todo: list[tuple[int, str, Path]] = []
    for cl in clusters:
        pid = int(cl["repPid"])
        out = JP_CACHE_DIR / f"{pid}.jpg"
        if not (out.exists() and out.stat().st_size > 200):
            todo.append((pid, cl["imageUrl"], out))

    print(f"[jp-thumbs] {len(todo):,} thumbnails to download (of {len(clusters):,})", flush=True)
    if not todo:
        return

    t0 = time.perf_counter()
    lock = threading.Lock()
    ok_cnt = 0
    fail_cnt = 0

    def fetch_one(item: tuple[int, str, Path]) -> None:
        nonlocal ok_cnt, fail_cnt
        _, url, out = item
        raw: bytes | None = None
        for attempt in range(3):
            try:
                r = client.get(url)
                if r.status_code == 200 and len(r.content) > 200:
                    raw = r.content
                    break
                if r.status_code == 404:
                    break
            except Exception:
                pass
            time.sleep(0.3 * (attempt + 1))

        if raw:
            tmp = out.with_suffix(".jpg.tmp")
            tmp.write_bytes(raw)
            tmp.replace(out)
            with lock:
                ok_cnt += 1
        else:
            with lock:
                fail_cnt += 1

        with lock:
            done = ok_cnt + fail_cnt
            if done % 2500 == 0 or done == len(todo):
                rate = done / max(0.1, time.perf_counter() - t0)
                print(f"  [jp-thumbs] {done:,}/{len(todo):,} (ok={ok_cnt:,}, fail={fail_cnt:,}, {rate:.0f}/s)", flush=True)

    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
        list(pool.map(fetch_one, todo))


def load_english_cards() -> list[dict[str, Any]]:
    sets = json.loads(SETS_FILE.read_text(encoding="utf-8"))
    en_cards: list[dict[str, Any]] = []
    for s in sets:
        sid = s["id"]
        cfile = CARDS_DIR / f"{sid}.json"
        if not cfile.exists():
            continue
        mpath = ASSETS_DIR / sid / "manifest.json"
        manifest_cards: dict[str, Any] = {}
        if mpath.exists():
            try:
                manifest_cards = json.loads(mpath.read_text(encoding="utf-8")).get("cards", {})
            except Exception:
                manifest_cards = {}

        cards = json.loads(cfile.read_text(encoding="utf-8"))
        rel_date = str(s.get("releaseDate") or "")
        rel_year = int(rel_date[:4]) if len(rel_date) >= 4 and rel_date[:4].isdigit() else 0
        for c in cards:
            cid = c["id"]
            entries = manifest_cards.get(cid) or []
            img_path: Path | None = None
            if entries:
                pref = next((e for e in entries if e.get("variant") == "std"), entries[0])
                for key in ("thumb", "front"):
                    rel = pref.get(key)
                    if rel and (ASSETS_DIR / rel).exists():
                        img_path = ASSETS_DIR / rel
                        break
            if img_path is None:
                continue
            en_cards.append(
                {
                    "id": cid,
                    "setId": sid,
                    "releaseYear": rel_year,
                    "name": c.get("name", ""),
                    "number": c.get("number", ""),
                    "titleNorm": norm_card_title(c.get("name", "")),
                    "supertype": c.get("supertype", ""),
                    "rarity": c.get("rarity", ""),
                    "hp": str(c.get("hp") or ""),
                    "imgPath": str(img_path),
                }
            )
    return en_cards


def compute_card_embeddings(image_paths: list[str]) -> tuple[Any, Any]:
    """
    L2-normalized embeddings from the app's card-scanner model, which tells printings of one
    artwork apart far better than a generic image model. Unreadable images are flagged invalid.
    """
    import numpy as np
    from ai_edge_litert.interpreter import Interpreter
    from PIL import Image

    interpreter = Interpreter(model_path=str(SCANNER_EMBEDDER), num_threads=os.cpu_count())
    interpreter.allocate_tensors()
    inp = interpreter.get_input_details()[0]
    out = interpreter.get_output_details()[0]
    _, height, width, _ = inp["shape"]

    def load(path: str) -> Any:
        try:
            with Image.open(path) as im:
                rgb = im.convert("RGB").resize((int(width), int(height)), Image.Resampling.BILINEAR)
                return np.asarray(rgb, dtype=np.float32) / 255.0
        except OSError:
            return None

    embeddings = np.zeros((len(image_paths), int(out["shape"][-1])), dtype=np.float32)
    valid = np.zeros(len(image_paths), dtype=np.bool_)
    print(f"[embed] scanner embedder on {len(image_paths):,} images...", flush=True)
    t0 = time.perf_counter()
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        for i, pixels in enumerate(pool.map(load, image_paths)):
            if pixels is None:
                continue
            interpreter.set_tensor(inp["index"], pixels[None])
            interpreter.invoke()
            vector = interpreter.get_tensor(out["index"])[0]
            embeddings[i] = vector / np.linalg.norm(vector)
            valid[i] = True
    print(f"[embed] finished {len(image_paths):,} images in {time.perf_counter() - t0:.1f}s", flush=True)
    return embeddings, valid


def match_en_to_jp(
    en_cards: list[dict[str, Any]], jp_clusters: list[dict[str, Any]]
) -> dict[str, dict[str, Any]]:
    import numpy as np

    valid_jp: list[dict[str, Any]] = []
    jp_paths: list[str] = []
    for cl in jp_clusters:
        p = JP_CACHE_DIR / f"{cl['repPid']}.jpg"
        if p.exists() and p.stat().st_size > 200:
            valid_jp.append(cl)
            jp_paths.append(str(p))

    en_emb, en_ok = compute_card_embeddings([c["imgPath"] for c in en_cards])
    jp_emb, jp_ok = compute_card_embeddings(jp_paths)

    jp_by_title: dict[str, list[int]] = {}
    for idx, cl in enumerate(valid_jp):
        if jp_ok[idx]:
            jp_by_title.setdefault(cl["titleNorm"], []).append(idx)
    jp_years = np.array([int(cl.get("publishedYear") or 0) for cl in valid_jp], dtype=np.int32)

    matches: dict[str, dict[str, Any]] = {}
    name_hits = 0
    global_hits = 0

    def record(ec: dict[str, Any], cl: dict[str, Any], score: float, via: str) -> None:
        matches[ec["id"]] = {
            "setId": ec["setId"],
            "clusterKey": cl["key"],
            "groupId": cl["groupId"],
            "groupAbbr": cl["groupAbbr"],
            "groupName": cl["groupName"],
            "jpName": cl["name"],
            "jpNumber": cl["number"],
            "sim": round(score, 4),
            "via": via,
            "variants": cl["variants"],
        }

    # Pass 1: same name, with release-era, HP and print-treatment guards
    unmatched_indices: list[int] = []
    for i, ec in enumerate(en_cards):
        if not en_ok[i]:
            continue
        cands = jp_by_title.get(ec["titleNorm"])
        if not cands:
            unmatched_indices.append(i)
            continue

        en_year = int(ec.get("releaseYear") or 0)
        if en_year > 0:
            era_cands = [j for j in cands if jp_years[j] == 0 or abs(en_year - int(jp_years[j])) <= 4]
        else:
            era_cands = cands
        if not era_cands:
            continue

        if ec["hp"]:
            hp_cands = [j for j in era_cands if not valid_jp[j]["hp"] or valid_jp[j]["hp"] == ec["hp"]]
            if hp_cands:
                era_cands = hp_cands

        treatment = None if GALLERY_NUMBER.match(ec["number"]) else EN_TREATMENTS.get(ec["rarity"])
        treated_cands = [j for j in era_cands if treatment and JP_TREATMENTS.get(valid_jp[j]["rarity"]) == treatment]
        if treated_cands:
            era_cands = treated_cands

        scores = jp_emb[era_cands] @ en_emb[i]
        rank_scores = scores.copy()
        if en_year > 0:
            years = jp_years[era_cands]
            closeness = np.clip(1.0 - np.abs(years - en_year) / 4.0, 0.0, None)
            rank_scores += np.where(years > 0, closeness * 0.03, 0.0)

        best_local = int(np.argmax(rank_scores))
        best_score = float(scores[best_local])
        runner_up = float(np.max(np.delete(scores, best_local))) if len(era_cands) >= 2 else 0.0
        margin = best_score - runner_up

        accept = (
            best_score >= NAME_MATCH_SURE_SIM
            or (best_score >= NAME_MATCH_MIN_SIM and margin >= NAME_MATCH_MIN_MARGIN)
            or (len(era_cands) == 1 and best_score >= SOLE_CANDIDATE_MIN_SIM)
            or (len(treated_cands) == 1 and best_score >= TREATMENT_CONFIRMED_MIN_SIM)
        )
        if accept:
            record(ec, valid_jp[era_cands[best_local]], best_score, "name+art")
            name_hits += 1
        else:
            unmatched_indices.append(i)

    # Pass 2: artwork alone, for Trainers and Items whose JP names predate localization
    for start in range(0, len(unmatched_indices), 512):
        sub = unmatched_indices[start : start + 512]
        sims = en_emb[sub] @ jp_emb.T
        sims[:, ~jp_ok] = -1.0
        top2 = np.argsort(sims, axis=1)[:, -2:]
        for k, en_i in enumerate(sub):
            j_idx = int(top2[k, 1])
            score = float(sims[k, j_idx])
            margin = score - float(sims[k, top2[k, 0]])
            if score < GLOBAL_MATCH_SURE_SIM and (score < GLOBAL_MATCH_MIN_SIM or margin < GLOBAL_MATCH_MIN_MARGIN):
                continue
            ec = en_cards[en_i]
            cl = valid_jp[j_idx]
            en_year = int(ec.get("releaseYear") or 0)
            jp_year = int(jp_years[j_idx])
            if en_year > 0 and jp_year > 0 and abs(en_year - jp_year) > 3:
                continue
            if ec["hp"] and cl["hp"] and ec["hp"] != cl["hp"]:
                continue
            record(ec, cl, score, "global-art")
            global_hits += 1

    print(
        f"[match] matched {len(matches):,}/{len(en_cards):,} EN cards to JP counterparts "
        f"(name+art={name_hits:,}, global-art={global_hits:,})",
        flush=True,
    )
    return matches


def fetch_jp_archive_day(
    day: dt.date,
    client: httpx.Client,
    valid_group_ids: set[int],
    pid_lookup: dict[int, list[tuple[str, str, str]]],
) -> tuple[int, list[tuple[str, str, str, int, int]]] | None:
    day_str = day.isoformat()
    day_offset = (day - EPOCH_DATE).days
    url = f"{ARCHIVE_BASE}/prices-{day_str}.ppmd.7z"

    raw: bytes | None = None
    for attempt in range(3):
        try:
            resp = client.get(url, timeout=30.0)
            if resp.status_code == 404:
                return None
            if resp.status_code == 429:
                wait_s = 65 * (attempt + 1)
                print(f"  [jp-429] {day_str} rate-limited, sleeping {wait_s}s...", flush=True)
                time.sleep(wait_s)
                continue
            resp.raise_for_status()
            raw = resp.content
            break
        except Exception:
            if attempt == 2:
                return None
            time.sleep(2.0 * (attempt + 1))

    if not raw:
        return None

    entries: list[tuple[str, str, str, int, int]] = []
    with tempfile.TemporaryDirectory(prefix="tcgcsv_jp_") as td:
        td_path = Path(td)
        arc = td_path / "a.7z"
        arc.write_bytes(raw)
        out_dir = td_path / "x"
        proc = subprocess.run(
            ["7z", "x", "-y", f"-o{out_dir}", str(arc), f"{day_str}/85/*"],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        if proc.returncode != 0:
            return None

        cat85 = out_dir / day_str / "85"
        if not cat85.exists():
            return None

        for group_dir in cat85.iterdir():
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
                targets = pid_lookup.get(pid)
                if not targets:
                    continue
                cents = round(float(mp) * 100)
                if cents <= 0:
                    continue
                for sid, cid, vkey in targets:
                    entries.append((sid, cid, vkey, pid, cents))

    return day_offset, entries


def merge_jp_into_sidecars(
    matches: dict[str, dict[str, Any]],
    jp_history_by_set: dict[str, dict[str, dict[str, dict[str, Any]]]],
    updated_label: str,
) -> None:
    PRICES_JP_DIR.mkdir(parents=True, exist_ok=True)
    # Save audit/crosswalk map
    crosswalk_path = PRICES_JP_DIR / "en_to_jp.json"
    tmp_cw = crosswalk_path.with_suffix(".json.tmp")
    tmp_cw.write_text(json.dumps(matches, separators=(",", ":")), encoding="utf-8")
    tmp_cw.replace(crosswalk_path)

    # Group metadata by setId
    meta_by_set: dict[str, dict[str, dict[str, str]]] = {}
    for cid, m in matches.items():
        meta_by_set.setdefault(m["setId"], {})[cid] = {
            "n": m["jpNumber"],
            "g": m["groupAbbr"] or m["groupName"],
            "name": m["jpName"],
        }

    # Clear stale jpCards/jpMeta on sets that no longer have matched JP cards
    for p in PRICES_EN_DIR.glob("*.json"):
        if p.name in ("latest.json", "_sync_state.json"):
            continue
        sid = p.stem
        if sid not in jp_history_by_set:
            try:
                obj = json.loads(p.read_text(encoding="utf-8"))
                if "jpCards" in obj or "jpMeta" in obj:
                    obj.pop("jpCards", None)
                    obj.pop("jpMeta", None)
                    tmp = p.with_suffix(".json.tmp")
                    tmp.write_bytes(json.dumps(obj, separators=(",", ":")).encode("utf-8"))
                    tmp.replace(p)
            except Exception:
                pass

    sets_updated = 0
    total_jp_cards = 0
    for sid, jp_cards_map in sorted(jp_history_by_set.items()):
        sidecar_path = PRICES_EN_DIR / f"{sid}.json"
        if sidecar_path.exists():
            payload = json.loads(sidecar_path.read_text(encoding="utf-8"))
        else:
            payload = {
                "setId": sid,
                "groupId": 0,
                "epoch": EPOCH_DATE.isoformat(),
                "updated": updated_label,
                "cards": {},
            }

        payload["jpCards"] = jp_cards_map
        payload["jpMeta"] = meta_by_set.get(sid, {})
        raw_bytes = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        tmp = sidecar_path.with_suffix(".json.tmp")
        tmp.write_bytes(raw_bytes)
        tmp.replace(sidecar_path)
        sets_updated += 1
        total_jp_cards += len(jp_cards_map)

    print(
        f"[jp-flush] embedded JP prices for {total_jp_cards:,} cards across {sets_updated} set sidecars",
        flush=True,
    )


def merge_point(v_obj: dict[str, Any], day_offset: int, cents: int) -> None:
    hist: list[list[int]] = v_obj["h"]
    pos = 0
    while pos < len(hist) and hist[pos][0] < day_offset:
        pos += 1
    if pos < len(hist) and hist[pos][0] == day_offset:
        hist[pos][1] = cents
    else:
        hist.insert(pos, [day_offset, cents])
    compacted: list[list[int]] = []
    for pt in hist:
        if not compacted or compacted[-1][1] != pt[1]:
            compacted.append(pt)
    v_obj["h"] = compacted
    v_obj["m"] = compacted[-1][1]


def main() -> None:
    parser = argparse.ArgumentParser(description="Sync Japanese TCGCSV prices and match EN <-> JP cards")
    parser.add_argument("--refresh-catalog", action="store_true")
    parser.add_argument("--catalog-only", action="store_true", help="Only fetch JP catalog and download thumbnails")
    parser.add_argument(
        "--history-snapshots",
        type=int,
        default=36,
        help="Number of historical archive snapshots to backfill (all the way back to Cat 85 launch in Oct 2024)",
    )
    parser.add_argument(
        "--force-history",
        action="store_true",
        help="Re-fetch all scheduled archive snapshots so newly matched cards also get full history",
    )
    parser.add_argument("--delay", type=float, default=5.2)
    args = parser.parse_args()

    client = make_client(max_conn=24)
    try:
        catalog = fetch_jp_catalog(client, workers=16, refresh=args.refresh_catalog)
        clusters = catalog["clusters"]
        download_jp_thumbs(client, clusters, workers=20)
        if args.catalog_only:
            return

        en_cards = load_english_cards()
        print(f"[en-cards] loaded {len(en_cards):,} local English card images", flush=True)
        matches = match_en_to_jp(en_cards, clusters)

        today = dt.date.today()
        today_offset = (today - EPOCH_DATE).days

        # Seed from any existing JP history already saved in sidecars (by productId)
        existing_hist_by_pid: dict[int, list[list[int]]] = {}
        for p in PRICES_EN_DIR.glob("*.json"):
            if p.name in ("latest.json", "_sync_state.json"):
                continue
            try:
                obj = json.loads(p.read_text(encoding="utf-8"))
                for c_map in (obj.get("jpCards") or {}).values():
                    for v_obj in c_map.values():
                        pid = int(v_obj.get("p") or 0)
                        hist = v_obj.get("h")
                        if pid and hist and len(hist) > len(existing_hist_by_pid.get(pid, [])):
                            existing_hist_by_pid[pid] = hist
            except Exception:
                pass

        # Initialize JP history from live prices + preserved historical points
        jp_history_by_set: dict[str, dict[str, dict[str, dict[str, Any]]]] = {}
        pid_lookup: dict[int, list[tuple[str, str, str]]] = {}
        valid_group_ids: set[int] = set()

        for cid, m in matches.items():
            sid = m["setId"]
            valid_group_ids.add(int(m["groupId"]))
            c_map = jp_history_by_set.setdefault(sid, {}).setdefault(cid, {})
            for vkey, vinfo in m["variants"].items():
                pid = int(vinfo["p"])
                cents = int(vinfo["m"])
                seeded = [list(pt) for pt in existing_hist_by_pid.get(pid, [])]
                v_obj: dict[str, Any] = {"p": pid, "m": cents, "h": seeded or [[today_offset, cents]]}
                merge_point(v_obj, today_offset, cents)
                c_map[vkey] = v_obj
                pid_lookup.setdefault(pid, []).append((sid, cid, vkey))

        # Write live JP prices immediately
        merge_jp_into_sidecars(matches, jp_history_by_set, today.isoformat())

        # Backfill smart spaced archive snapshots all the way back to Category 85 launch (2024-09-25)
        if args.history_snapshots > 0:
            jp_launch = dt.date(2024, 9, 25)
            offsets = [
                3, 7, 14, 21, 30, 45, 60, 75, 90,
                120, 150, 180, 210, 240, 270, 300, 330, 365,
                395, 425, 455, 485, 515, 545, 575, 605, 635,
                665, 695, 725, 755, 785,
            ]
            target_days = [
                today - dt.timedelta(days=d)
                for d in offsets[: args.history_snapshots]
                if (today - dt.timedelta(days=d)) >= jp_launch
            ]
            # Track already-synced archive day offsets in data/prices/jp/_sync_state.json
            jp_state_path = PRICES_JP_DIR / "_sync_state.json"
            synced_jp_days: set[int] = set()
            if jp_state_path.exists():
                try:
                    synced_jp_days = set(json.loads(jp_state_path.read_text(encoding="utf-8")).get("days", []))
                except Exception:
                    pass
            # Also mark days already represented in existing_hist_by_pid
            for hist in existing_hist_by_pid.values():
                for pt in hist:
                    synced_jp_days.add(int(pt[0]))

            pending_days = (
                target_days
                if args.force_history
                else [d for d in target_days if (d - EPOCH_DATE).days not in synced_jp_days]
            )
            print(
                f"[jp-archives] backfilling {len(pending_days)} remaining snapshots back to {jp_launch} "
                f"({len(target_days) - len(pending_days)} already cached)...",
                flush=True,
            )
            ok = 0
            for idx, day in enumerate(pending_days, 1):
                t_req = time.perf_counter()
                res = fetch_jp_archive_day(day, client, valid_group_ids, pid_lookup)
                day_off = (day - EPOCH_DATE).days
                if res is not None:
                    _, entries = res
                    for sid, cid, vkey, pid, cents in entries:
                        v_obj = jp_history_by_set.get(sid, {}).get(cid, {}).get(vkey)
                        if v_obj is not None:
                            merge_point(v_obj, day_off, cents)
                    synced_jp_days.add(day_off)
                    ok += 1
                    print(f"  [{idx:2d}/{len(pending_days)}] {day} -> {len(entries):,} JP prices", flush=True)
                else:
                    print(f"  [{idx:2d}/{len(pending_days)}] {day} -> skipped/404", flush=True)
                sleep_left = args.delay - (time.perf_counter() - t_req)
                if sleep_left > 0 and idx < len(pending_days):
                    time.sleep(sleep_left)

            PRICES_JP_DIR.mkdir(parents=True, exist_ok=True)
            jp_state_path.write_text(
                json.dumps({"updated": today.isoformat(), "days": sorted(synced_jp_days)}, separators=(",", ":")),
                encoding="utf-8",
            )
            if ok > 0:
                merge_jp_into_sidecars(matches, jp_history_by_set, today.isoformat())
    finally:
        client.close()


if __name__ == "__main__":
    main()
