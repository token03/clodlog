#!/usr/bin/env python3
"""
Resumable legacy card & set-logo mirror for Clodlog.

Eliminates hotlinking to images.pokemontcg.io and images.scrydex.com by:
  1. Downloading all 177 set logos and symbols -> data/assets/_sets/<setId>_{logo,symbol}.webp
     and writing data/assets/_sets/manifest.json.
  2. Downloading any card across all 177 sets in pokemon-tcg-data/cards/en/*.json whose
     std front/thumb is not yet in data/assets/<setId>/manifest.json, encoding crisp WebP
     fronts (up to 733x1024) + thumbs (260px wide), and merging cleanly into each set's
     manifest.json without touching existing Malie foil/etch entries. Cards whose catalog
     image URLs are dead fall back to Scrydex, which hosts every card by id.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import io
import json
import threading
import time
from pathlib import Path
from typing import Any

import httpx
from PIL import Image

USER_AGENT = "clodlog-asset-mirror/1.0 (personal non-commercial card viewer)"

REPO_ROOT = Path(__file__).resolve().parents[2]
TCG_DATA_DIR = REPO_ROOT / "pokemon-tcg-data" / "cards" / "en"
TCG_SETS_FILE = REPO_ROOT / "pokemon-tcg-data" / "sets" / "en.json"
ASSETS_DIR = REPO_ROOT / "data" / "assets"
SETS_ASSET_DIR = ASSETS_DIR / "_sets"

FRONT_MAX_W = 733
FRONT_MAX_H = 1024
THUMB_W = 260
SCRYDEX_BASE = "https://images.scrydex.com/pokemon"


def make_client(max_conn: int) -> httpx.Client:
    return httpx.Client(
        http2=True,
        timeout=httpx.Timeout(25.0, connect=10.0),
        limits=httpx.Limits(max_connections=max_conn, max_keepalive_connections=max_conn),
        headers={"User-Agent": USER_AGENT},
        follow_redirects=True,
    )


def fetch_bytes(client: httpx.Client, url: str, retries: int = 4) -> bytes | None:
    for attempt in range(retries):
        try:
            resp = client.get(url)
            if resp.status_code == 404:
                return None
            if resp.status_code in (429, 500, 502, 503, 504):
                time.sleep(1.5 * (attempt + 1))
                continue
            resp.raise_for_status()
            if resp.content:
                return resp.content
        except Exception:
            if attempt == retries - 1:
                return None
            time.sleep(0.8 * (attempt + 1))
    return None


def encode_webp(raw: bytes, out_path: Path, max_w: int, max_h: int, quality: int, keep_alpha: bool = False) -> bool:
    try:
        with Image.open(io.BytesIO(raw)) as im:
            im.load()
            if keep_alpha:
                im = im.convert("RGBA")
            else:
                im = im.convert("RGB")
            w, h = im.size
            scale = min(max_w / max(1, w), max_h / max(1, h), 1.0)
            if scale < 1.0:
                nw = max(1, round(w * scale))
                nh = max(1, round(h * scale))
                im = im.resize((nw, nh), Image.Resampling.LANCZOS)
            out_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = out_path.with_suffix(".webp.tmp")
            im.save(tmp, format="WEBP", quality=quality, method=4)
            tmp.replace(out_path)
            return True
    except Exception:
        return False


def encode_card_pair(raw: bytes, front_path: Path, thumb_path: Path) -> bool:
    try:
        with Image.open(io.BytesIO(raw)) as im:
            im.load()
            rgb = im.convert("RGB")
            w, h = rgb.size
            scale = min(FRONT_MAX_W / max(1, w), FRONT_MAX_H / max(1, h), 1.0)
            front = (
                rgb.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.Resampling.LANCZOS)
                if scale < 1.0
                else rgb
            )
            fw, fh = front.size
            th = max(1, round(fh * (THUMB_W / max(1, fw))))
            thumb = front.resize((THUMB_W, th), Image.Resampling.LANCZOS)

            front_path.parent.mkdir(parents=True, exist_ok=True)
            thumb_path.parent.mkdir(parents=True, exist_ok=True)
            tmp_f = front_path.with_suffix(".webp.tmp")
            tmp_t = thumb_path.with_suffix(".webp.tmp")
            front.save(tmp_f, format="WEBP", quality=88, method=4)
            thumb.save(tmp_t, format="WEBP", quality=82, method=4)
            tmp_f.replace(front_path)
            tmp_t.replace(thumb_path)
            return True
    except Exception:
        return False


def sync_set_logos(client: httpx.Client, sets: list[dict[str, Any]], workers: int) -> None:
    SETS_ASSET_DIR.mkdir(parents=True, exist_ok=True)
    manifest_path = SETS_ASSET_DIR / "manifest.json"
    manifest: dict[str, dict[str, str]] = {}
    if manifest_path.exists():
        try:
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        except Exception:
            manifest = {}

    tasks: list[tuple[str, str, str, Path]] = []
    for s in sets:
        sid = s["id"]
        imgs = s.get("images") or {}
        for kind in ("logo", "symbol"):
            url = imgs.get(kind)
            if not url:
                continue
            out = SETS_ASSET_DIR / f"{sid}_{kind}.webp"
            if out.exists() and out.stat().st_size > 0:
                manifest.setdefault(sid, {})[kind] = f"_sets/{sid}_{kind}.webp"
            else:
                tasks.append((sid, kind, url, out))

    print(f"[sets] {len(tasks)} missing set logos/symbols to download (of {len(sets) * 2})", flush=True)

    lock = threading.Lock()
    done = 0
    failed = 0

    def work(item: tuple[str, str, str, Path]) -> None:
        nonlocal done, failed
        sid, kind, url, out = item
        raw = fetch_bytes(client, url)
        max_w = 512 if kind == "logo" else 128
        max_h = 256 if kind == "logo" else 128
        ok = bool(raw) and encode_webp(raw, out, max_w=max_w, max_h=max_h, quality=90, keep_alpha=True)
        with lock:
            if ok:
                manifest.setdefault(sid, {})[kind] = f"_sets/{sid}_{kind}.webp"
                done += 1
            else:
                failed += 1

    if tasks:
        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
            list(pool.map(work, tasks))

    tmp = manifest_path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(manifest, separators=(",", ":"), sort_keys=True), encoding="utf-8")
    tmp.replace(manifest_path)
    print(f"[sets] done={done}, failed={failed}, manifest_sets={len(manifest)}", flush=True)


def load_manifest(set_id: str) -> dict[str, Any]:
    path = ASSETS_DIR / set_id / "manifest.json"
    if path.exists():
        try:
            obj = json.loads(path.read_text(encoding="utf-8"))
            if isinstance(obj.get("cards"), dict):
                return obj
        except Exception:
            pass
    return {"setId": set_id, "cards": {}}


def save_manifest(set_id: str, manifest: dict[str, Any]) -> None:
    out_dir = ASSETS_DIR / set_id
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / "manifest.json"
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")
    tmp.replace(path)


def sync_missing_cards(client: httpx.Client, sets: list[dict[str, Any]], workers: int) -> None:
    total_missing = 0
    set_work: list[tuple[str, dict[str, Any], list[dict[str, Any]]]] = []

    for s in sets:
        sid = s["id"]
        cards_file = TCG_DATA_DIR / f"{sid}.json"
        if not cards_file.exists():
            continue
        cards = json.loads(cards_file.read_text(encoding="utf-8"))
        manifest = load_manifest(sid)
        existing_cards = manifest["cards"]
        missing: list[dict[str, Any]] = []
        changed_manifest = False

        for c in cards:
            cid = c["id"]
            entries = existing_cards.get(cid)
            if entries:
                # Verify front file actually exists on disk
                first = entries[0]
                front_rel = first.get("front")
                thumb_rel = first.get("thumb")
                if (
                    front_rel
                    and thumb_rel
                    and (ASSETS_DIR / front_rel).exists()
                    and (ASSETS_DIR / thumb_rel).exists()
                ):
                    continue

            front_rel = f"{sid}/front/{cid}_std.webp"
            thumb_rel = f"{sid}/thumb/{cid}_std.webp"
            if (ASSETS_DIR / front_rel).exists() and (ASSETS_DIR / thumb_rel).exists():
                existing_cards[cid] = [
                    {
                        "variant": "std",
                        "foilType": None,
                        "foilMask": None,
                        "front": front_rel,
                        "thumb": thumb_rel,
                        "foil": None,
                        "etch": None,
                    }
                ]
                changed_manifest = True
                continue
            missing.append(c)

        if changed_manifest and not missing:
            save_manifest(sid, manifest)
        if missing:
            set_work.append((sid, manifest, missing))
            total_missing += len(missing)

    print(f"[cards] {total_missing:,} missing cards across {len(set_work)} sets", flush=True)
    if total_missing == 0:
        return

    t0 = time.perf_counter()
    completed = 0
    failed = 0

    for set_idx, (sid, manifest, missing) in enumerate(set_work, 1):
        lock = threading.Lock()
        set_ok = 0
        set_fail = 0

        def download_card(c: dict[str, Any]) -> None:
            nonlocal set_ok, set_fail
            cid = c["id"]
            imgs = c.get("images") or {}
            candidates = [imgs.get("large"), imgs.get("small"), f"{SCRYDEX_BASE}/{cid}/large"]
            raw = None
            for url in candidates:
                if url and not raw:
                    raw = fetch_bytes(client, url)
            front_rel = f"{sid}/front/{cid}_std.webp"
            thumb_rel = f"{sid}/thumb/{cid}_std.webp"
            ok = bool(raw) and encode_card_pair(raw, ASSETS_DIR / front_rel, ASSETS_DIR / thumb_rel)
            with lock:
                if ok:
                    manifest["cards"][cid] = [
                        {
                            "variant": "std",
                            "foilType": None,
                            "foilMask": None,
                            "front": front_rel,
                            "thumb": thumb_rel,
                            "foil": None,
                            "etch": None,
                        }
                    ]
                    set_ok += 1
                else:
                    set_fail += 1

        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
            list(pool.map(download_card, missing))

        save_manifest(sid, manifest)
        completed += set_ok
        failed += set_fail
        elapsed = time.perf_counter() - t0
        rate = completed / max(0.1, elapsed)
        print(
            f"  [{set_idx:3d}/{len(set_work)}] {sid:<12} +{set_ok:3d} (fail={set_fail}) | "
            f"total={completed:,}/{total_missing:,} ({rate:.1f}/s)",
            flush=True,
        )


def main() -> None:
    parser = argparse.ArgumentParser(description="Mirror remaining legacy Pokémon cards & set logos locally")
    parser.add_argument("--workers", type=int, default=8, help="Concurrent HTTP/2 workers")
    parser.add_argument("--logos-only", action="store_true")
    args = parser.parse_args()

    sets = json.loads(TCG_SETS_FILE.read_text(encoding="utf-8"))
    client = make_client(max_conn=max(12, args.workers * 2))
    try:
        sync_set_logos(client, sets, workers=args.workers)
        if not args.logos_only:
            sync_missing_cards(client, sets, workers=args.workers)
    finally:
        client.close()


if __name__ == "__main__":
    main()
