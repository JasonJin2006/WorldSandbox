"""Export Tsinghua_Campus_WIP.blend into WorldSandbox's unified Low Poly web format.

Produces a compact, single-draw-call vertex-colored + semantic-tagged binary pack
matching the Amsterdam pipeline (pos/col/sem + metadata with landmarks & colliders),
harmonized to our warm-sun / cool-shadow Amsterdam & gate-lab Low Poly palette.
"""
from __future__ import annotations

import hashlib
import json
import math
import pathlib
import struct
import time

import bpy  # type: ignore

OUT_DIR = pathlib.Path(r"C:\Users\JasonJin06\Desktop\WorldSandbox\apps\web\public\regions\cn-bj-tsinghua")
OUT_DIR.mkdir(parents=True, exist_ok=True)

HERO_LABELS = {
    "HERO_ErXiaoMen_Detailed": ("二校门", "清华园标志性拱门", "landmark"),
    "HERO_02_auditorium_Detailed": ("大礼堂", "历史红砖穹顶礼堂", "landmark"),
    "HERO_03_tsinghua_xuetang_Detailed": ("清华学堂", "德式古典教学楼", "landmark"),
    "HERO_04_old_library_Detailed": ("老馆", "红砖拱窗图书馆", "landmark"),
    "HERO_05_main_building_Detailed": ("主楼", "中央轴线主教学楼", "landmark"),
    "HERO_06_sixth_teaching_Detailed": ("六教", "现代庭院教学楼", "landmark"),
    "HERO_07_taoliyuan_Detailed": ("桃李园", "学生食堂与弧形立面", "plaza"),
    "HERO_09_zijingyuan_Detailed": ("紫荆园", "紫荆区学生食堂", "plaza"),
    "HERO_11_new_tsinghua_xuetang_Detailed": ("新清华学堂", "演出与文化中心", "landmark"),
    "HERO_12_humanities_library_Detailed": ("人文社科图书馆", "现代砖石图书馆", "landmark"),
    "HERO_13_rohm_building_Detailed": ("罗姆电子工程馆", "玻璃幕墙与圆柱厅", "landmark"),
    "HERO_14_science_building_Detailed": ("科学馆", "历史红砖理学院", "landmark"),
}

CONTEXT_WALL_PALETTE = [
    (0.89, 0.84, 0.75),  # crisp warm cream
    (0.85, 0.77, 0.66),  # soft sandstone
    (0.80, 0.56, 0.45),  # muted terracotta brick
    (0.76, 0.72, 0.66),  # warm light grey stone
    (0.87, 0.80, 0.70),  # pale limestone
]

CONTEXT_ROOF_PALETTE = [
    (0.58, 0.36, 0.29),  # warm clay roof
    (0.36, 0.42, 0.48),  # cool slate blue-grey
    (0.46, 0.48, 0.52),  # charcoal zinc
    (0.65, 0.40, 0.30),  # terracotta
]


def stable_idx(name: str, mod: int) -> int:
    return int.from_bytes(hashlib.sha256(name.encode("utf-8")).digest()[:4], "big") % mod


def linear_to_srgb(c: float) -> float:
    c = max(0.0, min(1.0, c))
    return c * 12.92 if c <= 0.0031308 else 1.055 * (c ** (1.0 / 2.4)) - 0.055


def wash_srgb(rgb: tuple[float, float, float]) -> tuple[float, float, float]:
    """Subtle WorldSandbox daylight low-poly harmony (tame extremes, slightly lift darks)."""
    r, g, b = (max(0.02, min(0.96, c)) for c in rgb)
    lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
    sat = 0.88
    r = lum + (r - lum) * sat
    g = lum + (g - lum) * sat
    b = lum + (b - lum) * sat
    # Gentle sunlit lift
    return (
        max(0.06, min(0.95, r * 0.94 + 0.045)),
        max(0.06, min(0.95, g * 0.94 + 0.042)),
        max(0.06, min(0.95, b * 0.94 + 0.036)),
    )


