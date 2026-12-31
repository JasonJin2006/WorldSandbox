"""Procedural low-poly roof accents preserving original 3DBAG roof silhouette.

Adds restrained, authentic details:
  - Ridge cap bars along high horizontal interior roof ridge edges
  - Brick chimneys with stone caps on pitched/flat roofs (away from edges)
  - Occasional low skylight frames on larger roofs
"""
from __future__ import annotations

import math
from typing import Any

from materials import SEM_BRICK_ACC, SEM_DARK, SEM_GLASS, SEM_TRIM


def _add_box_world(bm, sem_layer, cx, cy, cz_bottom, sx, sy, sz, yaw: float, sem: int, add_bottom: bool = False):
    from mathutils import Matrix, Vector

    hx, hy = sx * 0.5, sy * 0.5
    rot = Matrix.Rotation(yaw, 3, "Z")
    base = Vector((cx, cy, cz_bottom))
    corners_b = [
        base + rot @ Vector((-hx, -hy, 0.0)),
        base + rot @ Vector((hx, -hy, 0.0)),
        base + rot @ Vector((hx, hy, 0.0)),
        base + rot @ Vector((-hx, hy, 0.0)),
    ]
    corners_t = [p + Vector((0.0, 0.0, sz)) for p in corners_b]
    vb = [bm.verts.new(p) for p in corners_b]
    vt = [bm.verts.new(p) for p in corners_t]
    quads = [
        (vb[0], vb[1], vt[1], vt[0]),
        (vb[1], vb[2], vt[2], vt[1]),
        (vb[2], vb[3], vt[3], vt[2]),
        (vb[3], vb[0], vt[0], vt[3]),
        (vt[0], vt[1], vt[2], vt[3]),
    ]
    if add_bottom:
        quads.append((vb[3], vb[2], vb[1], vb[0]))
    for q in quads:
        try:
            f = bm.faces.new(q)
            f[sem_layer] = sem
        except ValueError:
            pass


def enhance_roofs(
    bm,
    sem_layer,
    style: dict[str, Any],
    rng,
    area: float,
) -> dict[str, int]:
    """Add restrained ridge caps, chimneys, and occasional skylights to roof faces."""
    from mathutils import Vector

    stats = {"ridges_added": 0, "chimneys_added": 0, "skylights_added": 0}
    roof_faces = [f for f in bm.faces if f[sem_layer] == 1 and f.calc_area() > 0.25]
    if not roof_faces:
        return stats

    # 1. Ridge caps along horizontal crest edges between two sloped roof faces
    ridge_edges = []
    for e in bm.edges:
        if len(e.link_faces) != 2:
            continue
        f0, f1 = e.link_faces[0], e.link_faces[1]
        if f0[sem_layer] != 1 or f1[sem_layer] != 1:
            continue
        v0, v1 = e.verts[0].co, e.verts[1].co
        if abs(v0.z - v1.z) > 0.18:
            continue
        length = (v1 - v0).length
        if length < 2.2:
            continue
        # Must be a convex crest (normals point away from each other horizontally)
        n0, n1 = f0.normal, f1.normal
        if n0.z < 0.15 or n1.z < 0.15:
            continue
        dot = n0.dot(n1)
        if dot < 0.72 and dot > -0.8:
            mid = (v0 + v1) * 0.5
            # Ensure edge sits above both face centers (ridge, not valley)
            c0 = f0.calc_center_median()
            c1 = f1.calc_center_median()
            if mid.z > c0.z + 0.1 and mid.z > c1.z + 0.1:
                ridge_edges.append((length, v0.copy(), v1.copy()))

    ridge_edges.sort(key=lambda r: -r[0])
    for length, v0, v1 in ridge_edges[:5]:
        d = v1 - v0
        yaw = math.atan2(d.y, d.x)
        mid = (v0 + v1) * 0.5
        _add_box_world(bm, sem_layer, mid.x, mid.y, mid.z - 0.04, length, 0.22, 0.18, yaw, SEM_DARK)
        stats["ridges_added"] += 1

    # 2. Chimneys (1-2 on typical buildings, up to 3 on large blocks)
    max_chimneys = 1 if area < 120 else (2 if area < 500 else 3)
    if rng.random() < 0.80:
        # Pick largest high roof faces near the upper half of roof elevation
        z_vals = [f.calc_center_median().z for f in roof_faces]
        z_hi = max(z_vals)
        z_lo = min(z_vals)
        candidates = [
            f for f in roof_faces
            if f.calc_area() > 6.5 and f.normal.z > 0.35 and f.calc_center_median().z >= (z_lo + (z_hi - z_lo) * 0.35)
        ]
        rng.shuffle(candidates)
        placed = []
        for f in candidates:
            if len(placed) >= max_chimneys:
                break
            c = f.calc_center_median()
            # Keep chimneys well spaced
            if any((c - p).length < 5.0 for p in placed):
                continue
            # Slight brick shaft sunk into roof slope so it never floats
            sx = rng.uniform(0.55, 0.85)
            sy = rng.uniform(0.55, 0.95)
            sz = rng.uniform(1.15, 1.85)
            yaw = math.atan2(f.normal.y, f.normal.x)
            _add_box_world(bm, sem_layer, c.x, c.y, c.z - 0.45, sx, sy, sz + 0.45, yaw, SEM_BRICK_ACC)
            # Crown cap
            _add_box_world(bm, sem_layer, c.x, c.y, c.z + sz, sx + 0.18, sy + 0.18, 0.14, yaw, SEM_DARK, add_bottom=True)
            placed.append(c.copy())
            stats["chimneys_added"] += 1

    # 3. Occasional subtle skylight frames on larger sloped/flat roofs
    if area > 140 and rng.random() < 0.55:
        sky_candidates = [f for f in roof_faces if f.calc_area() > 14.0 and f.normal.z > 0.55]
        rng.shuffle(sky_candidates)
        for f in sky_candidates[:2]:
            c = f.calc_center_median()
            n = f.normal.normalized()
            # Tangent frame on roof face
            up = Vector((0.0, 0.0, 1.0))
            u_axis = up.cross(n)
            if u_axis.length < 0.05:
                u_axis = Vector((1.0, 0.0, 0.0))
            else:
                u_axis.normalize()
            v_axis = n.cross(u_axis).normalized()
            hw = rng.uniform(0.65, 0.95)
            hh = rng.uniform(0.55, 0.85)
            base_c = c + n * 0.045
            frame_pts = [
                base_c - u_axis * (hw + 0.08) - v_axis * (hh + 0.08),
                base_c + u_axis * (hw + 0.08) - v_axis * (hh + 0.08),
                base_c + u_axis * (hw + 0.08) + v_axis * (hh + 0.08),
                base_c - u_axis * (hw + 0.08) + v_axis * (hh + 0.08),
            ]
            glass_pts = [
                base_c + n * 0.035 - u_axis * hw - v_axis * hh,
                base_c + n * 0.035 + u_axis * hw - v_axis * hh,
                base_c + n * 0.035 + u_axis * hw + v_axis * hh,
                base_c + n * 0.035 - u_axis * hw + v_axis * hh,
            ]
            try:
                f_frame = bm.faces.new([bm.verts.new(p) for p in frame_pts])
                f_frame[sem_layer] = SEM_TRIM
                f_glass = bm.faces.new([bm.verts.new(p) for p in glass_pts])
                f_glass[sem_layer] = SEM_GLASS
                stats["skylights_added"] += 1
            except ValueError:
                pass

    return stats
