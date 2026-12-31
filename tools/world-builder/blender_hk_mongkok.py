"""WorldSandbox Headless Blender 5.2 Architectural Refinement Pipeline for Hong Kong (Mong Kok).

Transforms raw HK LandsD 3D Spatial Data (11-NW-14C, 1,046 buildings) into an
Amsterdam-grade low-poly architectural district with:
  - Authentic Hong Kong typologies (Tong Lau tenements, composite podium-towers, modern high-rises)
  - Exposed-wall & street-facing detection against neighbor bboxes + OSM road network
  - Physical 3D architectural relief in bmesh:
      * Granite base plinths & projecting street arcade canopies (骑楼雨篷)
      * Framed ground-floor shopfronts, recessed doors & shutters
      * Iconic Hong Kong projecting horizontal & vertical shop signboards (招牌) with iron struts
      * Framed upper-floor windows with projecting sills, lintels & external AC condenser boxes
      * Horizontal floor sun-shading fins / spandrel ledges & roof cornices
      * Rooftop parapets, elevator/stairwell penthouses, water tanks & HVAC chiller units
  - Deterministic geometric Vertex AO baking (ground contact, concave corners, under-eaves)
  - Fast batched binary export (mongkok_pos.bin, mongkok_col.bin, mongkok_sem.bin, mongkok_meta.json)

Usage:
  & "C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe" --background --factory-startup --python-exit-code 1 --python tools/world-builder/blender_hk_mongkok.py
"""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import pathlib
import random
import struct
import sys
import time
from typing import Any

import bpy  # type: ignore
import bmesh  # type: ignore
from mathutils import Matrix, Vector  # type: ignore

# Semantic IDs (aligned with Amsterdam & Tsinghua PBR shader conventions)
SEM_WALL = 0      # Concrete / mosaic tile / painted plaster wall
SEM_ROOF = 1      # Waterproof flat roof / terrace
SEM_GROUND = 2    # Dark granite plinth / base
SEM_TRIM = 3      # Cornices, canopies, window frames, sills, parapets, signboard backing
SEM_GLASS = 4     # Glossy architectural & shopfront glass
SEM_DOOR = 5      # Entrance doors, shopfront shutters, awnings
SEM_SIGN = 6      # Hong Kong projecting signboards & architectural accents
SEM_DARK = 7      # AC condenser boxes, iron struts, rooftop vents, dark metal

# Curated Hong Kong Mong Kok / Tai Kok Tsui low-poly palette
# Harmonized with WorldSandbox warm-sun, cool-shadow aesthetic (sRGB 0..1)
TONG_LAU_WALLS = [
    (0.89, 0.83, 0.72),  # warm cream plaster
    (0.86, 0.76, 0.61),  # aged ochre sandstone
    (0.75, 0.81, 0.74),  # classic HK faded mint-jade
    (0.83, 0.65, 0.56),  # dusty rose-terracotta
    (0.89, 0.81, 0.63),  # buttercream stucco
    (0.78, 0.75, 0.70),  # weathered warm concrete
    (0.82, 0.59, 0.49),  # warm coral-ochre
    (0.79, 0.71, 0.62),  # warm taupe plaster
]

COMPOSITE_WALLS = [
    (0.87, 0.82, 0.75),  # warm beige mosaic tile
    (0.82, 0.78, 0.73),  # light sandstone tile
    (0.77, 0.81, 0.83),  # pale cool grey-blue tile
    (0.86, 0.74, 0.65),  # peach-sandstone facade
    (0.81, 0.75, 0.67),  # warm travertine
    (0.73, 0.75, 0.76),  # light urban concrete
]

TOWER_WALLS = [
    (0.86, 0.86, 0.84),  # crisp warm limestone white
    (0.78, 0.82, 0.86),  # pale architectural slate-blue
    (0.84, 0.80, 0.75),  # champagne tower cladding
    (0.76, 0.78, 0.80),  # modern silver-grey
]

ROOF_PALETTE = [
    (0.50, 0.51, 0.50),  # weathered concrete roof
    (0.56, 0.53, 0.49),  # warm grey terrace
    (0.45, 0.50, 0.48),  # waterproof green-grey membrane
    (0.60, 0.44, 0.37),  # terracotta waterproof tile
    (0.42, 0.45, 0.48),  # dark slate membrane
]

TRIM_PALETTE = [
    (0.92, 0.89, 0.83),  # warm concrete white
    (0.88, 0.85, 0.79),  # off-white trim
    (0.83, 0.81, 0.77),  # light stone trim
]

DOOR_PALETTE = [
    (0.18, 0.36, 0.30),  # HK heritage jade green
    (0.40, 0.44, 0.48),  # rolling shutter steel
    (0.45, 0.27, 0.19),  # warm timber shopfront
    (0.20, 0.27, 0.36),  # deep navy metal
    (0.64, 0.27, 0.22),  # terracotta shop awning
]

SIGN_PALETTE = [
    (0.78, 0.24, 0.21),  # HK retro crimson red
    (0.85, 0.60, 0.18),  # warm gold-amber
    (0.16, 0.53, 0.47),  # classic HK jade teal
    (0.20, 0.41, 0.62),  # cobalt signboard blue
    (0.83, 0.37, 0.23),  # vermilion orange
    (0.93, 0.89, 0.80),  # warm cream lightbox
]

PLINTH_PALETTE = [
    (0.36, 0.35, 0.34),  # dark granite
    (0.42, 0.40, 0.38),  # warm charcoal stone
    (0.33, 0.34, 0.35),  # bluestone plinth
]

