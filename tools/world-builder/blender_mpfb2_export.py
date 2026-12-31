"""
Headless Blender 5.2 + MPFB2 Parametric Low-Poly Avatar Exporter for WorldSandbox.
Generates apps/web/public/models/humans/mpfb_avatar.glb with:
  - Stylized low-poly MPFB2 body (~4k tris)
  - 14 real MakeHuman/MPFB2 glTF Morph Targets (Shape Keys) for live body & face sculpting
  - Modular skinned hairstyles, tops, bottoms, shoes, and accessories (all morph-synced!)
  - Exact Mixamo T-pose skeleton compatibility with mixamo_anims.glb
"""

import json
import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector, Matrix, Quaternion, Euler

from bl_ext.user_default.mpfb.entities.objectproperties import HumanObjectProperties
from bl_ext.user_default.mpfb.services import (
    HumanService,
    LocationService,
    RigService,
    TargetService,
)

PROJECT_ROOT = r"C:\Users\JasonJin06\Desktop\WorldSandbox"
REF_MIXAMO_GLB = os.path.join(PROJECT_ROOT, "apps", "web", "public", "models", "humans", "man_casual.glb")
OUT_GLB = os.path.join(PROJECT_ROOT, "apps", "web", "public", "models", "humans", "mpfb_avatar.glb")


def make_mat(name, rgba, roughness=0.78, metallic=0.0):
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
    return mat


def find_target_file(rel_candidates):
    tdir = LocationService.get_mpfb_data("targets")
    for rel in rel_candidates:
        p = os.path.join(tdir, rel.replace("/", os.sep))
        if os.path.exists(p):
            return p
    return None


def apply_tpose_to_rig(rig):
    pose_path = LocationService.get_mpfb_data("poses/mixamo_unity_fk/t-pose.json")
    with open(pose_path, "r", encoding="utf-8") as f:
        pose_data = json.load(f)

    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="POSE")
    bone_rots = pose_data.get("bone_rotations", {})
    for bname, rot in bone_rots.items():
        pb = rig.pose.bones.get(bname)
        if not pb:
            continue
        if isinstance(rot, list) and len(rot) == 3:
            pb.rotation_mode = "XYZ"
            pb.rotation_euler = Euler((rot[0], rot[1], rot[2]), "XYZ")
        elif isinstance(rot, list) and len(rot) == 4:
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = Quaternion((rot[0], rot[1], rot[2], rot[3]))
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.view_layer.update()


def eval_mesh_world_coords(obj):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_obj = obj.evaluated_get(depsgraph)
    mesh = eval_obj.to_mesh()
    mw = eval_obj.matrix_world
    coords = [mw @ v.co for v in mesh.vertices]
    eval_obj.to_mesh_clear()
    return coords


