"""
Headless Blender 5.2.2 LTS architectural refinement pipeline for Tsinghua University (cn-bj-tsinghua).
Preserves all 12 detailed Hero landmarks + roads + water + meadows verbatim from the original
campus mesh while upgrading all plain-box campus buildings with Amsterdam-grade 3D facades:
  - Tsinghua architectural palette (Red Brick, Classic Cream/Ochre, Modern Grey Limestone, Warm Dorm Brick)
  - Physical 3D recessed window bays & mullions (semantic 4 = Fresnel glass, 3 = stone frames/sills)
  - Granite plinth bases, floor stringcourses, roof cornices, entrance canopies
  - Pitched gable roofs on classic halls & rooftop penthouses/HVAC on larger teaching buildings
  - Baked geometric Vertex AO for crisp sunlit depth

Usage:
  blender --background --python tools/world-builder/blender_tsinghua_refine.py
"""

import json
import math
import os
import random
import shutil
import time
from pathlib import Path

import bpy
import bmesh
import numpy as np
from mathutils import Vector

ROOT = Path(r"C:\Users\JasonJin06\Desktop\WorldSandbox")
PUB_DIR = ROOT / "apps" / "web" / "public" / "regions" / "cn-bj-tsinghua"
BACKUP_DIR = ROOT / "tools" / "world-builder" / ".cache" / "tsinghua-orig"

# Semantic codes matching tsinghua.ts PBR shader:
# 0 = Wall (brick/plaster), 1 = Roof, 2 = Road, 3 = Trim/Plinth/Mullion,
# 4 = Glass (Fresnel), 5 = Water, 6 = Meadow, 7 = Accent/Detail

STYLES = [
    # Tsinghua Red Brick Hall (红砖系馆/老宿舍)
    {
        "name": "red_brick",
        "wall": (168, 86, 70),
        "wall_alt": (154, 78, 64),
        "roof": (92, 66, 62),
        "trim": (224, 214, 198),
        "plinth": (156, 150, 140),
        "glass": (64, 96, 126),
        "pitched": True,
    },
    # Classic Soviet/Early-Republic Cream & Ochre Teaching Building (经典米黄教学楼)
    {
        "name": "cream_hall",
        "wall": (218, 202, 174),
        "wall_alt": (208, 190, 162),
        "roof": (118, 92, 82),
        "trim": (238, 232, 220),
        "plinth": (146, 142, 134),
        "glass": (68, 102, 134),
        "pitched": True,
    },
    # Modern Tsinghua Grey-Brick & Limestone Research Building (现代灰石科研楼)
    {
        "name": "modern_stone",
        "wall": (188, 186, 180),
        "wall_alt": (172, 172, 168),
        "roof": (112, 116, 122),
        "trim": (222, 220, 214),
        "plinth": (132, 134, 136),
        "glass": (56, 88, 118),
        "pitched": False,
    },
    # Warm Sandstone / Terracotta Dormitory (紫荆暖砖宿舍楼)
    {
        "name": "warm_dorm",
        "wall": (204, 158, 128),
        "wall_alt": (192, 146, 116),
        "roof": (106, 78, 70),
        "trim": (234, 226, 212),
        "plinth": (144, 140, 132),
        "glass": (66, 98, 128),
        "pitched": False,
    },
]


def ensure_backup():
    BACKUP_DIR.mkdir(parents=True, exist_ok=True)
    for fn in ("tsinghua_meta.json", "tsinghua_pos.bin", "tsinghua_col.bin", "tsinghua_sem.bin"):
        dst = BACKUP_DIR / fn
        if not dst.exists():
            shutil.copy2(PUB_DIR / fn, dst)
            print(f"[backup] saved original {fn} -> {dst}")


