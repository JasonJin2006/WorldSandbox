"""Procedural low-poly architectural facade generator (Blender bmesh, Z-up).

Generates clean, low-poly architectural relief on exposed exterior walls:
  - Base plinth / dado band with top bevel cap
  - Top cornice / eaves band along horizontal upper wall edge
  - Framed windows with crisp perimeter frame, optional mullion, and projecting sill
  - Ground-floor entrance door with doorframe, painted panel, lintel, and stone step
  - Optional wider ground-floor shopfront glazing on commercial-height facades

All elements are kept lean (few triangles, outward-facing front/top/side faces only,
zero unnecessary hidden backfaces) to keep GPU frame time minimal.
"""
from __future__ import annotations

import math
from typing import Any

from geometry import point_in_panel_2d, rect_in_panel_2d
from materials import SEM_BRICK_ACC, SEM_DARK, SEM_DOOR, SEM_GLASS, SEM_TRIM


def _make_pt(origin, t, n, u: float, z: float, d: float):
    """Convert panel-local (u, z, depth_out) to Blender Z-up world Vector."""
    from mathutils import Vector

    return origin + t * u + n * d + Vector((0.0, 0.0, z))


def _add_quad(bm, sem_layer, p0, p1, p2, p3, sem: int, faces_out: list | None = None):
    try:
        v0 = bm.verts.new(p0)
        v1 = bm.verts.new(p1)
        v2 = bm.verts.new(p2)
        v3 = bm.verts.new(p3)
        f = bm.faces.new((v0, v1, v2, v3))
        f[sem_layer] = sem
        if faces_out is not None:
            faces_out.append(f)
        return f
    except ValueError:
        return None


def _add_relief_box(
    bm,
    sem_layer,
    origin,
    t,
    n,
    u0: float,
    u1: float,
    z0: float,
    z1: float,
    d0: float,
    d1: float,
    sem: int,
    faces_out: list | None = None,
    add_bottom: bool = True,
    add_top: bool = True,
    add_sides: bool = True,
):
    """Add an outward-facing relief slab (omits hidden back face flush with wall)."""
    p00f = _make_pt(origin, t, n, u0, z0, d1)
    p10f = _make_pt(origin, t, n, u1, z0, d1)
    p11f = _make_pt(origin, t, n, u1, z1, d1)
    p01f = _make_pt(origin, t, n, u0, z1, d1)
    # Front face (facing +n)
    _add_quad(bm, sem_layer, p00f, p10f, p11f, p01f, sem, faces_out)

    if add_top or add_bottom or add_sides:
        p00b = _make_pt(origin, t, n, u0, z0, d0)
        p10b = _make_pt(origin, t, n, u1, z0, d0)
        p11b = _make_pt(origin, t, n, u1, z1, d0)
        p01b = _make_pt(origin, t, n, u0, z1, d0)
        if add_top:
            _add_quad(bm, sem_layer, p01f, p11f, p11b, p01b, sem, faces_out)
        if add_bottom:
            _add_quad(bm, sem_layer, p00b, p10b, p10f, p00f, sem, faces_out)
        if add_sides:
            _add_quad(bm, sem_layer, p00b, p00f, p01f, p01b, sem, faces_out)
            _add_quad(bm, sem_layer, p10f, p10b, p11b, p11f, sem, faces_out)