def build_reference_body_from_mpfb():
    """
    Create neutral MPFB2 human, rig with mixamo_unity, put into T-pose,
    and evaluate Basis + 14 MPFB2 morph targets in T-pose world space.
    """
    base_macro = {
        "gender": 0.5,
        "age": 0.5,
        "muscle": 0.5,
        "weight": 0.5,
        "proportions": 0.5,
        "height": 0.5,
        "cupsize": 0.5,
        "firmness": 0.5,
        "race": {"asian": 0.5, "caucasian": 0.35, "african": 0.15},
    }
    basemesh = HumanService.create_human(
        mask_helpers=True,
        detailed_helpers=False,
        extra_vertex_groups=True,
        # Ground only after posing: MPFB bakes this offset into mesh vertices
        # but the Mixamo rig still pivots around the ungrounded joints.
        feet_on_ground=False,
        scale=0.1,
        macro_detail_dict=base_macro,
    )
    rig = HumanService.add_builtin_rig(basemesh, "mixamo_unity", import_weights=True)
    apply_tpose_to_rig(rig)

    # Create a clean evaluated T-pose Basis mesh (with Hide helpers mask applied)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_obj = basemesh.evaluated_get(depsgraph)
    basis_mesh_data = bpy.data.meshes.new_from_object(eval_obj, depsgraph=depsgraph)
    ref_obj = bpy.data.objects.new("mpfb_ref_high", basis_mesh_data)
    bpy.context.collection.objects.link(ref_obj)
    ref_obj.matrix_world = eval_obj.matrix_world.copy()

    # Copy vertex groups (with Mixamo colon stripped and breast/buttock merged)
    bone_remap = {
        "mixamorig:LeftBreast": "mixamorigSpine2",
        "mixamorig:RightBreast": "mixamorigSpine2",
        "mixamorig:LeftButtock": "mixamorigHips",
        "mixamorig:RightButtock": "mixamorigHips",
        "mixamorig:Root": "mixamorigHips",
    }
    # Map evaluated vertex indices back to original vertex groups via same order when mask applied
    # Since evaluated_get(depsgraph) preserves vertex group indices on mesh vertices:
    orig_vg_names = [vg.name for vg in basemesh.vertex_groups]
    vg_map = {}
    for orig_idx, orig_name in enumerate(orig_vg_names):
        if not orig_name.startswith("mixamorig:"):
            continue
        mapped = bone_remap.get(orig_name, orig_name.replace(":", ""))
        if mapped not in vg_map:
            vg_map[mapped] = ref_obj.vertex_groups.new(name=mapped)
    for v_idx, v in enumerate(basis_mesh_data.vertices):
        accum = {}
        for g in v.groups:
            if g.group < len(orig_vg_names):
                oname = orig_vg_names[g.group]
                if not oname.startswith("mixamorig:"):
                    continue
                mapped = bone_remap.get(oname, oname.replace(":", ""))
                accum[mapped] = accum.get(mapped, 0.0) + g.weight
        for mname, w in accum.items():
            if w > 0.001:
                vg_map[mname].add([v_idx], min(1.0, w), "REPLACE")

    # Add Basis shape key on ref_obj
    ref_obj.shape_key_add(name="Basis", from_mix=False)
    basis_count = len(ref_obj.data.vertices)

    def record_morph(morph_name):
        coords = eval_mesh_world_coords(basemesh)
        if len(coords) != basis_count:
            print(f"[WARN] Vertex count mismatch for {morph_name}: {len(coords)} vs {basis_count}")
            return
        sk = ref_obj.shape_key_add(name=morph_name, from_mix=False)
        inv_mw = ref_obj.matrix_world.inverted()
        for i, co in enumerate(coords):
            sk.data[i].co = inv_mw @ co

    # 1) Macro morphs (gender, weight, muscle)
    macro_morphs = [
        ("female", {**base_macro, "gender": 0.0, "cupsize": 0.56}),
        ("male", {**base_macro, "gender": 1.0, "cupsize": 0.5}),
        ("weight_plus", {**base_macro, "weight": 0.92}),
        ("weight_minus", {**base_macro, "weight": 0.10}),
        ("muscle_plus", {**base_macro, "muscle": 0.95}),
    ]
    def apply_macro(values):
        # The second reapply_macro_details argument is a removal flag, not values.
        for key, value in values.items():
            if key != "race":
                HumanObjectProperties.set_value(key, value, entity_reference=basemesh)
        TargetService.reapply_macro_details(basemesh)

    for mname, mdict in macro_morphs:
        apply_macro(mdict)
        bpy.context.view_layer.update()
        record_morph(mname)

    # Reset back to neutral macro
    apply_macro(base_macro)
    bpy.context.view_layer.update()

    # 2) Fine anatomical detail morphs (.target.gz)
    detail_morphs = [
        ("shoulder_wide", [["torso/measure-shoulder-dist-incr.target.gz"]]),
        ("waist_slim", [["torso/measure-waist-circ-decr.target.gz"]]),
        ("hips_wide", [["torso/measure-hips-circ-incr.target.gz"]]),
        ("head_large", [["head/head-scale-horiz-incr.target.gz"], ["head/head-scale-vert-incr.target.gz"]]),
        ("face_round", [["head/head-round.target.gz"]]),
        ("jaw_wide", [["chin/chin-width-incr.target.gz"], ["chin/chin-jaw-drop-incr.target.gz"]]),
        ("nose_large", [["nose/nose-flaring-incr.target.gz"], ["nose/nose-hump-incr.target.gz"]]),
        ("eyes_large", [["eyes/l-eye-scale-incr.target.gz"], ["eyes/r-eye-scale-incr.target.gz"]]),
        ("mouth_smile", [["mouth/mouth-angles-up.target.gz"]]),
    ]
    for mname, target_groups in detail_morphs:
        loaded_keys = []
        for candidates in target_groups:
            tpath = find_target_file(candidates)
            if tpath:
                sk_name = f"_tmp_{mname}_{len(loaded_keys)}"
                TargetService.load_target(basemesh, tpath, weight=1.0, name=sk_name)
                loaded_keys.append(sk_name)
        if loaded_keys:
            bpy.context.view_layer.update()
            record_morph(mname)
            for sk_name in loaded_keys:
                kb = basemesh.data.shape_keys.key_blocks.get(sk_name)
                if kb:
                    basemesh.shape_key_remove(kb)
            bpy.context.view_layer.update()
        else:
            print(f"[INFO] Skipped missing target for {mname}")

    # Keep posed landmarks in mesh coordinates for fitting to the animation rig.
    arm_points = {}
    for part in ("Arm", "ForeArm", "Hand", "HandIndex1"):
        bone = rig.pose.bones["mixamorig:Left" + part]
        arm_points[part] = ref_obj.matrix_world.inverted() @ rig.matrix_world @ bone.head

    # Clean up temporary MPFB high-res & rig
    bpy.data.objects.remove(basemesh, do_unlink=True)
    bpy.data.objects.remove(rig, do_unlink=True)

    return ref_obj, arm_points


from mathutils.kdtree import KDTree


