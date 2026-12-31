"""Geometry construction, cleanup, semantic tagging, and neighborhood analysis."""
from __future__ import annotations

import math
from typing import Any

from common import to_blender


def _tri_area_3d(a, b, c) -> float:
    ux, uy, uz = b[0] - a[0], b[1] - a[1], b[2] - a[2]
    vx, vy, vz = c[0] - a[0], c[1] - a[1], c[2] - a[2]
    cx = uy * vz - uz * vy
    cy = uz * vx - ux * vz
    cz = ux * vy - uy * vx
    return 0.5 * math.sqrt(cx * cx + cy * cy + cz * cz)


def _tri_normal(a, b, c) -> tuple[float, float, float]:
    ux, uy, uz = b[0] - a[0], b[1] - a[1], b[2] - a[2]
    vx, vy, vz = c[0] - a[0], c[1] - a[1], c[2] - a[2]
    cx = uy * vz - uz * vy
    cy = uz * vx - ux * vz
    cz = ux * vy - uy * vx
    ln = math.sqrt(cx * cx + cy * cy + cz * cz)
    if ln < 1e-12:
        return (0.0, 0.0, 0.0)
    return (cx / ln, cy / ln, cz / ln)


def extract_triangles_local(
    pts: tuple[float, ...],
    counts: tuple[int, int, int],
    anchor: list[float],
    min_area: float = 1e-5,
) -> tuple[list[tuple], int]:
    """Return list of (a, b, c, semantic) in Three.js Y-up coords relative to anchor.

    semantic: 0 = wall, 1 = roof, 2 = ground
    Drops degenerate triangles below min_area.
    """
    ax, _, az = anchor
    w_n, r_n, _g_n = counts
    tris = []
    dropped = 0
    total_verts = len(pts) // 3
    for vi in range(0, total_verts, 3):
        if vi < w_n:
            sem = 0
        elif vi < w_n + r_n:
            sem = 1
        else:
            sem = 2
        i0 = vi * 3
        a = (pts[i0] - ax, pts[i0 + 1], pts[i0 + 2] - az)
        b = (pts[i0 + 3] - ax, pts[i0 + 4], pts[i0 + 5] - az)
        c = (pts[i0 + 6] - ax, pts[i0 + 7], pts[i0 + 8] - az)
        if _tri_area_3d(a, b, c) < min_area:
            dropped += 1
            continue
        tris.append((a, b, c, sem))
    return tris, dropped


def _point_to_seg_dist_2d(px: float, pz: float, ax: float, az: float, bx: float, bz: float) -> float:
    dx, dz = bx - ax, bz - az
    lsq = dx * dx + dz * dz
    if lsq < 1e-10:
        return math.hypot(px - ax, pz - az)
    t = max(0.0, min(1.0, ((px - ax) * dx + (pz - az) * dz) / lsq))
    return math.hypot(px - (ax + t * dx), pz - (az + t * dz))


