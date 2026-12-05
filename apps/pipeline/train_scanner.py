#!/usr/bin/env python3
"""
Train & export Clodlog's native two-stage LiteRT (TFLite) card scanner:

  1. detector.tflite (~1.8 MB FP16, 192x144 NHWC -> [present, 4 corners]):
     Pretrained MobileNetV3-Small + CoordConv head predicting card presence and
     exact 4-corner perspective quad (TL, TR, BR, BL) in real time (~2ms GPU).

  2. embedder.tflite (~6.0 MB FP16, 224x160 NHWC -> 192-dim L2 embedding):
     In-graph unsharp-mask + hybrid ImageNet/local-contrast normalization +
     full MobileNetV3-Large + 5-region spatial pooling (GAP/GMP/Top/Art/Bottom),
     trained on homography-flattened cards with hard-negative cluster mining.

  3. index.bin (~3.98 MB CSI1 INT8 192-dim embeddings for all ~20.7k cards)
  4. cards.json ([id, thumb, name, number, printedTotal, hp, ptcgoCode] for OCR fusion)
"""

from __future__ import annotations

import argparse
import concurrent.futures
import gzip
import io
import json
import math
import re
import struct
import time
from pathlib import Path

import httpx
import litert_torch
import numpy as np
import timm
import torch
import torch.nn as nn
import torch.nn.functional as F
import torchvision.models as tv_models
from ai_edge_litert.interpreter import Interpreter
from PIL import Image

REPO_ROOT = Path(__file__).resolve().parents[2]
SETS_FILE = REPO_ROOT / "pokemon-tcg-data" / "sets" / "en.json"
CARDS_DIR = REPO_ROOT / "pokemon-tcg-data" / "cards" / "en"
ASSETS_DIR = REPO_ROOT / "data" / "assets"
PRICES_EN_DIR = REPO_ROOT / "data" / "prices" / "en"
JP_CATALOG_FILE = REPO_ROOT / "data" / "cache" / "jp_catalog.json"
JP_THUMBS_DIR = REPO_ROOT / "data" / "cache" / "jp_thumbs"
OUT_DIR = REPO_ROOT / "data" / "scanner"

DET_H = 192
DET_W = 144
EMB_H = 224
EMB_W = 160
TEACHER_SIZE = 224
PRELOAD_H = 240
PRELOAD_W = 172
EMB_DIM = 192
CARD_ASPECT = 733.0 / 1024.0

IMAGENET_MEAN = (0.485, 0.456, 0.406)
IMAGENET_STD = (0.229, 0.224, 0.225)


# ---------------------------------------------------------------------------
# Models (NHWC float32 [0..1] inputs for zero-copy VisionCamera Resizer -> TFLite)
# ---------------------------------------------------------------------------


