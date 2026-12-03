#!/usr/bin/env python3
"""
Resumable Malie.io + RTX GPU asset pipeline for Clodlog.

Downloads front, foil, and etch textures politely from Malie's TCGL archive
(supporting both structured SV/ME JSON exports and BW/XY/SM/SWSH legacy sets
via pokemon-tcg-data), upscales 367x512 foil masks to 733x1024 on CUDA FP16
using RealESRGAN Compact (realesr-general-x4v3), encodes crisp WebP outputs,
and writes per-set manifest.json files for apps/api.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import re
import shutil
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image
from spandrel import ModelLoader

try:
    import httpx
except ImportError:
    httpx = None  # type: ignore[assignment]

MALIE_INDEX_URL = "https://cdn.malie.io/file/malie-io/tcgl/export/index.json"
MALIE_EXPORT_BASE = "https://cdn.malie.io/file/malie-io/tcgl/export/"
MALIE_PNG_BASE = "https://cdn.malie.io/file/malie-io/tcgl/cards/png/en/"
WEIGHTS_URL = (
    "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/"
    "realesr-general-x4v3.pth"
)
USER_AGENT = "clodlog-asset-sync/1.0 (personal non-commercial card viewer)"

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUT_DIR = REPO_ROOT / "data" / "assets"
DEFAULT_CACHE_DIR = REPO_ROOT / "data" / "cache"
DEFAULT_WEIGHTS_PATH = REPO_ROOT / "data" / "weights" / "realesr-general-x4v3.pth"
TCG_DATA_DIR = REPO_ROOT / "pokemon-tcg-data" / "cards" / "en"
TCG_SETS_FILE = REPO_ROOT / "pokemon-tcg-data" / "sets" / "en.json"


_HTTP_CLIENT: Any = None


def get_http_client() -> Any:
    global _HTTP_CLIENT
    if _HTTP_CLIENT is None and httpx is not None:
        _HTTP_CLIENT = httpx.Client(
            http2=True,
            timeout=httpx.Timeout(25.0, connect=10.0),
            limits=httpx.Limits(max_connections=32, max_keepalive_connections=32),
            headers={"User-Agent": USER_AGENT},
            follow_redirects=True,
        )
    return _HTTP_CLIENT


def http_get_bytes(url: str, timeout: int = 25, retries: int = 3) -> bytes | None:
    client = get_http_client()
    for attempt in range(retries):
        try:
            if client is not None:
                resp = client.get(url, timeout=timeout)
                if resp.status_code == 404:
                    return None
                resp.raise_for_status()
                return resp.content
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.read()
        except urllib.error.HTTPError as err:
            if err.code == 404:
                return None
            if attempt + 1 >= retries:
                raise
            time.sleep(0.5 * (attempt + 1))
        except Exception as err:
            if httpx is not None and isinstance(err, httpx.HTTPStatusError) and err.response.status_code == 404:
                return None
            if attempt + 1 >= retries:
                raise
            time.sleep(0.5 * (attempt + 1))
    return None


def http_get_json(url: str) -> Any:
    raw = http_get_bytes(url)
    if raw is None:
        raise RuntimeError(f"404 fetching {url}")
    return json.loads(raw.decode("utf-8"))


def ensure_weights(weights_path: Path) -> Path:
    if weights_path.exists() and weights_path.stat().st_size > 1_000_000:
        return weights_path
    weights_path.parent.mkdir(parents=True, exist_ok=True)
    print(f"[weights] downloading {WEIGHTS_URL} -> {weights_path}")
    data = http_get_bytes(WEIGHTS_URL, timeout=60)
    if not data:
        raise RuntimeError("Failed to download RealESRGAN Compact weights")
    weights_path.write_bytes(data)
    return weights_path


MALIE_TO_TCG_SET_ID = {
    "me5-5": "me55",
    "me5-5m": "me55",
    "svbsp": "svp",
    "swsh12-5a": "swsh12pt5gg",
    "swsh12a": "swsh12tg",
    "swsh11a": "swsh11tg",
    "swsh10a": "swsh10tg",
    "swsh9a": "swsh9tg",
    "swsh10-5": "pgo",
    "swsh7-5": "cel25",
    "swsh4-5": "swsh45",
    "swsh3-5": "swsh35",
    "swshbsp": "swshp",
    "sm11-5": "sm115",
    "sm7-5": "sm75",
    "sm3-5": "sm35",
    "smbsp": "smp",
    "xybsp": "xyp",
    "bwbsp": "bwp",
}
TCG_TO_MALIE_SET_ID = {
    "me55": "me5-5",
    "svp": "svbsp",
    "swsh12pt5gg": "swsh12-5a",
    "swsh12tg": "swsh12a",
    "swsh11tg": "swsh11a",
    "swsh10tg": "swsh10a",
    "swsh9tg": "swsh9a",
    "pgo": "swsh10-5",
    "cel25": "swsh7-5",
    "swsh45": "swsh4-5",
    "swsh35": "swsh3-5",
    "swshp": "swshbsp",
    "sm115": "sm11-5",
    "sm75": "sm7-5",
    "sm35": "sm3-5",
    "smp": "smbsp",
    "xyp": "xybsp",
    "bwp": "bwbsp",
}
PREFIX_STRIP_SETS = {
    "swshbsp",
    "smbsp",
    "xybsp",
    "bwbsp",
    "swsh12-5a",
    "swsh12a",
    "swsh11a",
    "swsh10a",
    "swsh9a",
}
# Subsets stored sequentially after the parent set's main cards on Malie CDN
OFFSET_SUBSETS: dict[str, tuple[str, int]] = {
    "swsh45sv": ("swsh4-5", 73),
    "sma": ("sm11-5", 69),
}
RGB_NUMERATOR_MAP = {
    "1": "R",
    "2": "G",
    "3": "B",
}


def normalize_tcg_data_set_id(malie_set_id: str) -> str:
    if malie_set_id in MALIE_TO_TCG_SET_ID:
        return MALIE_TO_TCG_SET_ID[malie_set_id]
    return malie_set_id.replace("-5", "pt5")


def normalize_malie_set_id(tcg_set_id: str) -> str:
    if tcg_set_id in TCG_TO_MALIE_SET_ID:
        return TCG_TO_MALIE_SET_ID[tcg_set_id]
    return tcg_set_id.replace("pt5", "-5")


class FoilUpscaler:
    def __init__(self, weights_path: Path, batch_size: int = 16) -> None:
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        self.use_fp16 = self.device == "cuda"
        self.batch_size = batch_size
        if self.device == "cuda":
            torch.backends.cudnn.benchmark = True
        model = ModelLoader().load_from_file(str(weights_path))
        model.to(self.device).eval()
        if self.use_fp16:
            model.half()
        self.model = model
        print(
            f"[gpu] loaded {model.architecture.name} on {self.device}"
            + (f" ({torch.cuda.get_device_name(0)}, fp16)" if self.use_fp16 else ""),
            flush=True,
        )

    def upscale_batch(
        self, items: list[tuple[np.ndarray, tuple[int, int]]]
    ) -> list[np.ndarray]:
        if not items:
            return []
        # Group by identical (input_shape, target_size) so resize + grayscale stay 100% on GPU
        by_key: dict[tuple[tuple[int, int], tuple[int, int]], list[int]] = {}
        for idx, (arr, target_size) in enumerate(items):
            key = ((arr.shape[1], arr.shape[0]), target_size)
            by_key.setdefault(key, []).append(idx)

        ordered: list[np.ndarray | None] = [None] * len(items)
        dtype = torch.float16 if self.use_fp16 else torch.float32

        for (_in_size, (tgt_w, tgt_h)), indices in by_key.items():
            for start in range(0, len(indices), self.batch_size):
                chunk = indices[start : start + self.batch_size]
                stacked = np.stack([items[i][0] for i in chunk])
                batch = (
                    torch.from_numpy(stacked)
                    .permute(0, 3, 1, 2)
                    .to(self.device, non_blocking=True)
                    .to(dtype)
                    .div_(255.0)
                )
                with torch.inference_mode():
                    out = self.model(batch).clamp_(0, 1)
                    out_gray = out.mean(dim=1, keepdim=True)
                    if out_gray.shape[2] != tgt_h or out_gray.shape[3] != tgt_w:
                        out_gray = F.interpolate(
                            out_gray,
                            size=(tgt_h, tgt_w),
                            mode="bicubic",
                            align_corners=False,
                            antialias=True,
                        ).clamp_(0, 1)
                    out_u8 = (out_gray.squeeze(1) * 255.0 + 0.5).to(torch.uint8).cpu().numpy()
                for local_i, orig_idx in enumerate(chunk):
                    ordered[orig_idx] = out_u8[local_i]

        if self.device == "cuda":
            torch.cuda.synchronize()
        return [arr for arr in ordered if arr is not None]


def download_to_cache(url: str, dest: Path) -> Path | None:
    if dest.exists() and dest.stat().st_size > 0:
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    raw = http_get_bytes(url)
    if raw is None:
        return None
    tmp = dest.with_suffix(dest.suffix + ".tmp")
    tmp.write_bytes(raw)
    tmp.replace(dest)
    return dest


def extract_malie_set_jobs(
    malie_set_id: str, index_en: dict[str, Any]
) -> list[dict[str, Any]]:
    """Build variant jobs either from Malie's structured JSON export or pokemon-tcg-data."""
    if malie_set_id in index_en:
        meta = index_en[malie_set_id]
        cards = http_get_json(MALIE_EXPORT_BASE + meta["path"])
        jobs: list[dict[str, Any]] = []
        for card in cards:
            pngs = card.get("images", {}).get("tcgl", {}).get("png", {})
            if "front" not in pngs:
                continue
            num_raw = card.get("collector_number", {}).get("numerator", "")
            denom = card.get("collector_number", {}).get("denominator", "")
            num_clean = num_raw.lstrip("0") or num_raw
            if denom == "RGB" and num_clean in RGB_NUMERATOR_MAP:
                num_clean = RGB_NUMERATOR_MAP[num_clean]
            tcgl = card.get("ext", {}).get("tcgl", {})
            card_id_malie = tcgl.get("cardID", f"{malie_set_id}_{num_clean}")
            variant = "std"
            parts = card_id_malie.split("_")
            if len(parts) >= 3:
                variant = parts[-1]
            foil = card.get("foil") or {}
            rarity = (card.get("rarity") or {}).get("designation")
            jobs.append(
                {
                    "tcgSetId": normalize_tcg_data_set_id(malie_set_id),
                    "malieSetId": malie_set_id,
                    "number": num_clean,
                    "paddedNumber": num_raw,
                    "variant": variant,
                    "name": card.get("name", ""),
                    "rarity": rarity,
                    "foilType": foil.get("type"),
                    "foilMask": foil.get("mask"),
                    "frontUrl": pngs.get("front"),
                    "foilUrl": pngs.get("foil"),
                    "etchUrl": pngs.get("etch"),
                }
            )
        return jobs

    # Fallback for older PTCGL eras (swsh, sm, xy, bw) using pokemon-tcg-data numbers
    tcg_set_id = normalize_tcg_data_set_id(malie_set_id)
    tcg_file = TCG_DATA_DIR / f"{tcg_set_id}.json"
    if not tcg_file.exists():
        raise RuntimeError(
            f"Set '{malie_set_id}' not in Malie index and '{tcg_file}' not found"
        )

    cards = json.loads(tcg_file.read_text(encoding="utf-8"))
    offset_cfg = OFFSET_SUBSETS.get(tcg_set_id)
    cdn_folder = offset_cfg[0] if offset_cfg else malie_set_id
    num_offset = offset_cfg[1] if offset_cfg else 0

    jobs = []
    for card in cards:
        num = str(card.get("number", ""))
        if offset_cfg:
            m = re.search(r"(\d+)$", num)
            padded = str(int(m.group(1)) + num_offset).zfill(3) if m else num
        elif malie_set_id in PREFIX_STRIP_SETS:
            m = re.search(r"(\d+)$", num)
            padded = m.group(1).zfill(3) if m else num
        else:
            padded = num.zfill(3) if num.isdigit() else num
        base = f"{MALIE_PNG_BASE}{cdn_folder}/{cdn_folder}_en_{padded}_std"
        jobs.append(
            {
                "tcgSetId": tcg_set_id,
                "malieSetId": malie_set_id,
                "number": num,
                "paddedNumber": padded,
                "variant": "std",
                "name": card.get("name", ""),
                "rarity": card.get("rarity"),
                "foilType": None,
                "foilMask": None,
                "frontUrl": f"{base}.png",
                "foilUrl": f"{base}.foil.png",
                "etchUrl": f"{base}.etch.png",
            }
        )
    return jobs


