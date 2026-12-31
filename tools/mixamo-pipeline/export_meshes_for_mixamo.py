"""Export clean unrigged T-pose FBX meshes from existing human GLBs for Mixamo Auto-Rigger.

Usage:
  blender --background --python export_meshes_for_mixamo.py
"""
import os
import bpy

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
SRC_DIR = os.path.join(REPO_ROOT, "apps", "web", "public", "models", "humans")
OUT_DIR = os.path.join(SCRIPT_DIR, "export_for_mixamo")
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def export_clean_fbx(glb_path: str, out_fbx: str):
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=glb_path)

    meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    armatures = [o for o in bpy.context.scene.objects if o.type == "ARMATURE"]

    # Unparent meshes keeping world transform and remove armature modifiers + vertex groups
    bpy.ops.object.select_all(action="DESELECT")
    for m in meshes:
        m.select_set(True)
    if meshes:
        bpy.context.view_layer.objects.active = meshes[0]
        bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")

    for m in meshes:
        for mod in list(m.modifiers):
            if mod.type == "ARMATURE":
                m.modifiers.remove(mod)
        m.vertex_groups.clear()

    for a in armatures:
        bpy.data.objects.remove(a, do_unlink=True)

    # Also remove empty parent nodes
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH":
            bpy.data.objects.remove(o, do_unlink=True)

    # Export clean FBX (preserves material names & base colors for Mixamo)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.fbx(
        filepath=out_fbx,
        use_selection=True,
        object_types={"MESH"},
        add_leaf_bones=False,
        bake_anim=False,
        path_mode="COPY",
        embed_textures=True,
    )
    print(f"[OK] Exported clean mesh -> {out_fbx}")


def main():
    for fname in sorted(os.listdir(SRC_DIR)):
        if not fname.endswith(".glb") or fname == "mixamo_anims.glb":
            continue
        stem = os.path.splitext(fname)[0]
        export_clean_fbx(
            os.path.join(SRC_DIR, fname),
            os.path.join(OUT_DIR, f"{stem}_for_mixamo.fbx"),
        )


if __name__ == "__main__":
    main()