def add_box(bm, col_layer, sem_layer, cx, cy, cz, sx, sy, sz, color_rgb, sem_code, ao_bottom=0.86, ao_top=1.0):
    """Add an axis-aligned box with vertical AO gradient."""
    hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5
    if hx <= 1e-4 or hy <= 1e-4 or hz <= 1e-4:
        return
    verts = [
        bm.verts.new((cx - hx, cy - hy, cz - hz)),
        bm.verts.new((cx + hx, cy - hy, cz - hz)),
        bm.verts.new((cx + hx, cy - hy, cz + hz)),
        bm.verts.new((cx - hx, cy - hy, cz + hz)),
        bm.verts.new((cx - hx, cy + hy, cz - hz)),
        bm.verts.new((cx + hx, cy + hy, cz - hz)),
        bm.verts.new((cx + hx, cy + hy, cz + hz)),
        bm.verts.new((cx - hx, cy + hy, cz + hz)),
    ]
    faces = [
        (0, 3, 2, 1),  # bottom
        (4, 5, 6, 7),  # top
        (0, 1, 5, 4),  # -Z
        (2, 3, 7, 6),  # +Z
        (0, 4, 7, 3),  # -X
        (1, 2, 6, 5),  # +X
    ]
    r, g, b = color_rgb[0] / 255.0, color_rgb[1] / 255.0, color_rgb[2] / 255.0
    for fidx, idxs in enumerate(faces):
        f = bm.faces.new([verts[i] for i in idxs])
        f[sem_layer] = sem_code
        # Subtle directional shade + vertical AO
        face_mul = 1.04 if fidx == 1 else (0.94 if fidx in (2, 4) else 0.99)
        for loop in f.loops:
            is_top = loop.vert.co.y > cy
            ao = ao_top if is_top else ao_bottom
            m = face_mul * ao
            loop[col_layer] = (min(1.0, r * m), min(1.0, g * m), min(1.0, b * m), 1.0)


def add_quad(bm, col_layer, sem_layer, pts, color_rgb, sem_code, ao_bottom=0.86, ao_top=1.0):
    """Add a single outward-facing quad (2 tris after triangulation) with vertical AO."""
    verts = [bm.verts.new(p) for p in pts]
    f = bm.faces.new(verts)
    f[sem_layer] = sem_code
    r, g, b = color_rgb[0] / 255.0, color_rgb[1] / 255.0, color_rgb[2] / 255.0
    cy = sum(p[1] for p in pts) * 0.25
    for loop in f.loops:
        ao = ao_top if loop.vert.co.y >= cy else ao_bottom
        loop[col_layer] = (min(1.0, r * ao), min(1.0, g * ao), min(1.0, b * ao), 1.0)


def add_window_bay(bm, col_layer, sem_layer, axis, u, wy, fixed_coord, sign, win_w, win_h, glass_c, trim_c):
    """Add a crisp outward-facing glass pane (2 tris) + projecting stone sill (6 tris) = 8 tris total."""
    hw = win_w * 0.5
    hh = win_h * 0.5
    sill_w = hw + 0.14
    sill_y0 = wy - hh - 0.15
    sill_y1 = wy - hh + 0.01
    if axis == "z":
        gz = fixed_coord + sign * 0.06
        sz0 = fixed_coord + sign * 0.02
        sz1 = fixed_coord + sign * 0.24
        if sign > 0:
            add_quad(bm, col_layer, sem_layer, [(u - hw, wy - hh, gz), (u + hw, wy - hh, gz), (u + hw, wy + hh, gz), (u - hw, wy + hh, gz)], glass_c, 4, 0.80, 1.03)
            add_quad(bm, col_layer, sem_layer, [(u - sill_w, sill_y0, sz1), (u + sill_w, sill_y0, sz1), (u + sill_w, sill_y1, sz1), (u - sill_w, sill_y1, sz1)], trim_c, 3, 0.82, 0.98)
            add_quad(bm, col_layer, sem_layer, [(u - sill_w, sill_y1, sz1), (u + sill_w, sill_y1, sz1), (u + sill_w, sill_y1, sz0), (u - sill_w, sill_y1, sz0)], trim_c, 3, 0.98, 1.04)
        else:
            add_quad(bm, col_layer, sem_layer, [(u + hw, wy - hh, gz), (u - hw, wy - hh, gz), (u - hw, wy + hh, gz), (u + hw, wy + hh, gz)], glass_c, 4, 0.80, 1.03)
            add_quad(bm, col_layer, sem_layer, [(u + sill_w, sill_y0, sz1), (u - sill_w, sill_y0, sz1), (u - sill_w, sill_y1, sz1), (u + sill_w, sill_y1, sz1)], trim_c, 3, 0.82, 0.98)
            add_quad(bm, col_layer, sem_layer, [(u + sill_w, sill_y1, sz1), (u - sill_w, sill_y1, sz1), (u - sill_w, sill_y1, sz0), (u + sill_w, sill_y1, sz0)], trim_c, 3, 0.98, 1.04)
    else:
        gx = fixed_coord + sign * 0.06
        sx0 = fixed_coord + sign * 0.02
        sx1 = fixed_coord + sign * 0.24
        if sign > 0:
            add_quad(bm, col_layer, sem_layer, [(gx, wy - hh, u + hw), (gx, wy - hh, u - hw), (gx, wy + hh, u - hw), (gx, wy + hh, u + hw)], glass_c, 4, 0.80, 1.03)
            add_quad(bm, col_layer, sem_layer, [(sx1, sill_y0, u + sill_w), (sx1, sill_y0, u - sill_w), (sx1, sill_y1, u - sill_w), (sx1, sill_y1, u + sill_w)], trim_c, 3, 0.82, 0.98)
            add_quad(bm, col_layer, sem_layer, [(sx1, sill_y1, u + sill_w), (sx1, sill_y1, u - sill_w), (sx0, sill_y1, u - sill_w), (sx0, sill_y1, u + sill_w)], trim_c, 3, 0.98, 1.04)
        else:
            add_quad(bm, col_layer, sem_layer, [(gx, wy - hh, u - hw), (gx, wy - hh, u + hw), (gx, wy + hh, u + hw), (gx, wy + hh, u - hw)], glass_c, 4, 0.80, 1.03)
            add_quad(bm, col_layer, sem_layer, [(sx1, sill_y0, u - sill_w), (sx1, sill_y0, u + sill_w), (sx1, sill_y1, u + sill_w), (sx1, sill_y1, u - sill_w)], trim_c, 3, 0.82, 0.98)
            add_quad(bm, col_layer, sem_layer, [(sx1, sill_y1, u - sill_w), (sx1, sill_y1, u + sill_w), (sx0, sill_y1, u + sill_w), (sx0, sill_y1, u - sill_w)], trim_c, 3, 0.98, 1.04)