def process_set(
    malie_set_id: str,
    index_en: dict[str, Any],
    upscaler: FoilUpscaler,
    out_dir: Path,
    cache_dir: Path,
    max_workers: int,
    limit: int | None,
    keep_cache: bool = False,
) -> dict[str, Any]:
    t0 = time.perf_counter()
    jobs = extract_malie_set_jobs(malie_set_id, index_en)
    if limit is not None:
        jobs = jobs[:limit]

    tcg_set_id = normalize_tcg_data_set_id(malie_set_id)
    set_out = out_dir / tcg_set_id
    set_cache = cache_dir / malie_set_id
    set_out.mkdir(parents=True, exist_ok=True)

    # Fast skip if this exact Malie set already finished cleanly
    manifest_path = set_out / "manifest.json"
    if limit is None and manifest_path.exists():
        try:
            existing_mf = json.loads(manifest_path.read_text(encoding="utf-8"))
            if existing_mf.get("malieSetId") == malie_set_id and existing_mf.get("cardCount", 0) > 0:
                print(f"[{malie_set_id} -> {tcg_set_id}] already synced ({existing_mf['cardCount']} cards), skipping", flush=True)
                return existing_mf
        except Exception:
            pass

    print(f"\n[{malie_set_id} -> {tcg_set_id}] {len(jobs)} variants queued", flush=True)

    # 1. Parallel HTTP/2 keep-alive download of raw assets into local cache
    t_dl = time.perf_counter()
    def fetch_job(job: dict[str, Any]) -> dict[str, Any]:
        slug = f"{job['number']}_{job['variant']}"
        front_p = (
            download_to_cache(job["frontUrl"], set_cache / f"{slug}.front.png")
            if job.get("frontUrl")
            else None
        )
        foil_p = (
            download_to_cache(job["foilUrl"], set_cache / f"{slug}.foil.png")
            if job.get("foilUrl") and front_p is not None
            else None
        )
        etch_p = (
            download_to_cache(job["etchUrl"], set_cache / f"{slug}.etch.png")
            if job.get("etchUrl") and front_p is not None
            else None
        )
        return {**job, "slug": slug, "frontPath": front_p, "foilPath": foil_p, "etchPath": etch_p}

    with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as pool:
        fetched = list(pool.map(fetch_job, jobs))
    dl_sec = time.perf_counter() - t_dl

    # 2. Parallel decode + GPU upscale (resize & grayscale happen on GPU) + parallel WebP save
    def load_foil_job(item: dict[str, Any]) -> tuple[np.ndarray, tuple[int, int], Path] | None:
        if not item["frontPath"] or not item["foilPath"]:
            return None
        foil_webp = set_out / f"{item['slug']}.foil.webp"
        if foil_webp.exists():
            return None
        with Image.open(item["frontPath"]) as f_im:
            target_size = f_im.size
        with Image.open(item["foilPath"]) as im:
            arr = np.asarray(im.convert("RGB"), dtype=np.uint8)
        return (arr, target_size, foil_webp)

    t_gpu = time.perf_counter()
    with concurrent.futures.ThreadPoolExecutor(max_workers=min(max_workers, 12)) as pool:
        foil_queue = [r for r in pool.map(load_foil_job, fetched) if r is not None]

    if foil_queue:
        upscaled = upscaler.upscale_batch([(arr, sz) for arr, sz, _ in foil_queue])
        def save_foil(pair: tuple[Path, np.ndarray]) -> None:
            dest_path, arr_u8 = pair
            Image.fromarray(arr_u8, mode="L").save(dest_path, "WEBP", quality=80, method=4)
        with concurrent.futures.ThreadPoolExecutor(max_workers=min(max_workers, 12)) as pool:
            list(pool.map(save_foil, [(dest, up) for (_, _, dest), up in zip(foil_queue, upscaled)]))
    gpu_sec = time.perf_counter() - t_gpu

    # 3. Parallel CPU encode fronts, thumbs, and 4-bit lossless etch maps
    def encode_item(item: dict[str, Any]) -> dict[str, Any] | None:
        if not item["frontPath"]:
            return None
        slug = item["slug"]
        front_webp = set_out / f"{slug}.front.webp"
        thumb_webp = set_out / f"{slug}.thumb.webp"
        foil_webp = set_out / f"{slug}.foil.webp"
        etch_webp = set_out / f"{slug}.etch.webp"

        if not front_webp.exists() or not thumb_webp.exists():
            with Image.open(item["frontPath"]) as im:
                rgba = im.convert("RGBA")
                if not front_webp.exists():
                    rgba.save(front_webp, "WEBP", quality=84, method=4)
                if not thumb_webp.exists():
                    th_w = 300
                    th_h = round(rgba.height * (th_w / rgba.width))
                    rgba.resize((th_w, th_h), Image.Resampling.LANCZOS).save(
                        thumb_webp, "WEBP", quality=80, method=3
                    )

        if item["etchPath"] and not etch_webp.exists():
            with Image.open(item["etchPath"]) as im:
                arr = np.asarray(im.convert("L")) & 0xF0
                Image.fromarray(arr, mode="L").save(
                    etch_webp, "WEBP", lossless=True, method=2
                )

        return {
            "cardId": f"{tcg_set_id}-{item['number']}",
            "number": item["number"],
            "variant": item["variant"],
            "name": item["name"],
            "rarity": item["rarity"],
            "foilType": item["foilType"],
            "foilMask": item["foilMask"],
            "front": f"{tcg_set_id}/{front_webp.name}",
            "thumb": f"{tcg_set_id}/{thumb_webp.name}",
            "foil": f"{tcg_set_id}/{foil_webp.name}" if foil_webp.exists() else None,
            "etch": f"{tcg_set_id}/{etch_webp.name}" if etch_webp.exists() else None,
        }

    with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as pool:
        encoded = [e for e in pool.map(encode_item, fetched) if e is not None]

    if not encoded:
        if not keep_cache and set_cache.exists():
            shutil.rmtree(set_cache, ignore_errors=True)
        print(f"[{malie_set_id}] skipped (0 assets available on Malie)")
        return {"setId": tcg_set_id, "cardCount": 0, "variantCount": 0}

    # Merge into existing manifest when multiple Malie exports target one set (e.g. me5-5 + me5-5m -> me55)
    manifest_path = set_out / "manifest.json"
    by_card: dict[str, list[dict[str, Any]]] = {}
    if manifest_path.exists():
        existing = json.loads(manifest_path.read_text(encoding="utf-8"))
        if existing.get("malieSetId") != malie_set_id:
            by_card.update(existing.get("cards", {}))

    for entry in encoded:
        by_card.setdefault(entry["cardId"], [])
        by_card[entry["cardId"]] = [
            v for v in by_card[entry["cardId"]] if v["variant"] != entry["variant"]
        ]
        by_card[entry["cardId"]].append(entry)

    total_variants = sum(len(vs) for vs in by_card.values())
    manifest = {
        "setId": tcg_set_id,
        "malieSetId": malie_set_id,
        "variantCount": total_variants,
        "cardCount": len(by_card),
        "cards": by_card,
    }
    manifest_tmp = manifest_path.with_suffix(".json.tmp")
    manifest_tmp.write_text(
        json.dumps(manifest, separators=(",", ":")), encoding="utf-8"
    )
    manifest_tmp.replace(manifest_path)

    # Best-effort poke to local dev API so newly synced set goes live immediately
    try:
        req = urllib.request.Request(
            "http://127.0.0.1:3000/assets/reload",
            method="POST",
            data=b"",
            headers={"User-Agent": USER_AGENT},
        )
        with urllib.request.urlopen(req, timeout=2):
            pass
    except Exception:
        pass

    if not keep_cache and set_cache.exists():
        shutil.rmtree(set_cache, ignore_errors=True)

    elapsed = time.perf_counter() - t0
    size_mb = sum(p.stat().st_size for p in set_out.glob("*.webp")) / (1024 * 1024)
    print(
        f"[{malie_set_id}] done in {elapsed:.1f}s "
        f"(dl={dl_sec:.1f}s, gpu+foil={gpu_sec:.1f}s for {len(foil_queue)} foils) | "
        f"{len(by_card)} cards / {len(encoded)} variants | {size_mb:.1f} MB WebP",
        flush=True,
    )
    return manifest