def _add_window(
    bm,
    sem_layer,
    origin,
    t,
    n,
    u_c: float,
    z_c: float,
    w: float,
    h: float,
    style: dict[str, Any],
    is_shop: bool = False,
    add_shutters: bool = False,
) -> int:
    """Add a crisp low-poly framed window with glass pane, mullion, lintel, and projecting sill."""
    hw = w * 0.5
    hh = h * 0.5
    u0, u1 = u_c - hw, u_c + hw
    z0, z1 = z_c - hh, z_c + hh
    fw = 0.09 if not is_shop else 0.11

    # Slightly proud glass pane (avoids z-fighting or sinking behind wall)
    p00 = _make_pt(origin, t, n, u0, z0, 0.055)
    p10 = _make_pt(origin, t, n, u1, z0, 0.055)
    p11 = _make_pt(origin, t, n, u1, z1, 0.055)
    p01 = _make_pt(origin, t, n, u0, z1, 0.055)
    _add_quad(bm, sem_layer, p00, p10, p11, p01, SEM_GLASS)

    # Frame bars (flat-ish relief strips, only front face except sill which projects more)
    # Left jamb
    _add_quad(
        bm, sem_layer,
        _make_pt(origin, t, n, u0 - fw, z0, 0.095),
        _make_pt(origin, t, n, u0, z0, 0.095),
        _make_pt(origin, t, n, u0, z1 + fw, 0.095),
        _make_pt(origin, t, n, u0 - fw, z1 + fw, 0.095),
        SEM_TRIM,
    )
    # Right jamb
    _add_quad(
        bm, sem_layer,
        _make_pt(origin, t, n, u1, z0, 0.095),
        _make_pt(origin, t, n, u1 + fw, z0, 0.095),
        _make_pt(origin, t, n, u1 + fw, z1 + fw, 0.095),
        _make_pt(origin, t, n, u1, z1 + fw, 0.095),
        SEM_TRIM,
    )
    # Top lintel (slightly thicker & projecting to catch sunlight)
    _add_relief_box(
        bm, sem_layer, origin, t, n,
        u0 - fw - 0.02, u1 + fw + 0.02,
        z1, z1 + fw * 1.45,
        0.02, 0.125,
        SEM_TRIM,
        add_bottom=True, add_top=True, add_sides=False,
    )
    # Projecting windowsill
    _add_relief_box(
        bm, sem_layer, origin, t, n,
        u0 - fw - 0.05, u1 + fw + 0.05,
        z0 - 0.10, z0 + 0.01,
        0.02, 0.165,
        SEM_TRIM,
        add_bottom=True, add_top=True, add_sides=True,
    )

    # Simple mullion cross for Dutch canal house look
    if style["has_mullion"] and not is_shop:
        mw = 0.032
        _add_quad(
            bm, sem_layer,
            _make_pt(origin, t, n, u_c - mw, z0, 0.075),
            _make_pt(origin, t, n, u_c + mw, z0, 0.075),
            _make_pt(origin, t, n, u_c + mw, z1, 0.075),
            _make_pt(origin, t, n, u_c - mw, z1, 0.075),
            SEM_TRIM,
        )
        zh = z_c + hh * 0.18
        _add_quad(
            bm, sem_layer,
            _make_pt(origin, t, n, u0, zh - mw, 0.075),
            _make_pt(origin, t, n, u1, zh - mw, 0.075),
            _make_pt(origin, t, n, u1, zh + mw, 0.075),
            _make_pt(origin, t, n, u0, zh + mw, 0.075),
            SEM_TRIM,
        )
    elif is_shop:
        # Vertical mullion divider for wide shopfront
        mw = 0.04
        _add_quad(
            bm, sem_layer,
            _make_pt(origin, t, n, u_c - mw, z0, 0.08),
            _make_pt(origin, t, n, u_c + mw, z0, 0.08),
            _make_pt(origin, t, n, u_c + mw, z1, 0.08),
            _make_pt(origin, t, n, u_c - mw, z1, 0.08),
            SEM_TRIM,
        )

    # Subtle side shutters on select heritage houses
    if add_shutters and not is_shop:
        sw = min(0.32, w * 0.28)
        for su0, su1 in ((u0 - fw - sw, u0 - fw), (u1 + fw, u1 + fw + sw)):
            _add_quad(
                bm, sem_layer,
                _make_pt(origin, t, n, su0, z0, 0.078),
                _make_pt(origin, t, n, su1, z0, 0.078),
                _make_pt(origin, t, n, su1, z1, 0.078),
                _make_pt(origin, t, n, su0, z1, 0.078),
                SEM_DOOR,
            )
    return 1


