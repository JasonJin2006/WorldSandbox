from pathlib import Path
import bpy, json, math
from mathutils import Vector
from bl_ext.user_default.mpfb.services import HumanService as H, TargetService as T, LocationService
root = Path(__file__).resolve().parent
params = json.loads((root/'parameters.json').read_text())
indices = {'helper-l-eye':set(),'helper-r-eye':set()}
group = ''
for line in Path(LocationService.get_mpfb_data('3dobjs/base.obj')).read_text().splitlines():
    if line.startswith('g '): group=line[2:]
    if group in indices and line.startswith('f '):
        indices[group].update(int(x.split('/')[0])-1 for x in line.split()[1:])

def material(name,color):
    mat=bpy.data.materials.new(name); mat.use_nodes=True
    shader=mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value=(*color,1)
    shader.inputs['Roughness'].default_value=.68 if name=='Plaster' else .27
    return mat

def point(obj,at): obj.rotation_euler=(at-obj.location).to_track_quat('-Z','Y').to_euler()
import sys
styled='--styled' in sys.argv
assets=root/'system-cc0'
def dress(body,key):
    female=key=='866'
    skin='young_caucasian_female' if female else 'middleage_asian_male'
    mat=body.data.materials[0];tree=mat.node_tree
    tex=tree.nodes.new('ShaderNodeTexImage');tex.image=bpy.data.images.load(str(next((assets/'skins'/skin).glob('*.png'))))
    tree.links.new(tex.outputs['Color'],tree.nodes.get('Principled BSDF').inputs['Base Color'])
    parts={'eyes':'high-poly','eyebrows':'eyebrow006' if female else 'eyebrow009','hair':'braid01' if female else 'short04'}
    if female:parts['eyelashes']='eyelashes01'
    for kind,name in parts.items():
        obj=H.add_mhclo_asset(str(assets/kind/name/(name+'.mhclo')),body,asset_type=kind,set_up_rigging=False)
        obj.name=kind
        assert obj and obj.data.materials, name
        print('FITTED',name,len(obj.data.vertices),flush=True)
report={}
for key,lines in params.items():
    if styled and key not in ("866","1760"):continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    info=H._create_default_human_info_dict()
    for line in lines: H._parse_mhm_modifier_line(info,line)
    missing=[x['target'] for x in info['targets'] if not T.target_full_path(x['target'])]
    body=H.create_human(False, True, True, False, .1, info['phenotype'])
    H._load_targets(info,body); bpy.context.view_layer.update()
    vertices=body.evaluated_get(bpy.context.evaluated_depsgraph_get()).data.vertices
    centers=[]
    for ids in indices.values():
        pos=[vertices[i].co.copy() for i in ids]
        c=Vector([(min(v[i] for v in pos)+max(v[i] for v in pos))/2 for i in range(3)])
        radius=(max(v.x for v in pos)-min(v.x for v in pos))/2
        centers.append((c,radius))
    mask=body.modifiers.new('Body only','MASK');mask.vertex_group='body'
    sub=body.modifiers.new('Smooth','SUBSURF');sub.render_levels=1
    clay=material('Plaster',(.52,.435,.365));body.data.materials.clear();body.data.materials.append(clay)
    for f in body.data.polygons:f.use_smooth=True
    eye=material('Eye',(.64,.61,.57));iris=material('Iris',(.065,.052,.043))
    if styled:dress(body,key)
    for c,r in ([] if styled else centers):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=48,ring_count=32,radius=r,location=c)
        o=bpy.context.object;o.data.materials.append(eye);o.data.materials.append(iris)
        for face in o.data.polygons:
            face.use_smooth=True;face.material_index=int(face.center.y < -.89*r)
    at=(centers[0][0]+centers[1][0])/2+Vector((0,.045,-.016))
    report[key]=dict(lines=len(lines),details=len(info['targets']),missing=missing,eyes=[list(c) for c,r in centers]);print('PRESET',key,report[key],flush=True)
    if '--live' in sys.argv and styled:
        import bmesh
        out=root/'live';out.mkdir(exist_ok=True)
        body.name='skin'
        sources=list(bpy.context.scene.objects)
        for mode,ratio in [('full',1),('mid',.64),('low',.24)]:
            for obj in sources:
                for mod in obj.modifiers:
                    if mod.type=='SUBSURF':mod.levels=int(mode=='full')
            bpy.context.view_layer.update()
            graph=bpy.context.evaluated_depsgraph_get()
            bpy.ops.object.select_all(action='DESELECT'); copies=[]
            for obj in sources:
                mesh=bpy.data.meshes.new_from_object(obj.evaluated_get(graph),depsgraph=graph)
                mesh.transform(obj.matrix_world)
                bm=bmesh.new();bm.from_mesh(mesh)
                for v in bm.verts:v.co-=at
                bmesh.ops.delete(bm,geom=[v for v in bm.verts if v.co.z<-.18],context='VERTS')
                bm.to_mesh(mesh);bm.free();mesh.materials.clear()
                item=bpy.data.objects.new('view_'+obj.name,mesh);bpy.context.collection.objects.link(item)
                if ratio<1 and obj.name in ('skin','hair','eyes'):
                    dec=item.modifiers.new('LOD','DECIMATE');dec.ratio=ratio if obj.name=='skin' else max(.55,ratio)
                item.select_set(True);copies.append(item)
            bpy.ops.export_scene.gltf(filepath=str(out/f'{key}-{mode}.glb'),use_selection=True,export_apply=True,export_materials='NONE',export_morph=False,export_animations=False)
            for item in copies:bpy.data.objects.remove(item,do_unlink=True)
        continue
    scene=bpy.context.scene;scene.render.engine='CYCLES';scene.cycles.samples=16 if styled else 6;scene.cycles.transparent_max_bounces=24;scene.cycles.use_denoising=True;scene.cycles.max_bounces=2
    scene.render.resolution_x=448;scene.render.resolution_y=496;scene.render.resolution_percentage=100;scene.render.film_transparent=True
    w=bpy.data.worlds.new('Studio');scene.world=w;w.color=(.38,.38,.38)
    bpy.ops.object.camera_add();cam=bpy.context.object;scene.camera=cam;cam.data.type='ORTHO';cam.data.ortho_scale=.339
    for vec,power,size in [((-.47,-.55,.64),13,.48),((.42,-.3,.12),3,.45),((.24,.3,.44),10,.37)]:
        bpy.ops.object.light_add(type='AREA',location=at+Vector(vec));light=bpy.context.object;light.data.energy=power;light.data.size=size;point(light,at)
    for angle in [0,40]:
        a=math.radians(angle);cam.location=at+Vector((math.sin(a),-math.cos(a),.016));point(cam,at)
        scene.render.filepath=str(root/(('ac-' if styled else '')+f'{key}-{angle}.png'));bpy.ops.render.render(write_still=True)
    (root/('audit-ac.json' if styled else 'audit.json')).write_text(json.dumps(report,indent=2))