GLASS_COLOR = (0.17, 0.28, 0.36)
DARK_COLOR = (0.24, 0.26, 0.29)


def stable_rng(seed: int, *parts: Any) -> random.Random:
    h = hashlib.blake2b(digest_size=8)
    h.update(str(seed).encode("utf-8"))
    for p in parts:
        h.update(b"|")
        h.update(str(p).encode("utf-8"))
    return random.Random(int.from_bytes(h.digest(), "little"))


def to_blender(x: float, y: float, z: float) -> tuple[float, float, float]:
    return (x, -z, y)


def from_blender(bx: float, by: float, bz: float) -> tuple[float, float, float]:
    return (bx, bz, -by)


class SpatialIndex:
    """Fast 2D grid for neighbor clearance & OSM road proximity."""

    def __init__(self, buildings: list[dict[str, Any]], osm_roads: list[dict[str, Any]], cell: float = 25.0):
        self.cell = cell
        self.b_grid: dict[tuple[int, int], list[dict[str, Any]]] = {}
        self.r_major: dict[tuple[int, int], list[tuple[float, float]]] = {}
        self.r_minor: dict[tuple[int, int], list[tuple[float, float]]] = {}

        for b in buildings:
            x0, _, z0, x1, _, z1 = b["bbox"]
            for cx in range(int(math.floor(x0 / cell)), int(math.floor(x1 / cell)) + 1):
                for cz in range(int(math.floor(z0 / cell)), int(math.floor(z1 / cell)) + 1):
                    self.b_grid.setdefault((cx, cz), []).append(b)

        major_types = {"primary", "secondary", "tertiary"}
        minor_types = {"residential", "unclassified", "pedestrian", "service"}
        for r in osm_roads:
            rtype = r.get("type", "")
            if rtype in major_types:
                target = self.r_major
            elif rtype in minor_types:
                target = self.r_minor
            else:
                continue
            pts = r.get("pts") or []
            for i in range(len(pts)):
                x1, z1 = pts[i]
                self._add_pt(target, x1, z1)
                if i > 0:
                    x0, z0 = pts[i - 1]
                    dist = math.hypot(x1 - x0, z1 - z0)
                    steps = max(1, int(dist / 6.0))
                    for s in range(1, steps):
                        t = s / steps
                        self._add_pt(target, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)

    def _add_pt(self, grid: dict, x: float, z: float):
        key = (int(math.floor(x / self.cell)), int(math.floor(z / self.cell)))
        grid.setdefault(key, []).append((x, z))

    def wall_exposure(self, bid: str, wx: float, wz: float, nx: float, nz: float) -> str:
        """Return 'blocked', 'major_street', 'minor_street', or 'courtyard'."""
        # Probe 1.6m outward from wall midpoint
        px = wx + nx * 1.6
        pz = wz + nz * 1.6
        cx, cz = int(math.floor(px / self.cell)), int(math.floor(pz / self.cell))
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for b in self.b_grid.get((cx + dx, cz + dz), ()):
                    if b["id"] == bid:
                        continue
                    x0, _, z0, x1, _, z1 = b["bbox"]
                    if (x0 - 0.5) <= px <= (x1 + 0.5) and (z0 - 0.5) <= pz <= (z1 + 0.5):
                        return "blocked"

        # Probe 6.5m outward for street proximity
        sx = wx + nx * 6.5
        sz = wz + nz * 6.5
        scx, scz = int(math.floor(sx / self.cell)), int(math.floor(sz / self.cell))

        best_maj = 999.0
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for rx, rz in self.r_major.get((scx + dx, scz + dz), ()):
                    d = math.hypot(rx - sx, rz - sz)
                    if d < best_maj:
                        best_maj = d
        if best_maj < 16.0:
            return "major_street"

        best_min = 999.0
        for dx in (-1, 0, 1):
            for dz in (-1, 0, 1):
                for rx, rz in self.r_minor.get((scx + dx, scz + dz), ()):
                    d = math.hypot(rx - sx, rz - sz)
                    if d < best_min:
                        best_min = d
        if best_min < 13.0:
            return "minor_street"

        return "courtyard"


def choose_hk_style(rng: random.Random, height: float, area: float) -> dict[str, Any]:
    if height <= 25.0:
        typology = "tong_lau"
        wall = rng.choice(TONG_LAU_WALLS)
        floor_h = rng.uniform(3.0, 3.4)
        ground_h = rng.uniform(3.8, 4.4)
    elif height <= 55.0:
        typology = "composite"
        wall = rng.choice(COMPOSITE_WALLS)
        floor_h = rng.uniform(2.9, 3.25)
        ground_h = rng.uniform(4.2, 5.0)
    else:
        typology = "tower"
        wall = rng.choice(TOWER_WALLS)
        floor_h = rng.uniform(3.0, 3.35)
        ground_h = rng.uniform(4.8, 5.6)

    roof = rng.choice(ROOF_PALETTE)
    trim = rng.choice(TRIM_PALETTE)
    door = rng.choice(DOOR_PALETTE)
    plinth = rng.choice(PLINTH_PALETTE)
    sign_primary = rng.choice(SIGN_PALETTE)
    sign_secondary = rng.choice(SIGN_PALETTE)

    wj = rng.uniform(0.95, 1.05)
    wall = tuple(max(0.08, min(0.96, c * wj)) for c in wall)
    rj = rng.uniform(0.94, 1.06)
    roof = tuple(max(0.08, min(0.96, c * rj)) for c in roof)

    return {
        "typology": typology,
        "wall": wall,
        "roof": roof,
        "trim": trim,
        "door": door,
        "plinth": plinth,
        "glass": GLASS_COLOR,
        "sign": sign_primary,
        "sign_alt": sign_secondary,
        "dark": DARK_COLOR,
        "floor_h": floor_h,
        "ground_h": ground_h,
        "bay_spacing": rng.uniform(2.6, 3.4) if typology != "tower" else rng.uniform(3.0, 3.8),
        "win_w": rng.uniform(1.35, 1.85),
        "win_h": rng.uniform(1.35, 1.65),
        "has_canopy": height > 8.0 and rng.random() < 0.72,
        "has_fins": typology in ("tong_lau", "composite") and rng.random() < 0.65,
        "has_ac": typology in ("tong_lau", "composite") and rng.random() < 0.60,
    }