def build_footprint_segments(buildings: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Build world-space 2D wall footprint segment lists for neighbor/shared-wall detection."""
    records = []
    for b in buildings:
        pts = b["pts_22"]
        w_n = b["counts_22"][0]
        segs = []
        minx = minz = float("inf")
        maxx = maxz = float("-inf")
        for vi in range(0, w_n, 3):
            i0 = vi * 3
            tri = [
                (pts[i0], pts[i0 + 1], pts[i0 + 2]),
                (pts[i0 + 3], pts[i0 + 4], pts[i0 + 5]),
                (pts[i0 + 6], pts[i0 + 7], pts[i0 + 8]),
            ]
            # Keep only low-ish horizontal wall base edges (within 0.6 m of y=0)
            for j in range(3):
                p0, p1 = tri[j], tri[(j + 1) % 3]
                if p0[1] < 1.2 and p1[1] < 1.2:
                    dx = p1[0] - p0[0]
                    dz = p1[2] - p0[2]
                    ln = math.hypot(dx, dz)
                    if ln > 0.35:
                        segs.append((p0[0], p0[2], p1[0], p1[2]))
                        minx = min(minx, p0[0], p1[0])
                        maxx = max(maxx, p0[0], p1[0])
                        minz = min(minz, p0[2], p1[2])
                        maxz = max(maxz, p0[2], p1[2])
        # Also compute 2D bbox from all verts as fallback
        if minx == float("inf"):
            xs = pts[0::3]
            zs = pts[2::3]
            minx, maxx = min(xs), max(xs)
            minz, maxz = min(zs), max(zs)
        records.append({
            "id": b["id"],
            "bbox": (minx, minz, maxx, maxz),
            "segs": segs,
        })
    return records


def build_surface_centroids(surface: dict[str, Any] | None) -> dict[str, list[tuple[float, float]]]:
    """Extract 2D sample points for road and water areas to detect street-facing facades."""
    out: dict[str, list[tuple[float, float]]] = {"road": [], "water": []}
    if not surface or "triangles" not in surface:
        return out
    road_keys = {"rijbaan lokale weg", "voetpad", "fietspad", "parkeervlak", "inrit", "OV-baan"}
    water_keys = {"waterdeel"}
    for key, verts in surface["triangles"].items():
        target = "road" if key in road_keys else ("water" if key in water_keys else None)
        if not target or not verts:
            continue
        # surface.json stores flat vertex list [[x,y,z], [x,y,z], ...] grouped in triples
        if isinstance(verts[0], (list, tuple)) and len(verts[0]) == 3 and isinstance(verts[0][0], (int, float)):
            for i in range(0, len(verts) - 2, 3):
                a, b, c = verts[i], verts[i + 1], verts[i + 2]
                cx = (a[0] + b[0] + c[0]) / 3.0
                cz = (a[2] + b[2] + c[2]) / 3.0
                out[target].append((cx, cz))
                out[target].append((a[0], a[2]))
                out[target].append((b[0], b[2]))
                out[target].append((c[0], c[2]))
        elif isinstance(verts[0], (int, float)):
            for i in range(0, len(verts) - 8, 9):
                cx = (verts[i] + verts[i + 3] + verts[i + 6]) / 3.0
                cz = (verts[i + 2] + verts[i + 5] + verts[i + 8]) / 3.0
                out[target].append((cx, cz))
    return out


class WallClearanceQuery:
    """Fast spatial query for wall exposure (shared party wall vs courtyard vs street)."""

    def __init__(self, buildings: list[dict[str, Any]], surface: dict[str, Any] | None):
        self.records = build_footprint_segments(buildings)
        self.surface_pts = build_surface_centroids(surface)

    def wall_exposure(
        self,
        building_id: str,
        wx: float,
        wy: float,
        wz: float,
        nx: float,
        nz: float,
        probe_dist: float = 0.85,
        shared_thresh: float = 0.65,
    ) -> tuple[bool, bool, float]:
        """Return (is_shared_wall, is_street_facing, nearest_neighbor_dist)."""
        px = wx + nx * probe_dist
        pz = wz + nz * probe_dist
        best_dist = 999.0
        for rec in self.records:
            if rec["id"] == building_id:
                continue
            bx0, bz0, bx1, bz1 = rec["bbox"]
            # Fast bbox cull
            pad = 2.5
            if wx < bx0 - pad or wx > bx1 + pad or wz < bz0 - pad or wz > bz1 + pad:
                continue
            for ax, az, bx, bz in rec["segs"]:
                d = _point_to_seg_dist_2d(px, pz, ax, az, bx, bz)
                if d < best_dist:
                    best_dist = d
                d2 = _point_to_seg_dist_2d(wx, wz, ax, az, bx, bz)
                if d2 < best_dist:
                    best_dist = d2
        is_shared = best_dist < shared_thresh

        # Check if probe point is close to road or water (street/canal facing)
        is_street = False
        if not is_shared:
            sx = wx + nx * 2.5
            sz = wz + nz * 2.5
            for k in ("road", "water"):
                for rx, rz in self.surface_pts[k]:
                    if abs(rx - sx) < 4.5 and abs(rz - sz) < 4.5:
                        if math.hypot(rx - sx, rz - sz) < 4.8:
                            is_street = True
                            break
                if is_street:
                    break
        return is_shared, is_street, best_dist


def create_blender_mesh_from_tris(
    bpy,
    bmesh,
    name: str,
    tris: list[tuple],
    weld_dist: float = 0.002,
):
    """Build a Blender Mesh object from local Three.js Y-up triangles with semantic layer."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    sem_layer = bm.faces.layers.int.new("semantic")

    for a, b, c, sem in tris:
        va = bm.verts.new(to_blender(*a))
        vb = bm.verts.new(to_blender(*b))
        vc = bm.verts.new(to_blender(*c))
        try:
            f = bm.faces.new((va, vb, vc))
            f[sem_layer] = sem
        except ValueError:
            pass

    if weld_dist > 0:
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=weld_dist)

    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.normal_update()

    # Keep flat shading on all polygons for crisp low-poly look
    for f in bm.faces:
        f.smooth = False

    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def group_vertical_wall_panels(
    bm,
    sem_layer,
    normal_dot_thresh: float = 0.97,
    plane_dist_thresh: float = 0.07,
    min_panel_area: float = 4.0,
) -> list[dict[str, Any]]:
    """Cluster coplanar vertical wall faces into coherent wall panels (in Blender Z-up coords).

    Each returned panel contains:
      - normal: (nx, ny, nz) unit horizontal outward normal (Blender Z-up)
      - tangent: (tx, ty, tz) horizontal axis along wall (right-hand looking at wall from outside)
      - origin: (ox, oy, oz) point on plane at u=0, z=0
      - faces: list of BMFace
      - u_min, u_max, z_min, z_max
      - width, height, area
      - samples: list of 2D (u, z) intervals/bounds for polygon containment checks
    """
    from mathutils import Vector

    wall_faces = []
    for f in bm.faces:
        if f[sem_layer] != 0:
            continue
        if abs(f.normal.z) > 0.22:
            continue
        if f.calc_area() < 0.05:
            continue
        n2 = Vector((f.normal.x, f.normal.y, 0.0))
        if n2.length < 1e-6:
            continue
        n2.normalize()
        d = n2.dot(f.calc_center_median())
        wall_faces.append((f, n2, d))

    # Group connected/coplanar faces
    groups: list[list] = []
    group_meta: list[tuple[Vector, float]] = []
    for f, n2, d in wall_faces:
        placed = False
        for gi, (gn, gd) in enumerate(group_meta):
            if gn.dot(n2) >= normal_dot_thresh and abs(gd - d) <= plane_dist_thresh:
                groups[gi].append(f)
                placed = True
                break
        if not placed:
            groups.append([f])
            group_meta.append((n2.copy(), d))

    panels = []
    for gi, faces in enumerate(groups):
        n = group_meta[gi][0].normalized()
        # Horizontal tangent: cross(up, n) so looking at the wall from outside, +u goes right
        t = Vector((-n.y, n.x, 0.0)).normalized()
        # Use outermost vertex distance along n so relief glass never sinks behind a slightly proud wall tri
        d_max = max(n.dot(v.co) for f in faces for v in f.verts)
        origin = n * d_max

        # Further split by spatial gap along u (e.g., two disconnected coplanar wings)
        face_spans = []
        for f in faces:
            us = [t.dot(v.co - origin) for v in f.verts]
            zs = [v.co.z for v in f.verts]
            face_spans.append((min(us), max(us), min(zs), max(zs), f))
        face_spans.sort(key=lambda s: s[0])

        clusters = []
        for span in face_spans:
            u0, u1, z0, z1, f = span
            if not clusters:
                clusters.append([u0, u1, z0, z1, [span]])
            else:
                last = clusters[-1]
                if u0 <= last[1] + 0.6:
                    last[1] = max(last[1], u1)
                    last[2] = min(last[2], z0)
                    last[3] = max(last[3], z1)
                    last[4].append(span)
                else:
                    clusters.append([u0, u1, z0, z1, [span]])

        for u_min, u_max, z_min, z_max, spans in clusters:
            area = sum(s[4].calc_area() for s in spans)
            if area < min_panel_area:
                continue
            width = u_max - u_min
            height = z_max - z_min
            if width < 1.2 or height < 2.2:
                continue
            # Build 2D triangle list in (u, z) for accurate point-in-panel checks
            tri_2d = []
            for s in spans:
                f = s[4]
                verts2d = [(t.dot(v.co - origin), v.co.z) for v in f.verts]
                if len(verts2d) == 3:
                    tri_2d.append(verts2d)
            panels.append({
                "normal": n,
                "tangent": t,
                "origin": origin,
                "faces": [s[4] for s in spans],
                "u_min": u_min,
                "u_max": u_max,
                "z_min": z_min,
                "z_max": z_max,
                "width": width,
                "height": height,
                "area": area,
                "tri_2d": tri_2d,
            })

    return panels