def build_all_eras_targets(index_en: dict[str, Any]) -> list[str]:
    """Order sets newest-first: all Malie structured sets (ME + SV) followed by SWSH/SM/XY/BW."""
    seen: set[str] = set()
    ordered: list[str] = []

    def add(sid: str) -> None:
        if sid not in seen:
            seen.add(sid)
            ordered.append(sid)

    # 1. All non-empty structured Malie sets, newest Mega & SV first
    sets_meta = json.loads(TCG_SETS_FILE.read_text(encoding="utf-8"))
    sets_newest = sorted(
        sets_meta, key=lambda s: s.get("releaseDate", ""), reverse=True
    )

    for s in sets_newest:
        msid = normalize_malie_set_id(s["id"])
        if msid in index_en and index_en[msid].get("num", 0) > 0:
            add(msid)
            if msid == "me5-5" and "me5-5m" in index_en:
                add("me5-5m")

    # Any remaining structured Malie sets (e.g. mebsp, svalt, mee)
    for k, v in sorted(index_en.items(), reverse=True):
        if v.get("num", 0) > 0:
            add(k)

    # 2. Legacy PTCGL eras (SWSH, SM, XY, BW) newest-first
    ptcgl_eras = {"Sword & Shield", "Sun & Moon", "XY", "Black & White"}
    for s in sets_newest:
        if s.get("series") not in ptcgl_eras:
            continue
        add(normalize_malie_set_id(s["id"]))

    return ordered