def _pt(origin: Vector, t: Vector, n: Vector, u: float, z: float, d: float) -> Vector:
    return origin + t * u + n * d + Vector((0.0, 0.0, z))


def _quad(bm, sem_layer, col_override_layer, p0, p1, p2, p3, sem: int, color_idx: int = 0):
    try:
        f = bm.faces.new((bm.verts.new(p0), bm.verts.new(p1), bm.verts.new(p2), bm.verts.new(p3)))
        f[sem_layer] = sem
        f[col_override_layer] = color_idx
        return f
    except ValueError:
        return None


def _relief_box(
    bm, sem_layer, col_layer, origin: Vector, t: Vector, n: Vector,
    u0: float, u1: float, z0: float, z1: float, d0: float, d1: float,
    sem: int, color_idx: int = 0, add_top: bool = True, add_bottom: bool = True, add_sides: bool = True
):
    p00f = _pt(origin, t, n, u0, z0, d1)
    p10f = _pt(origin, t, n, u1, z0, d1)
    p11f = _pt(origin, t, n, u1, z1, d1)
    p01f = _pt(origin, t, n, u0, z1, d1)
    _quad(bm, sem_layer, col_layer, p00f, p10f, p11f, p01f, sem, color_idx)
    if add_top or add_bottom or add_sides:
        p00b = _pt(origin, t, n, u0, z0, d0)
        p10b = _pt(origin, t, n, u1, z0, d0)
        p11b = _pt(origin, t, n, u1, z1, d0)
        p01b = _pt(origin, t, n, u0, z1, d0)
        if add_top:
            _quad(bm, sem_layer, col_layer, p01f, p11f, p11b, p01b, sem, color_idx)
        if add_bottom:
            _quad(bm, sem_layer, col_layer, p00b, p10b, p10f, p00f, sem, color_idx)
        if add_sides:
            _quad(bm, sem_layer, col_layer, p00b, p00f, p01f, p01b, sem, color_idx)
            _quad(bm, sem_layer, col_layer, p10f, p10b, p11b, p11f, sem, color_idx)


def _add_hk_window(
    bm, sem_layer, col_layer, origin: Vector, t: Vector, n: Vector,
    u_c: float, z_c: float, w: float, h: float, add_ac: bool = False
):
    """Low-poly Hong Kong framed window: glass pane + crisp sill/lintel + optional AC box."""
    hw, hh = w * 0.5, h * 0.5
    u0, u1 = u_c - hw, u_c + hw
    z0, z1 = z_c - hh, z_c + hh

    # Glass pane proud of wall
    _quad(
        bm, sem_layer, col_layer,
        _pt(origin, t, n, u0, z0, 0.06),
        _pt(origin, t, n, u1, z0, 0.06),
        _pt(origin, t, n, u1, z1, 0.06),
        _pt(origin, t, n, u0, z1, 0.06),
        SEM_GLASS,
    )
    # Top lintel / sunhood (casts crisp shadow!)
    _relief_box(
        bm, sem_layer, col_layer, origin, t, n,
        u0 - 0.07, u1 + 0.07, z1, z1 + 0.14, 0.01, 0.20,
        SEM_TRIM, add_top=True, add_bottom=True, add_sides=False,
    )
    # Projecting windowsill
    _relief_box(
        bm, sem_layer, col_layer, origin, t, n,
        u0 - 0.06, u1 + 0.06, z0 - 0.10, z0 + 0.01, 0.01, 0.17,
        SEM_TRIM, add_top=True, add_bottom=True, add_sides=False,
    )
    # Optional compact HK external AC unit box tucked on right sill
    if add_ac:
        _relief_box(
            bm, sem_layer, col_layer, origin, t, n,
            u1 - 0.42, u1 + 0.04, z0 + 0.01, z0 + 0.42, 0.06, 0.44,
            SEM_DARK, add_top=True, add_bottom=True, add_sides=True,
        )