def transfer_morphs_kdtree(src_obj, dst_obj, morph_names=None, k=6):
    """
    Smoothly transfers shape keys from src_obj to dst_obj using inverse-distance
    weighted K-nearest-neighbor interpolation in world space. Works cleanly on
    both closed body meshes and open/solidified modular garments & hair!
    """
    if not src_obj.data.shape_keys:
        return
    src_basis = src_obj.data.shape_keys.key_blocks[0]
    src_mw = src_obj.matrix_world
    dst_mw = dst_obj.matrix_world
    dst_inv = dst_mw.inverted()

    n_src = len(src_obj.data.vertices)
    kd = KDTree(n_src)
    src_basis_w = [src_mw @ src_basis.data[i].co for i in range(n_src)]
    for i, co in enumerate(src_basis_w):
        kd.insert(co, i)
    kd.balance()

    # Precompute neighbor weights for every dst vertex
    dst_verts = dst_obj.data.vertices
    neighbors = []
    for v in dst_verts:
        wco = dst_mw @ v.co
        found = kd.find_n(wco, k)
        wsum = 0.0
        pairs = []
        for _co, idx, dist in found:
            w = 1.0 / (dist + 0.002) ** 2
            pairs.append((idx, w))
            wsum += w
        neighbors.append([(idx, w / wsum) for idx, w in pairs])

    if not dst_obj.data.shape_keys:
        dst_obj.shape_key_add(name="Basis", from_mix=False)

    keys = src_obj.data.shape_keys.key_blocks[1:]
    for kb in keys:
        if morph_names is not None and kb.name not in morph_names:
            continue
        # Compute world-space deltas on src
        deltas = [(src_mw @ kb.data[i].co) - src_basis_w[i] for i in range(n_src)]
        dsk = dst_obj.shape_key_add(name=kb.name, from_mix=False)
        for vi, v in enumerate(dst_verts):
            wco = dst_mw @ v.co
            acc = Vector((0.0, 0.0, 0.0))
            for idx, w in neighbors[vi]:
                acc += deltas[idx] * w
            dsk.data[vi].co = dst_inv @ (wco + acc)


def transfer_weights_from(src_obj, dst_obj):
    dst_obj.vertex_groups.clear()
    for vg in src_obj.vertex_groups:
        dst_obj.vertex_groups.new(name=vg.name)
    mod = dst_obj.modifiers.new(name="WeightTransfer", type="DATA_TRANSFER")
    mod.object = src_obj
    mod.use_vert_data = True
    mod.data_types_verts = {"VGROUP_WEIGHTS"}
    mod.vert_mapping = "POLYINTERP_NEAREST"
    bpy.context.view_layer.objects.active = dst_obj
    bpy.ops.object.modifier_apply(modifier=mod.name)


def assign_single_bone_weight(obj, bone_name):
    obj.vertex_groups.clear()
    vg = obj.vertex_groups.new(name=bone_name)
    vg.add(list(range(len(obj.data.vertices))), 1.0, "REPLACE")


def extract_body_shell(body_obj, name, predicate, inflate=0.012, solidify=0.004, mat=None):
    """
    Extracts faces from body_obj whose world-space centers satisfy predicate(v),
    inflates slightly along normals, and optionally solidifies for crisp garment depth.
    """
    bm = bmesh.new()
    bm.from_mesh(body_obj.data)
    mw = body_obj.matrix_world
    bm.faces.ensure_lookup_table()
    to_delete = [f for f in bm.faces if not predicate(mw @ f.calc_center_median())]
    bmesh.ops.delete(bm, geom=to_delete, context="FACES")
    # Remove loose verts/edges
    loose_v = [v for v in bm.verts if not v.link_faces]
    if loose_v:
        bmesh.ops.delete(bm, geom=loose_v, context="VERTS")
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * inflate

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.matrix_world = body_obj.matrix_world.copy()
    if mat:
        obj.data.materials.append(mat)
    if solidify > 0.0:
        mod = obj.modifiers.new(name="Solidify", type="SOLIDIFY")
        mod.thickness = solidify
        mod.offset = 1.0
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return obj


def make_bmesh_obj(name, build_fn, mat=None):
    bm = bmesh.new()
    build_fn(bm)
    bm.normal_update()
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    return obj


def set_flat_or_smooth(obj, smooth=True):
    for p in obj.data.polygons:
        p.use_smooth = smooth