def main() -> None:
    parser = argparse.ArgumentParser(description="Clodlog GPU card asset pipeline")
    parser.add_argument(
        "--sets",
        nargs="*",
        help="Malie or pokemon-tcg-data set IDs (e.g. sv8-5 me6 swsh12-5 bw1)",
    )
    parser.add_argument(
        "--all-malie",
        action="store_true",
        help="Process all en-US sets in Malie's current index (all SV + Mega sets)",
    )
    parser.add_argument(
        "--all-eras",
        action="store_true",
        help="Process all Malie sets (Mega + SV) followed by SWSH, SM, XY, and BW sets",
    )
    parser.add_argument("--limit", type=int, default=None, help="Limit variants per set")
    parser.add_argument("--workers", type=int, default=24, help="HTTP/2 & CPU worker threads")
    parser.add_argument("--batch-size", type=int, default=16, help="GPU upscale batch size")
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_OUT_DIR)
    parser.add_argument("--cache-dir", type=Path, default=DEFAULT_CACHE_DIR)
    parser.add_argument(
        "--keep-cache",
        action="store_true",
        help="Keep raw downloaded PNGs in data/cache after encoding WebPs (default deletes per-set cache)",
    )
    args = parser.parse_args()

    index = http_get_json(MALIE_INDEX_URL)
    index_en: dict[str, Any] = index["en-US"]

    if args.all_eras:
        target_sets = build_all_eras_targets(index_en)
    elif args.all_malie:
        target_sets = [k for k, v in index_en.items() if v.get("num", 0) > 0]
    elif args.sets:
        target_sets = [normalize_malie_set_id(s) for s in args.sets]
    else:
        print("Pass --sets <id...>, --all-malie, or --all-eras")
        sys.exit(1)

    print(f"[pipeline] {len(target_sets)} sets queued", flush=True)
    weights = ensure_weights(DEFAULT_WEIGHTS_PATH)
    upscaler = FoilUpscaler(weights, batch_size=args.batch_size)

    for idx, set_id in enumerate(target_sets, 1):
        print(f"\n=== [{idx}/{len(target_sets)}] {set_id} ===", flush=True)
        try:
            process_set(
                malie_set_id=set_id,
                index_en=index_en,
                upscaler=upscaler,
                out_dir=args.out_dir,
                cache_dir=args.cache_dir,
                max_workers=args.workers,
                limit=args.limit,
                keep_cache=args.keep_cache,
            )
        except Exception as err:
            print(f"[{set_id}] ERROR: {err}", file=sys.stderr, flush=True)


if __name__ == "__main__":
    main()