def point_in_panel_2d(u: float, z: float, tri_2d: list[list[tuple[float, float]]], eps: float = 0.02) -> bool:
    """Return True if (u, z) lies inside at least one triangle of the wall panel."""
    for a, b, c in tri_2d:
        ax, ay = a
        bx, by = b
        cx, cy = c
        v0x, v0y = cx - ax, cy - ay
        v1x, v1y = bx - ax, by - ay
        v2x, v2y = u - ax, z - ay
        dot00 = v0x * v0x + v0y * v0y
        dot01 = v0x * v1x + v0y * v1y
        dot02 = v0x * v2x + v0y * v2y
        dot11 = v1x * v1x + v1y * v1y
        dot12 = v1x * v2x + v1y * v2y
        denom = dot00 * dot11 - dot01 * dot01
        if abs(denom) < 1e-10:
            continue
        inv = 1.0 / denom
        w1 = (dot11 * dot02 - dot01 * dot12) * inv
        w2 = (dot00 * dot12 - dot01 * dot02) * inv
        if w1 >= -eps and w2 >= -eps and (w1 + w2) <= 1.0 + eps:
            return True
    return False


def rect_in_panel_2d(
    u0: float,
    u1: float,
    z0: float,
    z1: float,
    tri_2d: list[list[tuple[float, float]]],
) -> bool:
    """Check all 4 corners + center of a candidate window/door rectangle lie inside the wall panel."""
    um = 0.5 * (u0 + u1)
    zm = 0.5 * (z0 + z1)
    for u, z in ((u0, z0), (u1, z0), (u1, z1), (u0, z1), (um, zm)):
        if not point_in_panel_2d(u, z, tri_2d, eps=0.01):
            return False
    return True