def _add_shopfront(
    bm, sem_layer, col_layer, origin: Vector, t: Vector, n: Vector,
    u_c: float, z_base: float, w: float, h: float, is_door: bool
):
    """Ground-floor Hong Kong shopfront glass bay or shutter/entrance."""
    hw = w * 0.5
    u0, u1 = u_c - hw, u_c + hw
    z0 = z_base + 0.12
    z1 = z_base + h
    sem_main = SEM_DOOR if is_door else SEM_GLASS
    _quad(
        bm, sem_layer, col_layer,
        _pt(origin, t, n, u0, z0, 0.06),
        _pt(origin, t, n, u1, z0, 0.06),
        _pt(origin, t, n, u1, z1, 0.06),
        _pt(origin, t, n, u0, z1, 0.06),
        sem_main,
    )
    # Frame header + slim side jambs
    _relief_box(
        bm, sem_layer, col_layer, origin, t, n,
        u0 - 0.10, u1 + 0.10, z1, z1 + 0.18, 0.01, 0.15,
        SEM_TRIM, add_top=True, add_bottom=True, add_sides=False,
    )
    _quad(
        bm, sem_layer, col_layer,
        _pt(origin, t, n, u0 - 0.09, z0, 0.09),
        _pt(origin, t, n, u0, z0, 0.09),
        _pt(origin, t, n, u0, z1, 0.09),
        _pt(origin, t, n, u0 - 0.09, z1, 0.09),
        SEM_TRIM,
    )
    _quad(
        bm, sem_layer, col_layer,
        _pt(origin, t, n, u1, z0, 0.09),
        _pt(origin, t, n, u1 + 0.09, z0, 0.09),
        _pt(origin, t, n, u1 + 0.09, z1, 0.09),
        _pt(origin, t, n, u1, z1, 0.09),
        SEM_TRIM,
    )


def _add_hk_signboard(
    bm, sem_layer, col_layer, origin: Vector, t: Vector, n: Vector,
    u_c: float, z_c: float, proj_len: float, height: float, color_idx: int
):
    """Iconic Hong Kong projecting signboard (projects perpendicular to facade over street)."""
    thick = 0.22
    d0 = 0.55  # gap from wall bridged by iron struts
    d1 = d0 + proj_len
    z0, z1 = z_c - height * 0.5, z_c + height * 0.5
    u0, u1 = u_c - thick * 0.5, u_c + thick * 0.5

    # Main signboard box (both broad side faces visible down the street!)
    _relief_box(
        bm, sem_layer, col_layer, origin, t, n,
        u0, u1, z0, z1, d0, d1,
        SEM_SIGN, color_idx=color_idx, add_top=True, add_bottom=True, add_sides=True,
    )
    # Inset contrasting panel stripe on both broad sides for crisp visual detail
    pad_d = 0.14
    pad_z = min(0.14, height * 0.18)
    if proj_len > 0.6 and height > 0.45:
        # Side -t
        _quad(
            bm, sem_layer, col_layer,
            _pt(origin, t, n, u0 - 0.015, z0 + pad_z, d0 + pad_d),
            _pt(origin, t, n, u0 - 0.015, z0 + pad_z, d1 - pad_d),
            _pt(origin, t, n, u0 - 0.015, z1 - pad_z, d1 - pad_d),
            _pt(origin, t, n, u0 - 0.015, z1 - pad_z, d0 + pad_d),
            SEM_TRIM,
        )
        # Side +t
        _quad(
            bm, sem_layer, col_layer,
            _pt(origin, t, n, u1 + 0.015, z0 + pad_z, d1 - pad_d),
            _pt(origin, t, n, u1 + 0.015, z0 + pad_z, d0 + pad_d),
            _pt(origin, t, n, u1 + 0.015, z1 - pad_z, d0 + pad_d),
            _pt(origin, t, n, u1 + 0.015, z1 - pad_z, d1 - pad_d),
            SEM_TRIM,
        )
    # Two slim iron mounting struts connecting signboard to wall
    for sz in (z0 + height * 0.22, z1 - height * 0.22):
        _relief_box(
            bm, sem_layer, col_layer, origin, t, n,
            u_c - 0.04, u_c + 0.04, sz - 0.04, sz + 0.04, 0.0, d0 + 0.04,
            SEM_DARK, add_top=True, add_bottom=False, add_sides=True,
        )


def _add_world_box(bm, sem_layer, col_layer, cx, cy, cz_bot, sx, sy, sz, yaw: float, sem: int, color_idx: int = 0):
    hx, hy = sx * 0.5, sy * 0.5
    rot = Matrix.Rotation(yaw, 3, "Z")
    base = Vector((cx, cy, cz_bot))
    cb = [
        base + rot @ Vector((-hx, -hy, 0.0)),
        base + rot @ Vector((hx, -hy, 0.0)),
        base + rot @ Vector((hx, hy, 0.0)),
        base + rot @ Vector((-hx, hy, 0.0)),
    ]
    ct = [p + Vector((0.0, 0.0, sz)) for p in cb]
    vb = [bm.verts.new(p) for p in cb]
    vt = [bm.verts.new(p) for p in ct]
    for q in (
        (vb[0], vb[1], vt[1], vt[0]),
        (vb[1], vb[2], vt[2], vt[1]),
        (vb[2], vb[3], vt[3], vt[2]),
        (vb[3], vb[0], vt[0], vt[3]),
        (vt[0], vt[1], vt[2], vt[3]),
    ):
        try:
            f = bm.faces.new(q)
            f[sem_layer] = sem
            f[col_layer] = color_idx
        except ValueError:
            pass