def _add_door(
    bm,
    sem_layer,
    origin,
    t,
    n,
    u_c: float,
    z_base: float,
    w: float,
    h: float,
):
    """Add a street-facing entrance door with frame, transom, lintel, and stone step."""
    hw = w * 0.5
    u0, u1 = u_c - hw, u_c + hw
    z0, z1 = z_base + 0.14, z_base + h
    fw = 0.12

    # Painted door panel
    _add_quad(
        bm, sem_layer,
        _make_pt(origin, t, n, u0, z0, 0.042),
        _make_pt(origin, t, n, u1, z0, 0.042),
        _make_pt(origin, t, n, u1, z1 - 0.35, 0.042),
        _make_pt(origin, t, n, u0, z1 - 0.35, 0.042),
        SEM_DOOR,
    )
    # Transom glass above door
    _add_quad(
        bm, sem_layer,
        _make_pt(origin, t, n, u0, z1 - 0.30, 0.036),
        _make_pt(origin, t, n, u1, z1 - 0.30, 0.036),
        _make_pt(origin, t, n, u1, z1, 0.036),
        _make_pt(origin, t, n, u0, z1, 0.036),
        SEM_GLASS,
    )
    # Frame
    _add_quad(
        bm, sem_layer,
        _make_pt(origin, t, n, u0 - fw, z0, 0.085),
        _make_pt(origin, t, n, u0, z0, 0.085),
        _make_pt(origin, t, n, u0, z1 + fw, 0.085),
        _make_pt(origin, t, n, u0 - fw, z1 + fw, 0.085),
        SEM_TRIM,
    )
    _add_quad(
        bm, sem_layer,
        _make_pt(origin, t, n, u1, z0, 0.085),
        _make_pt(origin, t, n, u1 + fw, z0, 0.085),
        _make_pt(origin, t, n, u1 + fw, z1 + fw, 0.085),
        _make_pt(origin, t, n, u1, z1 + fw, 0.085),
        SEM_TRIM,
    )
    # Lintel hood
    _add_relief_box(
        bm, sem_layer, origin, t, n,
        u0 - fw - 0.08, u1 + fw + 0.08,
        z1, z1 + 0.16,
        0.02, 0.22,
        SEM_TRIM,
        add_bottom=True, add_top=True, add_sides=True,
    )
    # Doorstep
    _add_relief_box(
        bm, sem_layer, origin, t, n,
        u0 - fw - 0.10, u1 + fw + 0.10,
        z_base, z0 + 0.02,
        0.0, 0.28,
        SEM_DARK,
        add_bottom=False, add_top=True, add_sides=True,
    )


