"""Shared utilities for the WorldSandbox Blender building pipeline.

Coordinate conventions:
  - Source pack (Three.js / ENU-like local meters): (x=East, y=Up, z=South)
  - Blender internal (Z-up):                       (x=East, y=-z=North, z=y=Up)
  - Exported GLB (export_yup=True):                (x=East, y=Up, z=South)

When constructing a single-building mesh from the source pack:
  1. Subtract building.anchor (x0, 0, z0) so the building origin is its anchor at ground y=0.
  2. Convert (lx, ly, lz) -> Blender (lx, -lz, ly).
  3. On GLB export with export_yup=True, Blender transforms (bx, by, bz) -> (bx, bz, -by) == (lx, ly, lz).
"""
from __future__ import annotations

import hashlib
import json
import math
import pathlib
import random
import struct
from typing import Any


def to_blender(x: float, y: float, z: float) -> tuple[float, float, float]:
    """Three.js Y-up (E, U, S) -> Blender Z-up (E, N, U)."""
    return (x, -z, y)


def from_blender(bx: float, by: float, bz: float) -> tuple[float, float, float]:
    """Blender Z-up (E, N, U) -> Three.js Y-up (E, U, S)."""
    return (bx, bz, -by)


def stable_rng(seed: int, building_id: str, salt: str = "") -> random.Random:
    """Deterministic PRNG derived from global seed and full building ID."""
    key = f"{seed}:{building_id}:{salt}".encode("utf-8")
    digest = hashlib.sha256(key).digest()
    return random.Random(int.from_bytes(digest[:8], "big"))


def file_sha256(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def load_pack(pack_dir: pathlib.Path) -> tuple[dict[str, Any], list[dict[str, Any]], dict[str, Any] | None]:
    """Load manifest.json, slice 2.2.bin / 1.2.bin per building, and optional surface.json."""
    manifest = json.loads((pack_dir / "manifest.json").read_text(encoding="utf-8"))
    raw_22 = (pack_dir / "2.2.bin").read_bytes()
    raw_12 = (pack_dir / "1.2.bin").read_bytes()
    data_22 = struct.unpack("<" + "f" * (len(raw_22) // 4), raw_22)
    data_12 = struct.unpack("<" + "f" * (len(raw_12) // 4), raw_12)

    surface_path = pack_dir / "surface.json"
    surface = json.loads(surface_path.read_text(encoding="utf-8")) if surface_path.exists() else None

    buildings: list[dict[str, Any]] = []
    off_22 = 0
    off_12 = 0
    for b in manifest["buildings"]:
        w22, r22, g22 = b["lod"]["2.2"]
        n22 = (w22 + r22 + g22) * 3
        pts22 = data_22[off_22 : off_22 + n22]
        off_22 += n22

        w12, r12, g12 = b["lod"]["1.2"]
        n12 = (w12 + r12 + g12) * 3
        pts12 = data_12[off_12 : off_12 + n12]
        off_12 += n12

        entry = dict(b)
        entry["pts_22"] = pts22
        entry["pts_12"] = pts12
        entry["counts_22"] = (w22, r22, g22)
        entry["counts_12"] = (w12, r12, g12)
        buildings.append(entry)

    if off_22 != len(data_22):
        raise ValueError(f"2.2.bin length mismatch: read {off_22}, total {len(data_22)}")
    if off_12 != len(data_12):
        raise ValueError(f"1.2.bin length mismatch: read {off_12}, total {len(data_12)}")

    return manifest, buildings, surface


def bbox_3d(pts: tuple[float, ...] | list[float]) -> tuple[list[float], list[float]]:
    if not pts:
        return [0.0, 0.0, 0.0], [0.0, 0.0, 0.0]
    xs = pts[0::3]
    ys = pts[1::3]
    zs = pts[2::3]
    return [min(xs), min(ys), min(zs)], [max(xs), max(ys), max(zs)]


def source_attribution(manifest: dict[str, Any]) -> str:
    sources = manifest.get("sources") or []
    parts = []
    for s in sources:
        if isinstance(s, dict):
            name = s.get("name") or s.get("credit") or ""
            lic = s.get("license") or ""
            if name:
                parts.append(f"{name} ({lic})" if lic else name)
        elif isinstance(s, str):
            parts.append(s)
    base = " | ".join(parts) if parts else "© 3DBAG by tudelft3d and 3DGI, CC BY 4.0"
    return f"{base} | WorldSandbox Blender procedural refinement"


def dist2d(ax: float, az: float, bx: float, bz: float) -> float:
    return math.hypot(bx - ax, bz - az)