def group_wall_panels(bm, sem_layer) -> list[dict[str, Any]]:
    """Group coplanar vertical wall faces into clean rectangular panel descriptors."""
    wall_faces = [f for f in bm.faces if f[sem_layer] == SEM_WALL and abs(f.normal.z) < 0.22 and f.calc_area() > 0.35]
    visited = set()
    panels = []

    for seed in wall_faces:
        if seed.index in visited:
            continue
        n0 = Vector((seed.normal.x, seed.normal.y, 0.0))
        if n0.length < 1e-5:
            continue
        n0.normalize()
        plane_d = n0.dot(seed.calc_center_median())

        cluster = [seed]
        visited.add(seed.index)
        stack = [seed]
        while stack:
            cur = stack.pop()
            for e in cur.edges:
                for nb in e.link_faces:
                    if nb.index in visited or nb[sem_layer] != SEM_WALL:
                        continue
                    if abs(nb.normal.z) >= 0.22 or nb.calc_area() <= 0.25:
                        continue
                    nn = Vector((nb.normal.x, nb.normal.y, 0.0))
                    if nn.length < 1e-5:
                        continue
                    nn.normalize()
                    if nn.dot(n0) > 0.96 and abs(n0.dot(nb.calc_center_median()) - plane_d) < 0.28:
                        visited.add(nb.index)
                        cluster.append(nb)
                        stack.append(nb)

        t = Vector((-n0.y, n0.x, 0.0)).normalized()
        origin = Vector((n0.x * plane_d, n0.y * plane_d, 0.0))
        us = []
        zs = []
        for f in cluster:
            for v in f.verts:
                rel = v.co - origin
                us.append(rel.dot(t))
                zs.append(v.co.z)
        u_min, u_max = min(us), max(us)
        z_min, z_max = min(zs), max(zs)
        width = u_max - u_min
        height = z_max - z_min
        if width < 2.2 or height < 3.0:
            continue
        u_mid = 0.5 * (u_min + u_max)
        z_mid = 0.5 * (z_min + z_max)
        mid_b = origin + t * u_mid + Vector((0.0, 0.0, z_mid))
        panels.append({
            "origin": origin,
            "t": t,
            "n": n0,
            "u_min": u_min,
            "u_max": u_max,
            "z_min": z_min,
            "z_max": z_max,
            "width": width,
            "height": height,
            "mid_b": mid_b,
            "area": width * height,
        })

    panels.sort(key=lambda p: -p["area"])
    return panels