def add_gable_roof(bm, col_layer, sem_layer, x0, x1, z0, z1, base_y, ridge_h, color_rgb, gable_color):
    """Add a classic pitched gable roof along the longer footprint axis."""
    w = x1 - x0
    d = z1 - z0
    ov = 0.45
    rx0, rx1, rz0, rz1 = x0 - ov, x1 + ov, z0 - ov, z1 + ov
    r, g, b = color_rgb[0] / 255.0, color_rgb[1] / 255.0, color_rgb[2] / 255.0
    gr, gg, gb = gable_color[0] / 255.0, gable_color[1] / 255.0, gable_color[2] / 255.0

    if w >= d:
        # Ridge runs along X
        mz = 0.5 * (rz0 + rz1)
        v = [
            bm.verts.new((rx0, base_y, rz0)),
            bm.verts.new((rx1, base_y, rz0)),
            bm.verts.new((rx1, base_y, rz1)),
            bm.verts.new((rx0, base_y, rz1)),
            bm.verts.new((rx0, base_y + ridge_h, mz)),
            bm.verts.new((rx1, base_y + ridge_h, mz)),
        ]
        slopes = [(0, 1, 5, 4), (2, 3, 4, 5)]
        gables = [(0, 4, 3), (1, 2, 5)]
    else:
        # Ridge runs along Z
        mx = 0.5 * (rx0 + rx1)
        v = [
            bm.verts.new((rx0, base_y, rz0)),
            bm.verts.new((rx1, base_y, rz0)),
            bm.verts.new((rx1, base_y, rz1)),
            bm.verts.new((rx0, base_y, rz1)),
            bm.verts.new((mx, base_y + ridge_h, rz0)),
            bm.verts.new((mx, base_y + ridge_h, rz1)),
        ]
        slopes = [(0, 4, 5, 3), (1, 2, 5, 4)]
        gables = [(0, 1, 4), (2, 3, 5)]

    for si, idxs in enumerate(slopes):
        f = bm.faces.new([v[i] for i in idxs])
        f[sem_layer] = 1
        mul = 1.03 if si == 0 else 0.94
        for loop in f.loops:
            ao = 1.02 if loop.vert.co.y > base_y + 0.1 else 0.88
            loop[col_layer] = (min(1.0, r * mul * ao), min(1.0, g * mul * ao), min(1.0, b * mul * ao), 1.0)
    for idxs in gables:
        f = bm.faces.new([v[i] for i in idxs])
        f[sem_layer] = 0
        for loop in f.loops:
            loop[col_layer] = (gr * 0.95, gg * 0.95, gb * 0.95, 1.0)