def build_facades(
    bm,
    sem_layer,
    panels: list[dict[str, Any]],
    style: dict[str, Any],
    rng,
    clearance_query,
    building_id: str,
    anchor: list[float],
    lod_budget_windows: int = 85,
) -> dict[str, int]:
    """Generate plinths, cornices, windows, and doors on non-shared exterior wall panels."""
    ax, _, az = anchor
    stats = {
        "panels_total": len(panels),
        "panels_skipped_shared": 0,
        "panels_skipped_small": 0,
        "panels_street": 0,
        "windows_added": 0,
        "doors_added": 0,
        "plinths_added": 0,
        "cornices_added": 0,
    }

    # Sort panels so street-facing & wider panels get priority within per-building budget
    scored_panels = []
    for p in panels:
        n = p["normal"]
        t = p["tangent"]
        origin = p["origin"]
        um = 0.5 * (p["u_min"] + p["u_max"])
        zm = max(0.8, p["z_min"] + 1.5)
        sample_b = _make_pt(origin, t, n, um, zm, 0.0)
        # Convert Blender Z-up back to world Three.js Y-up: (bx, bz, -by) + anchor
        wx = sample_b.x + ax
        wy = sample_b.z
        wz = -sample_b.y + az
        # Normal in Three.js Y-up
        tnx, tnz = n.x, -n.y

        is_shared, is_street, neighbor_d = clearance_query.wall_exposure(
            building_id, wx, wy, wz, tnx, tnz
        )
        # For very wide walls, sample two extra points along u to avoid hiding whole street facades
        if is_shared and p["width"] > 8.0:
            u_left = p["u_min"] + p["width"] * 0.25
            u_right = p["u_min"] + p["width"] * 0.75
            open_hits = 0
            for uu in (u_left, u_right):
                sb = _make_pt(origin, t, n, uu, zm, 0.0)
                sh, st, _ = clearance_query.wall_exposure(
                    building_id, sb.x + ax, sb.z, -sb.y + az, tnx, tnz
                )
                if not sh:
                    open_hits += 1
                    is_street = is_street or st
            if open_hits >= 1:
                is_shared = False

        if is_shared:
            stats["panels_skipped_shared"] += 1
            continue
        if is_street:
            stats["panels_street"] += 1
        priority = (2.0 if is_street else 1.0) * p["area"]
        scored_panels.append((priority, is_street, neighbor_d, p))

    scored_panels.sort(key=lambda item: -item[0])

    # Track whether we already placed at least one door
    door_placed = False
    windows_remaining = lod_budget_windows

    for _priority, is_street, neighbor_d, p in scored_panels:
        n = p["normal"]
        t = p["tangent"]
        origin = p["origin"]
        u_min, u_max = p["u_min"], p["u_max"]
        z_min, z_max = p["z_min"], p["z_max"]
        width = p["width"]
        height = p["height"]
        tri_2d = p["tri_2d"]

        if width < 2.0 or height < 3.0:
            stats["panels_skipped_small"] += 1
            continue

        # 1. Base plinth band along bottom edge of ground-touching walls
        if z_min < 0.8:
            pl_h = min(style["plinth_h"], height * 0.22)
            # Sample segments along u where the wall actually exists at z=pl_h*0.5
            seg_len = max(2.0, min(6.0, width))
            n_segs = max(1, int(math.ceil(width / seg_len)))
            du = width / n_segs
            for si in range(n_segs):
                su0 = u_min + si * du + 0.04
                su1 = u_min + (si + 1) * du - 0.04
                if rect_in_panel_2d(su0 + 0.1, su1 - 0.1, max(0.02, z_min + 0.05), pl_h - 0.05, tri_2d):
                    _add_relief_box(
                        bm, sem_layer, origin, t, n,
                        su0, su1, max(0.0, z_min), pl_h,
                        0.0, 0.055,
                        SEM_DARK if style["has_shopfront"] else SEM_BRICK_ACC,
                        add_bottom=False, add_top=True, add_sides=True,
                    )
                    stats["plinths_added"] += 1

        # 2. Cornice band near top horizontal eave edge (only where wall stays flat across top)
        if height > 5.0 and width > 2.4:
            # Find highest continuous horizontal z band present across most of the panel
            cornice_z = z_max - 0.30
            if rect_in_panel_2d(u_min + 0.5, u_max - 0.5, cornice_z - 0.15, cornice_z, tri_2d):
                _add_relief_box(
                    bm, sem_layer, origin, t, n,
                    u_min + 0.06, u_max - 0.06,
                    cornice_z - 0.20, cornice_z + 0.06,
                    0.0, style["cornice_depth"],
                    SEM_TRIM,
                    add_bottom=True, add_top=True, add_sides=True,
                )
                stats["cornices_added"] += 1

        # 3. Skip windows if wall is too close to neighbor (< 1.1 m narrow alley) or budget exhausted
        if neighbor_d < 1.15 or windows_remaining <= 0:
            continue

        # Compute window bays
        margin_x = 0.72
        usable_w = width - 2.0 * margin_x
        if usable_w < 1.1:
            continue

        bay_sp = style["bay_spacing"]
        n_bays = max(1, int(round(usable_w / bay_sp)))
        if width < 3.6:
            n_bays = 1
        actual_sp = usable_w / n_bays if n_bays > 0 else usable_w
        # Cap bays on huge courtyard walls so face budget stays lean
        if n_bays > 12:
            n_bays = 12
            actual_sp = usable_w / n_bays

        win_w = min(style["win_w"], actual_sp * 0.58)
        win_h = style["win_h"]
        floor_h = style["floor_h"]
        ground_h = style["ground_h"]

        # Build floor Z centers
        floors: list[tuple[int, float, float]] = []  # (floor_idx, z_center, h)
        z_cursor = max(0.0, z_min)
        if z_cursor < 0.8:
            floors.append((0, z_cursor + ground_h * 0.52, min(win_h * 1.05, ground_h * 0.58)))
            z_cursor += ground_h
        f_idx = 1
        while z_cursor + floor_h * 0.82 <= z_max and f_idx < 10:
            floors.append((f_idx, z_cursor + floor_h * 0.50, min(win_h, floor_h * 0.58)))
            z_cursor += floor_h
            f_idx += 1

        # Choose door bay on street-facing ground floor
        door_bay = None
        if not door_placed and is_street and z_min < 0.8 and width >= 3.2 and floors:
            door_bay = 0 if n_bays >= 2 else 0
            if n_bays >= 3 and rng.random() < 0.5:
                door_bay = n_bays // 2

        for f_idx, z_c, fh in floors:
            for bi in range(n_bays):
                if windows_remaining <= 0:
                    break
                u_c = u_min + margin_x + (bi + 0.5) * actual_sp
                # Place door instead of window on chosen ground bay
                if f_idx == 0 and door_bay is not None and bi == door_bay:
                    dw = min(1.12, max(0.88, win_w * 0.9))
                    dh = min(2.45, ground_h * 0.72)
                    if rect_in_panel_2d(u_c - dw * 0.6, u_c + dw * 0.6, z_min + 0.05, z_min + dh + 0.15, tri_2d):
                        _add_door(bm, sem_layer, origin, t, n, u_c, max(0.0, z_min), dw, dh)
                        stats["doors_added"] += 1
                        door_placed = True
                        continue

                # Candidate window rectangle with margin for frame/sill
                is_shop = f_idx == 0 and is_street and style["has_shopfront"] and actual_sp >= 2.2
                ww = min(actual_sp * 0.72, win_w * 1.38) if is_shop else win_w
                wh = min(ground_h * 0.68, fh * 1.25) if is_shop else fh
                u0, u1 = u_c - ww * 0.5 - 0.16, u_c + ww * 0.5 + 0.16
                z0, z1 = z_c - wh * 0.5 - 0.14, z_c + wh * 0.5 + 0.16
                if z0 < max(0.25, z_min + 0.15):
                    continue
                if not rect_in_panel_2d(u0, u1, z0, z1, tri_2d):
                    continue
                # Verify per-window exposure on large walls so corners adjacent to neighbors stay clean
                if width > 7.5:
                    sb = _make_pt(origin, t, n, u_c, z_c, 0.0)
                    sh, _, _ = clearance_query.wall_exposure(
                        building_id, sb.x + ax, sb.z, -sb.y + az, n.x, -n.y, probe_dist=0.55, shared_thresh=0.45
                    )
                    if sh:
                        continue

                _add_window(
                    bm, sem_layer, origin, t, n,
                    u_c, z_c, ww, wh, style,
                    is_shop=is_shop,
                    add_shutters=(style["has_shutters"] and f_idx >= 1 and is_street and not is_shop),
                )
                stats["windows_added"] += 1
                windows_remaining -= 1

    return stats