def create_modular_assets(low_body, ref_high, mats, head_z, neck_z, hip_z, knee_z, ankle_z):
    """
    Creates stylized low-poly eyes, eyebrows, 6 hairstyles, 4 tops, 4 bottoms,
    3 shoes, and 3 accessories aligned to low_body's world bounds.
    """
    created = []
    # Find head center & front Y from head vertices
    mw = low_body.matrix_world
    head_verts = [mw @ v.co for v in low_body.data.vertices if (mw @ v.co).z >= neck_z + 0.04]
    hc_x = sum(v.x for v in head_verts) / max(1, len(head_verts))
    hc_y = sum(v.y for v in head_verts) / max(1, len(head_verts))
    head_top = max(v.z for v in head_verts)
    head_front_y = min(v.y for v in head_verts)  # facing -Y
    eye_z = neck_z + (head_top - neck_z) * 0.58
    eye_y = head_front_y + 0.024

    # --- 1) Stylized Eyes (always visible) ---
    def build_eyes(bm):
        for sign in (-1.0, 1.0):
            # Sclera
            res = bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=8, radius=0.0155)
            bmesh.ops.translate(bm, verts=res["verts"], vec=Vector((hc_x + sign * 0.032, eye_y, eye_z)))
            for f in bm.faces:
                if all(v in res["verts"] for v in f.verts):
                    f.material_index = 0
            # Iris
            res2 = bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=0.0095)
            bmesh.ops.scale(bm, verts=res2["verts"], vec=Vector((1.0, 0.55, 1.0)))
            bmesh.ops.translate(bm, verts=res2["verts"], vec=Vector((hc_x + sign * 0.032, eye_y - 0.0115, eye_z)))
            for f in bm.faces:
                if all(v in res2["verts"] for v in f.verts):
                    f.material_index = 1

    eyes_obj = make_bmesh_obj("mpfb_eyes", build_eyes)
    eyes_obj.data.materials.append(mats["eye_white"])
    eyes_obj.data.materials.append(mats["eye_iris"])
    set_flat_or_smooth(eyes_obj, True)
    assign_single_bone_weight(eyes_obj, "mixamorigHead")
    created.append((eyes_obj, ["head_large", "face_round", "eyes_large"]))

    # --- 2) Stylized Eyebrows (always visible, browStyle can also tweak/tint) ---
    def build_brows(bm):
        for sign in (-1.0, 1.0):
            res = bmesh.ops.create_cube(bm, size=1.0)
            bmesh.ops.scale(bm, verts=res["verts"], vec=Vector((0.038, 0.012, 0.008)))
            bmesh.ops.rotate(bm, verts=res["verts"], cent=Vector((0, 0, 0)), matrix=Euler((0, sign * 0.08, 0)).to_matrix())
            bmesh.ops.translate(bm, verts=res["verts"], vec=Vector((hc_x + sign * 0.033, eye_y - 0.012, eye_z + 0.026)))

    brows_obj = make_bmesh_obj("mpfb_brows", build_brows, mats["eyebrows"])
    set_flat_or_smooth(brows_obj, False)
    assign_single_bone_weight(brows_obj, "mixamorigHead")
    created.append((brows_obj, ["head_large", "face_round"]))

    # --- 3) Modular Hairstyles (6 styles) ---
    def is_scalp(v):
        return v.z > eye_z + 0.015 and (v.y > head_front_y + 0.035 or v.z > eye_z + 0.055)

    # hair_buzz: tight scalp cap
    hair_buzz = extract_body_shell(low_body, "hair_buzz", is_scalp, inflate=0.009, solidify=0.004, mat=mats["hair"])
    set_flat_or_smooth(hair_buzz, False)
    assign_single_bone_weight(hair_buzz, "mixamorigHead")
    created.append((hair_buzz, ["head_large", "face_round", "female", "male"]))

    # hair_short: sculpted layered short hair with fringe
    hair_short = extract_body_shell(
        low_body,
        "hair_short",
        lambda v: v.z > eye_z + 0.002 and (v.y > head_front_y + 0.028 or v.z > eye_z + 0.042),
        inflate=0.022,
        solidify=0.008,
        mat=mats["hair"],
    )
    # Add stylized front swoop & crown volume
    bm = bmesh.new()
    bm.from_mesh(hair_short.data)
    res = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.095)
    bmesh.ops.scale(bm, verts=res["verts"], vec=Vector((1.05, 1.12, 0.72)))
    bmesh.ops.translate(bm, verts=res["verts"], vec=Vector((hc_x, hc_y - 0.015, head_top - 0.042)))
    bm.to_mesh(hair_short.data)
    bm.free()
    set_flat_or_smooth(hair_short, False)
    assign_single_bone_weight(hair_short, "mixamorigHead")
    created.append((hair_short, ["head_large", "face_round", "female", "male"]))

    # hair_bob: chin-length sleek bob
    hair_bob = extract_body_shell(
        low_body,
        "hair_bob",
        lambda v: v.z > eye_z + 0.005 and (v.y > head_front_y + 0.025 or v.z > eye_z + 0.04),
        inflate=0.024,
        solidify=0.008,
        mat=mats["hair"],
    )
    bm = bmesh.new()
    bm.from_mesh(hair_bob.data)
    # Side curtains & back curtain down to chin/neck
    for sign in (-1.0, 1.0):
        r = bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, verts=r["verts"], vec=Vector((0.045, 0.145, 0.19)))
        bmesh.ops.translate(bm, verts=r["verts"], vec=Vector((hc_x + sign * 0.092, hc_y + 0.018, eye_z - 0.028)))
    rb = bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, verts=rb["verts"], vec=Vector((0.21, 0.075, 0.21)))
    bmesh.ops.translate(bm, verts=rb["verts"], vec=Vector((hc_x, hc_y + 0.088, eye_z - 0.02)))
    bm.to_mesh(hair_bob.data)
    bm.free()
    set_flat_or_smooth(hair_bob, False)
    assign_single_bone_weight(hair_bob, "mixamorigHead")
    created.append((hair_bob, ["head_large", "face_round", "female", "male"]))

    # hair_long: shoulder-length flowing long hair
    hair_long = extract_body_shell(
        low_body,
        "hair_long",
        lambda v: v.z > eye_z + 0.005 and (v.y > head_front_y + 0.025 or v.z > eye_z + 0.04),
        inflate=0.024,
        solidify=0.008,
        mat=mats["hair"],
    )
    bm = bmesh.new()
    bm.from_mesh(hair_long.data)
    for sign in (-1.0, 1.0):
        r = bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=0.048, radius2=0.036, depth=0.34)
        bmesh.ops.translate(bm, verts=r["verts"], vec=Vector((hc_x + sign * 0.096, hc_y + 0.025, eye_z - 0.105)))
    rb = bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=0.115, radius2=0.095, depth=0.38)
    bmesh.ops.scale(bm, verts=rb["verts"], vec=Vector((1.05, 0.52, 1.0)))
    bmesh.ops.translate(bm, verts=rb["verts"], vec=Vector((hc_x, hc_y + 0.095, eye_z - 0.11)))
    bm.to_mesh(hair_long.data)
    bm.free()
    set_flat_or_smooth(hair_long, False)
    transfer_weights_from(ref_high, hair_long)
    created.append((hair_long, ["head_large", "face_round", "female", "male", "shoulder_wide"]))

    # hair_ponytail: sleek scalp + high ponytail
    hair_pony = extract_body_shell(low_body, "hair_ponytail", is_scalp, inflate=0.018, solidify=0.006, mat=mats["hair"])
    bm = bmesh.new()
    bm.from_mesh(hair_pony.data)
    # Pony tie + tail
    rt = bmesh.ops.create_cone(bm, cap_ends=True, segments=9, radius1=0.028, radius2=0.056, depth=0.26)
    bmesh.ops.rotate(bm, verts=rt["verts"], cent=Vector((0, 0, 0)), matrix=Euler((0.35, 0, 0)).to_matrix())
    bmesh.ops.translate(bm, verts=rt["verts"], vec=Vector((hc_x, hc_y + 0.155, eye_z - 0.01)))
    bm.to_mesh(hair_pony.data)
    bm.free()
    set_flat_or_smooth(hair_pony, False)
    assign_single_bone_weight(hair_pony, "mixamorigHead")
    created.append((hair_pony, ["head_large", "face_round", "female", "male"]))

    # hair_curly: voluminous stylized curls
    hair_curly = extract_body_shell(low_body, "hair_curly", is_scalp, inflate=0.024, solidify=0.006, mat=mats["hair"])
    bm = bmesh.new()
    bm.from_mesh(hair_curly.data)
    curl_offsets = [
        (0.0, -0.02, 0.075, 0.068),
        (-0.07, -0.01, 0.055, 0.058),
        (0.07, -0.01, 0.055, 0.058),
        (-0.09, 0.04, 0.02, 0.055),
        (0.09, 0.04, 0.02, 0.055),
        (0.0, 0.07, 0.04, 0.068),
        (-0.06, 0.08, -0.01, 0.052),
        (0.06, 0.08, -0.01, 0.052),
    ]
    for ox, oy, oz, rad in curl_offsets:
        rc = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=rad)
        bmesh.ops.translate(bm, verts=rc["verts"], vec=Vector((hc_x + ox, hc_y + oy, eye_z + oz)))
    bm.to_mesh(hair_curly.data)
    bm.free()
    set_flat_or_smooth(hair_curly, False)
    assign_single_bone_weight(hair_curly, "mixamorigHead")
    created.append((hair_curly, ["head_large", "face_round", "female", "male"]))

    # --- 4) Modular Tops (4 styles) ---
    body_morphs = ["female", "male", "weight_plus", "weight_minus", "muscle_plus", "shoulder_wide", "waist_slim", "hips_wide"]

    def is_upper_garment(v, min_z, max_x):
        if v.z < min_z or abs(v.x) > max_x:
            return False
        # Exclude neck/head column above collarbone while keeping full raised T-pose shoulders/sleeves
        if abs(v.x) < 0.088 and v.z > neck_z - 0.015:
            return False
        if v.z > neck_z + 0.09:
            return False
        return True

    # top_tee: crew-neck short-sleeve T-shirt
    top_tee = extract_body_shell(
        low_body,
        "top_tee",
        lambda v: is_upper_garment(v, hip_z - 0.04, 0.34),
        inflate=0.015,
        solidify=0.005,
        mat=mats["top_main"],
    )
    set_flat_or_smooth(top_tee, True)
    transfer_weights_from(ref_high, top_tee)
    created.append((top_tee, body_morphs))

    # top_hoodie: relaxed long-sleeve hoodie with hood & kangaroo pocket
    top_hoodie = extract_body_shell(
        low_body,
        "top_hoodie",
        lambda v: is_upper_garment(v, hip_z - 0.06, 0.65),
        inflate=0.022,
        solidify=0.006,
        mat=mats["top_main"],
    )
    bm = bmesh.new()
    bm.from_mesh(top_hoodie.data)
    # Hood resting behind neck
    rh = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.095)
    bmesh.ops.scale(bm, verts=rh["verts"], vec=Vector((1.25, 0.85, 0.65)))
    bmesh.ops.translate(bm, verts=rh["verts"], vec=Vector((hc_x, hc_y + 0.085, neck_z - 0.035)))
    # Front pocket
    rp = bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, verts=rp["verts"], vec=Vector((0.22, 0.04, 0.11)))
    bmesh.ops.translate(bm, verts=rp["verts"], vec=Vector((hc_x, hc_y - 0.135, hip_z + 0.05)))
    bm.to_mesh(top_hoodie.data)
    bm.free()
    set_flat_or_smooth(top_hoodie, True)
    transfer_weights_from(ref_high, top_hoodie)
    created.append((top_hoodie, body_morphs))

    # top_jacket: street jacket (long sleeves, crisp silhouette)
    top_jacket = extract_body_shell(
        low_body,
        "top_jacket",
        lambda v: is_upper_garment(v, hip_z - 0.07, 0.65),
        inflate=0.026,
        solidify=0.007,
        mat=mats["top_main"],
    )
    set_flat_or_smooth(top_jacket, False)
    transfer_weights_from(ref_high, top_jacket)
    created.append((top_jacket, body_morphs))

    # top_shirt: tailored long-sleeve shirt / blazer
    top_shirt = extract_body_shell(
        low_body,
        "top_shirt",
        lambda v: is_upper_garment(v, hip_z - 0.08, 0.64),
        inflate=0.017,
        solidify=0.005,
        mat=mats["top_main"],
    )
    set_flat_or_smooth(top_shirt, True)
    transfer_weights_from(ref_high, top_shirt)
    created.append((top_shirt, body_morphs))

    # --- 5) Modular Bottoms (4 styles) ---
    # bottom_jeans: tapered full-length jeans
    bottom_jeans = extract_body_shell(
        low_body,
        "bottom_jeans",
        lambda v: ankle_z - 0.02 <= v.z <= hip_z + 0.03,
        inflate=0.016,
        solidify=0.005,
        mat=mats["bottom_main"],
    )
    set_flat_or_smooth(bottom_jeans, True)
    transfer_weights_from(ref_high, bottom_jeans)
    created.append((bottom_jeans, body_morphs))

    # bottom_trousers: relaxed wide-leg trousers
    bottom_trousers = extract_body_shell(
        low_body,
        "bottom_trousers",
        lambda v: ankle_z - 0.025 <= v.z <= hip_z + 0.04,
        inflate=0.027,
        solidify=0.006,
        mat=mats["bottom_main"],
    )
    set_flat_or_smooth(bottom_trousers, False)
    transfer_weights_from(ref_high, bottom_trousers)
    created.append((bottom_trousers, body_morphs))

    # bottom_shorts: knee-length casual shorts
    bottom_shorts = extract_body_shell(
        low_body,
        "bottom_shorts",
        lambda v: knee_z + 0.04 <= v.z <= hip_z + 0.03,
        inflate=0.018,
        solidify=0.005,
        mat=mats["bottom_main"],
    )
    set_flat_or_smooth(bottom_shorts, True)
    transfer_weights_from(ref_high, bottom_shorts)
    created.append((bottom_shorts, body_morphs))

    # bottom_skirt: A-line midi skirt
    def build_skirt(bm):
        top_z = hip_z + 0.03
        bot_z = knee_z - 0.04
        res = bmesh.ops.create_cone(
            bm,
            cap_ends=False,
            segments=18,
            radius1=0.25,
            radius2=0.165,
            depth=top_z - bot_z,
        )
        bmesh.ops.scale(bm, verts=res["verts"], vec=Vector((1.05, 0.78, 1.0)))
        bmesh.ops.translate(bm, verts=res["verts"], vec=Vector((hc_x, hc_y, (top_z + bot_z) * 0.5)))

    bottom_skirt = make_bmesh_obj("bottom_skirt", build_skirt, mats["bottom_main"])
    mod_s = bottom_skirt.modifiers.new("Solidify", "SOLIDIFY")
    mod_s.thickness = 0.006
    bpy.context.view_layer.objects.active = bottom_skirt
    bpy.ops.object.modifier_apply(modifier=mod_s.name)
    set_flat_or_smooth(bottom_skirt, False)
    transfer_weights_from(ref_high, bottom_skirt)
    created.append((bottom_skirt, body_morphs))

    # --- 6) Modular Shoes (3 styles) ---
    shoes_sneakers = extract_body_shell(
        low_body,
        "shoes_sneakers",
        lambda v: v.z <= ankle_z + 0.01,
        inflate=0.015,
        solidify=0.006,
        mat=mats["shoes_main"],
    )
    set_flat_or_smooth(shoes_sneakers, False)
    transfer_weights_from(ref_high, shoes_sneakers)
    created.append((shoes_sneakers, ["weight_plus", "weight_minus"]))

    shoes_boots = extract_body_shell(
        low_body,
        "shoes_boots",
        lambda v: v.z <= ankle_z + 0.09,
        inflate=0.019,
        solidify=0.007,
        mat=mats["shoes_main"],
    )
    set_flat_or_smooth(shoes_boots, False)
    transfer_weights_from(ref_high, shoes_boots)
    created.append((shoes_boots, ["weight_plus", "weight_minus"]))

    shoes_loafers = extract_body_shell(
        low_body,
        "shoes_loafers",
        lambda v: v.z <= ankle_z - 0.015,
        inflate=0.011,
        solidify=0.005,
        mat=mats["shoes_main"],
    )
    set_flat_or_smooth(shoes_loafers, True)
    transfer_weights_from(ref_high, shoes_loafers)
    created.append((shoes_loafers, ["weight_plus", "weight_minus"]))

    # --- 7) Modular Accessories (3 styles) ---
    # acc_glasses: thin minimalist round frames
    def build_glasses(bm, filled=False):
        for sign in (-1.0, 1.0):
            cx = hc_x + sign * 0.034
            cy = eye_y - 0.022
            if filled:
                r = bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=0.022, radius2=0.022, depth=0.006)
                bmesh.ops.rotate(bm, verts=r["verts"], cent=Vector((0, 0, 0)), matrix=Euler((math.pi * 0.5, 0, 0)).to_matrix())
                bmesh.ops.translate(bm, verts=r["verts"], vec=Vector((cx, cy, eye_z)))
            else:
                # Ring made of 10 segments
                segs = 12
                rad = 0.022
                for i in range(segs):
                    a = (i / segs) * math.tau
                    nx = math.cos(a) * rad
                    nz = math.sin(a) * rad
                    r = bmesh.ops.create_cube(bm, size=1.0)
                    bmesh.ops.scale(bm, verts=r["verts"], vec=Vector((0.005, 0.005, 0.013)))
                    bmesh.ops.rotate(bm, verts=r["verts"], cent=Vector((0, 0, 0)), matrix=Euler((0, a, 0)).to_matrix())
                    bmesh.ops.translate(bm, verts=r["verts"], vec=Vector((cx + nx, cy, eye_z + nz)))
            # Temple arm
            rt = bmesh.ops.create_cube(bm, size=1.0)
            bmesh.ops.scale(bm, verts=rt["verts"], vec=Vector((0.004, 0.115, 0.004)))
            bmesh.ops.translate(bm, verts=rt["verts"], vec=Vector((hc_x + sign * 0.068, cy + 0.056, eye_z + 0.004)))
        # Bridge
        rb = bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, verts=rb["verts"], vec=Vector((0.026, 0.004, 0.004)))
        bmesh.ops.translate(bm, verts=rb["verts"], vec=Vector((hc_x, eye_y - 0.022, eye_z + 0.005)))

    acc_glasses = make_bmesh_obj("acc_glasses", lambda bm: build_glasses(bm, filled=False), mats["acc_main"])
    assign_single_bone_weight(acc_glasses, "mixamorigHead")
    created.append((acc_glasses, ["head_large", "face_round"]))

    acc_sunglasses = make_bmesh_obj("acc_sunglasses", lambda bm: build_glasses(bm, filled=True), mats["acc_dark"])
    assign_single_bone_weight(acc_sunglasses, "mixamorigHead")
    created.append((acc_sunglasses, ["head_large", "face_round"]))

    # acc_cap: baseball cap
    def build_cap(bm):
        r = bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=10, radius=0.108)
        bmesh.ops.delete(bm, geom=[v for v in r["verts"] if v.co.z < -0.01], context="VERTS")
        bmesh.ops.scale(bm, verts=[v for v in bm.verts], vec=Vector((1.02, 1.12, 0.92)))
        bmesh.ops.translate(bm, verts=[v for v in bm.verts], vec=Vector((hc_x, hc_y + 0.008, eye_z + 0.045)))
        # Visor brim facing -Y
        rv = bmesh.ops.create_cube(bm, size=1.0)
        bmesh.ops.scale(bm, verts=rv["verts"], vec=Vector((0.155, 0.095, 0.010)))
        bmesh.ops.rotate(bm, verts=rv["verts"], cent=Vector((0, 0, 0)), matrix=Euler((0.14, 0, 0)).to_matrix())
        bmesh.ops.translate(bm, verts=rv["verts"], vec=Vector((hc_x, head_front_y - 0.032, eye_z + 0.042)))

    acc_cap = make_bmesh_obj("acc_cap", build_cap, mats["acc_cap"])
    set_flat_or_smooth(acc_cap, False)
    assign_single_bone_weight(acc_cap, "mixamorigHead")
    created.append((acc_cap, ["head_large", "face_round"]))

    # Transfer matching morphs from ref_high to every modular asset
    for obj, mnames in created:
        # Macro targets move the entire head and feet, not just the torso.
        synced = set(mnames) | {"female", "male", "weight_plus", "weight_minus", "muscle_plus"}
        transfer_morphs_kdtree(ref_high, obj, morph_names=synced, k=6)

    return [obj for obj, _ in created]


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)

    # 1. Build neutral MPFB2 high-res T-pose reference with 14 MPFB2 shape keys
    ref_high, arm_points = build_reference_body_from_mpfb()

    # 2. Import exact Mixamo armature from man_casual.glb so mixamo_anims.glb matches 100%
    bpy.ops.import_scene.gltf(filepath=REF_MIXAMO_GLB)
    mixamo_arm = [o for o in bpy.data.objects if o.type == "ARMATURE"][0]
    for o in list(bpy.data.objects):
        if o != ref_high and o != mixamo_arm:
            bpy.data.objects.remove(o, do_unlink=True)

    # Measure Mixamo armature key heights in world space
    def bone_z(bname):
        b = mixamo_arm.data.bones.get(bname)
        return (mixamo_arm.matrix_world @ b.head_local).z if b else 0.0

    def bone_y(bname):
        b = mixamo_arm.data.bones.get(bname)
        return (mixamo_arm.matrix_world @ b.head_local).y if b else 0.0

    target_head_z = bone_z("mixamorigHead")
    target_hips_z = bone_z("mixamorigHips")
    target_hips_y = bone_y("mixamorigHips")

    # Measure MPFB ref_high bounds
    ref_coords = [ref_high.matrix_world @ v.co for v in ref_high.data.vertices]
    ref_min_z = min(v.z for v in ref_coords)
    ref_max_z = max(v.z for v in ref_coords)
    ref_h = ref_max_z - ref_min_z
    # Scale MPFB human so its height matches man_casual (~1.81m, hips ~0.98m)
    scale_f = (target_head_z + 0.21) / max(0.01, ref_h)
    ref_high.scale = (scale_f, scale_f, scale_f)
    ref_high.location.z = -ref_min_z * scale_f
    ref_high.location.y = target_hips_y + 0.028
    bpy.context.view_layer.update()

    # Procedural hair and clothing additions are authored in world space.
    # Bake the same transform into the Basis and every morph before extraction.
    # Match elbow and wrist pivots, otherwise animated fingers orbit the wrist.
    # Use Basis coordinates for every key so morph deltas remain continuous.
    offsets = [(0.12, Vector((0, 0, 0)))]
    for part, point in arm_points.items():
        src = ref_high.matrix_world @ point
        dst = mixamo_arm.matrix_world @ mixamo_arm.data.bones["mixamorigLeft" + part].head_local
        offsets.append((src.x, dst - src))
    ref_high.data.transform(ref_high.matrix_world, shape_keys=True)
    keys = ref_high.data.shape_keys.key_blocks
    for i, vertex in enumerate(ref_high.data.vertices):
        x, _, z = vertex.co
        if z < target_hips_z + 0.2 or abs(x) <= offsets[0][0]:
            continue
        delta = offsets[-1][1].copy()
        for (a, u), (b, v) in zip(offsets, offsets[1:]):
            if abs(x) <= b:
                delta = u.lerp(v, (abs(x) - a) / (b - a))
                break
        if x < 0:
            delta.x *= -1
        vertex.co += delta
        for key in keys:
            key.data[i].co += delta
    ref_high.matrix_world = Matrix.Identity(4)
    bpy.context.view_layer.update()
    if ref_high.dimensions.x < 0.85 * ref_high.dimensions.z:
        raise ValueError("MPFB T-pose arm span too short; check rig/mesh origins")

    # 3. Create symmetric low-poly body from ref_high Basis
    low_mesh = ref_high.data.copy()
    low_body = bpy.data.objects.new("mpfb_body", low_mesh)
    bpy.context.collection.objects.link(low_body)
    low_body.matrix_world = ref_high.matrix_world.copy()
    # Clear shape keys on low_body before decimating
    low_body.shape_key_clear()
    bpy.context.view_layer.objects.active = low_body
    dec = low_body.modifiers.new("Decimate", "DECIMATE")
    dec.decimate_type = "COLLAPSE"
    dec.ratio = 0.20
    dec.use_symmetry = True
    dec.symmetry_axis = "X"
    bpy.ops.object.modifier_apply(modifier=dec.name)

    # Materials
    mats = {
        "skin": make_mat("skin", (0.88, 0.72, 0.60, 1.0), roughness=0.72),
        "eye_white": make_mat("eye_white", (0.96, 0.96, 0.97, 1.0), roughness=0.25),
        "eye_iris": make_mat("eye_iris", (0.22, 0.16, 0.12, 1.0), roughness=0.20),
        "eyebrows": make_mat("eyebrows", (0.16, 0.13, 0.11, 1.0), roughness=0.85),
        "hair": make_mat("hair", (0.16, 0.13, 0.11, 1.0), roughness=0.78),
        "top_main": make_mat("top_main", (0.24, 0.34, 0.45, 1.0), roughness=0.82),
        "bottom_main": make_mat("bottom_main", (0.18, 0.22, 0.28, 1.0), roughness=0.84),
        "shoes_main": make_mat("shoes_main", (0.90, 0.90, 0.89, 1.0), roughness=0.68),
        "acc_main": make_mat("acc_main", (0.15, 0.15, 0.16, 1.0), roughness=0.35, metallic=0.55),
        "acc_dark": make_mat("acc_dark", (0.06, 0.06, 0.08, 1.0), roughness=0.18, metallic=0.35),
        "acc_cap": make_mat("acc_cap", (0.20, 0.25, 0.32, 1.0), roughness=0.85),
    }

    low_body.data.materials.clear()
    low_body.data.materials.append(mats["skin"])
    set_flat_or_smooth(low_body, True)

    # Transfer weights and all 14 MPFB2 morphs to low_body
    transfer_weights_from(ref_high, low_body)
    transfer_morphs_kdtree(ref_high, low_body, k=6)

    # 4. Build modular eyes, brows, 6 hairstyles, 4 tops, 4 bottoms, 3 shoes, 3 accessories
    neck_z = bone_z("mixamorigNeck")
    hip_z = target_hips_z
    knee_z = bone_z("mixamorigLeftLeg")
    ankle_z = bone_z("mixamorigLeftFoot")
    modular_objs = create_modular_assets(low_body, ref_high, mats, target_head_z, neck_z, hip_z, knee_z, ankle_z)

    # Remove high-res reference mesh
    bpy.data.objects.remove(ref_high, do_unlink=True)

    # 5. Bind all exported meshes to mixamo_arm
    all_meshes = [low_body] + modular_objs
    for obj in all_meshes:
        # Apply object transform into mesh while preserving shape keys?
        # Even cleaner: parent to mixamo_arm with Keep Transform (matrix_parent_inverse)!
        obj.parent = mixamo_arm
        obj.matrix_parent_inverse = mixamo_arm.matrix_world.inverted()
        amod = obj.modifiers.new(name="Armature", type="ARMATURE")
        amod.object = mixamo_arm

    bpy.context.view_layer.update()

    # Print summary stats
    total_tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in all_meshes)
    body_tris = sum(len(p.vertices) - 2 for p in low_body.data.polygons)
    sk_names = [kb.name for kb in low_body.data.shape_keys.key_blocks[1:]] if low_body.data.shape_keys else []
    print(f"EXPORT_SUMMARY: meshes={len(all_meshes)}, body_tris={body_tris}, total_tris={total_tris}")
    print(f"MORPH_TARGETS ({len(sk_names)}): {sk_names}")
    print(f"MODULAR_MESHES: {[o.name for o in modular_objs]}")

    # 6. Export to GLB
    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format="GLB",
        export_apply=False,
        export_skins=True,
        export_morph=True,
        export_morph_normal=False,
        export_morph_tangent=False,
        export_materials="EXPORT",
        export_yup=True,
    )
    print(f"SAVED_GLB: {OUT_GLB} ({os.path.getsize(OUT_GLB)} bytes)")


if __name__ == "__main__":
    main()