def refine_hk_facades(
    bm, sem_layer, col_layer, panels: list[dict[str, Any]],
    style: dict[str, Any], rng: random.Random,
    spatial: SpatialIndex, bid: str, anchor: list[float],
    max_windows: int = 44,
) -> dict[str, int]:
    ax, _, az = anchor
    stats = {"windows": 0, "signboards": 0, "canopies": 0, "shopfronts": 0}
    win_budget = max_windows
    sign_budget = 4 if style["typology"] != "tower" else 2

    for p in panels:
        if p["width"] < 2.4 or p["height"] < 3.5:
            continue
        mid = p["mid_b"]
        tx, _, tz = from_blender(mid.x, mid.y, mid.z)
        nx_w, _, nz_w = from_blender(p["n"].x, p["n"].y, 0.0)
        exposure = spatial.wall_exposure(bid, tx + ax, tz + az, nx_w, nz_w)
        if exposure == "blocked":
            continue

        is_major = exposure == "major_street"
        is_street = exposure in ("major_street", "minor_street")
        o, t, n = p["origin"], p["t"], p["n"]
        u0, u1 = p["u_min"], p["u_max"]
        z0, z1 = p["z_min"], p["z_max"]
        w, h = p["width"], p["height"]

        # 1. Base plinth on ground-touching street walls
        if z0 < 1.2 and is_street:
            plinth_top = min(z1 - 0.5, max(z0, 0.0) + 0.65)
            if plinth_top > z0 + 0.25:
                _relief_box(
                    bm, sem_layer, col_layer, o, t, n,
                    u0 + 0.05, u1 - 0.05, max(z0, -0.1), plinth_top,
                    0.0, 0.11, SEM_GROUND, add_top=True, add_bottom=False, add_sides=False,
                )

        # 2. Ground-floor Hong Kong arcade canopy & shopfronts on street-facing walls
        if z0 < 1.2 and is_street and w >= 4.2 and h >= 5.5:
            canopy_z = min(z1 - 1.2, style["ground_h"])
            if style["has_canopy"] and canopy_z > 3.2:
                proj = 1.15 if is_major else 0.80
                _relief_box(
                    bm, sem_layer, col_layer, o, t, n,
                    u0 + 0.15, u1 - 0.15, canopy_z - 0.22, canopy_z,
                    0.0, proj, SEM_TRIM, add_top=True, add_bottom=True, add_sides=True,
                )
                stats["canopies"] += 1

            # Shopfront glazing & entrance doors
            bay_w = 3.2
            n_bays = max(1, min(6, int((w - 1.0) // bay_w)))
            span = (w - 1.0) / n_bays
            for bi in range(n_bays):
                uc = u0 + 0.5 + (bi + 0.5) * span
                sw = min(2.3, span * 0.76)
                sh = min(2.7, canopy_z - 0.65)
                if sh > 1.8:
                    is_door = (bi == 0) or (rng.random() < 0.28)
                    _add_shopfront(bm, sem_layer, col_layer, o, t, n, uc, max(z0, 0.0), sw, sh, is_door)
                    stats["shopfronts"] += 1

        # 3. Iconic Hong Kong Projecting Signboards (招牌) on commercial street facades
        if is_street and sign_budget > 0 and w >= 5.0 and z0 < 2.0 and z1 > 8.5:
            n_signs = (2 if w >= 12.0 else 1) if is_major else (1 if rng.random() < 0.65 else 0)
            n_signs = min(n_signs, sign_budget)
            for si in range(n_signs):
                frac = (si + 1.0) / (n_signs + 1.0)
                uc = u0 + w * frac + rng.uniform(-0.8, 0.8)
                uc = max(u0 + 1.4, min(u1 - 1.4, uc))
                is_vert = rng.random() < 0.38
                if is_vert:
                    sh = rng.uniform(2.4, 3.8)
                    proj = rng.uniform(0.95, 1.45)
                    zc = rng.uniform(5.8, min(11.5, z1 - sh * 0.5 - 0.8))
                else:
                    sh = rng.uniform(0.75, 1.15)
                    proj = rng.uniform(1.65, 2.75) if is_major else rng.uniform(1.25, 1.95)
                    zc = rng.uniform(4.7, min(10.5, z1 - sh * 0.5 - 0.8))
                if zc > 4.2 and zc + sh * 0.5 < z1 - 0.5:
                    color_idx = 1 if (si % 2 == 0) else 2
                    _add_hk_signboard(bm, sem_layer, col_layer, o, t, n, uc, zc, proj, sh, color_idx)
                    sign_budget -= 1
                    stats["signboards"] += 1

        # 4. Top roof cornice & horizontal sun-shading floor ledges
        if w >= 3.2 and h >= 5.0:
            _relief_box(
                bm, sem_layer, col_layer, o, t, n,
                u0 + 0.05, u1 - 0.05, z1 - 0.32, z1 + 0.06,
                0.0, 0.24, SEM_TRIM, add_top=True, add_bottom=True, add_sides=False,
            )
        if style["has_fins"] and is_street and w >= 4.5 and h >= 10.0:
            step_z = style["floor_h"] * (2.0 if h > 28.0 else 1.0)
            fz = max(z0, 0.0) + style["ground_h"] + style["floor_h"]
            fin_count = 0
            while fz < z1 - 1.5 and fin_count < 8:
                _relief_box(
                    bm, sem_layer, col_layer, o, t, n,
                    u0 + 0.15, u1 - 0.15, fz - 0.12, fz + 0.04,
                    0.0, 0.22, SEM_TRIM, add_top=True, add_bottom=True, add_sides=False,
                )
                fz += step_z
                fin_count += 1

        # 5. Physical 3D Framed Upper-Floor Windows (prioritize street-facing lower/mid floors!)
        if win_budget <= 0:
            continue
        if not is_street and w < 5.0:
            continue

        fh = style["floor_h"]
        z_start = max(z0 + 1.4, style["ground_h"] + fh * 0.45 if z0 < 1.2 else z0 + fh * 0.5)
        z_cap = min(z1 - 1.1, 32.0 if is_street else 22.0)  # physical 3D windows up to ~10F; shader seamlessly continues above
        if z_cap <= z_start:
            continue

        n_cols = max(1, min(6 if is_street else 3, int((w - 1.2) // style["bay_spacing"])))
        col_span = (w - 1.2) / n_cols
        win_w = min(style["win_w"], col_span * 0.62)
        win_h = min(style["win_h"], fh * 0.54)
        if win_w < 0.7 or win_h < 0.8:
            continue

        zf = z_start
        while zf <= z_cap and win_budget > 0:
            for ci in range(n_cols):
                if win_budget <= 0:
                    break
                uc = u0 + 0.6 + (ci + 0.5) * col_span
                add_ac = style["has_ac"] and is_street and (rng.random() < 0.26)
                _add_hk_window(bm, sem_layer, col_layer, o, t, n, uc, zf, win_w, win_h, add_ac=add_ac)
                win_budget -= 1
                stats["windows"] += 1
            zf += fh

    return stats


def enhance_hk_roofs(bm, sem_layer, col_layer, style: dict[str, Any], rng: random.Random, area: float, height: float) -> dict[str, int]:
    """Add authentic Hong Kong rooftop structures: stairwell/lift penthouses, water tanks & HVAC chillers."""
    stats = {"penthouses": 0, "tanks": 0, "chillers": 0}
    if height < 7.0 or area < 35.0:
        return stats

    roof_faces = [f for f in bm.faces if f[sem_layer] == SEM_ROOF and f.normal.z > 0.70 and f.calc_area() > 6.0]
    if not roof_faces:
        return stats

    roof_faces.sort(key=lambda f: (-f.calc_center_median().z, -f.calc_area()))
    top_f = roof_faces[0]
    top_z = top_f.calc_center_median().z
    c = top_f.calc_center_median()

    # Determine dominant roof edge orientation
    best_e = max(top_f.edges, key=lambda e: e.calc_length())
    d = best_e.verts[1].co - best_e.verts[0].co
    yaw = math.atan2(d.y, d.x)

    # 1. Stairwell / Elevator Machine Room Penthouse (天台电梯机房)
    if top_f.calc_area() > 16.0 and rng.random() < 0.82:
        px = min(4.8, max(2.2, math.sqrt(top_f.calc_area()) * 0.28))
        py = min(3.8, max(2.0, px * rng.uniform(0.7, 0.95)))
        pz = rng.uniform(2.5, 3.8) if height > 22.0 else rng.uniform(2.0, 2.8)
        _add_world_box(bm, sem_layer, col_layer, c.x, c.y, top_z - 0.15, px, py, pz + 0.15, yaw, SEM_WALL)
        # Concrete roof slab cap on penthouse
        _add_world_box(bm, sem_layer, col_layer, c.x, c.y, top_z + pz, px + 0.35, py + 0.35, 0.24, yaw, SEM_TRIM)
        stats["penthouses"] += 1

    # 2. Rooftop Water Tank (天台水箱) or HVAC Chiller Unit on secondary area
    if len(roof_faces) >= 2 or top_f.calc_area() > 45.0:
        rf2 = roof_faces[1] if (len(roof_faces) >= 2 and roof_faces[1].calc_area() > 10.0) else top_f
        c2 = rf2.calc_center_median()
        if rf2 is top_f:
            off = Matrix.Rotation(yaw, 3, "Z") @ Vector((2.8, 1.4, 0.0))
            c2 = c + off
        z2 = rf2.calc_center_median().z
        if rng.random() < 0.70:
            # Elevated water tank box
            _add_world_box(bm, sem_layer, col_layer, c2.x, c2.y, z2 - 0.1, 1.6, 1.4, 1.6, yaw, SEM_TRIM)
            _add_world_box(bm, sem_layer, col_layer, c2.x, c2.y, z2 + 1.5, 1.75, 1.55, 0.16, yaw, SEM_DARK)
            stats["tanks"] += 1
        if top_f.calc_area() > 65.0:
            off3 = Matrix.Rotation(yaw, 3, "Z") @ Vector((-2.6, -1.6, 0.0))
            c3 = c + off3
            _add_world_box(bm, sem_layer, col_layer, c3.x, c3.y, top_z - 0.1, 1.9, 1.2, 1.15, yaw, SEM_DARK)
            stats["chillers"] += 1

    return stats


def compute_vertex_ao(bm, sem_layer) -> dict[int, float]:
    bm.verts.ensure_lookup_table()
    bm.verts.index_update()
    ao: dict[int, float] = {}
    for v in bm.verts:
        factor = 1.0
        z = v.co.z
        # 1. Ground contact darkening
        if z < 2.6:
            t = max(0.0, min(1.0, z / 2.6))
            t = t * t * (3.0 - 2.0 * t)
            factor *= (1.0 - 0.22 * (1.0 - t))
        # 2. Concave dihedral angle darkening & under-roof eave darkening
        faces = v.link_faces
        if len(faces) >= 2:
            avg_n = faces[0].normal.copy()
            for f in faces[1:]:
                avg_n += f.normal
            if avg_n.length > 1e-6:
                avg_n.normalize()
            concavity = 0.0
            for f in faces:
                to_c = f.calc_center_median() - v.co
                if to_c.length > 1e-4:
                    d = avg_n.dot(to_c.normalized())
                    if d > 0.08:
                        concavity = max(concavity, d)
            factor *= (1.0 - 0.16 * min(1.0, concavity * 1.4))
            has_roof = any(f[sem_layer] == SEM_ROOF for f in faces)
            has_wall = any(f[sem_layer] == SEM_WALL for f in faces)
            if has_roof and has_wall:
                factor *= 0.87
        # 3. Downward normal darkening under canopies/sills/lintels
        if v.normal.z < -0.25:
            factor *= (1.0 - 0.15 * min(1.0, abs(v.normal.z)))
        ao[v.index] = max(0.60, min(1.0, factor))
    return ao


def color_for_face(sem: int, col_idx: int, style: dict[str, Any], jitter: float) -> tuple[float, float, float]:
    if sem == SEM_WALL:
        base = style["wall"]
    elif sem == SEM_ROOF:
        base = style["roof"]
    elif sem == SEM_GROUND:
        base = style["plinth"]
    elif sem == SEM_TRIM:
        base = style["trim"]
    elif sem == SEM_GLASS:
        base = style["glass"]
    elif sem == SEM_DOOR:
        base = style["door"]
    elif sem == SEM_SIGN:
        base = style["sign"] if col_idx != 2 else style["sign_alt"]
    else:
        base = style["dark"]
    return tuple(max(0.02, min(1.0, c * jitter)) for c in base)


def main():
    t_start = time.perf_counter()
    root_dir = pathlib.Path(__file__).resolve().parents[2]
    pack_dir = root_dir / "tools" / "world-builder" / ".cache" / "hk-mongkok-pack"
    osm_path = root_dir / "apps" / "web" / "public" / "regions" / "cn-hk-mongkok-osm.json"
    out_dir = root_dir / "apps" / "web" / "public" / "regions" / "cn-hk-mongkok"
    import os
    if os.environ.get('WS_HK_STAGING'):
        out_dir = pathlib.Path(os.environ['WS_HK_STAGING'])
    out_dir.mkdir(parents=True, exist_ok=True)

    manifest = json.loads((pack_dir / "manifest.json").read_text(encoding="utf-8"))
    raw_bytes = (pack_dir / "raw.bin").read_bytes()
    osm = json.loads(osm_path.read_text(encoding="utf-8"))

    buildings = manifest["buildings"]
    print(f"[HK-Blender] Loaded {len(buildings)} buildings & {len(osm['roads'])} OSM roads")

    spatial = SpatialIndex(buildings, osm["roads"])
    seed = 2026

    all_pos = bytearray()
    all_col = bytearray()
    all_sem = bytearray()
    total_tris = 0
    total_stats = {"windows": 0, "signboards": 0, "canopies": 0, "shopfronts": 0, "penthouses": 0, "tanks": 0, "chillers": 0}
    building_boxes = []
    ranges = []

    bpy.ops.wm.read_factory_settings(use_empty=True)

    for idx, b in enumerate(buildings):
        bid = b["id"]
        anchor = b["anchor"]
        ax, _, az = anchor
        v_off = b["vertOffset"]
        v_cnt = b["vertCount"]
        rng = stable_rng(seed, bid)
        style = choose_hk_style(rng, b["height"], b["area"])

        # Slice raw Float32 triangles for this building
        byte_start = v_off * 12
        byte_end = (v_off + v_cnt) * 12
        floats = struct.unpack_from("<" + "f" * (v_cnt * 3), raw_bytes, byte_start)

        bm = bmesh.new()
        sem_layer = bm.faces.layers.int.new("semantic")
        col_layer = bm.faces.layers.int.new("color_idx")

        # Build initial bmesh in Blender Z-up local coords
        for vi in range(0, v_cnt, 3):
            i0 = vi * 3
            a = to_blender(floats[i0] - ax, floats[i0 + 1], floats[i0 + 2] - az)
            p1 = to_blender(floats[i0 + 3] - ax, floats[i0 + 4], floats[i0 + 5] - az)
            p2 = to_blender(floats[i0 + 6] - ax, floats[i0 + 7], floats[i0 + 8] - az)
            va = bm.verts.new(a)
            vb = bm.verts.new(p1)
            vc = bm.verts.new(p2)
            try:
                f = bm.faces.new((va, vb, vc))
                f[sem_layer] = SEM_WALL
                f[col_layer] = 0
            except ValueError:
                pass

        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.005)
        bm.normal_update()
        # Classify original faces by normal Z
        for f in list(bm.faces):
            if f.calc_area() < 1e-4:
                bm.faces.remove(f)
                continue
            nz = f.normal.z
            if nz > 0.55:
                f[sem_layer] = SEM_ROOF
            elif nz < -0.55:
                f[sem_layer] = SEM_GROUND
            else:
                f[sem_layer] = SEM_WALL

        bm.faces.index_update()
        panels = group_wall_panels(bm, sem_layer)
        # Budget physical windows cleanly across 1,046 buildings (~30-42 per prominent building)
        win_cap = 36 if b["height"] < 35.0 else 44
        f_stats = refine_hk_facades(bm, sem_layer, col_layer, panels, style, rng, spatial, bid, anchor, max_windows=win_cap)
        r_stats = enhance_hk_roofs(bm, sem_layer, col_layer, style, rng, b["area"], b["height"])

        for k, v in f_stats.items():
            total_stats[k] += v
        for k, v in r_stats.items():
            total_stats[k] += v

        bmesh.ops.triangulate(bm, faces=bm.faces)
        bm.normal_update()
        ao_map = compute_vertex_ao(bm, sem_layer)

        # Pack into flat Three.js Y-up district buffers
        j_rng = stable_rng(seed, bid, "jitter")
        pos_floats: list[float] = []
        col_bytes = bytearray()
        sem_bytes = bytearray()

        for f in bm.faces:
            if len(f.verts) != 3:
                continue
            sem = f[sem_layer]
            c_idx = f[col_layer]
            if sem == SEM_WALL:
                jit = j_rng.uniform(0.96, 1.04)
            elif sem == SEM_ROOF:
                jit = j_rng.uniform(0.95, 1.05)
            elif sem == SEM_GLASS:
                jit = j_rng.uniform(0.88, 1.14)
            else:
                jit = 1.0
            rgb = color_for_face(sem, c_idx, style, jit)
            for v in f.verts:
                tx, ty, tz = from_blender(v.co.x, v.co.y, v.co.z)
                pos_floats.extend((tx + ax, ty, tz + az))
                ao = ao_map.get(v.index, 1.0)
                col_bytes.append(max(0, min(255, int(round(rgb[0] * ao * 255.0)))))
                col_bytes.append(max(0, min(255, int(round(rgb[1] * ao * 255.0)))))
                col_bytes.append(max(0, min(255, int(round(rgb[2] * ao * 255.0)))))
                sem_bytes.append(sem)

        all_pos.extend(struct.pack("<" + "f" * len(pos_floats), *pos_floats))
        all_col.extend(col_bytes)
        all_sem.extend(sem_bytes)
        ranges.append(dict(id=bid, first=total_tris, count=len(sem_bytes)//3))
        total_tris += len(sem_bytes) // 3

        x0, _, z0, x1, _, z1 = b["bbox"]
        building_boxes.append([round(x0, 2), round(x1, 2), round(z0, 2), round(z1, 2), round(b["height"], 1)])
        bm.free()

        if (idx + 1) % 200 == 0 or (idx + 1) == len(buildings):
            print(f"  Processed {idx + 1}/{len(buildings)} buildings | total_tris={total_tris:,}")

    (out_dir / "mongkok_pos.bin").write_bytes(all_pos)
    (out_dir / "mongkok_col.bin").write_bytes(all_col)
    (out_dir / "mongkok_sem.bin").write_bytes(all_sem)

    meta = {
        "regionId": "cn-hk-mongkok",
        "pipeline": "worldsandbox-hk-blender-v1.0.0",
        "blenderVersion": bpy.app.version_string,
        "seed": seed,
        "source": manifest["source"],
        "origin": manifest["origin"],
        "bounds": manifest["bounds"],
        "buildingCount": len(buildings),
        "vertCount": total_tris * 3,
        "triCount": total_tris,
        "stats": total_stats,
        "buildingBoxes": building_boxes,
        "ranges": ranges,
    }
    (out_dir / "mongkok_meta.json").write_text(json.dumps(meta), encoding="utf-8")

    elapsed = time.perf_counter() - t_start
    pos_mb = len(all_pos) / (1024 * 1024)
    col_mb = len(all_col) / (1024 * 1024)
    print(f"[HK-Blender] DONE in {elapsed:.1f}s!")
    print(f"  Buildings: {len(buildings)} | Triangles: {total_tris:,} | pos={pos_mb:.2f}MB col={col_mb:.2f}MB")
    print(f"  Details added: {total_stats}")


if __name__ == "__main__":
    main()
