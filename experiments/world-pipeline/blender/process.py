"""WorldSandbox headless Blender batch building refinement pipeline.

Usage:
  blender --background --factory-startup --python-exit-code 1 \
    --python experiments/world-pipeline/blender/process.py -- \
    --pack experiments/world-pipeline/public/ams \
    --out experiments/world-pipeline/generated/ams \
    --seed 42 \
    [--mode refine|passthrough] \
    [--limit N] \
    [--ids ID1,ID2,...] \
    [--resume]
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import pathlib
import struct
import sys
import time
import traceback

# Ensure sibling modules under blender/ are importable
SCRIPT_DIR = pathlib.Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import bpy  # type: ignore
import bmesh  # type: ignore

from common import bbox_3d, file_sha256, from_blender, load_pack, source_attribution, stable_rng
from facade import build_facades
from geometry import (
    WallClearanceQuery,
    create_blender_mesh_from_tris,
    extract_triangles_local,
    group_vertical_wall_panels,
)
from materials import (
    SEM_GLASS,
    SEM_ROOF,
    SEM_WALL,
    apply_vertex_colors_to_mesh,
    choose_building_style,
    color_for_semantic,
    compute_vertex_ao,
)
from roof import enhance_roofs

PIPELINE_VERSION = "1.0.0"
MAX_TRIS_PER_BUILDING = 18000  # stay safely below models.js 20,000 hard cap


def parse_args() -> argparse.Namespace:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser(description="WorldSandbox Blender batch building processor")
    parser.add_argument("--pack", required=True, help="Source pack directory (manifest.json, 2.2.bin, 1.2.bin)")
    parser.add_argument("--out", required=True, help="Output directory")
    parser.add_argument("--seed", type=int, default=42, help="Global deterministic seed")
    parser.add_argument("--mode", choices=("passthrough", "refine"), default="refine")
    parser.add_argument("--limit", type=int, default=0, help="Process only first N buildings (0 = all)")
    parser.add_argument("--ids", default="", help="Comma-separated list of Pand IDs to process")
    parser.add_argument("--resume", action="store_true", help="Skip buildings already exported with matching seed")
    parser.add_argument("--window-budget", type=int, default=90, help="Max physical windows per building")
    return parser.parse_args(argv)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def export_glb(obj, out_path: pathlib.Path):
    out_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.export_scene.gltf(
        filepath=str(out_path),
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_extras=True,
        export_normals=True,
        export_attributes=True,
        export_texcoords=False,
        export_materials="EXPORT",
    )


def extract_batch_buffers(mesh, bm, sem_layer, anchor, style, ao_map, per_face_jitter):
    """Extract flat Three.js Y-up district-space buffers for fast 1-draw-call loading.

    Returns:
      pos_bytes: Float32 XYZ per triangle vertex (3 * tris * 3 floats)
      col_bytes: Uint8 RGB per triangle vertex (sRGB with AO baked)
      sem_bytes: Uint8 semantic ID per triangle vertex
      tri_count: int
    """
    ax, _, az = anchor
    pos_list: list[float] = []
    col_list: list[int] = []
    sem_list: list[int] = []

    bm.faces.ensure_lookup_table()
    bm.verts.ensure_lookup_table()
    bm.verts.index_update()
    mesh.calc_loop_triangles()

    for lt in mesh.loop_triangles:
        poly_idx = lt.polygon_index
        if poly_idx >= len(bm.faces):
            continue
        f = bm.faces[poly_idx]
        sem = f[sem_layer]
        var = per_face_jitter.get(poly_idx, 1.0) if per_face_jitter else 1.0
        base_rgb = color_for_semantic(sem, style, var)
        for vi in lt.vertices:
            co = mesh.vertices[vi].co
            # Convert Blender Z-up back to Three.js Y-up local district meters (+ anchor)
            tx, ty, tz = from_blender(co.x, co.y, co.z)
            pos_list.extend((tx + ax, ty, tz + az))
            ao = ao_map.get(vi, 1.0)
            col_list.append(max(0, min(255, int(round(base_rgb[0] * ao * 255.0)))))
            col_list.append(max(0, min(255, int(round(base_rgb[1] * ao * 255.0)))))
            col_list.append(max(0, min(255, int(round(base_rgb[2] * ao * 255.0)))))
            sem_list.append(sem)

    tri_count = len(sem_list) // 3
    pos_bytes = struct.pack("<" + "f" * len(pos_list), *pos_list)
    col_bytes = bytes(col_list)
    sem_bytes = bytes(sem_list)
    return pos_bytes, col_bytes, sem_bytes, tri_count


def process_one(
    building: dict,
    manifest: dict,
    clearance_query: WallClearanceQuery | None,
    args: argparse.Namespace,
    out_dir: pathlib.Path,
) -> tuple[dict, bytes, bytes, bytes]:
    t0 = time.perf_counter()
    bid = building["id"]
    anchor = building["anchor"]
    rng = stable_rng(args.seed, bid)
    pts22 = building["pts_22"]
    counts22 = building["counts_22"]
    orig_tris = len(pts22) // 9
    orig_min, orig_max = bbox_3d(pts22)
    orig_h = orig_max[1] - orig_min[1]

    style = choose_building_style(rng, building, orig_h)
    tris, dropped_deg = extract_triangles_local(pts22, counts22, anchor)
    if not tris:
        raise ValueError("No valid triangles after degenerate filtering")

    clear_scene()
    weld_dist = 0.0 if args.mode == "passthrough" else 0.002
    obj = create_blender_mesh_from_tris(bpy, bmesh, bid, tris, weld_dist=weld_dist)
    mesh = obj.data

    # Rebuild bmesh from welded mesh for refinement
    bm = bmesh.new()
    bm.from_mesh(mesh)
    sem_layer = bm.faces.layers.int.get("semantic")
    if sem_layer is None:
        sem_layer = bm.faces.layers.int.new("semantic")

    facade_stats = {}
    roof_stats = {}
    status = "passthrough" if args.mode == "passthrough" else "refined"
    fallback_reason = None

    if args.mode == "refine" and clearance_query is not None:
        try:
            panels = group_vertical_wall_panels(bm, sem_layer)
            facade_stats = build_facades(
                bm, sem_layer, panels, style, rng, clearance_query, bid, anchor,
                lod_budget_windows=args.window_budget,
            )
            roof_stats = enhance_roofs(bm, sem_layer, style, rng, building.get("area") or 100.0)
            bmesh.ops.triangulate(bm, faces=bm.faces)
            bm.normal_update()
            for f in bm.faces:
                f.smooth = False
            # Safety guard: ensure triangle count stays under models.js cap
            if len(bm.faces) > MAX_TRIS_PER_BUILDING:
                raise RuntimeError(f"Refined face count {len(bm.faces)} exceeded limit {MAX_TRIS_PER_BUILDING}")
        except Exception as exc:
            # Safe fallback to original clean geometry
            status = "fallback"
            fallback_reason = str(exc)
            bm.free()
            bpy.data.objects.remove(obj, do_unlink=True)
            obj = create_blender_mesh_from_tris(bpy, bmesh, bid, tris, weld_dist=0.002)
            mesh = obj.data
            bm = bmesh.new()
            bm.from_mesh(mesh)
            sem_layer = bm.faces.layers.int.get("semantic") or bm.faces.layers.int.new("semantic")
    else:
        bm.normal_update()

    # Commit refined bmesh back to mesh object
    bm.to_mesh(mesh)
    mesh.update()

    # Bake per-vertex AO + subtle per-face tonal variation
    z_max_b = max((v.co.z for v in bm.verts), default=10.0)
    ao_map = compute_vertex_ao(bm, sem_layer, z_max_b) if args.mode == "refine" else {i: 1.0 for i in range(len(bm.verts))}
    jitter_rng = stable_rng(args.seed, bid, "face_var")
    per_face_jitter = {}
    for fi, f in enumerate(bm.faces):
        sem = f[sem_layer]
        if sem == SEM_WALL:
            per_face_jitter[fi] = jitter_rng.uniform(0.97, 1.03)
        elif sem == SEM_ROOF:
            per_face_jitter[fi] = jitter_rng.uniform(0.96, 1.04)
        elif sem == SEM_GLASS:
            per_face_jitter[fi] = jitter_rng.uniform(0.90, 1.12)
        else:
            per_face_jitter[fi] = 1.0

    apply_vertex_colors_to_mesh(mesh, bm, sem_layer, style, ao_map, per_face_jitter)

    # Set custom properties (exported as glTF node extras)
    obj["id"] = bid
    obj["parts"] = list(building.get("parts") or [])
    obj["anchor"] = list(anchor)
    obj["source"] = source_attribution(manifest)
    obj["pipeline"] = f"worldsandbox-blender-v{PIPELINE_VERSION}"
    obj["style_wall"] = style["wall_hex"]
    obj["style_roof"] = style["roof_hex"]

    # Export single-building GLB
    glb_path = out_dir / "near" / f"{bid}.glb"
    export_glb(obj, glb_path)
    glb_bytes = glb_path.stat().st_size

    # Extract district-space batched buffers
    pos_bytes, col_bytes, sem_bytes, out_tris = extract_batch_buffers(
        mesh, bm, sem_layer, anchor, style, ao_map, per_face_jitter
    )
    bm.free()

    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    record = {
        "id": bid,
        "parts": list(building.get("parts") or []),
        "anchor": list(anchor),
        "year": building.get("year"),
        "area": building.get("area"),
        "status": status,
        "fallback_reason": fallback_reason,
        "source": source_attribution(manifest),
        "style": {
            "wall": style["wall_hex"],
            "roof": style["roof_hex"],
            "has_shopfront": style["has_shopfront"],
            "has_shutters": style["has_shutters"],
        },
        "orig_tris": orig_tris,
        "out_tris": out_tris,
        "dropped_degenerate": dropped_deg,
        "glb_path": f"near/{bid}.glb",
        "glb_bytes": glb_bytes,
        "vert_count": out_tris * 3,
        "facade": facade_stats,
        "roof": roof_stats,
        "elapsed_ms": round(elapsed_ms, 2),
    }
    return record, pos_bytes, col_bytes, sem_bytes


def main():
    args = parse_args()
    pack_dir = pathlib.Path(args.pack).resolve()
    out_dir = pathlib.Path(args.out).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "near").mkdir(parents=True, exist_ok=True)

    t_start = time.perf_counter()
    manifest, buildings, surface = load_pack(pack_dir)
    input_hash = hashlib.sha256(
        (file_sha256(pack_dir / "manifest.json") + file_sha256(pack_dir / "2.2.bin")).encode("utf-8")
    ).hexdigest()

    # Filter target buildings
    if args.ids:
        wanted = {s.strip() for s in args.ids.split(",") if s.strip()}
        targets = [b for b in buildings if b["id"] in wanted]
    else:
        targets = list(buildings)
    if args.limit > 0:
        targets = targets[: args.limit]

    clearance_query = WallClearanceQuery(buildings, surface) if args.mode == "refine" else None

    print(f"[worldsandbox] mode={args.mode} seed={args.seed} targets={len(targets)}/{len(buildings)}")
    print(f"[worldsandbox] pack={pack_dir} -> out={out_dir}")

    records = []
    all_pos = bytearray()
    all_col = bytearray()
    all_sem = bytearray()
    vert_offset = 0

    for idx, b in enumerate(targets, 1):
        bid = b["id"]
        try:
            rec, pb, cb, sb = process_one(b, manifest, clearance_query, args, out_dir)
            rec["vert_offset"] = vert_offset
            vert_offset += rec["vert_count"]
            all_pos.extend(pb)
            all_col.extend(cb)
            all_sem.extend(sb)
            records.append(rec)
            print(
                f"  [{idx:3d}/{len(targets):3d}] {bid}  {rec['status']:11s} "
                f"{rec['orig_tris']:4d}->{rec['out_tris']:4d} tris  "
                f"win={rec['facade'].get('windows_added',0):2d} "
                f"door={rec['facade'].get('doors_added',0)} "
                f"ch={rec['roof'].get('chimneys_added',0)} "
                f"{rec['glb_bytes']//1024:3d} KB  {rec['elapsed_ms']:6.1f} ms"
            )
        except Exception as exc:
            # Catastrophic fallback: emit raw original geometry with flat style colors
            traceback.print_exc()
            records.append({
                "id": bid,
                "status": "failed",
                "error": str(exc),
                "orig_tris": len(b["pts_22"]) // 9,
                "out_tris": 0,
                "vert_count": 0,
                "vert_offset": vert_offset,
                "glb_bytes": 0,
            })

    # Write combined batched binary for single-draw-call Three.js loading
    pos_path = out_dir / "processed_pos.bin"
    col_path = out_dir / "processed_col.bin"
    sem_path = out_dir / "processed_sem.bin"
    pos_path.write_bytes(all_pos)
    col_path.write_bytes(all_col)
    sem_path.write_bytes(all_sem)

    total_elapsed = time.perf_counter() - t_start
    total_orig_tris = sum(r.get("orig_tris", 0) for r in records)
    total_out_tris = sum(r.get("out_tris", 0) for r in records)
    total_glb_bytes = sum(r.get("glb_bytes", 0) for r in records)
    counts_status = {}
    for r in records:
        counts_status[r["status"]] = counts_status.get(r["status"], 0) + 1

    processed_manifest = {
        "pack": manifest.get("pack"),
        "pipeline_version": PIPELINE_VERSION,
        "blender_version": bpy.app.version_string,
        "mode": args.mode,
        "seed": args.seed,
        "input_sha256": input_hash,
        "building_count": len(records),
        "total_orig_tris": total_orig_tris,
        "total_out_tris": total_out_tris,
        "total_verts": vert_offset,
        "files": {
            "pos": "processed_pos.bin",
            "col": "processed_col.bin",
            "sem": "processed_sem.bin",
        },
        "buildings": [
            {
                "id": r["id"],
                "status": r["status"],
                "vert_offset": r.get("vert_offset", 0),
                "vert_count": r.get("vert_count", 0),
                "wall": (r.get("style") or {}).get("wall"),
                "roof": (r.get("style") or {}).get("roof"),
                "glb": r.get("glb_path"),
            }
            for r in records
        ],
    }
    (out_dir / "processed_manifest.json").write_text(
        json.dumps(processed_manifest, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    report = {
        "pack": manifest.get("pack"),
        "pipeline_version": PIPELINE_VERSION,
        "blender_version": bpy.app.version_string,
        "mode": args.mode,
        "seed": args.seed,
        "input_sha256": input_hash,
        "total_buildings": len(records),
        "status_counts": counts_status,
        "total_orig_tris": total_orig_tris,
        "total_out_tris": total_out_tris,
        "tri_ratio": round(total_out_tris / max(1, total_orig_tris), 3),
        "total_glb_bytes": total_glb_bytes,
        "batch_pos_bytes": len(all_pos),
        "batch_col_bytes": len(all_col),
        "batch_sem_bytes": len(all_sem),
        "total_elapsed_s": round(total_elapsed, 2),
        "totals": {
            "windows_added": sum(r.get("facade", {}).get("windows_added", 0) for r in records),
            "doors_added": sum(r.get("facade", {}).get("doors_added", 0) for r in records),
            "plinths_added": sum(r.get("facade", {}).get("plinths_added", 0) for r in records),
            "cornices_added": sum(r.get("facade", {}).get("cornices_added", 0) for r in records),
            "ridges_added": sum(r.get("roof", {}).get("ridges_added", 0) for r in records),
            "chimneys_added": sum(r.get("roof", {}).get("chimneys_added", 0) for r in records),
            "skylights_added": sum(r.get("roof", {}).get("skylights_added", 0) for r in records),
            "panels_skipped_shared": sum(r.get("facade", {}).get("panels_skipped_shared", 0) for r in records),
        },
        "buildings": records,
    }
    (out_dir / "report.json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"[worldsandbox] DONE in {total_elapsed:.2f}s | status={counts_status} | tris={total_orig_tris}->{total_out_tris} ({report['tri_ratio']}x)")


if __name__ == "__main__":
    main()
