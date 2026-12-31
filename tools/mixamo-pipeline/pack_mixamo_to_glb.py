"""Pack Mixamo-rigged character FBXs and shared animation FBXs into Three.js GLBs.

Inputs:
  tools/mixamo-pipeline/characters/<variant>.fbx   (Mixamo T-Pose, With Skin)
  tools/mixamo-pipeline/animations/<clip>.fbx      (Mixamo Animations, Without Skin)
    Expected clip names: idle, walk, run, jump, crouch, crouch_walk, wave, seated

Outputs:
  apps/web/public/models/humans/<variant>.glb      (replaces old rig; backup saved once)
  apps/web/public/models/humans/mixamo_anims.glb   (shared animation library, no mesh)

Usage:
  blender --background --python pack_mixamo_to_glb.py
"""
import os
import shutil
import bpy

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
CHAR_DIR = os.path.join(SCRIPT_DIR, "characters")
ANIM_DIR = os.path.join(SCRIPT_DIR, "animations")
BACKUP_DIR = os.path.join(SCRIPT_DIR, "backup_quaternius")
OUT_DIR = os.path.join(REPO_ROOT, "apps", "web", "public", "models", "humans")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def normalize_mixamo_bone_names(armature_obj):
    """Ensure bone names use clean mixamorig* prefix without colon/namespace drift."""
    for b in armature_obj.data.bones:
        if ":" in b.name:
            b.name = b.name.replace(":", "")


def pack_characters():
    os.makedirs(BACKUP_DIR, exist_ok=True)
    fbxs = sorted(f for f in os.listdir(CHAR_DIR) if f.lower().endswith(".fbx"))
    if not fbxs:
        print("[INFO] No character FBX files found in characters/ yet.")
        return

    for fname in fbxs:
        stem = os.path.splitext(fname)[0].replace("_for_mixamo", "")
        src_fbx = os.path.join(CHAR_DIR, fname)
        dst_glb = os.path.join(OUT_DIR, f"{stem}.glb")
        bak_glb = os.path.join(BACKUP_DIR, f"{stem}.glb")
        if os.path.exists(dst_glb) and not os.path.exists(bak_glb):
            shutil.copy2(dst_glb, bak_glb)
            print(f"[BACKUP] Saved original {stem}.glb -> backup_quaternius/")

        clear_scene()
        bpy.ops.import_scene.fbx(filepath=src_fbx, automatic_bone_orientation=False)

        # Strip any embedded T-pose animation so character GLB stays clean & small
        for act in list(bpy.data.actions):
            bpy.data.actions.remove(act, do_unlink=True)

        for o in bpy.context.scene.objects:
            if o.type == "ARMATURE":
                normalize_mixamo_bone_names(o)
                if o.animation_data:
                    o.animation_data_clear()

        bpy.ops.export_scene.gltf(
            filepath=dst_glb,
            export_format="GLB",
            export_animations=False,
            export_skins=True,
            export_yup=True,
        )
        print(f"[OK] Packed character -> {dst_glb}")


def pack_animations():
    fbxs = sorted(f for f in os.listdir(ANIM_DIR) if f.lower().endswith(".fbx"))
    if not fbxs:
        print("[INFO] No animation FBX files found in animations/ yet.")
        return

    clear_scene()
    base_arm = None
    collected_actions = []

    for idx, fname in enumerate(fbxs):
        clip_name = os.path.splitext(fname)[0].strip().lower()
        src_fbx = os.path.join(ANIM_DIR, fname)

        before_objs = set(bpy.data.objects)
        before_acts = set(bpy.data.actions)

        bpy.ops.import_scene.fbx(filepath=src_fbx, automatic_bone_orientation=False)

        new_objs = [o for o in bpy.data.objects if o not in before_objs]
        new_acts = [a for a in bpy.data.actions if a not in before_acts]

        new_arms = [o for o in new_objs if o.type == "ARMATURE"]
        for arm in new_arms:
            normalize_mixamo_bone_names(arm)

        if base_arm is None and new_arms:
            base_arm = new_arms[0]
            base_arm.name = "MixamoRig"
            # Remove any meshes so mixamo_anims.glb is pure skeleton + animations
            for o in new_objs:
                if o != base_arm:
                    bpy.data.objects.remove(o, do_unlink=True)
        else:
            for o in new_objs:
                bpy.data.objects.remove(o, do_unlink=True)

        if new_acts:
            act = new_acts[0]
            act.name = clip_name
            act.use_fake_user = True
            # Normalize F-curve data paths if bone names had colons
            for fc in getattr(act, "fcurves", []):
                if ":" in fc.data_path:
                    fc.data_path = fc.data_path.replace(":", "")
            # Blender 5.x layered actions compatibility
            if hasattr(act, "layers"):
                for layer in act.layers:
                    for strip in layer.strips:
                        for bag in getattr(strip, "channelbags", []):
                            for fc in bag.fcurves:
                                if ":" in fc.data_path:
                                    fc.data_path = fc.data_path.replace(":", "")
            collected_actions.append(act)
            print(f"[OK] Loaded animation clip '{clip_name}' from {fname}")

    if base_arm is None or not collected_actions:
        print("[WARN] No valid armature/actions collected.")
        return

    base_arm.animation_data_create()
    base_arm.animation_data.action = None

    # Push each action onto its own NLA track so glTF exports all clips cleanly
    for act in collected_actions:
        track = base_arm.animation_data.nla_tracks.new()
        track.name = act.name
        start = int(act.frame_range[0])
        strip = track.strips.new(act.name, start, act)
        strip.name = act.name

    out_glb = os.path.join(OUT_DIR, "mixamo_anims.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_glb,
        export_format="GLB",
        export_animations=True,
        export_animation_mode="NLA_TRACKS",
        export_nla_strips=True,
        export_skins=False,
        export_yup=True,
    )
    print(f"[OK] Exported {len(collected_actions)} animation clips -> {out_glb}")


def main():
    pack_characters()
    pack_animations()


if __name__ == "__main__":
    main()