def build_refined_campus_building(bm, col_layer, sem_layer, x0, x1, z0, z1, h, rng, stats):
    """Build a detailed Tsinghua campus building inside [x0,x1] x [z0,z1] x [0,h]."""
    w = x1 - x0
    d = z1 - z0
    cx = 0.5 * (x0 + x1)
    cz = 0.5 * (z0 + z1)
    if w < 5.0 or d < 5.0 or h < 4.0:
        return

    # Pick style biased by location & height (older historic red/cream near central core)
    near_old_core = (-180 <= cx <= 260) and (-520 <= cz <= 120)
    if near_old_core and h < 19.0:
        style = STYLES[0 if rng.random() < 0.55 else 1]
    elif h >= 22.0:
        style = STYLES[2 if rng.random() < 0.65 else 3]
    else:
        style = STYLES[rng.randrange(len(STYLES))]

    # Subtle per-building color jitter
    jit = rng.uniform(0.94, 1.06)
    wall_c = tuple(int(min(250, max(30, c * jit))) for c in style["wall"])
    roof_c = tuple(int(min(250, max(30, c * rng.uniform(0.93, 1.07)))) for c in style["roof"])
    trim_c = style["trim"]
    plinth_c = style["plinth"]
    glass_c = style["glass"]

    # 1. Granite plinth base
    plinth_h = min(1.35, h * 0.16)
    add_box(bm, col_layer, sem_layer, cx, plinth_h * 0.5, cz, w + 0.18, plinth_h, d + 0.18, plinth_c, 3, 0.78, 0.96)

    # 2. Main building mass
    body_h = h - plinth_h
    add_box(bm, col_layer, sem_layer, cx, plinth_h + body_h * 0.5, cz, w, body_h, d, wall_c, 0, 0.90, 1.0)

    # 3. Roof cornice & parapet or pitched gable roof
    cornice_h = 0.42
    add_box(bm, col_layer, sem_layer, cx, h - cornice_h * 0.5, cz, w + 0.52, cornice_h, d + 0.52, trim_c, 3, 0.86, 1.03)

    use_pitched = style["pitched"] and h < 19.5 and min(w, d) < 28.0
    if use_pitched:
        ridge_h = min(4.2, max(2.0, min(w, d) * 0.22))
        add_gable_roof(bm, col_layer, sem_layer, x0, x1, z0, z1, h, ridge_h, roof_c, wall_c)
        stats["pitched_roofs"] += 1
    else:
        # Roof parapet + rooftop stair penthouse / HVAC units
        parapet_h = 0.75
        add_box(bm, col_layer, sem_layer, cx, h + parapet_h * 0.5, cz, w + 0.12, parapet_h, d + 0.12, roof_c, 1, 0.88, 1.0)
        if w > 14.0 and d > 12.0:
            pw = min(8.5, w * 0.24)
            pd = min(7.0, d * 0.24)
            ph = rng.uniform(2.4, 3.6)
            ox = rng.uniform(-0.22, 0.22) * w
            oz = rng.uniform(-0.22, 0.22) * d
            add_box(bm, col_layer, sem_layer, cx + ox, h + parapet_h + ph * 0.5, cz + oz, pw, ph, pd, trim_c, 3, 0.86, 1.0)
            stats["penthouses"] += 1

    # 4. Floor stringcourses + Physical 3D window bays on all 4 facades
    floor_h = 3.45
    n_floors = max(1, min(11, int((h - plinth_h - 0.8) / floor_h)))
    bay_w = 3.4
    win_w = 1.72
    win_h = 1.85

    # Horizontal stringcourse band above 1st floor (and mid-height for tall buildings)
    if n_floors >= 2:
        band_y = plinth_h + floor_h
        add_box(bm, col_layer, sem_layer, cx, band_y, cz, w + 0.22, 0.22, d + 0.22, trim_c, 3, 0.88, 1.02)

    # Generate windows along -Z, +Z, -X, +X faces
    # Cap bay count per wall so triangle budget stays crisp & fast
    for face_axis, span, fixed_coord, sign in [
        ("z", w, z0, -1),
        ("z", w, z1, 1),
        ("x", d, x0, -1),
        ("x", d, x1, 1),
    ]:
        n_bays = max(1, min(14, int((span - 2.4) / bay_w)))
        if n_bays <= 0:
            continue
        actual_step = (span - 2.2) / n_bays
        start = (x0 if face_axis == "z" else z0) + 1.1 + actual_step * 0.5

        for fl in range(n_floors):
            wy = plinth_h + fl * floor_h + 1.72
            if wy + win_h * 0.5 > h - 0.7:
                continue
            for bi in range(n_bays):
                u = start + bi * actual_step
                # Skip center bay on ground floor for entrance portico
                if fl == 0 and bi == n_bays // 2 and sign == 1:
                    continue
                add_window_bay(bm, col_layer, sem_layer, face_axis, u, wy, fixed_coord, sign, win_w, win_h, glass_c, trim_c)
                stats["windows"] += 1

    # 5. Ground-floor entrance canopy on +Z facade (facing south toward campus roads)
    if w >= 12.0:
        cw = min(5.4, w * 0.28)
        add_box(bm, col_layer, sem_layer, cx, plinth_h + 2.8, z1 + 0.95, cw, 0.34, 1.9, trim_c, 3, 0.84, 1.02)
        add_box(bm, col_layer, sem_layer, cx, plinth_h + 1.35, z1 + 0.08, cw * 0.72, 2.55, 0.14, glass_c, 4, 0.78, 1.0)
        stats["canopies"] += 1

    stats["buildings"] += 1


