#!/usr/bin/env python3
"""
Generate pixel-accurate foil masks for legacy Pokémon cards lacking Malie TCGL
foil textures (Base through HGSS, promos, Classic Collection, etc.).

Uses a fine-tuned BiRefNet decoder trained on paired Malie (front -> foil) holo
masks with RGB-guided edge snapping, lower text-box noise suppression, and
subject-foil inversion for Neo Rare Shining cards.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import re
import time
from pathlib import Path
from typing import Any

import numpy as np
import torch
import torch.nn.functional as F
from PIL import Image
from transformers import AutoModelForImageSegmentation

REPO_ROOT = Path(__file__).resolve().parents[2]
ASSETS_DIR = REPO_ROOT / "data" / "assets"
CARDS_DIR = REPO_ROOT / "pokemon-tcg-data" / "cards" / "en"
SETS_FILE = REPO_ROOT / "pokemon-tcg-data" / "sets" / "en.json"
WEIGHTS_PATH = REPO_ROOT / "data" / "weights" / "birefnet_foil_decoder.pt"

MODEL_ID = "ZhengPeng7/BiRefNet"
TRAIN_H = 512
TRAIN_W = 384
IM_MEAN = (0.485, 0.456, 0.406)
IM_STD = (0.229, 0.224, 0.225)

TRAIN_RARITIES = {"Rare Holo", "Rare", "Promo", "Rare Shiny", "Shiny Rare", "Rare Holo EX"}
FULL_CARD_RARITIES = {"legend", "illustration rare", "rare break", "holo rare vmax", "holo rare vstar", "special illustration rare"}


def is_modern_sv_me(set_id: str, series: str) -> bool:
    s = series.lower()
    if "scarlet" in s or "violet" in s or "mega" in s:
        return True
    return bool(re.match(r"^(sv|rsv|zsv|me)\d|^sv[a-z]|^me[a-z]", set_id, re.I))


def card_needs_holo_mask(card: dict[str, Any], set_id: str, series: str) -> bool:
    rarity = (card.get("rarity") or "").lower().strip()
    subtypes = [s.lower() for s in (card.get("subtypes") or [])]
    if any(
        k in rarity
        for k in (
            "ace spec",
            "radiant",
            "rainbow",
            "amazing rare",
            "hyper rare",
            "mega hyper",
            "rare secret",
            "gold",
            "black white rare",
            "special illustration",
            "mega_attack",
            "shiny ultra",
            "rare shiny gx",
            "rare ultra",
            "vmax",
            "vstar",
            "futuristic",
            "illustration rare",
            "double rare",
            "trainer gallery",
            "rare holo",
            "holo rare",
            "rare break",
            "rare prism",
            "shiny rare",
            "rare shiny",
            "rare prime",
            "rare shining",
            "classic collection",
            "pikachu rare",
        )
    ):
        return True
    if rarity in ("rare ace", "ultra rare", "legend", "promo"):
        return True
    if any(s in subtypes for s in ("ace spec", "radiant", "vmax", "vstar", "v", "gx", "ex", "tera")):
        return True
    if rarity == "rare" and is_modern_sv_me(set_id, series):
        return True
    return False


def sobel_loss(pred: torch.Tensor, target: torch.Tensor) -> torch.Tensor:
    kx = torch.tensor([[-1, 0, 1], [-2, 0, 2], [-1, 0, 1]], device=pred.device, dtype=pred.dtype).view(1, 1, 3, 3)
    ky = kx.transpose(2, 3)
    return F.l1_loss(F.conv2d(pred, kx, padding=1), F.conv2d(target, kx, padding=1)) + F.l1_loss(
        F.conv2d(pred, ky, padding=1), F.conv2d(target, ky, padding=1)
    )


def augment_batch(x: torch.Tensor, y: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
    b, _, h, w = x.shape
    device = x.device
    flip = torch.rand((b, 1, 1, 1), device=device) < 0.5
    x = torch.where(flip, x.flip(-1), x)
    y = torch.where(flip, y.flip(-1), y)

    gain = torch.empty((b, 3, 1, 1), device=device).uniform_(0.88, 1.12)
    bias = torch.empty((b, 1, 1, 1), device=device).uniform_(-0.05, 0.05)
    x = (x * gain + bias).clamp(0.0, 1.0)

    has_cosmos = (torch.rand((b, 1, 1, 1), device=device) < 0.35).float()
    if has_cosmos.sum() > 0:
        dots = (torch.rand((b, 1, h // 8, w // 8), device=device) > 0.96).float()
        dots = F.interpolate(dots, size=(h, w), mode="bilinear", align_corners=False)
        tint = torch.rand((b, 3, 1, 1), device=device) * 0.45 + 0.55
        x = (x + dots * tint * y * has_cosmos * 0.25).clamp(0.0, 1.0)

    noise = torch.randn_like(x) * torch.empty((b, 1, 1, 1), device=device).uniform_(0.0, 0.025)
    return (x + noise).clamp(0.0, 1.0), y


def train_decoder(model: torch.nn.Module, device: torch.device, epochs: int = 8, batch_size: int = 8) -> None:
    candidates: list[tuple[str, str]] = []
    for mf in sorted(ASSETS_DIR.glob("*/manifest.json")):
        sid = mf.parent.name
        cf = CARDS_DIR / f"{sid}.json"
        if not cf.exists():
            continue
        rmap = {c["id"]: c.get("rarity", "") for c in json.loads(cf.read_text(encoding="utf-8"))}
        cards = json.loads(mf.read_text(encoding="utf-8")).get("cards", {})
        for cid, entries in cards.items():
            if rmap.get(cid, "") not in TRAIN_RARITIES:
                continue
            for e in entries:
                if e.get("variant") == "std" and e.get("foil") and e.get("front"):
                    candidates.append((str(ASSETS_DIR / e["front"]), str(ASSETS_DIR / e["foil"])))
                    break

    def load_pair(pair: tuple[str, str]) -> tuple[np.ndarray, np.ndarray] | None:
        fp_front, fp_foil = pair
        try:
            fa = np.asarray(Image.open(fp_foil).resize((TRAIN_W, TRAIN_H), Image.Resampling.BILINEAR), np.uint8)
            if fa.ndim == 3:
                fa = fa[..., 0]
            art_m = fa[int(TRAIN_H * 0.12) : int(TRAIN_H * 0.50), int(TRAIN_W * 0.08) : int(TRAIN_W * 0.92)].mean() / 255.0
            body_m = fa[int(TRAIN_H * 0.55) : int(TRAIN_H * 0.92), int(TRAIN_W * 0.08) : int(TRAIN_W * 0.92)].mean() / 255.0
            if art_m < 0.08 or body_m > 0.06:
                return None
            im = Image.open(fp_front).convert("RGB").resize((TRAIN_W, TRAIN_H), Image.Resampling.BILINEAR)
            return np.transpose(np.asarray(im, np.uint8), (2, 0, 1)), fa
        except Exception:
            return None

    t0 = time.perf_counter()
    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
        loaded = [r for r in pool.map(load_pair, candidates) if r is not None]
    print(f"[train] loaded {len(loaded)} Malie holo pairs in {time.perf_counter() - t0:.1f}s", flush=True)

    train_x = torch.from_numpy(np.stack([p[0] for p in loaded]))
    train_y = torch.from_numpy(np.stack([p[1] for p in loaded]))

    for p in model.bb.parameters():
        p.requires_grad = False
    trainable = [p for p in model.parameters() if p.requires_grad]

    mean = torch.tensor(IM_MEAN, device=device).view(1, 3, 1, 1)
    std = torch.tensor(IM_STD, device=device).view(1, 3, 1, 1)
    opt = torch.optim.AdamW(trainable, lr=2e-4, weight_decay=1e-4)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=epochs, eta_min=1e-5)

    for ep in range(1, epochs + 1):
        model.train()
        model.bb.eval()
        perm = torch.randperm(len(train_x))
        tot_loss, steps = 0.0, 0
        for s in range(0, len(train_x), batch_size):
            idx = perm[s : s + batch_size]
            if idx.numel() < 2:
                continue
            bx = train_x[idx].to(device, non_blocking=True).float() / 255.0
            by = train_y[idx].to(device, non_blocking=True).float().unsqueeze(1) / 255.0
            bx, by = augment_batch(bx, by)
            bx_n = (bx - mean) / std

            opt.zero_grad(set_to_none=True)
            with torch.amp.autocast("cuda", dtype=torch.bfloat16, enabled=device.type == "cuda"):
                scaled_preds = model(bx_n)[0]
                preds = scaled_preds[1] if isinstance(scaled_preds, tuple) else scaled_preds
                main_logit = preds[-1]
                main_prob = main_logit.sigmoid()
                bce = F.binary_cross_entropy_with_logits(main_logit, by)
                inter = (main_prob * by).sum(dim=(1, 2, 3))
                dice = 1.0 - (
                    (2.0 * inter + 1.0) / (main_prob.sum(dim=(1, 2, 3)) + by.sum(dim=(1, 2, 3)) + 1.0)
                ).mean()
                loss = bce + 0.6 * dice + 0.5 * F.l1_loss(main_prob, by) + 0.25 * sobel_loss(main_prob, by)
                for aux in preds[:-1]:
                    if aux.shape[-2:] != by.shape[-2:]:
                        aux = F.interpolate(aux, size=(TRAIN_H, TRAIN_W), mode="bilinear", align_corners=False)
                    loss = loss + 0.15 * F.binary_cross_entropy_with_logits(aux, by)

            loss.backward()
            torch.nn.utils.clip_grad_norm_(trainable, 2.0)
            opt.step()
            tot_loss += float(loss.item())
            steps += 1
        sched.step()
        print(f"  [train ep {ep:2d}/{epochs}] loss={tot_loss / max(1, steps):.4f}", flush=True)

    WEIGHTS_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = WEIGHTS_PATH.with_suffix(".pt.tmp")
    torch.save({"squeeze_module": model.squeeze_module.state_dict(), "decoder": model.decoder.state_dict()}, tmp)
    tmp.replace(WEIGHTS_PATH)
    print(f"[train] saved decoder weights -> {WEIGHTS_PATH}", flush=True)


def guided_filter_gray(guide_gray: torch.Tensor, src: torch.Tensor, radius: int = 5, eps: float = 5e-4) -> torch.Tensor:
    """Fast GPU box-filter guided filter snapping soft mask edges to front ink lines."""
    k = 2 * radius + 1
    mean_i = F.avg_pool2d(guide_gray, k, stride=1, padding=radius)
    mean_p = F.avg_pool2d(src, k, stride=1, padding=radius)
    mean_ip = F.avg_pool2d(guide_gray * src, k, stride=1, padding=radius)
    mean_ii = F.avg_pool2d(guide_gray * guide_gray, k, stride=1, padding=radius)
    cov_ip = mean_ip - mean_i * mean_p
    var_i = mean_ii - mean_i * mean_i
    a = cov_ip / (var_i + eps)
    b = mean_p - a * mean_i
    mean_a = F.avg_pool2d(a, k, stride=1, padding=radius)
    mean_b = F.avg_pool2d(b, k, stride=1, padding=radius)
    return (mean_a * guide_gray + mean_b).clamp(0.0, 1.0)


def postprocess_mask(
    pred_hw: torch.Tensor,
    front_rgb_chw: torch.Tensor,
    rarity: str,
) -> np.ndarray:
    """
    Edge-snap to full resolution, remove faint background haze & lower text-box
    speckles, and invert inside the detected art box for Neo Rare Shining cards.
    """
    oh, ow = front_rgb_chw.shape[1], front_rgb_chw.shape[2]
    up = F.interpolate(pred_hw[None, None], size=(oh, ow), mode="bilinear", align_corners=False)

    # Edge-preserving guided filter against card luminance so borders & ink lines stay razor-sharp
    luma = (
        0.299 * front_rgb_chw[0:1] + 0.587 * front_rgb_chw[1:2] + 0.114 * front_rgb_chw[2:3]
    ).unsqueeze(0)
    refined = guided_filter_gray(luma, up, radius=5, eps=6e-4)[0, 0]

    # Clean low-end haze (< 0.14 -> 0, smooth ramp 0.14..0.28)
    mask = ((refined - 0.14) / 0.86).clamp(0.0, 1.0)
    mask = torch.where(refined < 0.14, torch.zeros_like(mask), mask)
    mask = torch.where((refined >= 0.14) & (refined < 0.28), mask * ((refined - 0.14) / 0.14), mask)

    r_low = rarity.lower().strip()
    is_shining = "rare shining" in r_low
    is_full_card = r_low in FULL_CARD_RARITIES

    if is_shining:
        # Neo Shining cards physically foil the Pokémon subject itself inside the art window
        upper = mask[: int(oh * 0.56), :]
        ys, xs = torch.where(upper > 0.35)
        if ys.numel() > 200:
            y0, y1 = int(ys.min().item()), int(ys.max().item())
            x0, x1 = int(xs.min().item()), int(xs.max().item())
            box = torch.zeros_like(mask)
            box[y0 + 1 : max(y0 + 2, y1), x0 + 1 : max(x0 + 2, x1)] = 1.0
            mask = box * (1.0 - mask)
    elif not is_full_card:
        # Protect lower text box from faint stray blotches while preserving metallic outer borders
        bx0, bx1 = int(ow * 0.065), int(ow * 0.935)
        by0, by1 = int(oh * 0.545), int(oh * 0.945)
        text_zone = mask[by0:by1, bx0:bx1]
        # Suppress faint haze/speckles in text box; only keep high-confidence breakout areas if substantial
        cleaned_text = torch.where(text_zone < 0.52, torch.zeros_like(text_zone), text_zone)
        if float((cleaned_text > 0.52).float().mean().item()) < 0.025:
            cleaned_text = torch.zeros_like(text_zone)
        mask[by0:by1, bx0:bx1] = cleaned_text

    # Lightly push strong holo regions cleanly to full brightness for crisp Skia shader response
    mask = (mask * 1.06).clamp(0.0, 1.0)
    return np.round(mask.cpu().numpy() * 255.0).astype(np.uint8)


def main() -> None:
    parser = argparse.ArgumentParser(description="Generate BiRefNet foil masks for legacy Pokémon holos")
    parser.add_argument("--retrain", action="store_true", help="Retrain BiRefNet foil decoder from Malie pairs")
    parser.add_argument("--epochs", type=int, default=8)
    parser.add_argument("--force", action="store_true", help="Regenerate previously generated legacy foil masks")
    parser.add_argument("--set", dest="only_set", type=str, default=None, help="Limit to one set ID")
    parser.add_argument("--batch-size", type=int, default=16)
    args = parser.parse_args()

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"[legacy-foils] device={device}", flush=True)

    model = AutoModelForImageSegmentation.from_pretrained(MODEL_ID, trust_remote_code=True).float().to(device)
    if args.retrain or not WEIGHTS_PATH.exists():
        train_decoder(model, device, epochs=args.epochs)
    else:
        ckpt = torch.load(WEIGHTS_PATH, map_location=device, weights_only=True)
        model.squeeze_module.load_state_dict(ckpt["squeeze_module"])
        model.decoder.load_state_dict(ckpt["decoder"])
        print(f"[legacy-foils] loaded decoder weights from {WEIGHTS_PATH.name}", flush=True)
    model.eval()

    sets_info = {s["id"]: s.get("series", "") for s in json.loads(SETS_FILE.read_text(encoding="utf-8"))}

    # Collect target legacy holo cards across all sets
    jobs_by_set: dict[str, list[dict[str, Any]]] = {}
    total_jobs = 0
    for mf in sorted(ASSETS_DIR.glob("*/manifest.json")):
        sid = mf.parent.name
        if args.only_set and sid != args.only_set:
            continue
        cf = CARDS_DIR / f"{sid}.json"
        if not cf.exists():
            continue
        cmap = {c["id"]: c for c in json.loads(cf.read_text(encoding="utf-8"))}
        manifest = json.loads(mf.read_text(encoding="utf-8"))
        cards_map = manifest.get("cards", {})
        series = sets_info.get(sid, "")

        set_jobs: list[dict[str, Any]] = []
        for cid, entries in cards_map.items():
            std = next((e for e in entries if e.get("variant") == "std"), None)
            if not std or not std.get("front"):
                continue
            existing_foil = std.get("foil")
            # Never touch official Malie foil masks (<num>_std.foil.webp); only fill missing or regenerate our legacy path
            is_legacy_gen = bool(existing_foil and "/foil/" in existing_foil)
            if existing_foil and not (args.force and is_legacy_gen):
                continue
            card = cmap.get(cid)
            if not card or not card_needs_holo_mask(card, sid, series):
                continue
            front_abs = ASSETS_DIR / std["front"]
            if not front_abs.exists():
                continue
            foil_rel = f"{sid}/foil/{cid}_std.webp"
            set_jobs.append(
                {
                    "cid": cid,
                    "rarity": card.get("rarity") or "",
                    "front_abs": front_abs,
                    "foil_rel": foil_rel,
                    "foil_abs": ASSETS_DIR / foil_rel,
                }
            )
        if set_jobs:
            jobs_by_set[sid] = set_jobs
            total_jobs += len(set_jobs)

    print(f"[legacy-foils] queued {total_jobs} cards across {len(jobs_by_set)} sets", flush=True)
    if total_jobs == 0:
        return

    mean = torch.tensor(IM_MEAN, device=device).view(1, 3, 1, 1)
    std = torch.tensor(IM_STD, device=device).view(1, 3, 1, 1)

    t0 = time.perf_counter()
    generated = 0
    skipped_empty = 0

    for sid, set_jobs in jobs_by_set.items():
        mf_path = ASSETS_DIR / sid / "manifest.json"
        manifest = json.loads(mf_path.read_text(encoding="utf-8"))
        cards_map = manifest.get("cards", {})
        updated_in_set = 0

        for start in range(0, len(set_jobs), args.batch_size):
            batch_jobs = set_jobs[start : start + args.batch_size]
            fronts_full: list[torch.Tensor] = []
            inputs_small: list[np.ndarray] = []

            for job in batch_jobs:
                with Image.open(job["front_abs"]) as im:
                    rgb = im.convert("RGB")
                    full_np = np.transpose(np.asarray(rgb, np.uint8), (2, 0, 1))
                    small_np = np.transpose(
                        np.asarray(rgb.resize((TRAIN_W, TRAIN_H), Image.Resampling.BILINEAR), np.uint8), (2, 0, 1)
                    )
                fronts_full.append(torch.from_numpy(full_np.copy()))
                inputs_small.append(small_np)

            bx = torch.from_numpy(np.stack(inputs_small)).to(device).float() / 255.0
            with torch.inference_mode(), torch.amp.autocast("cuda", dtype=torch.bfloat16, enabled=device.type == "cuda"):
                preds = model((bx - mean) / std)[-1].sigmoid()[:, 0].float()

            save_queue: list[tuple[Path, np.ndarray, str, str]] = []
            for job, pred_hw, front_chw in zip(batch_jobs, preds, fronts_full):
                mask_u8 = postprocess_mask(pred_hw, front_chw.to(device).float() / 255.0, job["rarity"])
                # Guard against empty masks so holoShader keeps its fallback rather than going matte
                if float((mask_u8 > 25).mean()) < 0.005:
                    skipped_empty += 1
                    continue
                save_queue.append((job["foil_abs"], mask_u8, job["cid"], job["foil_rel"]))

            def write_webp(item: tuple[Path, np.ndarray, str, str]) -> tuple[str, str]:
                dest, arr_u8, cid, rel = item
                dest.parent.mkdir(parents=True, exist_ok=True)
                tmp = dest.with_suffix(".webp.tmp")
                Image.fromarray(arr_u8, mode="L").save(tmp, "WEBP", quality=82, method=4)
                tmp.replace(dest)
                return cid, rel

            with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
                for cid, rel in pool.map(write_webp, save_queue):
                    for entry in cards_map.get(cid, []):
                        if entry.get("variant") == "std":
                            entry["foil"] = rel
                            break
                    updated_in_set += 1
                    generated += 1

        if updated_in_set > 0:
            tmp_mf = mf_path.with_suffix(".json.tmp")
            tmp_mf.write_text(json.dumps(manifest, separators=(",", ":")), encoding="utf-8")
            tmp_mf.replace(mf_path)

        print(
            f"  [{sid:8s}] +{updated_in_set:3d}/{len(set_jobs):3d} masks "
            f"(total={generated}/{total_jobs}, elapsed={time.perf_counter() - t0:.1f}s)",
            flush=True,
        )

    print(
        f"\n[legacy-foils] DONE: generated {generated} masks across {len(jobs_by_set)} sets "
        f"(skipped_empty={skipped_empty}) in {time.perf_counter() - t0:.1f}s",
        flush=True,
    )


if __name__ == "__main__":
    main()