def extract_mat_srgb_and_sem(mat, obj_name: str, col_name: str) -> tuple[tuple[float, float, float], int]:
    """Heuristically extract clean sRGB color + semantic ID from any Blender material."""
    mname = (mat.name if mat else "").lower()
    oname = obj_name.lower()
    tag = f"{mname} {oname}"

    # Hard semantic overrides for cohesive campus style
    if col_name == "04_THU_Water" or "water" in mname:
        return (0.35, 0.59, 0.68), 5  # matching Amsterdam canal water tone
    if col_name == "03_THU_Roads" or "road" in mname:
        return (0.68, 0.67, 0.66), 2
    if col_name == "05_THU_Green_And_Sport" or "grass" in tag or "green" in tag or "lawn" in tag or "shrub" in tag:
        if "sport" in tag or "track" in tag:
            return (0.76, 0.42, 0.34), 2
        return (0.55, 0.67, 0.39), 6
    if "glass" in tag or "window" in tag or "curtain" in mname:
        if "lamp" in tag:
            return (0.98, 0.91, 0.72), 3
        return (0.20, 0.31, 0.38), 4
    if "copper" in tag and "dome" in tag:
        return (0.24, 0.38, 0.35), 1
    if "gold" in tag or "brass" in tag:
        return (0.86, 0.72, 0.38), 3
    if "ivy" in tag or "foliage" in tag:
        return (0.72, 0.44, 0.28), 6

    # Context white-box buildings -> warm Amsterdam/gate-lab palette!
    if col_name == "02_THU_Buildings_Context":
        return CONTEXT_WALL_PALETTE[stable_idx(obj_name, len(CONTEXT_WALL_PALETTE))], 0

    # Try extracting from Principled BSDF Base Color (or linked Mix/Ramp nodes)
    rgb = None
    if mat and mat.node_tree:
        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf:
            inp = bsdf.inputs.get("Base Color")
            if inp:
                if not inp.is_linked:
                    val = inp.default_value
                    rgb = (linear_to_srgb(val[0]), linear_to_srgb(val[1]), linear_to_srgb(val[2]))
                else:
                    # Walk one hop into Mix / ColorRamp
                    src = inp.links[0].from_node
                    if src.type == "MIX":
                        for sname in ("A", "Color1", "B", "Color2"):
                            sk = src.inputs.get(sname)
                            if sk and hasattr(sk, "default_value") and len(sk.default_value) >= 3:
                                v = sk.default_value
                                rgb = (linear_to_srgb(v[0]), linear_to_srgb(v[1]), linear_to_srgb(v[2]))
                                break
                    elif src.type == "VALTORGB" and src.color_ramp.elements:
                        mid = src.color_ramp.elements[len(src.color_ramp.elements) // 2].color
                        rgb = (linear_to_srgb(mid[0]), linear_to_srgb(mid[1]), linear_to_srgb(mid[2]))

    if rgb is None:
        if "brick" in tag or "red" in tag:
            rgb = (0.74, 0.42, 0.34)
        elif "marble" in tag or "white" in tag or "stucco" in tag or "limestone" in tag:
            rgb = (0.91, 0.87, 0.80)
        elif "granite" in tag or "concrete" in tag or "plinth" in tag or "stone" in tag:
            rgb = (0.72, 0.70, 0.66)
        elif "roof" in tag or "tile" in tag:
            rgb = (0.48, 0.33, 0.28)
        elif "bronze" in tag or "dark" in tag or "mullion" in tag or "steel" in tag:
            rgb = (0.28, 0.30, 0.34)
        else:
            rgb = (0.84, 0.79, 0.72)

    sem = 0
    if "roof" in tag or "dome" in tag or "tile" in tag:
        sem = 1
    elif "trim" in tag or "white" in tag or "marble" in tag or "cornice" in tag or "molding" in tag or "stucco" in tag:
        sem = 3
    elif "dark" in tag or "bronze" in tag or "mullion" in tag or "iron" in tag or "steel" in tag:
        sem = 7
    elif "brick" in tag or "wall" in tag:
        sem = 0

    return wash_srgb(rgb), sem


def to_three(p) -> tuple[float, float, float]:
    """Blender Z-up -> Three.js Y-up: (x, z, -y)."""
    return (p.x, p.z, -p.y)


def main():
    t0 = time.perf_counter()
    pos_list: list[float] = []
    col_list: list[int] = []
    sem_list: list[int] = []

    landmarks = []
    building_boxes = []  # [minX, maxX, minZ, maxZ, isHero] in Three.js XZ
    skipped_text = 0
    decimated_objs = 0
    total_objs = 0

    keep_prefixes = ("HERO_", "02_THU_Buildings_Context", "03_THU_Roads", "04_THU_Water", "05_THU_Green_And_Sport")
    depsgraph = bpy.context.evaluated_depsgraph_get()

    for col in bpy.data.collections:
        if not col.name.startswith(keep_prefixes):
            continue
        is_hero = col.name.startswith("HERO_")
        is_context = col.name == "02_THU_Buildings_Context"

        col_pts = []
        for obj in col.objects:
            if obj.type != "MESH" or obj.hide_render:
                continue
            d = obj.data
            if not d or not d.polygons:
                continue

            tri_est = sum(max(0, len(p.vertices) - 2) for p in d.polygons)
            max_dim = max(obj.dimensions) if obj.dimensions else 0.0

            # Skip ultra-dense microscopic 3D plaque/sign text (e.g. 23,000 tris for a 2m sign!)
            oname_l = obj.name.lower()
            if tri_est > 1800 and max_dim < 10.0 and ("text" in oname_l or "sign" in oname_l or "plaque" in oname_l):
                skipped_text += 1
                continue

            # Track collection bounds for landmarks
            mw = obj.matrix_world
            for bb in obj.bound_box:
                p = mw @ bpy.mathutils.Vector(bb) if hasattr(bpy, "mathutils") else mw @ __import__("mathutils").Vector(bb)
                col_pts.append(to_three(p))

            # Optional fast decimation for dense hero details (keeps silhouettes sharp, huge browser speedup)
            eval_obj = obj
            temp_mod = None
            if is_hero and tri_est > 450 and len(obj.modifiers) == 0:
                temp_mod = obj.modifiers.new("WS_Decimate", "DECIMATE")
                temp_mod.ratio = max(0.28, min(0.55, 320.0 / tri_est))
                decimated_objs += 1
                depsgraph.update()
                eval_obj = obj.evaluated_get(depsgraph)

            mesh = eval_obj.to_mesh()
            mesh.calc_loop_triangles()
            mats = list(obj.data.materials)

            # Precompute material colors for this object
            mat_cache = []
            if mats:
                for m in mats:
                    mat_cache.append(extract_mat_srgb_and_sem(m, obj.name, col.name))
            else:
                mat_cache.append(extract_mat_srgb_and_sem(None, obj.name, col.name))

            ctx_roof = CONTEXT_ROOF_PALETTE[stable_idx(obj.name + ":roof", len(CONTEXT_ROOF_PALETTE))]
            verts = mesh.vertices

            # Compute world XZ bbox for context buildings (used for 2D map & collision)
            b_minx = b_minz = float("inf")
            b_maxx = b_maxz = float("-inf")

            y_offset = 0.0
            if col.name == "03_THU_Roads":
                y_offset = 0.06
            elif col.name == "04_THU_Water":
                y_offset = 0.02
            elif col.name == "05_THU_Green_And_Sport":
                y_offset = 0.04

            for lt in mesh.loop_triangles:
                mi = lt.material_index if lt.material_index < len(mat_cache) else 0
                base_rgb, sem = mat_cache[mi]

                # Flat face normal in Three.js Y-up
                v0 = mw @ verts[lt.vertices[0]].co
                v1 = mw @ verts[lt.vertices[1]].co
                v2 = mw @ verts[lt.vertices[2]].co
                t0_ = (v0.x, v0.z + y_offset, -v0.y)
                t1_ = (v1.x, v1.z + y_offset, -v1.y)
                t2_ = (v2.x, v2.z + y_offset, -v2.y)

                # Compute upward normal for context roof coloring & subtle ground AO
                ux, uy, uz = t1_[0] - t0_[0], t1_[1] - t0_[1], t1_[2] - t0_[2]
                vx, vy, vz = t2_[0] - t0_[0], t2_[1] - t0_[1], t2_[2] - t0_[2]
                ny = uz * vx - ux * vz
                nx = uy * vz - uz * vy
                nz = ux * vy - uy * vx
                nlen = math.sqrt(nx * nx + ny * ny + nz * nz)
                n_up = (ny / nlen) if nlen > 1e-8 else 0.0

                rgb = base_rgb
                use_sem = sem
                if is_context and n_up > 0.55:
                    rgb = ctx_roof
                    use_sem = 1

                for pt in (t0_, t1_, t2_):
                    pos_list.extend(pt)
                    # Subtle ground contact AO darkening on walls near y=0
                    ao = 1.0
                    if use_sem in (0, 3) and pt[1] < 2.2:
                        s = max(0.0, min(1.0, pt[1] / 2.2))
                        ao = 0.84 + 0.16 * (s * s * (3.0 - 2.0 * s))
                    col_list.append(max(0, min(255, int(round(rgb[0] * ao * 255)))))
                    col_list.append(max(0, min(255, int(round(rgb[1] * ao * 255)))))
                    col_list.append(max(0, min(255, int(round(rgb[2] * ao * 255)))))
                    sem_list.append(use_sem)

                    if is_context or is_hero:
                        if pt[0] < b_minx: b_minx = pt[0]
                        if pt[0] > b_maxx: b_maxx = pt[0]
                        if pt[2] < b_minz: b_minz = pt[2]
                        if pt[2] > b_maxz: b_maxz = pt[2]

            if is_context and b_maxx > b_minx and (b_maxx - b_minx) > 3.0 and (b_maxz - b_minz) > 3.0:
                building_boxes.append([round(b_minx, 1), round(b_maxx, 1), round(b_minz, 1), round(b_maxz, 1), 0])

            eval_obj.to_mesh_clear()
            if temp_mod is not None:
                obj.modifiers.remove(temp_mod)
            total_objs += 1

        if is_hero and col_pts:
            minx = min(p[0] for p in col_pts)
            maxx = max(p[0] for p in col_pts)
            minz = min(p[2] for p in col_pts)
            maxz = max(p[2] for p in col_pts)
            cx = (minx + maxx) * 0.5
            cz = (minz + maxz) * 0.5
            label, sub, kind = HERO_LABELS.get(col.name, (col.name, "清华建筑", "landmark"))
            landmarks.append({
                "id": col.name,
                "name": label,
                "subtitle": sub,
                "kind": kind,
                "x": round(cx, 1),
                "z": round(cz, 1),
                "minX": round(minx, 1),
                "maxX": round(maxx, 1),
                "minZ": round(minz, 1),
                "maxZ": round(maxz, 1),
            })
            # Add hero footprint box for 2D map (skip 二校门 arch so player can walk right through it!)
            if col.name != "HERO_ErXiaoMen_Detailed":
                building_boxes.append([round(minx, 1), round(maxx, 1), round(minz, 1), round(maxz, 1), 1])

    # Write flat binary buffers
    pos_bytes = struct.pack("<" + "f" * len(pos_list), *pos_list)
    col_bytes = bytes(col_list)
    sem_bytes = bytes(sem_list)

    (OUT_DIR / "tsinghua_pos.bin").write_bytes(pos_bytes)
    (OUT_DIR / "tsinghua_col.bin").write_bytes(col_bytes)
    (OUT_DIR / "tsinghua_sem.bin").write_bytes(sem_bytes)

    meta = {
        "regionId": "cn-bj-tsinghua",
        "source": "Tsinghua_Campus_WIP.blend (stylized to WorldSandbox Low Poly)",
        "totalObjects": total_objs,
        "skippedTextMeshes": skipped_text,
        "decimatedObjects": decimated_objs,
        "vertCount": len(sem_list),
        "triCount": len(sem_list) // 3,
        "bytes": {"pos": len(pos_bytes), "col": len(col_bytes), "sem": len(sem_bytes)},
        "landmarks": landmarks,
        "buildingBoxes": building_boxes,
    }
    (OUT_DIR / "tsinghua_meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")

    dt = time.perf_counter() - t0
    total_mb = (len(pos_bytes) + len(col_bytes) + len(sem_bytes)) / 1024 / 1024
    print(f"[tsinghua] DONE in {dt:.2f}s | objs={total_objs} skippedText={skipped_text} decimated={decimated_objs}")
    print(f"[tsinghua] tris={meta['triCount']} | size={total_mb:.2f} MB | landmarks={len(landmarks)} | boxes={len(building_boxes)}")


if __name__ == "__main__":
    main()