def main():
    t0 = time.time()
    ensure_backup()

    meta = json.loads((BACKUP_DIR / "tsinghua_meta.json").read_text(encoding="utf-8"))
    orig_pos = np.fromfile(BACKUP_DIR / "tsinghua_pos.bin", dtype=np.float32).reshape(-1, 3, 3)
    orig_col = np.fromfile(BACKUP_DIR / "tsinghua_col.bin", dtype=np.uint8).reshape(-1, 3, 3)
    orig_sem = np.fromfile(BACKUP_DIR / "tsinghua_sem.bin", dtype=np.uint8).reshape(-1, 3)

    n_orig_tris = len(orig_pos)
    print(f"[load] original tris={n_orig_tris:,}, buildingBoxes={len(meta['buildingBoxes'])}")

    tri_cx = orig_pos[:, :, 0].mean(axis=1)
    tri_cz = orig_pos[:, :, 2].mean(axis=1)
    tri_max_y = orig_pos[:, :, 1].max(axis=1)
    tri_s0 = orig_sem[:, 0]

    # Identify plain-box non-hero buildings inside main playable campus [-680..1220, -1350..320]
    # Keep all Hero buildings (isHero==1), roads (2), water (5), meadow (6), and already-detailed buildings!
    keep_mask = np.ones(n_orig_tris, dtype=bool)
    is_building_tri = (tri_s0 != 2) & (tri_s0 != 5) & (tri_s0 != 6) & (tri_max_y > 0.35)

    hero_boxes = [b for b in meta["buildingBoxes"] if b[4]]
    candidates = []

    for bi, box in enumerate(meta["buildingBoxes"]):
        x0, x1, z0, z1, is_hero = box
        if is_hero:
            continue
        cx, cz = 0.5 * (x0 + x1), 0.5 * (z0 + z1)
        w, d = x1 - x0, z1 - z0
        if w < 6.0 or d < 6.0 or w > 140.0 or d > 140.0:
            continue
        if not (-680 <= cx <= 1220 and -1350 <= cz <= 320):
            continue
        # Don't overlap any Hero landmark bounding box
        overlaps_hero = any(
            x1 > hb[0] - 2.0 and x0 < hb[1] + 2.0 and z1 > hb[2] - 2.0 and z0 < hb[3] + 2.0
            for hb in hero_boxes
        )
        if overlaps_hero:
            continue

        in_box = (
            is_building_tri
            & (tri_cx >= x0 - 0.6) & (tri_cx <= x1 + 0.6)
            & (tri_cz >= z0 - 0.6) & (tri_cz <= z1 + 0.6)
        )
        cnt = int(in_box.sum())
        # Plain extruded boxes have <= 180 triangles; already-detailed buildings have hundreds/thousands
        if 8 <= cnt <= 200:
            h = float(tri_max_y[in_box].max())
            if 4.2 <= h <= 46.0:
                keep_mask[in_box] = False
                candidates.append((bi, x0, x1, z0, z1, h))

    print(f"[classify] upgrading {len(candidates)} plain campus buildings (removed {int((~keep_mask).sum()):,} flat box tris)")

    # Build upgraded architectural geometry in Blender bmesh
    bm = bmesh.new()
    col_layer = bm.loops.layers.color.new("Col")
    sem_layer = bm.faces.layers.int.new("Sem")
    rng = random.Random(20260419)
    stats = {"buildings": 0, "windows": 0, "pitched_roofs": 0, "penthouses": 0, "canopies": 0}

    for _, x0, x1, z0, z1, h in candidates:
        build_refined_campus_building(bm, col_layer, sem_layer, x0, x1, z0, z1, h, rng, stats)

    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.faces.ensure_lookup_table()
    n_new_tris = len(bm.faces)
    print(f"[blender] generated {n_new_tris:,} refined tris | {stats}")

    new_pos = np.empty((n_new_tris, 3, 3), dtype=np.float32)
    new_col = np.empty((n_new_tris, 3, 3), dtype=np.uint8)
    new_sem = np.empty((n_new_tris, 3), dtype=np.uint8)

    for fi, f in enumerate(bm.faces):
        sc = f[sem_layer]
        for k, loop in enumerate(f.loops):
            co = loop.vert.co
            new_pos[fi, k, 0] = co.x
            new_pos[fi, k, 1] = co.y
            new_pos[fi, k, 2] = co.z
            c = loop[col_layer]
            new_col[fi, k, 0] = int(min(255, max(0, round(c[0] * 255))))
            new_col[fi, k, 1] = int(min(255, max(0, round(c[1] * 255))))
            new_col[fi, k, 2] = int(min(255, max(0, round(c[2] * 255))))
            new_sem[fi, k] = sc

    bm.free()

    kept_pos = orig_pos[keep_mask]
    kept_col = orig_col[keep_mask].copy()
    kept_sem = orig_sem[keep_mask]

    # Subtle ground contact AO on kept vertical building walls (y < 2.0m) for unified sunlit contrast
    wall_verts = (kept_sem == 0) | (kept_sem == 3)
    low_y = kept_pos[:, :, 1] < 2.2
    ao_mask = wall_verts & low_y
    if ao_mask.any():
        t_ao = np.clip(kept_pos[:, :, 1][ao_mask] / 2.2, 0.0, 1.0)
        factor = (0.88 + 0.12 * t_ao)[:, None]
        kept_col[ao_mask] = np.clip(kept_col[ao_mask].astype(np.float32) * factor, 0, 255).astype(np.uint8)

    final_pos = np.concatenate([kept_pos, new_pos], axis=0).reshape(-1, 3)
    final_col = np.concatenate([kept_col, new_col], axis=0).reshape(-1, 3)
    final_sem = np.concatenate([kept_sem, new_sem], axis=0).reshape(-1)

    non_finite = int((~np.isfinite(final_pos)).sum())
    assert non_finite == 0, f"Found {non_finite} non-finite floats!"

    final_pos.astype(np.float32).tofile(PUB_DIR / "tsinghua_pos.bin")
    final_col.astype(np.uint8).tofile(PUB_DIR / "tsinghua_col.bin")
    final_sem.astype(np.uint8).tofile(PUB_DIR / "tsinghua_sem.bin")

    meta["vertCount"] = int(len(final_pos))
    meta["triCount"] = int(len(final_pos) // 3)
    meta["pipeline"] = "blender_5.2_tsinghua_refined_v2"
    meta["refinedBuildings"] = stats["buildings"]
    meta["refinedWindows"] = stats["windows"]
    (PUB_DIR / "tsinghua_meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")

    print(
        f"[done] exported {meta['triCount']:,} tris ({meta['vertCount']:,} verts) "
        f"in {time.time() - t0:.2f}s (0 non-finite floats)"
    )


if __name__ == "__main__":
    main()