class CardQuadDetector(nn.Module):
    """MobileNetV3-Small + CoordConv quad regressor: [1, 192, 144, 3] -> [1, 9]."""

    def __init__(self, pretrained: bool = True):
        super().__init__()
        weights = tv_models.MobileNet_V3_Small_Weights.DEFAULT if pretrained else None
        self.backbone = tv_models.mobilenet_v3_small(weights=weights).features  # -> (N, 576, 6, 5)
        self.coord_conv = nn.Sequential(
            nn.Conv2d(576 + 2, 96, kernel_size=1, bias=False),
            nn.BatchNorm2d(96),
            nn.Hardswish(inplace=True),
        )
        self.head = nn.Sequential(
            nn.Linear(96 * 6 * 5, 160),
            nn.Hardswish(inplace=True),
            nn.Linear(160, 9),
        )
        self.register_buffer("im_mean", torch.tensor(IMAGENET_MEAN).view(1, 3, 1, 1))
        self.register_buffer("im_std", torch.tensor(IMAGENET_STD).view(1, 3, 1, 1))
        gy, gx = torch.meshgrid(
            torch.linspace(-1.0, 1.0, 6),
            torch.linspace(-1.0, 1.0, 5),
            indexing="ij",
        )
        self.register_buffer("coord_grid", torch.stack([gx, gy], dim=0).unsqueeze(0))

    def forward_logits(self, x_nchw: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        xn = (x_nchw - self.im_mean) / self.im_std
        f = self.backbone(xn)
        coords = self.coord_grid.expand(f.shape[0], -1, -1, -1)
        h = self.coord_conv(torch.cat([f, coords], dim=1)).flatten(1)
        out = self.head(h)
        present_logit = out[:, 0]
        corners = torch.sigmoid(out[:, 1:9]) * 1.30 - 0.15
        return present_logit, corners

    def forward(self, x_nhwc: torch.Tensor) -> torch.Tensor:
        x_nchw = x_nhwc.permute(0, 3, 1, 2)
        present_logit, corners = self.forward_logits(x_nchw)
        present = torch.sigmoid(present_logit).unsqueeze(1)
        return torch.cat([present, corners], dim=1)


class CardFlattenedEmbedder(nn.Module):
    """
    Pure-CNN MobileNetV4-Conv-Medium (224x160 -> 192-dim L2 embedding), distilled from
    frozen Meta DINOv2-small under heavy phone-camera augmentations.
    Uses strictly v1 LiteRT CNN built-in ops (zero 5D/BatchMatMul/GELU/DeQuantize)
    for rock-solid Android LiteRT 1.4.0 XNNPACK compatibility and fast CPU latency.
    Input: [1, 224, 160, 3] NHWC float32 in [0, 1] -> [1, 192] L2-normalized embedding.
    """

    def __init__(self, emb_dim: int = EMB_DIM, pretrained: bool = True):
        super().__init__()
        self.backbone = timm.create_model(
            "mobilenetv4_conv_medium.e500_r256_in1k",
            pretrained=pretrained,
            num_classes=0,
        )
        self.proj = nn.Linear(1280, emb_dim, bias=True)
        self.register_buffer("im_mean", torch.tensor(IMAGENET_MEAN).view(1, 3, 1, 1))
        self.register_buffer("im_std", torch.tensor(IMAGENET_STD).view(1, 3, 1, 1))

    def extract_raw_nchw(self, x_nchw: torch.Tensor) -> torch.Tensor:
        xn = (x_nchw - self.im_mean) / self.im_std
        return self.backbone(xn)

    def forward_nchw(self, x_nchw: torch.Tensor) -> torch.Tensor:
        return F.normalize(self.proj(self.extract_raw_nchw(x_nchw)), dim=-1)

    def forward(self, x_nhwc: torch.Tensor) -> torch.Tensor:
        return self.forward_nchw(x_nhwc.permute(0, 3, 1, 2))


# ---------------------------------------------------------------------------
# Catalog & Image Loading
# ---------------------------------------------------------------------------


def collect_card_records() -> list[dict[str, str]]:
    sets = json.loads(SETS_FILE.read_text(encoding="utf-8"))
    records: list[dict[str, str]] = []
    for s in sets:
        sid = s["id"]
        cfile = CARDS_DIR / f"{sid}.json"
        mfile = ASSETS_DIR / sid / "manifest.json"
        if not cfile.exists() or not mfile.exists():
            continue
        manifest_cards = json.loads(mfile.read_text(encoding="utf-8")).get("cards", {})
        cards = json.loads(cfile.read_text(encoding="utf-8"))
        printed_total = str(s.get("printedTotal") or s.get("total") or "")
        ptcgo_code = str(s.get("ptcgoCode") or "")
        for c in cards:
            cid = c["id"]
            entries = manifest_cards.get(cid)
            if not entries:
                continue
            pref = next((e for e in entries if e.get("variant") == "std"), entries[0])
            thumb_rel = pref.get("thumb") or ""
            front_rel = pref.get("front") or ""
            src_rel = thumb_rel if (thumb_rel and (ASSETS_DIR / thumb_rel).exists()) else front_rel
            if not src_rel or not (ASSETS_DIR / src_rel).exists():
                continue
            records.append(
                {
                    "id": cid,
                    "name": c.get("name") or "",
                    "number": str(c.get("number") or ""),
                    "printedTotal": printed_total,
                    "hp": str(c.get("hp") or ""),
                    "ptcgoCode": ptcgo_code,
                    "rarity": c.get("rarity") or "",
                    "thumb": f"/assets/{thumb_rel or front_rel}",
                    "path": str(ASSETS_DIR / src_rel),
                }
            )
    return records


def preload_images(records: list[dict[str, str]], workers: int = 16) -> np.ndarray:
    n = len(records)
    arr = np.zeros((n, 3, PRELOAD_H, PRELOAD_W), dtype=np.uint8)
    t0 = time.perf_counter()

    def load_one(idx: int) -> tuple[int, np.ndarray | None]:
        try:
            with Image.open(records[idx]["path"]) as im:
                rgb = im.convert("RGB").resize((PRELOAD_W, PRELOAD_H), Image.Resampling.BILINEAR)
                return idx, np.transpose(np.asarray(rgb, dtype=np.uint8), (2, 0, 1))
        except Exception:
            return idx, None

    with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
        for idx, img in pool.map(load_one, range(n)):
            if img is not None:
                arr[idx] = img

    print(
        f"[preload] loaded {n:,} cards at {PRELOAD_W}x{PRELOAD_H} "
        f"({arr.nbytes / (1024 * 1024):.0f} MB) in {time.perf_counter() - t0:.1f}s",
        flush=True,
    )
    return arr


# ---------------------------------------------------------------------------
# GPU Projective Homography & Photometric Augmentations
# ---------------------------------------------------------------------------


def solve_homography_batch(src_pts: torch.Tensor, dst_pts: torch.Tensor) -> torch.Tensor:
    """
    Solve batched 3x3 projective homographies mapping src_pts -> dst_pts.
    src_pts, dst_pts: (N, 4, 2) float32 -> returns H: (N, 3, 3) with H[:, 2, 2] = 1.
    """
    n = src_pts.shape[0]
    device = src_pts.device
    sx, sy = src_pts[:, :, 0], src_pts[:, :, 1]
    dx, dy = dst_pts[:, :, 0], dst_pts[:, :, 1]

    zeros = torch.zeros_like(sx)
    ones = torch.ones_like(sx)

    r1 = torch.stack([sx, sy, ones, zeros, zeros, zeros, -dx * sx, -dx * sy], dim=-1)
    r2 = torch.stack([zeros, zeros, zeros, sx, sy, ones, -dy * sx, -dy * sy], dim=-1)
    A = torch.cat([r1, r2], dim=1)  # (N, 8, 8)
    b = torch.cat([dx, dy], dim=1).unsqueeze(-1)  # (N, 8, 1)

    h = torch.linalg.solve(A, b).squeeze(-1)  # (N, 8)
    h9 = torch.cat([h, torch.ones((n, 1), device=device, dtype=h.dtype)], dim=1)
    return h9.view(n, 3, 3)


def hsv_rainbow_band(phase: torch.Tensor) -> torch.Tensor:
    h6 = (phase % 1.0) * 6.0
    r = (torch.abs(h6 - 3.0) - 1.0).clamp(0.0, 1.0)
    g = (2.0 - torch.abs(h6 - 2.0)).clamp(0.0, 1.0)
    b = (2.0 - torch.abs(h6 - 4.0)).clamp(0.0, 1.0)
    return torch.stack([r, g, b], dim=1)


def apply_hue_shift(x: torch.Tensor, shift_rad: torch.Tensor) -> torch.Tensor:
    cos_a = torch.cos(shift_rad).view(-1, 1, 1, 1)
    sin_a = torch.sin(shift_rad).view(-1, 1, 1, 1)
    sq3 = 1.0 / math.sqrt(3.0)
    k = 1.0 - cos_a
    r, g, b = x[:, 0:1], x[:, 1:2], x[:, 2:3]
    mean = (r + g + b) * (1.0 / 3.0)
    nr = mean * k + r * cos_a + (b - g) * (sin_a * sq3)
    ng = mean * k + g * cos_a + (r - b) * (sin_a * sq3)
    nb = mean * k + b * cos_a + (g - r) * (sin_a * sq3)
    return torch.cat([nr, ng, nb], dim=1)


def make_cluttered_background(
    batch: torch.Tensor, out_h: int, out_w: int, gx: torch.Tensor, gy: torch.Tensor
) -> torch.Tensor:
    n = batch.shape[0]
    device = batch.device

    bg_perm = torch.roll(batch, shifts=1, dims=0)
    bg_cards = F.interpolate(bg_perm, size=(out_h, out_w), mode="bilinear", align_corners=False)
    bg_blur = F.avg_pool2d(F.pad(bg_cards, (2, 2, 2, 2), mode="reflect"), kernel_size=5, stride=1)

    c1 = torch.rand((n, 3, 1, 1), device=device) * 0.90 + 0.04
    c2 = torch.rand((n, 3, 1, 1), device=device) * 0.90 + 0.04
    ang = torch.rand((n, 1, 1), device=device) * math.pi
    proj = gx * torch.cos(ang) + gy * torch.sin(ang)
    grad = (proj * 0.5 + 0.5).clamp(0.0, 1.0).unsqueeze(1)
    bg_grad = c1 * (1.0 - grad) + c2 * grad

    freq = torch.empty((n, 1, 1), device=device).uniform_(3.0, 18.0)
    stripes = (0.5 + 0.5 * torch.sin(proj * freq)).unsqueeze(1)
    bg_stripe = c1 * (1.0 - stripes * 0.45) + c2 * (stripes * 0.45)

    # Binder grid: 2x2 shifted neighbor cards
    bg_shift = torch.roll(bg_cards, shifts=(out_h // 2, out_w // 2), dims=(2, 3))
    bg_binder = bg_shift * 0.80 + 0.05

    r_bg = torch.rand((n, 1, 1, 1), device=device)
    bg = torch.where(
        r_bg < 0.25,
        bg_blur,
        torch.where(r_bg < 0.45, bg_binder, torch.where(r_bg < 0.72, bg_stripe, bg_grad)),
    )
    return (bg + torch.randn_like(bg) * 0.03).clamp(0.0, 1.0)


def apply_photometric_effects(
    x: torch.Tensor,
    gx: torch.Tensor,
    gy: torch.Tensor,
    card_mask: torch.Tensor,
    aggressive_mono: bool = True,
) -> torch.Tensor:
    n = x.shape[0]
    device = x.device

    # Prismatic rainbow holo sweep
    has_rainbow = (torch.rand((n, 1, 1, 1), device=device) < 0.60).float()
    ang_r = torch.rand((n, 1, 1), device=device) * math.pi
    freq_r = torch.empty((n, 1, 1), device=device).uniform_(0.35, 1.85)
    off_r = torch.rand((n, 1, 1), device=device)
    rainbow_rgb = hsv_rainbow_band((gx * torch.cos(ang_r) + gy * torch.sin(ang_r)) * freq_r + off_r)
    rcx = torch.empty((n, 1, 1), device=device).uniform_(-0.9, 0.9)
    rcy = torch.empty((n, 1, 1), device=device).uniform_(-0.9, 0.9)
    r_sig = torch.empty((n, 1, 1), device=device).uniform_(0.38, 1.25)
    r_mask = torch.exp(-((gx - rcx) ** 2 + (gy - rcy) ** 2) / (2.0 * r_sig**2)).unsqueeze(1)
    r_str = torch.empty((n, 1, 1, 1), device=device).uniform_(0.18, 0.62) * has_rainbow * card_mask
    screen_blend = 1.0 - (1.0 - x) * (1.0 - rainbow_rgb * 0.85)
    x = x * (1.0 - r_mask * r_str) + screen_blend * (r_mask * r_str)

    # Specular glare streak
    has_glare = (torch.rand((n, 1, 1, 1), device=device) < 0.55).float()
    ang_g = torch.rand((n, 1, 1), device=device) * math.pi
    pos_g = torch.empty((n, 1, 1), device=device).uniform_(-0.75, 0.75)
    width_g = torch.empty((n, 1, 1), device=device).uniform_(0.06, 0.34)
    proj_g = gx * torch.cos(ang_g) + gy * torch.sin(ang_g) - pos_g
    streak = torch.exp(-0.5 * (proj_g / width_g) ** 2).unsqueeze(1)
    glare_str = torch.empty((n, 1, 1, 1), device=device).uniform_(0.14, 0.52) * has_glare
    x = x + streak * glare_str

    # Color, WB, exposure, contrast, gamma
    hue_rad = (torch.rand(n, device=device) - 0.5) * (32.0 * math.pi / 180.0)
    x = apply_hue_shift(x, hue_rad).clamp(0.0, 1.0)

    wb = torch.empty((n, 3, 1, 1), device=device).uniform_(0.74, 1.30)
    bright = torch.empty((n, 1, 1, 1), device=device).uniform_(0.52, 1.38)
    contrast = torch.empty((n, 1, 1, 1), device=device).uniform_(0.62, 1.42)
    gamma = torch.empty((n, 1, 1, 1), device=device).uniform_(0.72, 1.42)
    x = (x.clamp(min=1e-4) ** gamma) * wb * bright
    mean_l = x.mean(dim=(2, 3), keepdim=True)
    x = (x - mean_l) * contrast + mean_l

    if aggressive_mono:
        gray = x.mean(dim=1, keepdim=True)
        sat = torch.empty((n, 1, 1, 1), device=device).uniform_(0.35, 1.50)
        r_mono = torch.rand((n, 1, 1, 1), device=device)
        is_gray = (r_mono < 0.12).float()
        is_gold = ((r_mono >= 0.12) & (r_mono < 0.22)).float()
        x_sat = gray + (x - gray) * (sat * (1.0 - is_gray))
        gold_rgb = torch.tensor([1.05, 0.88, 0.36], device=device).view(1, 3, 1, 1)
        x_gold = (gray * gold_rgb).clamp(0.0, 1.0)
        x = x_sat * (1.0 - is_gold * 0.70) + x_gold * (is_gold * 0.70)

    # Moiré + sleeve haze + blur + sensor noise
    has_moire = (torch.rand((n, 1, 1, 1), device=device) < 0.28).float()
    m_freq = torch.empty((n, 1, 1), device=device).uniform_(16.0, 44.0)
    m_ang = torch.rand((n, 1, 1), device=device) * math.pi
    moire = torch.sin((gx * torch.cos(m_ang) + gy * torch.sin(m_ang)) * m_freq).unsqueeze(1)
    x = x + moire * torch.empty((n, 1, 1, 1), device=device).uniform_(0.02, 0.065) * has_moire

    has_haze = (torch.rand((n, 1, 1, 1), device=device) < 0.30).float()
    haze = torch.empty((n, 1, 1, 1), device=device).uniform_(0.04, 0.18) * has_haze
    x = x * (1.0 - haze) + haze * 0.85

    do_blur = (torch.rand((n, 1, 1, 1), device=device) < 0.36).float()
    blurred = F.avg_pool2d(F.pad(x, (1, 1, 1, 1), mode="reflect"), kernel_size=3, stride=1)
    x = x * (1.0 - do_blur) + blurred * do_blur

    # Phone camera hand-shake motion blur (horizontal or vertical 1x5 / 5x1)
    do_mblur = (torch.rand((n, 1, 1, 1), device=device) < 0.24).float()
    mblur_h = F.avg_pool2d(F.pad(x, (2, 2, 0, 0), mode="reflect"), kernel_size=(1, 5), stride=1)
    mblur_v = F.avg_pool2d(F.pad(x, (0, 0, 2, 2), mode="reflect"), kernel_size=(5, 1), stride=1)
    is_horiz = (torch.rand((n, 1, 1, 1), device=device) < 0.5).float()
    mblur = is_horiz * mblur_h + (1.0 - is_horiz) * mblur_v
    x = x * (1.0 - do_mblur) + mblur * do_mblur

    x = x + torch.randn_like(x) * torch.empty((n, 1, 1, 1), device=device).uniform_(0.0, 0.045)
    return x.clamp(0.0, 1.0)


def apply_etched_relief_and_text_dropout(
    x: torch.Tensor,
    gx: torch.Tensor,
    gy: torch.Tensor,
    is_flat_mono: torch.Tensor | None = None,
) -> torch.Tensor:
    """
    1. Simulates heavily engraved/etched metallic gold & monochrome relief (MUR/BWR cards)
       by burning normalized contour edges + concentric radial foil rings + fine hatching.
    2. Randomly perturbs text regions (title, attack text, collector number) while keeping
       artwork silhouette, HP digits, Energy icons, and Stage badge intact for EN <-> JP invariance.
    """
    n, _, h, w = x.shape
    device = x.device

    # 1. Synthetic etched foil relief (22% general, 72% on flat-render MUR/BWR cards)
    base_p = torch.full((n, 1, 1, 1), 0.22, device=device)
    if is_flat_mono is not None:
        base_p = torch.where(is_flat_mono.view(n, 1, 1, 1), torch.full_like(base_p, 0.72), base_p)
    do_etch = (torch.rand((n, 1, 1, 1), device=device) < base_p).float()

    if do_etch.any():
        gray = 0.299 * x[:, 0:1] + 0.587 * x[:, 1:2] + 0.114 * x[:, 2:3]
        # Multi-scale edge magnitude (normalized per-card so faint flat-yellow silhouettes become bold outlines!)
        dx = F.pad(gray[:, :, :, 1:] - gray[:, :, :, :-1], (0, 1, 0, 0))
        dy = F.pad(gray[:, :, 1:, :] - gray[:, :, :-1, :], (0, 0, 0, 1))
        grad = torch.sqrt(dx * dx + dy * dy + 1e-6)
        g_norm = (grad / (grad.amax(dim=(2, 3), keepdim=True).clamp(min=0.015))).clamp(0.0, 1.0)
        bold_edges = (g_norm ** 0.55).clamp(0.0, 1.0)

        # Concentric radial engraving rings + fine diagonal cross-hatching (signature MUR foil pattern)
        cx_r = torch.empty((n, 1, 1), device=device).uniform_(-0.18, 0.18)
        cy_r = torch.empty((n, 1, 1), device=device).uniform_(-0.28, 0.12)
        rad = torch.sqrt((gx - cx_r) ** 2 + ((gy - cy_r) * 1.35) ** 2 + 1e-5)
        ring_freq = torch.empty((n, 1, 1), device=device).uniform_(28.0, 75.0)
        rings = (0.5 + 0.5 * torch.sin(rad * ring_freq)).unsqueeze(1)

        ang_h = torch.rand((n, 1, 1), device=device) * math.pi
        hatch_freq = torch.empty((n, 1, 1), device=device).uniform_(45.0, 95.0)
        hatch = (0.5 + 0.5 * torch.sin((gx * torch.cos(ang_h) + gy * torch.sin(ang_h)) * hatch_freq)).unsqueeze(1)

        # Metallic gold/bronze shading + dark etched contours
        etch_dark = (
            bold_edges * torch.empty((n, 1, 1, 1), device=device).uniform_(0.35, 0.72)
            + (1.0 - rings) * torch.empty((n, 1, 1, 1), device=device).uniform_(0.08, 0.24)
            + (1.0 - hatch) * torch.empty((n, 1, 1, 1), device=device).uniform_(0.04, 0.14)
        ).clamp(0.0, 0.82)

        # Slight blue-channel lift + warm metallic sheen (matches real camera photos of gold foil)
        warm_lift = torch.tensor([0.92, 0.88, 1.35], device=device).view(1, 3, 1, 1)
        etched = (x * (1.0 - etch_dark) * warm_lift + etch_dark * 0.08).clamp(0.0, 1.0)
        x = x * (1.0 - do_etch) + etched * do_etch

    # 2. Language-agnostic text-box perturbation (38%): scramble/blur name, attack body & bottom-left set text
    #    while preserving top-right HP + Energy icon, top-left Stage badge, and the main artwork silhouette.
    do_text = (torch.rand((n, 1, 1, 1), device=device) < 0.38).float()
    if do_text.any():
        # Normalized grid gx in [-1,1], gy in [-1,1]
        m_name = ((gy >= -0.94) & (gy <= -0.78) & (gx >= -0.64) & (gx <= 0.36)).float()
        m_body = ((gy >= 0.10) & (gy <= 0.68) & (gx >= -0.76) & (gx <= 0.82)).float()
        m_foot = ((gy >= 0.76) & (gy <= 0.96) & (gx >= -0.94) & (gx <= -0.18)).float()
        t_mask = ((m_name + m_body + m_foot).clamp(0.0, 1.0)).unsqueeze(1) * do_text

        # Replace text strokes with local low-pass tone + pseudo-glyph horizontal texture
        local_bg = F.avg_pool2d(F.pad(x, (4, 4, 4, 4), mode="reflect"), kernel_size=9, stride=1)
        glyph_freq_x = torch.empty((n, 1, 1), device=device).uniform_(32.0, 72.0)
        glyph_freq_y = torch.empty((n, 1, 1), device=device).uniform_(18.0, 38.0)
        phase = torch.rand((n, 1, 1), device=device) * 6.28
        glyphs = (
            (torch.sin(gx * glyph_freq_x + phase) * torch.sin(gy * glyph_freq_y + phase * 0.7) > 0.25)
            .float()
            .unsqueeze(1)
        )
        dark_ink = local_bg * 0.22
        synth_text = local_bg * (1.0 - glyphs * 0.65) + dark_ink * (glyphs * 0.65)
        x = x * (1.0 - t_mask) + synth_text * t_mask

    return x.clamp(0.0, 1.0)


def augment_detector_batch(
    batch: torch.Tensor, neg_prob: float = 0.22
) -> tuple[torch.Tensor, torch.Tensor, torch.Tensor]:
    """
    Generate realistic 192x144 camera scenes with true 3D perspective card placement
    and exact normalized 4-corner GT [tl_x, tl_y, tr_x, tr_y, br_x, br_y, bl_x, bl_y].
    """
    n = batch.shape[0]
    device = batch.device
    frame_ar = DET_W / DET_H

    ys = torch.linspace(-1.0, 1.0, DET_H, device=device)
    xs = torch.linspace(-1.0, 1.0, DET_W, device=device)
    gy, gx = torch.meshgrid(ys, xs, indexing="ij")
    gx = gx.unsqueeze(0).expand(n, -1, -1)
    gy = gy.unsqueeze(0).expand(n, -1, -1)

    bg = make_cluttered_background(batch, DET_H, DET_W, gx, gy)

    # Sample 3D card pose (pitch, yaw, roll, scale, translation)
    h_frac = torch.empty(n, device=device).uniform_(0.36, 0.90)
    w_frac = h_frac * (CARD_ASPECT / frame_ar) * torch.empty(n, device=device).uniform_(0.96, 1.04)

    max_cx = (0.5 - w_frac * 0.44).clamp(min=0.04, max=0.34)
    max_cy = (0.5 - h_frac * 0.44).clamp(min=0.04, max=0.34)
    cx = 0.5 + (torch.rand(n, device=device) * 2.0 - 1.0) * max_cx
    cy = 0.5 + (torch.rand(n, device=device) * 2.0 - 1.0) * max_cy

    roll = (torch.rand(n, device=device) - 0.5) * (64.0 * math.pi / 180.0)
    pitch = (torch.rand(n, device=device) - 0.5) * (62.0 * math.pi / 180.0)
    yaw = (torch.rand(n, device=device) - 0.5) * (62.0 * math.pi / 180.0)

    # Project 4 canonical 3D corners -> 2D image coordinates in [0, 1]
    base_corners = torch.tensor(
        [[-1.0, -1.0], [1.0, -1.0], [1.0, 1.0], [-1.0, 1.0]],
        device=device,
        dtype=torch.float32,
    ).unsqueeze(0).expand(n, 4, 2)  # (N, 4, 2)

    u = base_corners[:, :, 0] * (CARD_ASPECT * 0.5)
    v = base_corners[:, :, 1] * 0.5

    # Rotate in 3D: roll (Z), pitch (X), yaw (Y)
    cr, sr = torch.cos(roll).unsqueeze(1), torch.sin(roll).unsqueeze(1)
    cp, sp = torch.cos(pitch).unsqueeze(1), torch.sin(pitch).unsqueeze(1)
    cyw, syw = torch.cos(yaw).unsqueeze(1), torch.sin(yaw).unsqueeze(1)

    x1 = u * cr - v * sr
    y1 = u * sr + v * cr

    # Pitch around X
    y2 = y1 * cp
    z2 = y1 * sp

    # Yaw around Y
    x3 = x1 * cyw + z2 * syw
    z3 = -x1 * syw + z2 * cyw

    focal = 2.6
    persp = focal / (focal + z3).clamp(min=1.2)
    px = x3 * persp
    py = y2 * persp

    # Scale to match h_frac / w_frac and translate to (cx, cy)
    dst_x = cx.unsqueeze(1) + px * (h_frac / frame_ar).unsqueeze(1)
    dst_y = cy.unsqueeze(1) + py * h_frac.unsqueeze(1)
    dst_pts_01 = torch.stack([dst_x, dst_y], dim=-1)  # (N, 4, 2) in [0, 1]

    # Convert dst_pts to [-1, 1] to solve inverse homography output_grid -> card [-1, 1]
    dst_pts_m11 = dst_pts_01 * 2.0 - 1.0
    H_inv = solve_homography_batch(dst_pts_m11, base_corners)  # (N, 3, 3)

    ones = torch.ones_like(gx)
    hom_xy = torch.stack([gx, gy, ones], dim=-1).view(n, DET_H * DET_W, 3)
    src_hom = torch.bmm(hom_xy, H_inv.transpose(1, 2))
    w_den = src_hom[:, :, 2:3].clamp(min=1e-4)
    src_xy = (src_hom[:, :, 0:2] / w_den).view(n, DET_H, DET_W, 2)

    warped_card = F.grid_sample(batch, src_xy, mode="bilinear", padding_mode="border", align_corners=False)

    sx = src_xy[:, :, :, 0]
    sy = src_xy[:, :, :, 1]
    in_card = ((sx.abs() <= 1.0) & (sy.abs() <= 1.0)).float().unsqueeze(1)

    # Optional sleeve rim + PSA/CGC slab header
    in_rim = ((sx.abs() <= 1.13) & (sy.abs() <= 1.11)).float().unsqueeze(1) * (1.0 - in_card)
    has_rim = (torch.rand((n, 1, 1, 1), device=device) < 0.40).float()
    rim_col = torch.empty((n, 3, 1, 1), device=device).uniform_(0.68, 0.95)
    bg_r = bg * (1.0 - in_rim * has_rim * 0.45) + rim_col * (in_rim * has_rim * 0.45)

    has_slab = (torch.rand((n, 1, 1, 1), device=device) < 0.25).float()
    in_hdr = ((sx.abs() <= 1.07) & (sy < -1.04) & (sy >= -1.42)).float().unsqueeze(1)
    hdr_col = torch.empty((n, 3, 1, 1), device=device).uniform_(0.78, 0.96)
    bg_r = bg_r * (1.0 - in_hdr * has_slab * 0.85) + hdr_col * (in_hdr * has_slab * 0.85)

    # Negative (no-card) samples
    is_pos = (torch.rand(n, device=device) >= neg_prob).float()
    mask_pos = in_card * is_pos.view(n, 1, 1, 1)
    x = warped_card * mask_pos + bg_r * (1.0 - mask_pos)

    # Random edge finger occlusion (15%)
    has_finger = (torch.rand((n, 1, 1, 1), device=device) < 0.15).float() * is_pos.view(n, 1, 1, 1)
    side = torch.where(torch.rand((n, 1, 1), device=device) < 0.5, -1.0, 1.0)
    fy = torch.empty((n, 1, 1), device=device).uniform_(-0.6, 0.7)
    f_dist = ((sx - side * 1.02) / 0.26) ** 2 + ((sy - fy) / 0.20) ** 2
    f_mask = (f_dist < 1.0).float().unsqueeze(1) * has_finger
    skin_col = torch.tensor([0.76, 0.58, 0.46], device=device).view(1, 3, 1, 1) * torch.empty(
        (n, 1, 1, 1), device=device
    ).uniform_(0.55, 1.15)
    x = x * (1.0 - f_mask) + skin_col.clamp(0.0, 1.0) * f_mask

    x = apply_photometric_effects(x, gx, gy, mask_pos, aggressive_mono=False)
    return x, is_pos, dst_pts_01.reshape(n, 8)


def augment_flattened_embedder_batch(
    batch: torch.Tensor, is_flat_mono: torch.Tensor | None = None
) -> torch.Tensor:
    """
    Generate realistic 224x160 post-homography flattened cards with realistic detector
    corner jitter, residual tilt, sleeve rims, finger occlusion, holo foil, and glare.
    """
    n = batch.shape[0]
    device = batch.device

    ys = torch.linspace(-1.0, 1.0, EMB_H, device=device)
    xs = torch.linspace(-1.0, 1.0, EMB_W, device=device)
    gy, gx = torch.meshgrid(ys, xs, indexing="ij")
    gx = gx.unsqueeze(0).expand(n, -1, -1)
    gy = gy.unsqueeze(0).expand(n, -1, -1)

    bg = make_cluttered_background(batch, EMB_H, EMB_W, gx, gy)

    base = torch.tensor(
        [[-1.0, -1.0], [1.0, -1.0], [1.0, 1.0], [-1.0, 1.0]],
        device=device,
        dtype=torch.float32,
    ).unsqueeze(0).expand(n, 4, 2)

    # Simulate detector corner error: mostly tight (±4.5%), 22% looser (±10%) for robustness
    is_loose = (torch.rand((n, 1, 1), device=device) < 0.22).float()
    jitter_amp = is_loose * 0.14 + (1.0 - is_loose) * 0.065
    # Slight scale jitter (slightly cropped in or showing a thin margin)
    scale_j = torch.empty((n, 1, 1), device=device).uniform_(0.94, 1.09)
    src_corners = base * scale_j + (torch.rand((n, 4, 2), device=device) * 2.0 - 1.0) * jitter_amp

    H = solve_homography_batch(base, src_corners)
    ones = torch.ones_like(gx)
    hom_xy = torch.stack([gx, gy, ones], dim=-1).view(n, EMB_H * EMB_W, 3)
    src_hom = torch.bmm(hom_xy, H.transpose(1, 2))
    src_xy = (src_hom[:, :, 0:2] / src_hom[:, :, 2:3].clamp(min=1e-4)).view(n, EMB_H, EMB_W, 2)

    warped = F.grid_sample(batch, src_xy, mode="bilinear", padding_mode="border", align_corners=False)
    sx, sy = src_xy[:, :, :, 0], src_xy[:, :, :, 1]
    in_card = ((sx.abs() <= 1.0) & (sy.abs() <= 1.0)).float().unsqueeze(1)
    x = warped * in_card + bg * (1.0 - in_card)

    # Edge finger occlusion (18%)
    has_finger = (torch.rand((n, 1, 1, 1), device=device) < 0.18).float()
    side = torch.where(torch.rand((n, 1, 1), device=device) < 0.5, -1.0, 1.0)
    fy = torch.empty((n, 1, 1), device=device).uniform_(-0.55, 0.75)
    f_dist = ((gx - side * 1.04) / 0.26) ** 2 + ((gy - fy) / 0.18) ** 2
    f_mask = (f_dist < 1.0).float().unsqueeze(1) * has_finger
    skin_col = torch.tensor([0.76, 0.58, 0.46], device=device).view(1, 3, 1, 1) * torch.empty(
        (n, 1, 1, 1), device=device
    ).uniform_(0.55, 1.15)
    x = x * (1.0 - f_mask) + skin_col.clamp(0.0, 1.0) * f_mask

    x = apply_etched_relief_and_text_dropout(x, gx, gy, is_flat_mono=is_flat_mono)
    return apply_photometric_effects(x, gx, gy, in_card, aggressive_mono=True)


# ---------------------------------------------------------------------------
# LiteRT (.tflite) FP16 Export & Verification
# ---------------------------------------------------------------------------


def export_and_verify_tflite(
    model: nn.Module,
    sample_nhwc: torch.Tensor,
    out_path: Path,
    label: str,
) -> int:
    model_cpu = model.eval().cpu()
    edge_model = litert_torch.convert(model_cpu, (sample_nhwc,))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = out_path.with_suffix(".tflite.tmp")
    edge_model.export(str(tmp_path))
    tmp_path.replace(out_path)
    size_bytes = out_path.stat().st_size

    interp = Interpreter(model_path=str(out_path), num_threads=4)
    interp.allocate_tensors()
    in_det = interp.get_input_details()[0]
    out_det = interp.get_output_details()[0]

    test_in = np.random.rand(*sample_nhwc.shape).astype(np.float32)
    interp.set_tensor(in_det["index"], test_in)
    interp.invoke()
    out_tfl = interp.get_tensor(out_det["index"])
    with torch.inference_mode():
        out_pt = model_cpu(torch.from_numpy(test_in)).numpy()

    max_diff = float(np.max(np.abs(out_pt - out_tfl)))
    cos_sim = float(np.dot(out_pt.flatten(), out_tfl.flatten()) / (np.linalg.norm(out_pt) * np.linalg.norm(out_tfl) + 1e-8))
    print(
        f"[export-{label}] {out_path.name} ({size_bytes / (1024 * 1024):.2f} MB) "
        f"in={in_det['shape'].tolist()} out={out_det['shape'].tolist()} max_diff={max_diff:.5f} cos={cos_sim:.5f}",
        flush=True,
    )
    if cos_sim < 0.99:
        raise RuntimeError(f"TFLite quantization drift too high for {label}: cos={cos_sim}")
    return size_bytes


# ---------------------------------------------------------------------------
# Stage 1: Train Card Quad Detector
# ---------------------------------------------------------------------------


def train_detector(imgs_t: torch.Tensor, device: torch.device, epochs: int, batch_size: int) -> CardQuadDetector:
    num_cards = imgs_t.shape[0]
    model = CardQuadDetector(pretrained=True).to(device)
    optimizer = torch.optim.AdamW(
        [
            {"params": model.backbone.parameters(), "lr": 1.2e-3, "weight_decay": 1e-4},
            {"params": model.coord_conv.parameters(), "lr": 3.5e-3, "weight_decay": 1e-4},
            {"params": model.head.parameters(), "lr": 3.5e-3, "weight_decay": 1e-4},
        ]
    )
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=epochs, eta_min=2e-5)

    print(f"\n=== Stage 1: Training CardQuadDetector ({DET_W}x{DET_H}, {epochs} epochs) ===", flush=True)
    t0 = time.perf_counter()

    for epoch in range(1, epochs + 1):
        model.train()
        perm = torch.randperm(num_cards)
        sum_cls, sum_pts, steps = 0.0, 0.0, 0

        for start in range(0, num_cards, batch_size):
            idx = perm[start : start + batch_size]
            if idx.numel() < 16:
                continue
            bx = imgs_t[idx].to(device, non_blocking=True).float() / 255.0
            scene, gt_pos, gt_corners = augment_detector_batch(bx, neg_prob=0.22)

            optimizer.zero_grad(set_to_none=True)
            with torch.amp.autocast(device_type=device.type, dtype=torch.bfloat16, enabled=device.type == "cuda"):
                pred_logit, pred_corners = model.forward_logits(scene)
                loss_cls = F.binary_cross_entropy_with_logits(pred_logit, gt_pos)
                pos_mask = gt_pos > 0.5
                if pos_mask.any():
                    loss_pts = F.smooth_l1_loss(pred_corners[pos_mask], gt_corners[pos_mask], beta=0.03)
                else:
                    loss_pts = torch.zeros((), device=device)
                loss = loss_cls + 12.0 * loss_pts

            loss.backward()
            optimizer.step()
            sum_cls += float(loss_cls.item())
            sum_pts += float(loss_pts.item())
            steps += 1

        scheduler.step()
        if epoch == 1 or epoch % 5 == 0 or epoch == epochs:
            print(
                f"  [det {epoch:2d}/{epochs}] cls={sum_cls / max(1, steps):.4f} "
                f"corner_l1={sum_pts / max(1, steps):.4f} lr={scheduler.get_last_lr()[0]:.5f} "
                f"elapsed={time.perf_counter() - t0:.1f}s",
                flush=True,
            )

    # Validate detector accuracy
    model.eval()
    with torch.inference_mode():
        val_idx = torch.randperm(num_cards)[:512]
        bx = imgs_t[val_idx].to(device).float() / 255.0
        scene, gt_pos, gt_corners = augment_detector_batch(bx, neg_prob=0.25)
        pred_logit, pred_corners = model.forward_logits(scene)
        pred_pos = (torch.sigmoid(pred_logit) >= 0.5).float()
        cls_acc = float((pred_pos == gt_pos).float().mean().item())
        pos_m = gt_pos > 0.5
        corner_err = float((pred_corners[pos_m] - gt_corners[pos_m]).abs().mean().item())
        print(
            f"[val-detector] presence_acc={cls_acc * 100:.2f}%, mean_corner_err={corner_err * 100:.2f}% of frame",
            flush=True,
        )

    return model


# ---------------------------------------------------------------------------
# Stage 2: Train High-Res Flattened Embedder + Hard-Negative Cluster Mining
# ---------------------------------------------------------------------------


def _load_tcgplayer_card_image(pid: int) -> Image.Image | None:
    try:
        url = f"https://tcgplayer-cdn.tcgplayer.com/product/{pid}_in_400x400.jpg"
        resp = httpx.get(url, follow_redirects=True, timeout=15.0)
        if resp.status_code != 200:
            return None
        im = Image.open(io.BytesIO(resp.content)).convert("RGB")
        arr_im = np.asarray(im)
        ys, xs = np.where((arr_im < 245).any(axis=2))
        if len(xs) > 0:
            im = im.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
        return im
    except Exception:
        return None


def _norm_title(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", name.lower())


def _edge_energy(arr_hwc: np.ndarray) -> float:
    a = arr_hwc.astype(np.float32)
    gx = float(np.abs(a[:, 1:] - a[:, :-1]).mean())
    gy = float(np.abs(a[1:, :] - a[:-1, :]).mean())
    return gx + gy


def fetch_etched_tcgplayer_overrides(
    imgs_t: torch.Tensor, records: list[dict[str, str]]
) -> set[int]:
    """
    Replaces flat untextured monochrome API mockups (e.g. MUR gold / BWR cards whose
    digital renders omit foil engraving) with a real etched scan:
      - Prefers EN TCGplayer (data/prices/en/<set>.json) whenever it has real etched
        detail (edge >= 28.0), keeping text language consistent with the EN catalog.
      - Falls back to the highest-edge JP TCGplayer scan (data/cache/jp_catalog.json)
        when the EN scan is also flat (e.g. me2-130, me2pt5-295).
    Returns the set of overridden card indices.
    """
    flat_indices: list[int] = []
    for i in range(imgs_t.shape[0]):
        arr = imgs_t[i].float()
        std_mean = float(arr.std(dim=(1, 2)).mean().item())
        mean_rgb = arr.mean(dim=(1, 2))
        is_flat_gold = float(mean_rgb[0]) > 185 and float(mean_rgb[1]) > 155 and float(mean_rgb[2]) < 55
        if std_mean < 28.0 or (is_flat_gold and std_mean < 33.0):
            flat_indices.append(i)

    if not flat_indices:
        return set()

    jp_by_title: dict[str, list[dict]] = {}
    if JP_CATALOG_FILE.exists():
        clusters = json.loads(JP_CATALOG_FILE.read_text(encoding="utf-8")).get("clusters", [])
        for c in clusters:
            rarity = str(c.get("rarity") or "").lower()
            if "mega ultra" in rarity or "black white" in rarity or "ultra rare" in rarity:
                tn = str(c.get("titleNorm") or "")
                if tn:
                    jp_by_title.setdefault(tn, []).append(c)

    price_cache: dict[str, dict] = {}
    replaced: set[int] = set()
    for idx in flat_indices:
        cid = records[idx]["id"]
        sid = cid.split("-")[0]
        old_hwc = imgs_t[idx].permute(1, 2, 0).numpy()
        old_std = float(old_hwc.astype(np.float32).std(axis=(0, 1)).mean())
        old_edge = _edge_energy(old_hwc)
        if sid not in price_cache:
            pf = PRICES_EN_DIR / f"{sid}.json"
            price_cache[sid] = json.loads(pf.read_text(encoding="utf-8")).get("cards", {}) if pf.exists() else {}
        card_prices = price_cache[sid].get(cid, {})
        en_pid = next((v["p"] for v in card_prices.values() if isinstance(v, dict) and "p" in v), None)

        chosen: tuple[float, str, int, Image.Image] | None = None
        if en_pid:
            en_im = _load_tcgplayer_card_image(int(en_pid))
            if en_im is not None:
                en_np = np.asarray(en_im, dtype=np.uint8)
                en_std = float(en_np.astype(np.float32).std(axis=(0, 1)).mean())
                en_edge = _edge_energy(en_np)
                if en_edge > old_edge + 3.5 or en_std > old_std + 4.0:
                    chosen = (en_edge, "en", int(en_pid), en_im)

        # Only check JP catalog if EN was missing or still lacked strong etched relief (edge < 28)
        if chosen is None or chosen[0] < 28.0:
            for c in jp_by_title.get(_norm_title(records[idx]["name"]), []):
                rep = c.get("repPid")
                if not rep:
                    continue
                jp_im = _load_tcgplayer_card_image(int(rep))
                if jp_im is None:
                    continue
                jp_np = np.asarray(jp_im, dtype=np.uint8)
                jp_std = float(jp_np.astype(np.float32).std(axis=(0, 1)).mean())
                jp_edge = _edge_energy(jp_np)
                if (jp_edge > old_edge + 3.5 or jp_std > old_std + 4.0) and (
                    chosen is None or jp_edge > chosen[0] + 4.0
                ):
                    chosen = (jp_edge, "jp", int(rep), jp_im)

        if chosen is not None:
            new_edge, src_tag, pid, im = chosen
            new_std = float(np.asarray(im, np.float32).std(axis=(0, 1)).mean())
            im_resized = im.resize((PRELOAD_W, PRELOAD_H), Image.Resampling.BILINEAR)
            imgs_t[idx] = torch.from_numpy(np.transpose(np.asarray(im_resized, dtype=np.uint8).copy(), (2, 0, 1)))
            replaced.add(idx)
            print(
                f"  [etched-override] {cid} ({records[idx]['name']}): "
                f"std {old_std:.1f}->{new_std:.1f} edge {old_edge:.1f}->{new_edge:.1f} (tcgplayer-{src_tag} p={pid})",
                flush=True,
            )
    return replaced


@torch.inference_mode()
def extract_student_gallery(
    model: CardFlattenedEmbedder,
    imgs_t: torch.Tensor,
    device: torch.device,
    overridden_indices: set[int] | None = None,
) -> np.ndarray:
    model.eval()
    n = imgs_t.shape[0]
    gallery = np.empty((n, EMB_DIM), dtype=np.float32)
    for start in range(0, n, 256):
        end = min(n, start + 256)
        bx = imgs_t[start:end].to(device, non_blocking=True).float() / 255.0
        v0 = F.interpolate(bx, size=(EMB_H, EMB_W), mode="bilinear", align_corners=False)
        pad_b = F.pad(bx, (5, 5, 7, 7), mode="constant", value=0.45)
        vb = F.interpolate(pad_b, size=(EMB_H, EMB_W), mode="bilinear", align_corners=False)
        with torch.amp.autocast(device_type=device.type, dtype=torch.bfloat16, enabled=device.type == "cuda"):
            e0 = model.forward_nchw(v0).float()
            eb = model.forward_nchw(vb).float()
        emb = F.normalize(e0 * 0.80 + eb * 0.20, dim=-1)
        if overridden_indices:
            dim_rows = [
                i - start
                for i in range(start, end)
                if i in overridden_indices
                and float(
                    (0.299 * bx[i - start, 0] + 0.587 * bx[i - start, 1] + 0.114 * bx[i - start, 2]).mean().item()
                )
                < 0.58
            ]
            if dim_rows:
                dim_t = torch.tensor(dim_rows, device=device, dtype=torch.long)
                v_bright = (v0[dim_t] * 1.32).clamp(0.0, 1.0)
                with torch.amp.autocast(device_type=device.type, dtype=torch.bfloat16, enabled=device.type == "cuda"):
                    e_bright = model.forward_nchw(v_bright).float()
                emb[dim_t] = F.normalize(emb[dim_t] * 0.60 + e_bright * 0.40, dim=-1)
        gallery[start:end] = emb.cpu().numpy()
    return gallery


def eval_embedder_benchmarks(
    model: CardFlattenedEmbedder,
    gallery: np.ndarray,
    imgs_t: torch.Tensor,
    records: list[dict[str, str]],
    device: torch.device,
    eval_idx: torch.Tensor,
    gr_tensor: torch.Tensor,
    tag: str,
) -> None:
    model.eval()
    gt = eval_idx.numpy()
    with torch.inference_mode():
        ex = imgs_t[eval_idx].to(device).float() / 255.0
        qx = augment_flattened_embedder_batch(ex)
        q_emb = model.forward_nchw(qx)
        sims = q_emb.cpu().numpy() @ gallery.T
        top5 = np.argsort(-sims, axis=1)[:, :5]
        r1 = float(np.mean(top5[:, 0] == gt))
        r5 = float(np.mean(np.any(top5 == gt[:, None], axis=1)))
        print(f"[{tag} all 1000] top-1={r1 * 100:.2f}%, top-5={r5 * 100:.2f}%", flush=True)

        if len(gr_tensor) > 0:
            gx_in = imgs_t[gr_tensor].to(device).float() / 255.0
            qx_gr = augment_flattened_embedder_batch(gx_in)
            q_emb_gr = model.forward_nchw(qx_gr)
            sims_gr = q_emb_gr.cpu().numpy() @ gallery.T
            top5_gr = np.argsort(-sims_gr, axis=1)[:, :5]
            gt_gr = gr_tensor.numpy()
            r1_gr = float(np.mean(top5_gr[:, 0] == gt_gr))
            r5_gr = float(np.mean(np.any(top5_gr == gt_gr[:, None], axis=1)))
            print(
                f"[{tag} GOLD/R  ] top-1={r1_gr * 100:.2f}%, top-5={r5_gr * 100:.2f}% ({len(gt_gr)} cards)",
                flush=True,
            )


def build_distilled_mnv4_embedder_and_gallery(
    imgs_t: torch.Tensor,
    records: list[dict[str, str]],
    device: torch.device,
    epochs: int = 16,
    batch_size: int = 256,
) -> tuple[CardFlattenedEmbedder, np.ndarray]:
    """
    Open-set knowledge distillation:
      1. Extracts frozen Meta DINOv2-small (224x224) + centered PCA-192 teacher targets.
      2. Distills pure-CNN MobileNetV4-Conv-Medium (224x160) into DINOv2's open-set
         192-D geometry under heavy phone-camera augmentations (no closed-set CosFace).
    """
    num_classes = imgs_t.shape[0]
    t0 = time.perf_counter()

    overridden = fetch_etched_tcgplayer_overrides(imgs_t, records)
    print(f"[gallery] applied {len(overridden)} real etched TCGplayer overrides for flat MUR/BWR renders", flush=True)

    # Stage 2A: Frozen DINOv2-small (224x224) teacher targets + PCA-192
    print(f"\n=== Stage 2A: Extracting frozen DINOv2-small ({TEACHER_SIZE}x{TEACHER_SIZE}) teacher targets ===", flush=True)
    teacher = timm.create_model(
        "vit_small_patch14_dinov2.lvd142m",
        pretrained=True,
        num_classes=0,
        img_size=TEACHER_SIZE,
    ).to(device).eval()
    im_mean = torch.tensor(IMAGENET_MEAN, device=device).view(1, 3, 1, 1)
    im_std = torch.tensor(IMAGENET_STD, device=device).view(1, 3, 1, 1)

    teacher_raw = torch.empty((num_classes, 384), dtype=torch.float32)
    with torch.inference_mode():
        for start in range(0, num_classes, 256):
            end = min(num_classes, start + 256)
            bx = imgs_t[start:end].to(device, non_blocking=True).float() / 255.0
            v0 = F.interpolate(bx, size=(TEACHER_SIZE, TEACHER_SIZE), mode="bilinear", align_corners=False)
            v0 = (v0 - im_mean) / im_std
            with torch.amp.autocast(device_type=device.type, dtype=torch.bfloat16, enabled=device.type == "cuda"):
                teacher_raw[start:end] = teacher(v0).float().cpu()
    del teacher
    if device.type == "cuda":
        torch.cuda.empty_cache()

    mu = teacher_raw.mean(dim=0, keepdim=True)
    centered = teacher_raw - mu
    _, _, vh = torch.linalg.svd(centered[::2], full_matrices=False)
    teacher_targets = F.normalize(centered @ vh[:EMB_DIM].T, dim=-1)  # (N, 192) on CPU
    print(f"[teacher] extracted {num_classes:,}x{EMB_DIM} DINOv2 targets in {time.perf_counter() - t0:.1f}s", flush=True)

    # Fixed validation splits
    rng = torch.Generator().manual_seed(42)
    eval_idx = torch.randperm(num_classes, generator=rng)[:1000]
    gold_rainbow_idx = [
        i
        for i, r in enumerate(records)
        if any(k in r["rarity"].lower() for k in ("hyper", "rainbow", "secret", "ultra"))
    ]
    gr_tensor = torch.tensor(gold_rainbow_idx[:400], dtype=torch.long)

    # Stage 2B: Initialize MobileNetV4-Conv-Medium student with linear projection warm-start
    model = CardFlattenedEmbedder(EMB_DIM, pretrained=True).to(device)
    if epochs <= 0:
        # Pure zero-shot PCA-192 baseline
        model.eval()
        raw_s = torch.empty((num_classes, 1280), dtype=torch.float32)
        with torch.inference_mode():
            for start in range(0, num_classes, 256):
                end = min(num_classes, start + 256)
                bx = imgs_t[start:end].to(device, non_blocking=True).float() / 255.0
                v0 = F.interpolate(bx, size=(EMB_H, EMB_W), mode="bilinear", align_corners=False)
                with torch.amp.autocast(device_type=device.type, dtype=torch.bfloat16, enabled=device.type == "cuda"):
                    raw_s[start:end] = model.extract_raw_nchw(v0).float().cpu()
        s_mu = raw_s.mean(dim=0, keepdim=True)
        _, _, s_vh = torch.linalg.svd((raw_s - s_mu)[::2], full_matrices=False)
        with torch.no_grad():
            model.proj.weight.copy_(s_vh[:EMB_DIM].to(device))
            model.proj.bias.copy_(-(s_mu @ s_vh[:EMB_DIM].T).squeeze(0).to(device))
        gallery = extract_student_gallery(model, imgs_t, device, overridden)
        eval_embedder_benchmarks(model, gallery, imgs_t, records, device, eval_idx, gr_tensor, "mnv4-zeroshot")
        return model, gallery

    # Mine top-15 nearest DINOv2 neighbors so every batch contrasts lookalikes (e.g. all gold MURs together)
    teacher_gpu = teacher_targets.to(device, dtype=torch.float16)
    hard_neighbors = torch.empty((num_classes, 15), dtype=torch.long)
    for start in range(0, num_classes, 1024):
        end = min(num_classes, start + 1024)
        sims = teacher_gpu[start:end] @ teacher_gpu.T
        sims[torch.arange(end - start, device=device), torch.arange(start, end, device=device)] = -2.0
        hard_neighbors[start:end] = torch.topk(sims, k=15, dim=1).indices.cpu()
    del teacher_gpu

    # Warm-start student linear projection via Ridge regression from pretrained MNV4 features -> DINOv2 targets
    model.eval()
    raw_init = torch.empty((num_classes, 1280), dtype=torch.float32)
    with torch.inference_mode():
        for start in range(0, num_classes, 256):
            end = min(num_classes, start + 256)
            bx = imgs_t[start:end].to(device, non_blocking=True).float() / 255.0
            v0 = F.interpolate(bx, size=(EMB_H, EMB_W), mode="bilinear", align_corners=False)
            with torch.amp.autocast(device_type=device.type, dtype=torch.bfloat16, enabled=device.type == "cuda"):
                raw_init[start:end] = model.extract_raw_nchw(v0).float().cpu()
    X_aug = torch.cat([raw_init[::2], torch.ones((raw_init[::2].shape[0], 1))], dim=1)
    Y_sub = teacher_targets[::2]
    reg = torch.eye(X_aug.shape[1]) * 10.0
    reg[-1, -1] = 0.0
    W_full = torch.linalg.solve(X_aug.T @ X_aug + reg, X_aug.T @ Y_sub)
    with torch.no_grad():
        model.proj.weight.copy_(W_full[:-1].T.to(device))
        model.proj.bias.copy_(W_full[-1].to(device))
    del raw_init, X_aug, Y_sub, W_full

    print(
        f"\n=== Stage 2B: Hard-neighbor open-set distilling MobileNetV4-Conv-Medium ({EMB_W}x{EMB_H}, {epochs} epochs) ===",
        flush=True,
    )
    t_train = time.perf_counter()
    optimizer = torch.optim.AdamW(
        [
            {"params": model.backbone.parameters(), "lr": 3.5e-4, "weight_decay": 1e-4},
            {"params": model.proj.parameters(), "lr": 1.2e-3, "weight_decay": 1e-4},
        ]
    )
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=epochs, eta_min=1e-5)

    cluster_size = 8
    seeds_per_batch = max(4, batch_size // cluster_size)
    steps_per_epoch = max(1, num_classes // batch_size)

    for epoch in range(1, epochs + 1):
        model.train()
        perm = torch.randperm(num_classes)
        sum_cos_aug, sum_cos_clean, sum_nce, steps = 0.0, 0.0, 0.0, 0

        for step in range(steps_per_epoch):
            seed_start = (step * seeds_per_batch) % max(1, num_classes - seeds_per_batch)
            seeds = perm[seed_start : seed_start + seeds_per_batch]
            # Pick 7 hard DINOv2 neighbors per seed so lookalike clusters (like all gold MURs) train head-to-head
            nbr_cols = torch.randint(0, 15, (seeds.numel(), cluster_size - 1))
            nbrs = hard_neighbors[seeds].gather(1, nbr_cols)
            idx = torch.cat([seeds.unsqueeze(1), nbrs], dim=1).reshape(-1)
            idx = torch.unique(idx, sorted=False)
            if idx.numel() < 32:
                continue

            bx = imgs_t[idx].to(device, non_blocking=True).float() / 255.0
            tgt = teacher_targets[idx].to(device, non_blocking=True)

            v_aug = augment_flattened_embedder_batch(bx)
            v_clean = F.interpolate(bx, size=(EMB_H, EMB_W), mode="bilinear", align_corners=False)

            optimizer.zero_grad(set_to_none=True)
            with torch.amp.autocast(device_type=device.type, dtype=torch.bfloat16, enabled=device.type == "cuda"):
                e_aug = model.forward_nchw(v_aug)
                e_clean = model.forward_nchw(v_clean)

                loss_aug = (1.0 - (e_aug * tgt).sum(dim=-1)).mean()
                loss_clean = (1.0 - (e_clean * tgt).sum(dim=-1)).mean()
                logits = (e_aug.float() @ tgt.float().T) / 0.07
                labels = torch.arange(idx.numel(), device=device)
                loss_nce = F.cross_entropy(logits, labels)
                sim_s = e_clean.float() @ e_clean.float().T
                sim_t = tgt.float() @ tgt.float().T
                loss_rel = F.mse_loss(sim_s, sim_t)
                loss = 0.55 * loss_aug + 0.30 * loss_clean + 0.35 * loss_nce + 0.50 * loss_rel

            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 2.0)
            optimizer.step()

            sum_cos_aug += float(1.0 - loss_aug.item())
            sum_cos_clean += float(1.0 - loss_clean.item())
            sum_nce += float(loss_nce.item())
            steps += 1

        scheduler.step()
        if epoch == 1 or epoch % 4 == 0 or epoch == epochs:
            print(
                f"  [distill {epoch:2d}/{epochs}] cos_aug={sum_cos_aug / max(1, steps):.3f} "
                f"cos_clean={sum_cos_clean / max(1, steps):.3f} nce={sum_nce / max(1, steps):.3f} "
                f"lr={scheduler.get_last_lr()[0]:.5f} elapsed={time.perf_counter() - t_train:.1f}s",
                flush=True,
            )

    gallery = extract_student_gallery(model, imgs_t, device, overridden)
    eval_embedder_benchmarks(model, gallery, imgs_t, records, device, eval_idx, gr_tensor, "mnv4-distilled")
    return model, gallery


def refresh_overridden_index_entries(
    imgs_t: torch.Tensor,
    records: list[dict[str, str]],
    embedder_path: Path,
    index_path: Path,
) -> np.ndarray:
    """Re-embeds overridden etched MUR/BWR cards into an existing index.bin using embedder.tflite."""
    overridden = fetch_etched_tcgplayer_overrides(imgs_t, records)
    print(f"[refresh-index] re-embedding {len(overridden)} etched MUR/BWR overrides via {embedder_path.name}", flush=True)
    raw = index_path.read_bytes()
    magic, count, dim = struct.unpack("<4sII", raw[:12])
    if magic != b"CSI1" or count != len(records) or dim != EMB_DIM:
        raise RuntimeError(f"index.bin mismatch: {magic} {count}x{dim} vs {len(records)}x{EMB_DIM}")
    q_gallery = np.frombuffer(raw[12:], dtype=np.int8).reshape(count, dim).copy()

    interp = Interpreter(model_path=str(embedder_path), num_threads=4)
    interp.allocate_tensors()
    in_idx = interp.get_input_details()[0]["index"]
    out_idx = interp.get_output_details()[0]["index"]

    def run_tfl(x_chw: torch.Tensor) -> np.ndarray:
        arr = x_chw.permute(1, 2, 0).unsqueeze(0).numpy().astype(np.float32)
        interp.set_tensor(in_idx, arr)
        interp.invoke()
        return interp.get_tensor(out_idx)[0].copy()

    for idx in sorted(overridden):
        bx = imgs_t[idx].float() / 255.0
        v0 = F.interpolate(bx.unsqueeze(0), size=(EMB_H, EMB_W), mode="bilinear", align_corners=False)[0]
        pad_b = F.pad(bx.unsqueeze(0), (5, 5, 7, 7), mode="constant", value=0.45)
        vb = F.interpolate(pad_b, size=(EMB_H, EMB_W), mode="bilinear", align_corners=False)[0]
        e = run_tfl(v0) * 0.80 + run_tfl(vb) * 0.20
        e = e / (np.linalg.norm(e) + 1e-8)
        luma = float((0.299 * bx[0] + 0.587 * bx[1] + 0.114 * bx[2]).mean().item())
        if luma < 0.58:
            v_bright = (v0 * 1.32).clamp(0.0, 1.0)
            e = e * 0.60 + run_tfl(v_bright) * 0.40
            e = e / (np.linalg.norm(e) + 1e-8)
        q_gallery[idx] = np.clip(np.round(e * 127.0), -127, 127).astype(np.int8)

    index_raw = struct.pack("<4sII", b"CSI1", count, dim) + q_gallery.tobytes()
    tmp_idx = index_path.with_suffix(".bin.tmp")
    tmp_idx.write_bytes(index_raw)
    tmp_idx.replace(index_path)
    return q_gallery


def main() -> None:
    parser = argparse.ArgumentParser(description="Train native LiteRT CardQuadDetector + CardFlattenedEmbedder")
    parser.add_argument("--detector-epochs", type=int, default=26)
    parser.add_argument("--embedder-epochs", type=int, default=22)
    parser.add_argument("--warmup-epochs", type=int, default=5)
    parser.add_argument("--hard-start", type=int, default=20)
    parser.add_argument("--batch-size", type=int, default=256)
    parser.add_argument("--skip-detector", action="store_true")
    parser.add_argument("--skip-embedder", action="store_true")
    parser.add_argument("--refresh-overrides", action="store_true")
    parser.add_argument(
        "--eval-photo",
        action="append",
        default=[],
        help="Real holdout photo check in format card_id=path (repeatable)",
    )
    args = parser.parse_args()

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"[train-litert] device={device} batch={args.batch_size}", flush=True)

    records = collect_card_records()
    num_classes = len(records)
    print(f"[data] {num_classes:,} cards ready", flush=True)

    imgs_u8 = preload_images(records, workers=16)
    imgs_t = torch.from_numpy(imgs_u8)

    OUT_DIR.mkdir(parents=True, exist_ok=True)

    if not args.skip_detector:
        det_model = train_detector(imgs_t, device, epochs=args.detector_epochs, batch_size=args.batch_size)
        export_and_verify_tflite(
            det_model,
            torch.rand(1, DET_H, DET_W, 3),
            OUT_DIR / "detector.tflite",
            label="detector",
        )
        del det_model
        if device.type == "cuda":
            torch.cuda.empty_cache()

    if args.refresh_overrides:
        q_gallery = refresh_overridden_index_entries(
            imgs_t, records, OUT_DIR / "embedder.tflite", OUT_DIR / "index.bin"
        )
        if args.eval_photo:
            print("\n=== Real Holdout Photo Evaluation (refreshed index.bin) ===", flush=True)
            interp = Interpreter(model_path=str(OUT_DIR / "embedder.tflite"), num_threads=4)
            interp.allocate_tensors()
            in_idx = interp.get_input_details()[0]["index"]
            out_idx = interp.get_output_details()[0]["index"]
            vecs_f = q_gallery.astype(np.float32) / 127.0
            id_to_row = {r["id"]: i for i, r in enumerate(records)}
            for spec in args.eval_photo:
                cid, img_path = spec.split("=", 1)
                im = Image.open(img_path).convert("RGB").resize((EMB_W, EMB_H), Image.Resampling.BILINEAR)
                arr = (np.asarray(im, dtype=np.float32) / 255.0)[None]
                interp.set_tensor(in_idx, arr)
                interp.invoke()
                qv = interp.get_tensor(out_idx)[0]
                sims = vecs_f @ qv
                ci = id_to_row.get(cid, -1)
                s_true = float(sims[ci]) if ci >= 0 else float("nan")
                rank = int((sims > s_true).sum()) + 1 if ci >= 0 else -1
                top3 = np.argsort(-sims)[:3]
                top_s = ", ".join(f"{records[i]['id']}({records[i]['name']}):{sims[i]:.3f}" for i in top3)
                print(f"  {cid:12s} | true={s_true:.3f} (rank #{rank:5d}) | top3: {top_s}", flush=True)
        return

    if not args.skip_embedder:
        emb_model, gallery = build_distilled_mnv4_embedder_and_gallery(
            imgs_t,
            records,
            device,
            epochs=args.embedder_epochs,
            batch_size=args.batch_size,
        )
        export_and_verify_tflite(
            emb_model,
            torch.rand(1, EMB_H, EMB_W, 3),
            OUT_DIR / "embedder.tflite",
            label="embedder",
        )

        q_gallery = np.clip(np.round(gallery * 127.0), -127, 127).astype(np.int8)
        index_header = struct.pack("<4sII", b"CSI1", num_classes, EMB_DIM)
        index_raw = index_header + q_gallery.tobytes()
        index_path = OUT_DIR / "index.bin"
        tmp_idx = index_path.with_suffix(".bin.tmp")
        tmp_idx.write_bytes(index_raw)
        tmp_idx.replace(index_path)

        cards_table = [
            [
                r["id"],
                r["thumb"],
                r["name"],
                r["number"],
                r["printedTotal"],
                r["hp"],
                r["ptcgoCode"],
            ]
            for r in records
        ]
        cards_raw = json.dumps(cards_table, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        cards_path = OUT_DIR / "cards.json"
        tmp_c = cards_path.with_suffix(".json.tmp")
        tmp_c.write_bytes(cards_raw)
        tmp_c.replace(cards_path)

        # Clean up legacy Expo Go pure-JS model.bin if present
        legacy_bin = OUT_DIR / "model.bin"
        if legacy_bin.exists():
            legacy_bin.unlink()

        print(
            f"[export-index] index.bin={len(index_raw) / (1024 * 1024):.2f} MB "
            f"({len(gzip.compress(index_raw, 6)) / (1024 * 1024):.2f} MB gz) | "
            f"cards.json={len(cards_raw) / 1024:.0f} KB",
            flush=True,
        )

        if args.eval_photo:
            print("\n=== Real Holdout Photo Evaluation (exported embedder.tflite + INT8 index.bin) ===", flush=True)
            interp = Interpreter(model_path=str(OUT_DIR / "embedder.tflite"), num_threads=4)
            interp.allocate_tensors()
            in_idx = interp.get_input_details()[0]["index"]
            out_idx = interp.get_output_details()[0]["index"]
            vecs_f = q_gallery.astype(np.float32) / 127.0
            id_to_row = {r["id"]: i for i, r in enumerate(records)}
            for spec in args.eval_photo:
                cid, img_path = spec.split("=", 1)
                im = Image.open(img_path).convert("RGB").resize((EMB_W, EMB_H), Image.Resampling.BILINEAR)
                arr = (np.asarray(im, dtype=np.float32) / 255.0)[None]
                interp.set_tensor(in_idx, arr)
                interp.invoke()
                qv = interp.get_tensor(out_idx)[0]
                sims = vecs_f @ qv
                ci = id_to_row.get(cid, -1)
                s_true = float(sims[ci]) if ci >= 0 else float("nan")
                rank = int((sims > s_true).sum()) + 1 if ci >= 0 else -1
                top3 = np.argsort(-sims)[:3]
                top_s = ", ".join(f"{records[i]['id']}({records[i]['name']}):{sims[i]:.3f}" for i in top3)
                print(f"  {cid:12s} | true={s_true:.3f} (rank #{rank:5d}) | top3: {top_s}", flush=True)


if __name__ == "__main__":
    main()
